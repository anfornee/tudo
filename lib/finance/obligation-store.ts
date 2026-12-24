import {
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from "@google-cloud/firestore";

import { FinanceError } from "./errors.ts";
import { calculateObligationFunding, calculateObligationMetrics } from "./obligation-calculations.ts";
import {
  addCalendarDays,
  assertCalendarDate,
  calendarDayDifference,
  generateOccurrenceDates,
  isValidTimeZone,
  occurrenceDocumentId,
} from "./obligation-dates.ts";
import { assertMinorUnits } from "./money.ts";
import type {
  CreateObligationInput,
  FinanceAccount,
  FinanceBucket,
  FinanceObligation,
  ObligationOccurrence,
  UpdateObligationInput,
  UpdateOccurrenceInput,
} from "./types.ts";

const currency = "USD" as const;

function userCollection(database: Firestore, userId: string, name: string) {
  return database.collection("users").doc(userId).collection(name);
}

function stateReference(database: Firestore, userId: string) {
  return userCollection(database, userId, "financeState").doc("current");
}

function persistedTimeZone(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function nextState(transaction: Transaction, snapshot: DocumentSnapshot, timeZone?: string) {
  const currentRevision = snapshot.exists && Number.isSafeInteger(snapshot.data()?.revision)
    ? snapshot.data()?.revision as number
    : 0;
  transaction.set(snapshot.ref, {
    schemaVersion: 1,
    currency,
    timeZone: timeZone ?? persistedTimeZone(snapshot.data()?.timeZone),
    revision: currentRevision + 1,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

function requireDocument(snapshot: DocumentSnapshot, name: string) {
  if (!snapshot.exists) throw new FinanceError(`${name} could not be found.`, 404, "not_found");
  return snapshot.data() as DocumentData;
}

function versionOf(snapshot: DocumentSnapshot) {
  const value = snapshot.data()?.version;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : 0;
}

function requireVersion(snapshot: DocumentSnapshot, expectedVersion: number) {
  if (versionOf(snapshot) !== expectedVersion) {
    throw new FinanceError("This obligation changed. Refresh and try again.", 409, "stale_version");
  }
}

function timestampIso(value: unknown) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return (value.toDate as () => Date)().toISOString();
  }
  throw new FinanceError("Stored finance timestamp is invalid.", 500, "invalid_stored_data");
}

function nullableString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function obligationFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceObligation {
  const data = requireDocument(snapshot, "Obligation");
  return {
    id: snapshot.id,
    name: String(data.name),
    category: data.category,
    expectedAmountMinor: assertMinorUnits(data.expectedAmountMinor, { positive: true }),
    currency,
    amountCertainty: data.amountCertainty,
    recurrence: data.recurrence,
    startDate: String(data.startDate),
    endDate: nullableString(data.endDate),
    accountId: nullableString(data.accountId),
    fundingBucketId: nullableString(data.fundingBucketId),
    fundingPriority: Number(data.fundingPriority),
    isAutopay: data.isAutopay === true,
    isSubscription: data.isSubscription === true,
    notificationsEnabled: data.notificationsEnabled === true,
    isActive: data.isActive === true,
    notes: nullableString(data.notes),
    legacyBillId: nullableString(data.legacyBillId),
    version: versionOf(snapshot),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceObligation;
}

function occurrenceFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): ObligationOccurrence {
  const data = requireDocument(snapshot, "Obligation occurrence");
  return {
    id: snapshot.id,
    obligationId: String(data.obligationId),
    obligationName: String(data.obligationName),
    category: data.category,
    dueDate: String(data.dueDate),
    expectedAmountMinor: assertMinorUnits(data.expectedAmountMinor, { positive: true }),
    templateExpectedAmountMinor: assertMinorUnits(data.templateExpectedAmountMinor, { positive: true }),
    amountOverrideMinor: data.amountOverrideMinor === null ? null : assertMinorUnits(data.amountOverrideMinor, { positive: true }),
    currency,
    accountId: nullableString(data.accountId),
    fundingBucketId: nullableString(data.fundingBucketId),
    fundingPriority: Number(data.fundingPriority),
    status: data.status,
    actualPaymentMinor: data.actualPaymentMinor === null ? null : assertMinorUnits(data.actualPaymentMinor, { positive: true }),
    paidDate: nullableString(data.paidDate),
    paymentNote: nullableString(data.paymentNote),
    paymentSource: data.paymentSource === "external_fact" ? "external_fact" : null,
    templateVersion: Number(data.templateVersion),
    version: versionOf(snapshot),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as ObligationOccurrence;
}

function accountFromDocument(snapshot: QueryDocumentSnapshot): FinanceAccount {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    name: String(data.name),
    type: data.type,
    currency,
    currentBalanceMinor: assertMinorUnits(data.currentBalanceMinor),
    balanceAsOf: timestampIso(data.balanceAsOf),
    lastReconciledAt: timestampIso(data.lastReconciledAt),
    isArchived: data.isArchived === true,
    version: Number(data.version),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceAccount;
}

function bucketFromDocument(snapshot: QueryDocumentSnapshot): FinanceBucket {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    accountId: String(data.accountId),
    name: String(data.name),
    purpose: data.purpose,
    availabilityClass: data.availabilityClass,
    currentAllocatedMinor: assertMinorUnits(data.currentAllocatedMinor, { nonNegative: true }),
    targetAmountMinor: data.targetAmountMinor === null ? null : assertMinorUnits(data.targetAmountMinor, { nonNegative: true }),
    targetDate: nullableString(data.targetDate),
    isArchived: data.isArchived === true,
    version: Number(data.version),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceBucket;
}

async function validateRelationships(
  transaction: Transaction,
  database: Firestore,
  userId: string,
  accountId: string | null,
  bucketId: string | null,
) {
  const accountRef = accountId ? userCollection(database, userId, "financeAccounts").doc(accountId) : null;
  const bucketRef = bucketId ? userCollection(database, userId, "financeBuckets").doc(bucketId) : null;
  const snapshots = await Promise.all([
    accountRef ? transaction.get(accountRef) : null,
    bucketRef ? transaction.get(bucketRef) : null,
  ]);
  if (snapshots[0]) {
    const account = requireDocument(snapshots[0], "Associated account");
    if (account.isArchived === true) throw new FinanceError("Associated account is archived.", 409, "account_archived");
  }
  if (snapshots[1]) {
    const bucket = requireDocument(snapshots[1], "Funding bucket");
    if (bucket.isArchived === true) throw new FinanceError("Funding bucket is archived.", 409, "bucket_archived");
  }
}

function obligationWrite(input: CreateObligationInput | UpdateObligationInput) {
  return {
    name: input.name,
    category: input.category,
    expectedAmountMinor: input.expectedAmountMinor,
    currency,
    amountCertainty: input.amountCertainty,
    recurrence: input.recurrence,
    startDate: input.startDate,
    endDate: input.endDate,
    accountId: input.accountId,
    fundingBucketId: input.fundingBucketId,
    fundingPriority: input.fundingPriority,
    isAutopay: input.isAutopay,
    isSubscription: input.isSubscription,
    notificationsEnabled: input.notificationsEnabled,
    notes: input.notes,
  };
}

export async function createFinanceObligation(database: Firestore, userId: string, input: CreateObligationInput) {
  assertMinorUnits(input.expectedAmountMinor, { positive: true });
  if (!isValidTimeZone(input.timeZone)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  const reference = userCollection(database, userId, "financeObligations").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [existing, state] = await Promise.all([transaction.get(reference), transaction.get(stateRef)]);
    if (existing.exists) return { obligationId: existing.id, alreadyApplied: true };
    await validateRelationships(transaction, database, userId, input.accountId, input.fundingBucketId);
    const now = FieldValue.serverTimestamp();
    transaction.create(reference, {
      ...obligationWrite(input),
      isActive: true,
      legacyBillId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    nextState(transaction, state, input.timeZone);
    return { obligationId: reference.id, alreadyApplied: false };
  });
}

export async function updateFinanceObligation(
  database: Firestore,
  userId: string,
  obligationId: string,
  input: UpdateObligationInput,
) {
  const reference = userCollection(database, userId, "financeObligations").doc(obligationId);
  const stateRef = stateReference(database, userId);
  const occurrenceQuery = userCollection(database, userId, "financeObligationOccurrences")
    .where("obligationId", "==", obligationId);
  return database.runTransaction(async (transaction) => {
    const [obligation, state, occurrences] = await Promise.all([
      transaction.get(reference), transaction.get(stateRef), transaction.get(occurrenceQuery),
    ]);
    requireDocument(obligation, "Obligation");
    requireVersion(obligation, input.expectedVersion);
    await validateRelationships(transaction, database, userId, input.accountId, input.fundingBucketId);
    const now = FieldValue.serverTimestamp();
    const lastExistingDate = occurrences.docs.reduce((latest, item) => {
      const dueDate = String(item.data().dueDate);
      return dueDate > latest ? dueDate : latest;
    }, input.effectiveDate);
    const futureSchedule = new Set(generateOccurrenceDates(
      input.recurrence,
      input.startDate,
      input.endDate,
      input.effectiveDate,
      lastExistingDate,
    ));
    transaction.update(reference, {
      ...obligationWrite(input),
      isActive: input.isActive,
      version: input.expectedVersion + 1,
      updatedAt: now,
    });
    for (const occurrence of occurrences.docs) {
      const current = occurrence.data();
      if (current.dueDate < input.effectiveDate || current.status === "paid" || current.status === "skipped") continue;
      const shouldBeExpected = input.isActive && futureSchedule.has(current.dueDate);
      if (current.status === "cancelled" && current.statusReason !== "template_deactivated" && current.statusReason !== "template_schedule_changed") continue;
      transaction.update(occurrence.ref, shouldBeExpected ? {
        obligationName: input.name,
        category: input.category,
        expectedAmountMinor: current.amountOverrideMinor ?? input.expectedAmountMinor,
        templateExpectedAmountMinor: input.expectedAmountMinor,
        accountId: input.accountId,
        fundingBucketId: input.fundingBucketId,
        fundingPriority: input.fundingPriority,
        templateVersion: input.expectedVersion + 1,
        status: "expected",
        statusReason: null,
        version: Number(current.version) + 1,
        updatedAt: now,
      } : {
        status: "cancelled",
        statusReason: input.isActive ? "template_schedule_changed" : "template_deactivated",
        paymentNote: input.isActive ? "Recurring schedule changed" : "Recurring obligation deactivated",
        version: Number(current.version) + 1,
        updatedAt: now,
      });
    }
    nextState(transaction, state, input.timeZone);
    return { obligationId, version: input.expectedVersion + 1 };
  });
}

export async function materializeObligationOccurrences(
  database: Firestore,
  userId: string,
  rangeStart: string,
  rangeEnd: string,
  timeZone: string,
) {
  if (calendarDayDifference(rangeStart, rangeEnd) > 732) {
    throw new FinanceError("Occurrence generation range is too large.", 400, "invalid_date_range");
  }
  const obligationSnapshot = await userCollection(database, userId, "financeObligations").get();
  const obligations = obligationSnapshot.docs.map(obligationFromDocument).filter((item) => item.isActive);
  const definitions = obligations.flatMap((obligation) =>
    generateOccurrenceDates(obligation.recurrence, obligation.startDate, obligation.endDate, rangeStart, rangeEnd)
      .map((dueDate) => ({ obligation, dueDate, id: occurrenceDocumentId(obligation.id, dueDate) })));
  if (!definitions.length) return { createdCount: 0 };
  const occurrenceCollection = userCollection(database, userId, "financeObligationOccurrences");
  const stateRef = stateReference(database, userId);
  let totalCreated = 0;
  for (let offset = 0; offset < definitions.length; offset += 400) {
    const chunk = definitions.slice(offset, offset + 400);
    totalCreated += await database.runTransaction(async (transaction) => {
      const references = chunk.map((definition) => occurrenceCollection.doc(definition.id));
      const snapshots = await transaction.getAll(...references, stateRef);
      const state = snapshots[snapshots.length - 1];
      let createdCount = 0;
      chunk.forEach((definition, index) => {
        if (snapshots[index].exists) return;
        const { obligation, dueDate } = definition;
        const now = FieldValue.serverTimestamp();
        transaction.create(references[index], {
        obligationId: obligation.id,
        obligationName: obligation.name,
        category: obligation.category,
        dueDate,
        expectedAmountMinor: obligation.expectedAmountMinor,
        templateExpectedAmountMinor: obligation.expectedAmountMinor,
        amountOverrideMinor: null,
        currency,
        accountId: obligation.accountId,
        fundingBucketId: obligation.fundingBucketId,
        fundingPriority: obligation.fundingPriority,
        status: "expected",
        statusReason: null,
        actualPaymentMinor: null,
        paidDate: null,
        paymentNote: null,
        paymentSource: null,
        templateVersion: obligation.version,
        version: 1,
        createdAt: now,
        updatedAt: now,
        });
        createdCount += 1;
      });
      if (createdCount > 0) nextState(transaction, state, timeZone);
      return createdCount;
    });
  }
  return { createdCount: totalCreated };
}

export async function getObligationReadModel(
  database: Firestore,
  userId: string,
  options: { asOfDate: string; dateFrom: string; dateTo: string; timeZone: string; category?: string | null; includeCompleted?: boolean },
) {
  assertCalendarDate(options.asOfDate);
  if (calendarDayDifference(options.dateFrom, options.dateTo) > 366) {
    throw new FinanceError("Obligation date range cannot exceed 366 days.", 400, "invalid_date_range");
  }
  const generationStart = addCalendarDays(options.asOfDate, -366);
  await materializeObligationOccurrences(database, userId, generationStart, options.dateTo, options.timeZone);
  const [state, obligationsSnapshot, occurrencesSnapshot, accountsSnapshot, bucketsSnapshot] = await Promise.all([
    stateReference(database, userId).get(),
    userCollection(database, userId, "financeObligations").get(),
    userCollection(database, userId, "financeObligationOccurrences").where("dueDate", "<=", options.dateTo).orderBy("dueDate").limit(1000).get(),
    userCollection(database, userId, "financeAccounts").get(),
    userCollection(database, userId, "financeBuckets").get(),
  ]);
  const obligations = obligationsSnapshot.docs.map(obligationFromDocument);
  const occurrences = occurrencesSnapshot.docs.map(occurrenceFromDocument);
  const accounts = accountsSnapshot.docs.map(accountFromDocument);
  const buckets = bucketsSnapshot.docs.map(bucketFromDocument);
  const funded = calculateObligationFunding(occurrences, buckets, accounts, options.asOfDate);
  const filtered = funded.filter((item) =>
    (item.dueDate >= options.dateFrom || item.displayStatus === "overdue")
    && (options.includeCompleted || item.status === "expected")
    && (!options.category || item.category === options.category));
  return {
    schemaVersion: 1 as const,
    currency,
    timeZone: typeof state.data()?.timeZone === "string" ? state.data()?.timeZone as string : options.timeZone,
    asOfDate: options.asOfDate,
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
    obligations,
    items: filtered.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.fundingPriority - b.fundingPriority || a.id.localeCompare(b.id)),
    metrics: calculateObligationMetrics(funded.filter((item) => item.dueDate >= options.dateFrom || item.displayStatus === "overdue"), options.asOfDate),
  };
}

export async function getStoredObligationSnapshotData(
  database: Firestore,
  userId: string,
  options: { dateTo: string; limit: number },
) {
  const [obligationsSnapshot, occurrencesSnapshot] = await Promise.all([
    userCollection(database, userId, "financeObligations").limit(options.limit + 1).get(),
    userCollection(database, userId, "financeObligationOccurrences")
      .where("dueDate", "<=", options.dateTo)
      .orderBy("dueDate")
      .limit(options.limit + 1)
      .get(),
  ]);
  return {
    obligations: obligationsSnapshot.docs.slice(0, options.limit).map(obligationFromDocument),
    occurrences: occurrencesSnapshot.docs.slice(0, options.limit).map(occurrenceFromDocument),
    obligationsTruncated: obligationsSnapshot.size > options.limit,
    occurrencesTruncated: occurrencesSnapshot.size > options.limit,
  };
}

export async function updateObligationOccurrence(
  database: Firestore,
  userId: string,
  occurrenceId: string,
  input: UpdateOccurrenceInput,
) {
  const occurrenceRef = userCollection(database, userId, "financeObligationOccurrences").doc(occurrenceId);
  const eventRef = userCollection(database, userId, "financeObligationPaymentEvents").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [occurrence, event, state] = await Promise.all([
      transaction.get(occurrenceRef), transaction.get(eventRef), transaction.get(stateRef),
    ]);
    if (event.exists) return { occurrenceId, alreadyApplied: true };
    const current = requireDocument(occurrence, "Obligation occurrence");
    requireVersion(occurrence, input.expectedVersion);
    const previousStatus = current.status;
    const update: DocumentData = { version: input.expectedVersion + 1, updatedAt: FieldValue.serverTimestamp() };
    if (input.action === "record_payment") {
      if (current.status !== "expected") throw new FinanceError("Only an unpaid occurrence can be recorded as paid.", 409, "invalid_status");
      if (input.actualPaymentMinor === null || input.paidDate === null) throw new FinanceError("Payment amount and date are required.", 400, "invalid_payment");
      update.status = "paid";
      update.statusReason = "payment_recorded";
      update.actualPaymentMinor = input.actualPaymentMinor;
      update.paidDate = input.paidDate;
      update.paymentNote = input.note;
      update.paymentSource = "external_fact";
    } else if (input.action === "correct_payment") {
      if (current.status !== "paid") throw new FinanceError("Only a paid occurrence can have its payment corrected.", 409, "invalid_status");
      Object.assign(update, { status: "expected", statusReason: null, actualPaymentMinor: null, paidDate: null, paymentNote: input.note, paymentSource: null });
    } else if (input.action === "skip" || input.action === "cancel") {
      if (current.status !== "expected") throw new FinanceError("Only an unpaid occurrence can change to this status.", 409, "invalid_status");
      update.status = input.action === "skip" ? "skipped" : "cancelled";
      update.statusReason = input.action === "skip" ? "manual_skip" : "manual_cancel";
      update.paymentNote = input.note;
    } else if (input.action === "restore") {
      if (current.status === "paid") throw new FinanceError("Use payment correction for a paid occurrence.", 409, "invalid_status");
      update.status = "expected";
      update.statusReason = null;
      update.paymentNote = input.note;
    } else {
      if (current.status !== "expected" || input.overrideAmountMinor === null) throw new FinanceError("A valid unpaid amount override is required.", 409, "invalid_status");
      update.expectedAmountMinor = input.overrideAmountMinor;
      update.amountOverrideMinor = input.overrideAmountMinor;
    }
    transaction.update(occurrenceRef, update);
    transaction.create(eventRef, {
      occurrenceId,
      obligationId: current.obligationId,
      action: input.action,
      previousStatus,
      nextStatus: update.status ?? previousStatus,
      actualPaymentMinor: input.actualPaymentMinor,
      paidDate: input.paidDate,
      note: input.note,
      createdAt: FieldValue.serverTimestamp(),
    });
    nextState(transaction, state);
    return { occurrenceId, version: input.expectedVersion + 1, alreadyApplied: false };
  });
}

function exactLegacyMinor(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-7) return null;
  return rounded;
}

export function coerceLegacyTimestampForWrite(value: unknown, fallback: FieldValue) {
  if (value === null || value === undefined) return fallback;
  if (value instanceof Date && Number.isFinite(value.valueOf())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isFinite(parsed.valueOf()) ? parsed : fallback;
  }
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const parsed = (value.toDate as () => unknown)();
    return parsed instanceof Date && Number.isFinite(parsed.valueOf()) ? parsed : fallback;
  }
  return fallback;
}

export async function previewLegacyBillMigration(database: Firestore, userId: string) {
  const [bills, obligations] = await Promise.all([
    userCollection(database, userId, "bills").get(),
    userCollection(database, userId, "financeObligations").get(),
  ]);
  const migrated = new Set(obligations.docs.map((item) => item.data().legacyBillId).filter((value): value is string => typeof value === "string"));
  return bills.docs.map((bill) => {
    const data = bill.data();
    const amountMinor = exactLegacyMinor(data.amount);
    const errors: string[] = [];
    if (typeof data.name !== "string" || !data.name.trim()) errors.push("Name is missing.");
    if (typeof data.name === "string" && data.name.trim().length > 100) errors.push("Name is too long.");
    if (amountMinor === null) errors.push("Amount cannot be converted exactly to cents.");
    if (!Number.isInteger(data.dueDay) || data.dueDay < 1 || data.dueDay > 31) errors.push("Due day is invalid.");
    if (!(["housing", "utilities", "transportation", "insurance", "debt", "entertainment", "fitness", "health", "education", "other"] as unknown[]).includes(data.category)) errors.push("Category is invalid.");
    return {
      legacyBillId: bill.id,
      name: typeof data.name === "string" ? data.name : "Invalid bill",
      amountMinor,
      dueDay: data.dueDay,
      isActive: data.isActive === true,
      alreadyMigrated: migrated.has(bill.id),
      eligible: errors.length === 0 && !migrated.has(bill.id),
      errors,
    };
  });
}

export async function migrateLegacyBills(
  database: Firestore,
  userId: string,
  options: { asOfDate: string; timeZone: string },
) {
  const preview = await previewLegacyBillMigration(database, userId);
  const results: Array<{ legacyBillId: string; status: "migrated" | "skipped" | "failed"; message?: string }> = [];
  for (const item of preview) {
    if (!item.eligible) {
      results.push({ legacyBillId: item.legacyBillId, status: "skipped", message: item.alreadyMigrated ? "Already migrated." : item.errors.join(" ") });
      continue;
    }
    try {
      const billRef = userCollection(database, userId, "bills").doc(item.legacyBillId);
      const obligationRef = userCollection(database, userId, "financeObligations").doc(`legacy_${item.legacyBillId}`);
      const stateRef = stateReference(database, userId);
      await database.runTransaction(async (transaction) => {
        const [bill, obligation, state] = await Promise.all([
          transaction.get(billRef), transaction.get(obligationRef), transaction.get(stateRef),
        ]);
        const billData = requireDocument(bill, "Legacy bill");
        if (obligation.exists) return;
        const amountMinor = exactLegacyMinor(billData.amount);
        if (amountMinor === null) throw new FinanceError("Legacy amount is invalid.", 409, "invalid_legacy_bill");
        const now = FieldValue.serverTimestamp();
        const createdAt = coerceLegacyTimestampForWrite(billData.createdAt, now);
        const updatedAt = coerceLegacyTimestampForWrite(billData.updatedAt, now);
        transaction.create(obligationRef, {
          name: String(billData.name).trim(),
          category: billData.category,
          expectedAmountMinor: amountMinor,
          currency,
          amountCertainty: "fixed",
          recurrence: { type: "monthly", dayOfMonth: billData.dueDay },
          startDate: options.asOfDate,
          endDate: null,
          accountId: null,
          fundingBucketId: null,
          fundingPriority: 100,
          isAutopay: billData.isAutopay === true,
          isSubscription: billData.isSubscription === true,
          notificationsEnabled: billData.notificationsEnabled === true,
          isActive: billData.isActive === true,
          notes: null,
          legacyBillId: item.legacyBillId,
          version: 1,
          createdAt,
          updatedAt,
        });
        nextState(transaction, state, options.timeZone);
      });
      results.push({ legacyBillId: item.legacyBillId, status: "migrated" });
    } catch (error) {
      results.push({ legacyBillId: item.legacyBillId, status: "failed", message: error instanceof Error ? error.message : "Migration failed." });
    }
  }
  await materializeObligationOccurrences(database, userId, options.asOfDate, addCalendarDays(options.asOfDate, 366), options.timeZone);
  return { results };
}
