import { accountFromDocument, writeBalanceChanges } from "./store.ts";
import { depositChanges } from "./income-deposits.ts";
import {
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from "@google-cloud/firestore";

import { FinanceError } from "./errors.ts";
import { generateIncomeOccurrenceDates, incomeOccurrenceDocumentId } from "./income-dates.ts";
import { assertMinorUnits } from "./money.ts";
import { assertCalendarDate, addCalendarDays, calendarDayDifference } from "./obligation-dates.ts";
import type {
  CorrectIncomeReceiptInput,
  CreateIncomeScheduleInput,
  FinanceIncomeOccurrence,
  FinanceAccount,
  FinanceIncomeReceipt,
  FinanceIncomeSchedule,
  IncomeReadModel,
  RecordIncomeReceiptInput,
  UpdateIncomeOccurrenceInput,
  UpdateIncomeScheduleInput,
} from "./types.ts";

const currency = "USD" as const;

function nowTimestamp() {
  return new Date();
}

function collection(database: Firestore, userId: string, name: string) {
  return database.collection("users").doc(userId).collection(name);
}

function stateReference(database: Firestore, userId: string) {
  return collection(database, userId, "financeState").doc("current");
}

function persistedTimeZone(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function nextState(transaction: Transaction, snapshot: DocumentSnapshot, timeZone?: string) {
  const revision = snapshot.exists && Number.isSafeInteger(snapshot.data()?.revision) ? Number(snapshot.data()?.revision) : 0;
  transaction.set(snapshot.ref, {
    schemaVersion: 1,
    currency,
    timeZone: timeZone ?? persistedTimeZone(snapshot.data()?.timeZone),
    revision: revision + 1,
    updatedAt: nowTimestamp(),
  }, { merge: true });
}

function requireDocument(snapshot: DocumentSnapshot, name: string) {
  if (!snapshot.exists) throw new FinanceError(`${name} could not be found.`, 404, "not_found");
  return snapshot.data() as DocumentData;
}

function requireVersion(snapshot: DocumentSnapshot, expectedVersion: number) {
  if (snapshot.data()?.version !== expectedVersion) {
    throw new FinanceError("This financial record changed. Refresh and try again.", 409, "stale_version");
  }
}

function timestampIso(value: unknown) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return (value.toDate as () => Date)().toISOString();
  }
  throw new FinanceError("Stored finance timestamp is invalid.", 500, "invalid_stored_data");
}

function optionalText(value: unknown) {
  return typeof value === "string" ? value : null;
}

function scheduleFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceIncomeSchedule {
  const data = requireDocument(snapshot, "Income schedule");
  return {
    id: snapshot.id,
    name: String(data.name),
    expectedAmountMinor: assertMinorUnits(data.expectedAmountMinor, { positive: true }),
    currency: data.currency,
    destinationAccountId: String(data.destinationAccountId),
    recurrence: data.recurrence,
    startDate: String(data.startDate),
    endDate: optionalText(data.endDate),
    isActive: data.isActive === true,
    notes: optionalText(data.notes),
    version: Number(data.version),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceIncomeSchedule;
}

function occurrenceFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceIncomeOccurrence {
  const data = requireDocument(snapshot, "Income occurrence");
  return {
    id: snapshot.id,
    scheduleId: String(data.scheduleId),
    sourceName: String(data.sourceName),
    scheduledDate: String(data.scheduledDate),
    expectedDate: String(data.expectedDate),
    expectedAmountMinor: assertMinorUnits(data.expectedAmountMinor, { positive: true }),
    templateExpectedAmountMinor: assertMinorUnits(data.templateExpectedAmountMinor, { positive: true }),
    amountOverrideMinor: data.amountOverrideMinor === null ? null : assertMinorUnits(data.amountOverrideMinor, { positive: true }),
    currency: data.currency,
    destinationAccountId: String(data.destinationAccountId),
    status: data.status,
    receiptId: optionalText(data.receiptId),
    adjustmentNote: optionalText(data.adjustmentNote),
    templateVersion: Number(data.templateVersion),
    version: Number(data.version),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceIncomeOccurrence;
}

function receiptFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceIncomeReceipt {
  const data = requireDocument(snapshot, "Income receipt");
  return {
    id: snapshot.id,
    occurrenceId: String(data.occurrenceId),
    scheduleId: String(data.scheduleId),
    sourceName: String(data.sourceName),
    actualAmountMinor: assertMinorUnits(data.actualAmountMinor, { positive: true }),
    actualDate: String(data.actualDate),
    destinationAccountId: String(data.destinationAccountId),
    notes: optionalText(data.notes),
    status: data.status,
    correctionOfReceiptId: optionalText(data.correctionOfReceiptId),
    correctedByReceiptId: optionalText(data.correctedByReceiptId),
    balanceEffect: data.balanceEffect === "deposit" ? "deposit" : "record_only",
    createdAt: timestampIso(data.createdAt),
  } as FinanceIncomeReceipt;
}

async function requireDestinationAccount(
  transaction: Transaction,
  database: Firestore,
  userId: string,
  accountId: string,
) {
  const account = await transaction.get(collection(database, userId, "financeAccounts").doc(accountId));
  const data = requireDocument(account, "Destination account");
  if (data.isArchived === true || data.type === "credit_card") {
    throw new FinanceError("Income requires an active cash asset account.", 409, "invalid_income_account");
  }
  return account;
}

function scheduleWrite(input: CreateIncomeScheduleInput | UpdateIncomeScheduleInput) {
  return {
    name: input.name,
    expectedAmountMinor: input.expectedAmountMinor,
    currency,
    destinationAccountId: input.destinationAccountId,
    recurrence: input.recurrence,
    startDate: input.startDate,
    endDate: input.endDate,
    notes: input.notes,
  };
}

export async function createIncomeSchedule(database: Firestore, userId: string, input: CreateIncomeScheduleInput) {
  const reference = collection(database, userId, "financeIncomeSchedules").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [existing, state] = await Promise.all([transaction.get(reference), transaction.get(stateRef)]);
    if (existing.exists) return { scheduleId: reference.id, alreadyApplied: true };
    await requireDestinationAccount(transaction, database, userId, input.destinationAccountId);
    const now = nowTimestamp();
    transaction.create(reference, { ...scheduleWrite(input), isActive: true, version: 1, createdAt: now, updatedAt: now });
    nextState(transaction, state, input.timeZone);
    return { scheduleId: reference.id, alreadyApplied: false };
  });
}

export async function updateIncomeSchedule(
  database: Firestore,
  userId: string,
  scheduleId: string,
  input: UpdateIncomeScheduleInput,
) {
  const reference = collection(database, userId, "financeIncomeSchedules").doc(scheduleId);
  const stateRef = stateReference(database, userId);
  const occurrencesQuery = collection(database, userId, "financeIncomeOccurrences").where("scheduleId", "==", scheduleId);
  return database.runTransaction(async (transaction) => {
    const [schedule, state, occurrences] = await Promise.all([
      transaction.get(reference), transaction.get(stateRef), transaction.get(occurrencesQuery),
    ]);
    requireDocument(schedule, "Income schedule");
    requireVersion(schedule, input.expectedVersion);
    await requireDestinationAccount(transaction, database, userId, input.destinationAccountId);
    const lastDate = occurrences.docs.reduce((latest, item) => String(item.data().scheduledDate) > latest
      ? String(item.data().scheduledDate) : latest, input.effectiveDate);
    const futureSchedule = new Set(generateIncomeOccurrenceDates(
      input.recurrence, input.startDate, input.endDate, input.effectiveDate, lastDate,
    ));
    const now = nowTimestamp();
    transaction.update(reference, {
      ...scheduleWrite(input), isActive: input.isActive, version: input.expectedVersion + 1, updatedAt: now,
    });
    for (const occurrence of occurrences.docs) {
      const current = occurrence.data();
      if (current.scheduledDate < input.effectiveDate || current.status === "received") continue;
      const generatedCancellation = current.status === "cancelled"
        && ["schedule_deactivated", "schedule_changed"].includes(String(current.statusReason));
      if (current.status === "cancelled" && !generatedCancellation) continue;
      const remains = input.isActive && futureSchedule.has(String(current.scheduledDate));
      transaction.update(occurrence.ref, remains ? {
        sourceName: input.name,
        expectedAmountMinor: current.amountOverrideMinor ?? input.expectedAmountMinor,
        templateExpectedAmountMinor: input.expectedAmountMinor,
        destinationAccountId: current.destinationAccountOverride === true ? current.destinationAccountId : input.destinationAccountId,
        templateVersion: input.expectedVersion + 1,
        status: "expected",
        statusReason: null,
        version: Number(current.version) + 1,
        updatedAt: now,
      } : {
        status: "cancelled",
        statusReason: input.isActive ? "schedule_changed" : "schedule_deactivated",
        adjustmentNote: input.isActive ? "Recurring schedule changed" : "Income schedule deactivated",
        version: Number(current.version) + 1,
        updatedAt: now,
      });
    }
    nextState(transaction, state, input.timeZone);
    return { scheduleId, version: input.expectedVersion + 1 };
  });
}

export async function materializeIncomeOccurrences(
  database: Firestore,
  userId: string,
  rangeStart: string,
  rangeEnd: string,
  timeZone: string,
) {
  if (calendarDayDifference(rangeStart, rangeEnd) > 732) {
    throw new FinanceError("Income occurrence generation range is too large.", 400, "invalid_date_range");
  }
  const schedulesSnapshot = await collection(database, userId, "financeIncomeSchedules").get();
  const definitions = schedulesSnapshot.docs.map(scheduleFromDocument).filter((schedule) => schedule.isActive)
    .flatMap((schedule) => generateIncomeOccurrenceDates(
      schedule.recurrence, schedule.startDate, schedule.endDate, rangeStart, rangeEnd,
    ).map((scheduledDate) => ({ schedule, scheduledDate, id: incomeOccurrenceDocumentId(schedule.id, scheduledDate) })));
  let createdCount = 0;
  const occurrences = collection(database, userId, "financeIncomeOccurrences");
  const stateRef = stateReference(database, userId);
  for (let offset = 0; offset < definitions.length; offset += 400) {
    const chunk = definitions.slice(offset, offset + 400);
    createdCount += await database.runTransaction(async (transaction) => {
      const references = chunk.map((item) => occurrences.doc(item.id));
      const snapshots = await transaction.getAll(...references, stateRef);
      const state = snapshots.at(-1) as DocumentSnapshot;
      let count = 0;
      chunk.forEach((definition, index) => {
        if (snapshots[index].exists) return;
        const now = nowTimestamp();
        transaction.create(references[index], {
          scheduleId: definition.schedule.id,
          sourceName: definition.schedule.name,
          scheduledDate: definition.scheduledDate,
          expectedDate: definition.scheduledDate,
          expectedAmountMinor: definition.schedule.expectedAmountMinor,
          templateExpectedAmountMinor: definition.schedule.expectedAmountMinor,
          amountOverrideMinor: null,
          currency,
          destinationAccountId: definition.schedule.destinationAccountId,
          destinationAccountOverride: false,
          status: "expected",
          statusReason: null,
          receiptId: null,
          adjustmentNote: null,
          templateVersion: definition.schedule.version,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
        count += 1;
      });
      if (count) nextState(transaction, state, timeZone);
      return count;
    });
  }
  return { createdCount };
}

export async function getIncomeReadModel(
  database: Firestore,
  userId: string,
  options: { asOfDate: string; dateFrom: string; dateTo: string; timeZone: string },
): Promise<IncomeReadModel> {
  await materializeIncomeOccurrences(database, userId, addCalendarDays(options.asOfDate, -366), options.dateTo, options.timeZone);
  const [state, schedules, occurrences, receipts] = await Promise.all([
    stateReference(database, userId).get(),
    collection(database, userId, "financeIncomeSchedules").get(),
    collection(database, userId, "financeIncomeOccurrences").get(),
    collection(database, userId, "financeIncomeReceipts").get(),
  ]);
  return {
    schemaVersion: 1,
    currency,
    timeZone: typeof state.data()?.timeZone === "string" ? String(state.data()?.timeZone) : options.timeZone,
    asOfDate: options.asOfDate,
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
    schedules: schedules.docs.map(scheduleFromDocument).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    occurrences: occurrences.docs.map(occurrenceFromDocument)
      .filter((item) => item.expectedDate >= options.dateFrom && item.expectedDate <= options.dateTo)
      .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.sourceName.localeCompare(b.sourceName) || a.id.localeCompare(b.id)),
    receipts: receipts.docs.map(receiptFromDocument)
      .filter((item) => item.actualDate >= options.dateFrom && item.actualDate <= options.dateTo)
      .sort((a, b) => b.actualDate.localeCompare(a.actualDate) || b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function getStoredIncomeSnapshotData(
  database: Firestore,
  userId: string,
  options: { dateFrom: string; dateTo: string; recentHistoryFrom: string; asOfDate: string; limit: number },
) {
  const [schedules, occurrences, receipts] = await Promise.all([
    collection(database, userId, "financeIncomeSchedules").limit(options.limit + 1).get(),
    collection(database, userId, "financeIncomeOccurrences")
      .where("expectedDate", ">=", options.dateFrom)
      .where("expectedDate", "<=", options.dateTo)
      .orderBy("expectedDate")
      .limit(options.limit + 1)
      .get(),
    collection(database, userId, "financeIncomeReceipts")
      .where("actualDate", ">=", options.recentHistoryFrom)
      .where("actualDate", "<=", options.asOfDate)
      .orderBy("actualDate", "desc")
      .limit(options.limit + 1)
      .get(),
  ]);
  return {
    schedules: schedules.docs.slice(0, options.limit).map(scheduleFromDocument),
    occurrences: occurrences.docs.slice(0, options.limit).map(occurrenceFromDocument),
    receipts: receipts.docs.slice(0, options.limit).map(receiptFromDocument),
    schedulesTruncated: schedules.size > options.limit,
    occurrencesTruncated: occurrences.size > options.limit,
    receiptsTruncated: receipts.size > options.limit,
  };
}

export async function updateIncomeOccurrence(
  database: Firestore,
  userId: string,
  occurrenceId: string,
  input: UpdateIncomeOccurrenceInput,
) {
  const reference = collection(database, userId, "financeIncomeOccurrences").doc(occurrenceId);
  const eventRef = collection(database, userId, "financeIncomeEvents").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [occurrence, event, state] = await Promise.all([
      transaction.get(reference), transaction.get(eventRef), transaction.get(stateRef),
    ]);
    if (event.exists) return { occurrenceId, alreadyApplied: true };
    const current = requireDocument(occurrence, "Income occurrence");
    requireVersion(occurrence, input.expectedVersion);
    if (current.status === "received") throw new FinanceError("Correct the received-income record instead.", 409, "income_received");
    const update: DocumentData = { version: input.expectedVersion + 1, updatedAt: nowTimestamp() };
    if (input.action === "override") {
      if (current.status !== "expected" || !input.expectedDate || !input.expectedAmountMinor || !input.destinationAccountId) {
        throw new FinanceError("Expected date, amount, and account are required for an override.", 400, "invalid_income_override");
      }
      await requireDestinationAccount(transaction, database, userId, input.destinationAccountId);
      Object.assign(update, {
        expectedDate: input.expectedDate,
        expectedAmountMinor: input.expectedAmountMinor,
        amountOverrideMinor: input.expectedAmountMinor === current.templateExpectedAmountMinor ? null : input.expectedAmountMinor,
        destinationAccountId: input.destinationAccountId,
        destinationAccountOverride: true,
        adjustmentNote: input.note,
      });
    } else if (input.action === "cancel") {
      if (current.status !== "expected") throw new FinanceError("Only expected income can be cancelled.", 409, "invalid_status");
      Object.assign(update, { status: "cancelled", statusReason: "manual_cancel", adjustmentNote: input.note });
    } else {
      if (current.status !== "cancelled") throw new FinanceError("Only cancelled income can be restored.", 409, "invalid_status");
      Object.assign(update, { status: "expected", statusReason: null, adjustmentNote: input.note });
    }
    transaction.update(reference, update);
    transaction.create(eventRef, {
      occurrenceId,
      scheduleId: current.scheduleId,
      action: input.action,
      previousStatus: current.status,
      nextStatus: update.status ?? current.status,
      note: input.note,
      createdAt: nowTimestamp(),
    });
    nextState(transaction, state);
    return { occurrenceId, version: input.expectedVersion + 1, alreadyApplied: false };
  });
}

export async function readAccountDeposits(database: Firestore, userId: string, accountId: string, from: string, to: string) {
  const result = await collection(database, userId, "financeIncomeReceipts")
    .where("destinationAccountId", "==", accountId)
    .where("status", "==", "active")
    .where("balanceEffect", "==", "deposit")
    .where("actualDate", ">=", assertCalendarDate(from))
    .where("actualDate", "<=", assertCalendarDate(to))
    .orderBy("actualDate", "desc").limit(50).get();
  return result.docs.map(doc => {
    const { id, sourceName, actualAmountMinor, actualDate } = receiptFromDocument(doc);
    return { id, sourceName, actualAmountMinor, actualDate };
  });
}

async function recordReceipt(
  database: Firestore,
  userId: string,
  occurrenceId: string,
  input: RecordIncomeReceiptInput | CorrectIncomeReceiptInput,
) {
  const occurrenceRef = collection(database, userId, "financeIncomeOccurrences").doc(occurrenceId);
  if (input.postToAccount !== undefined && typeof input.postToAccount !== "boolean") {
    throw new FinanceError("Invalid deposit selection.", 400, "invalid_income_posting");
  }
  const receiptRef = collection(database, userId, "financeIncomeReceipts").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const previousReceiptRef = "previousReceiptId" in input
      ? collection(database, userId, "financeIncomeReceipts").doc(input.previousReceiptId)
      : null;
    const reads = await Promise.all([
      transaction.get(occurrenceRef),
      transaction.get(receiptRef),
      transaction.get(stateRef),
      ...(previousReceiptRef ? [transaction.get(previousReceiptRef)] : []),
    ]);
    const [occurrence, existing, state, previousReceipt] = reads;
    if (existing.exists) {
      const applied = receiptFromDocument(existing);
      if (applied.occurrenceId !== occurrenceId || applied.destinationAccountId !== input.destinationAccountId ||
          applied.actualAmountMinor !== input.actualAmountMinor || applied.actualDate !== input.actualDate || applied.notes !== input.notes ||
          applied.correctionOfReceiptId !== ("previousReceiptId" in input ? input.previousReceiptId : null) ||
          (applied.balanceEffect === "deposit") !== (input.postToAccount === true)) {
        throw new FinanceError("This confirmation ID was already used.", 409, "duplicate_receipt");
      }
      return { receiptId: existing.id, alreadyApplied: true, balanceEffect: applied.balanceEffect };
    }
    const current = requireDocument(occurrence, "Income occurrence");
    requireVersion(occurrence, input.expectedOccurrenceVersion);
    const destination = await requireDestinationAccount(transaction, database, userId, input.destinationAccountId);
    const correction = "previousReceiptId" in input;
    if (!correction && current.status !== "expected") {
      throw new FinanceError("Only expected income can be recorded as received.", 409, "invalid_status");
    }
    const prior = previousReceipt?.exists ? receiptFromDocument(previousReceipt) : undefined;
    const balanceEffect = input.postToAccount === true ? "deposit" : "record_only";
    const accounts: FinanceAccount[] = [];
    if (balanceEffect === "deposit") accounts.push(accountFromDocument(destination));
    if (prior?.balanceEffect === "deposit") {
      if (input.postToAccount === undefined) {
        throw new FinanceError("Refresh before correcting this deposit.", 409, "stale_income_receipt");
      }
      if (!accounts.some(account => account.id === prior.destinationAccountId)) {
        accounts.push(accountFromDocument(await requireDestinationAccount(transaction, database, userId, prior.destinationAccountId)));
      }
    }
    if (accounts.some(account => account.currency !== "USD")) {
      throw new FinanceError("Choose a USD account.", 409, "invalid_income_account");
    }
    let changes: ReturnType<typeof depositChanges<FinanceAccount>>;
    try {
      changes = depositChanges(accounts, prior, { ...input, balanceEffect });
    } catch (cause) {
      throw new FinanceError(cause instanceof Error ? cause.message : "Invalid deposit.", 400, "invalid_deposit");
    }
    if (correction) {
      const previous = requireDocument(previousReceipt as DocumentSnapshot, "Previous income receipt");
      if (previous.occurrenceId !== occurrenceId || current.status !== "received" ||
          current.receiptId !== input.previousReceiptId || previous.status !== "active") {
        throw new FinanceError("The income receipt changed. Refresh and try again.", 409, "stale_income_receipt");
      }
      transaction.update((previousReceipt as DocumentSnapshot).ref, {
        status: "corrected", correctedByReceiptId: receiptRef.id,
      });
    }
    const now = nowTimestamp();
    writeBalanceChanges(transaction, database, userId, now, changes);
    transaction.create(receiptRef, {
      occurrenceId,
      scheduleId: current.scheduleId,
      sourceName: current.sourceName,
      actualAmountMinor: input.actualAmountMinor,
      actualDate: input.actualDate,
      destinationAccountId: input.destinationAccountId,
      notes: input.notes,
      status: "active",
      correctionOfReceiptId: correction ? input.previousReceiptId : null,
      correctedByReceiptId: null,
      balanceEffect,
      createdAt: now,
    });
    transaction.update(occurrenceRef, {
      status: "received",
      statusReason: correction ? "receipt_corrected" : "receipt_recorded",
      receiptId: receiptRef.id,
      version: input.expectedOccurrenceVersion + 1,
      updatedAt: now,
    });
    nextState(transaction, state);
    return { receiptId: receiptRef.id, alreadyApplied: false, balanceEffect };
  });
}

export function recordIncomeReceipt(
  database: Firestore,
  userId: string,
  occurrenceId: string,
  input: RecordIncomeReceiptInput,
) {
  return recordReceipt(database, userId, occurrenceId, input);
}

export function correctIncomeReceipt(
  database: Firestore,
  userId: string,
  occurrenceId: string,
  input: CorrectIncomeReceiptInput,
) {
  return recordReceipt(database, userId, occurrenceId, input);
}
