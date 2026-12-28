import {
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from "@google-cloud/firestore";

import { isAssetAccount } from "./calculations.ts";
import { FinanceError } from "./errors.ts";
import { getIncomeReadModel } from "./income-store.ts";
import { assertMinorUnits } from "./money.ts";
import { addCalendarDays } from "./obligation-dates.ts";
import { getObligationReadModel } from "./obligation-store.ts";
import { buildPaycheckFundingPreview, calculatePaycheckPlanTotals } from "./paycheck-calculations.ts";
import { getFinanceOverview } from "./store.ts";
import type {
  FinanceIncomeOccurrence,
  FinanceIncomeReceipt,
  PaycheckPlan,
  PaycheckPlanLine,
  PaycheckPlanningContext,
  SavePaycheckPlanInput,
  TransitionPaycheckPlanInput,
} from "./types.ts";

const currency = "USD" as const;

function collection(database: Firestore, userId: string, name: string) {
  return database.collection("users").doc(userId).collection(name);
}

function stateReference(database: Firestore, userId: string) {
  return collection(database, userId, "financeState").doc("current");
}

function nextState(transaction: Transaction, snapshot: DocumentSnapshot) {
  const revision = snapshot.exists && Number.isSafeInteger(snapshot.data()?.revision) ? Number(snapshot.data()?.revision) : 0;
  transaction.set(snapshot.ref, {
    schemaVersion: 1,
    currency,
    timeZone: snapshot.data()?.timeZone ?? null,
    revision: revision + 1,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

function requireDocument(snapshot: DocumentSnapshot, name: string) {
  if (!snapshot.exists) throw new FinanceError(`${name} could not be found.`, 404, "not_found");
  return snapshot.data() as DocumentData;
}

function timestampIso(value: unknown) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return (value.toDate as () => Date)().toISOString();
  }
  throw new FinanceError("Stored finance timestamp is invalid.", 500, "invalid_stored_data");
}

function optionalTimestampIso(value: unknown) {
  return value === null || value === undefined ? null : timestampIso(value);
}

function stringNumberRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => Number.isSafeInteger(entry[1])));
}

function planFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): PaycheckPlan {
  const data = requireDocument(snapshot, "Paycheck plan");
  return {
    id: snapshot.id,
    sourceType: data.sourceType,
    incomeOccurrenceId: String(data.incomeOccurrenceId),
    incomeReceiptId: typeof data.incomeReceiptId === "string" ? data.incomeReceiptId : null,
    sourceName: String(data.sourceName),
    incomeDate: String(data.incomeDate),
    depositAccountId: String(data.depositAccountId),
    amountMinor: assertMinorUnits(data.amountMinor, { positive: true }),
    currency: data.currency,
    status: data.status,
    lines: Array.isArray(data.lines) ? data.lines as PaycheckPlanLine[] : [],
    paycheckAllocatedMinor: assertMinorUnits(data.paycheckAllocatedMinor, { nonNegative: true }),
    releasedExistingMinor: assertMinorUnits(data.releasedExistingMinor, { nonNegative: true }),
    unallocatedMinor: assertMinorUnits(data.unallocatedMinor, { nonNegative: true }),
    sourceAccountVersion: Number(data.sourceAccountVersion),
    sourceBucketVersions: stringNumberRecord(data.sourceBucketVersions),
    sourceOccurrenceVersions: stringNumberRecord(data.sourceOccurrenceVersions),
    notes: typeof data.notes === "string" ? data.notes : null,
    version: Number(data.version),
    plannedAt: optionalTimestampIso(data.plannedAt),
    confirmedAt: optionalTimestampIso(data.confirmedAt),
    cancelledAt: optionalTimestampIso(data.cancelledAt),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as PaycheckPlan;
}

function receiptFromData(id: string, data: DocumentData): FinanceIncomeReceipt {
  return {
    id,
    occurrenceId: String(data.occurrenceId),
    scheduleId: String(data.scheduleId),
    sourceName: String(data.sourceName),
    actualAmountMinor: assertMinorUnits(data.actualAmountMinor, { positive: true }),
    actualDate: String(data.actualDate),
    destinationAccountId: String(data.destinationAccountId),
    notes: typeof data.notes === "string" ? data.notes : null,
    status: data.status,
    correctionOfReceiptId: typeof data.correctionOfReceiptId === "string" ? data.correctionOfReceiptId : null,
    correctedByReceiptId: typeof data.correctedByReceiptId === "string" ? data.correctedByReceiptId : null,
    balanceEffect: data.balanceEffect === "deposit" ? "deposit" : "record_only",
    createdAt: timestampIso(data.createdAt),
  };
}

function occurrenceFromData(id: string, data: DocumentData): FinanceIncomeOccurrence {
  return {
    id,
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
    receiptId: typeof data.receiptId === "string" ? data.receiptId : null,
    adjustmentNote: typeof data.adjustmentNote === "string" ? data.adjustmentNote : null,
    templateVersion: Number(data.templateVersion),
    version: Number(data.version),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  } as FinanceIncomeOccurrence;
}

async function loadPlanSource(
  transaction: Transaction,
  database: Firestore,
  userId: string,
  input: SavePaycheckPlanInput,
) {
  const occurrenceSnapshot = await transaction.get(
    collection(database, userId, "financeIncomeOccurrences").doc(input.incomeOccurrenceId),
  );
  const occurrence = occurrenceFromData(occurrenceSnapshot.id, requireDocument(occurrenceSnapshot, "Income occurrence"));
  if (input.sourceType === "expected_income") {
    if (occurrence.status !== "expected" || input.incomeReceiptId !== null) {
      throw new FinanceError("An expected-income plan requires an expected occurrence.", 409, "invalid_plan_income");
    }
    return {
      occurrence,
      receipt: null,
      sourceName: occurrence.sourceName,
      incomeDate: occurrence.expectedDate,
      depositAccountId: occurrence.destinationAccountId,
      amountMinor: occurrence.expectedAmountMinor,
    };
  }
  if (occurrence.status !== "received" || !input.incomeReceiptId || occurrence.receiptId !== input.incomeReceiptId) {
    throw new FinanceError("A received-income plan requires the active receipt.", 409, "invalid_plan_income");
  }
  const receiptSnapshot = await transaction.get(collection(database, userId, "financeIncomeReceipts").doc(input.incomeReceiptId));
  const receipt = receiptFromData(receiptSnapshot.id, requireDocument(receiptSnapshot, "Income receipt"));
  if (receipt.status !== "active" || receipt.occurrenceId !== occurrence.id) {
    throw new FinanceError("The selected income receipt is no longer active.", 409, "stale_income_receipt");
  }
  return {
    occurrence,
    receipt,
    sourceName: receipt.sourceName,
    incomeDate: receipt.actualDate,
    depositAccountId: receipt.destinationAccountId,
    amountMinor: receipt.actualAmountMinor,
  };
}

function validatePlanLines(
  lines: readonly PaycheckPlanLine[],
  buckets: readonly QueryDocumentSnapshot[],
  accounts: readonly QueryDocumentSnapshot[],
  depositAccountId: string,
) {
  const bucketById = new Map(buckets.map((item) => [item.id, item.data()]));
  const accountById = new Map(accounts.map((item) => [item.id, item.data()]));
  const releasedByBucket = new Map<string, number>();
  for (const line of lines) {
    if (line.type === "bucket_allocation" || line.type === "bucket_release") {
      if (!line.bucketId) throw new FinanceError("Bucket plan lines require a bucket.", 400, "invalid_plan_line");
      const bucket = bucketById.get(line.bucketId);
      if (!bucket || bucket.isArchived === true || bucket.accountId !== depositAccountId) {
        throw new FinanceError("Plan buckets must be active and belong to the deposit account.", 409, "invalid_plan_bucket");
      }
      if (line.type === "bucket_release") {
        const total = (releasedByBucket.get(line.bucketId) ?? 0) + line.amountMinor;
        if (total > Number(bucket.currentAllocatedMinor)) {
          throw new FinanceError("A plan cannot release more than a bucket currently contains.", 409, "insufficient_bucket_allocation");
        }
        releasedByBucket.set(line.bucketId, total);
      }
    } else if (line.bucketId) {
      throw new FinanceError("Only virtual allocation lines may reference a bucket.", 400, "invalid_plan_line");
    }
    if (line.type === "account_transfer") {
      if (!line.destinationAccountId || line.destinationAccountId === depositAccountId) {
        throw new FinanceError("A transfer line requires another destination account.", 400, "invalid_plan_line");
      }
      const destination = accountById.get(line.destinationAccountId);
      if (!destination || destination.isArchived === true || !isAssetAccount({ type: destination.type })) {
        throw new FinanceError("A transfer destination must be an active cash asset account.", 409, "invalid_transfer_account");
      }
    } else if (line.destinationAccountId) {
      throw new FinanceError("Only transfer lines may reference another account.", 400, "invalid_plan_line");
    }
  }
}

export async function savePaycheckPlan(
  database: Firestore,
  userId: string,
  planId: string | null,
  input: SavePaycheckPlanInput,
) {
  const reference = collection(database, userId, "financePaycheckPlans").doc(planId ?? input.operationId);
  const eventRef = collection(database, userId, "financePaycheckPlanEvents").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [existing, event, state, accounts, buckets, obligationOccurrences] = await Promise.all([
      transaction.get(reference),
      transaction.get(eventRef),
      transaction.get(stateRef),
      transaction.get(collection(database, userId, "financeAccounts")),
      transaction.get(collection(database, userId, "financeBuckets")),
      transaction.get(collection(database, userId, "financeObligationOccurrences")),
    ]);
    if (event.exists) return { planId: reference.id, alreadyApplied: true };
    if (planId && !existing.exists) throw new FinanceError("Paycheck plan could not be found.", 404, "not_found");
    if (!planId && existing.exists) return { planId: reference.id, alreadyApplied: true };
    if (planId) {
      const current = requireDocument(existing, "Paycheck plan");
      if (current.version !== input.expectedVersion) throw new FinanceError("This plan changed. Refresh and try again.", 409, "stale_version");
      if (current.status === "confirmed" || current.status === "cancelled") {
        throw new FinanceError("Confirmed or cancelled plans cannot be edited.", 409, "invalid_status");
      }
      if (current.status === "planned" && input.status === "draft") {
        throw new FinanceError("A planned plan cannot return to draft. Save edits as planned or cancel it.", 409, "invalid_status");
      }
    } else if (input.expectedVersion !== null) {
      throw new FinanceError("A new plan cannot include an expected version.", 400, "invalid_request");
    }
    const source = await loadPlanSource(transaction, database, userId, input);
    const account = accounts.docs.find((item) => item.id === source.depositAccountId);
    if (!account || account.data().isArchived === true || !isAssetAccount({ type: account.data().type })) {
      throw new FinanceError("The plan deposit account is unavailable.", 409, "invalid_plan_account");
    }
    validatePlanLines(input.lines, buckets.docs, accounts.docs, source.depositAccountId);
    const totals = calculatePaycheckPlanTotals(source.amountMinor, input.lines);
    if (totals.resourcesRemainingMinor < 0 || totals.unallocatedMinor < 0) {
      throw new FinanceError("Proposed allocations exceed the paycheck plus released existing funds.", 409, "plan_overallocated");
    }
    const accountBuckets = buckets.docs.filter((item) => item.data().accountId === source.depositAccountId);
    const relevantOccurrences = obligationOccurrences.docs.filter((item) => {
      const data = item.data();
      return data.status === "expected"
        && data.dueDate >= addCalendarDays(source.incomeDate, -366)
        && data.dueDate <= addCalendarDays(source.incomeDate, 366);
    });
    const nextVersion = existing.exists ? Number(existing.data()?.version) + 1 : 1;
    const now = FieldValue.serverTimestamp();
    const write = {
      sourceType: input.sourceType,
      incomeOccurrenceId: source.occurrence.id,
      incomeReceiptId: source.receipt?.id ?? null,
      sourceName: source.sourceName,
      incomeDate: source.incomeDate,
      depositAccountId: source.depositAccountId,
      amountMinor: source.amountMinor,
      currency,
      status: input.status,
      lines: input.lines,
      paycheckAllocatedMinor: totals.paycheckAllocatedMinor,
      releasedExistingMinor: totals.releasedExistingMinor,
      unallocatedMinor: totals.unallocatedMinor,
      sourceAccountVersion: Number(account.data().version),
      sourceBucketVersions: Object.fromEntries(accountBuckets.map((item) => [item.id, Number(item.data().version)])),
      sourceOccurrenceVersions: Object.fromEntries(relevantOccurrences.map((item) => [item.id, Number(item.data().version)])),
      notes: input.notes,
      version: nextVersion,
      plannedAt: input.status === "planned" ? now : existing.data()?.plannedAt ?? null,
      confirmedAt: null,
      cancelledAt: null,
      updatedAt: now,
    };
    if (existing.exists) transaction.update(reference, write);
    else transaction.create(reference, { ...write, createdAt: now });
    transaction.create(eventRef, {
      planId: reference.id,
      action: existing.exists ? "updated" : "created",
      nextStatus: input.status,
      createdAt: now,
    });
    nextState(transaction, state);
    return { planId: reference.id, version: nextVersion, alreadyApplied: false };
  });
}

export async function transitionPaycheckPlan(
  database: Firestore,
  userId: string,
  planId: string,
  input: TransitionPaycheckPlanInput,
) {
  const reference = collection(database, userId, "financePaycheckPlans").doc(planId);
  const eventRef = collection(database, userId, "financePaycheckPlanEvents").doc(input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [planSnapshot, event, state] = await Promise.all([
      transaction.get(reference), transaction.get(eventRef), transaction.get(stateRef),
    ]);
    if (event.exists) return { planId, alreadyApplied: true };
    const plan = planFromDocument(planSnapshot);
    if (plan.version !== input.expectedVersion) throw new FinanceError("This plan changed. Refresh and try again.", 409, "stale_version");
    if (input.action === "mark_planned") {
      if (plan.status !== "draft") throw new FinanceError("Only a draft can be marked planned.", 409, "invalid_status");
      const now = FieldValue.serverTimestamp();
      transaction.update(reference, { status: "planned", plannedAt: now, version: plan.version + 1, updatedAt: now });
      transaction.create(eventRef, { planId, action: input.action, previousStatus: plan.status, nextStatus: "planned", createdAt: now });
      nextState(transaction, state);
      return { planId, version: plan.version + 1, alreadyApplied: false };
    }
    if (input.action === "cancel") {
      if (plan.status !== "draft" && plan.status !== "planned") throw new FinanceError("This plan cannot be cancelled.", 409, "invalid_status");
      const now = FieldValue.serverTimestamp();
      transaction.update(reference, { status: "cancelled", cancelledAt: now, version: plan.version + 1, updatedAt: now });
      transaction.create(eventRef, { planId, action: input.action, previousStatus: plan.status, nextStatus: "cancelled", createdAt: now });
      nextState(transaction, state);
      return { planId, version: plan.version + 1, alreadyApplied: false };
    }
    if (plan.status !== "planned" || plan.sourceType !== "received_income" || !plan.incomeReceiptId) {
      throw new FinanceError("Only a planned, received-income plan can be confirmed.", 409, "invalid_status");
    }
    const accountRef = collection(database, userId, "financeAccounts").doc(plan.depositAccountId);
    const receiptRef = collection(database, userId, "financeIncomeReceipts").doc(plan.incomeReceiptId);
    const bucketQuery = collection(database, userId, "financeBuckets").where("accountId", "==", plan.depositAccountId);
    const occurrenceRefs = Object.keys(plan.sourceOccurrenceVersions)
      .map((id) => collection(database, userId, "financeObligationOccurrences").doc(id));
    const [accountSnapshot, receiptSnapshot, bucketSnapshot, ...occurrenceSnapshots] = await Promise.all([
      transaction.get(accountRef), transaction.get(receiptRef), transaction.get(bucketQuery),
      ...occurrenceRefs.map((item) => transaction.get(item)),
    ]);
    const account = requireDocument(accountSnapshot, "Deposit account");
    const receipt = requireDocument(receiptSnapshot, "Income receipt");
    if (account.version !== plan.sourceAccountVersion || receipt.status !== "active") {
      throw new FinanceError("Financial state changed after this plan was prepared. Refresh the plan.", 409, "stale_plan");
    }
    const bucketById = new Map(bucketSnapshot.docs.map((item) => [item.id, item]));
    for (const [bucketId, expectedVersion] of Object.entries(plan.sourceBucketVersions)) {
      if (bucketById.get(bucketId)?.data().version !== expectedVersion) {
        throw new FinanceError("Bucket state changed after this plan was prepared. Refresh the plan.", 409, "stale_plan");
      }
    }
    occurrenceSnapshots.forEach((snapshot, index) => {
      if (!snapshot.exists || snapshot.data()?.version !== plan.sourceOccurrenceVersions[occurrenceRefs[index].id]) {
        throw new FinanceError("Obligation state changed after this plan was prepared. Refresh the plan.", 409, "stale_plan");
      }
    });
    const deltaByBucket = new Map<string, number>();
    for (const line of plan.lines) {
      if (!line.bucketId || (line.type !== "bucket_allocation" && line.type !== "bucket_release")) continue;
      const delta = line.type === "bucket_allocation" ? line.amountMinor : -line.amountMinor;
      deltaByBucket.set(line.bucketId, (deltaByBucket.get(line.bucketId) ?? 0) + delta);
    }
    let projectedTotal = 0;
    const nextAmounts = new Map<string, number>();
    for (const bucket of bucketSnapshot.docs) {
      const next = assertMinorUnits(Number(bucket.data().currentAllocatedMinor) + (deltaByBucket.get(bucket.id) ?? 0), { nonNegative: true });
      nextAmounts.set(bucket.id, next);
      if (bucket.data().isArchived !== true) projectedTotal += next;
    }
    if (projectedTotal > Number(account.currentBalanceMinor)) {
      throw new FinanceError(
        "The reconciled account does not contain enough unallocated money. Reconcile it before confirming.",
        409,
        "insufficient_unallocated_funds",
      );
    }
    const now = FieldValue.serverTimestamp();
    for (const [bucketId, delta] of deltaByBucket) {
      if (delta === 0) continue;
      const bucket = bucketById.get(bucketId);
      if (!bucket || bucket.data().isArchived === true) throw new FinanceError("A plan bucket is unavailable.", 409, "stale_plan");
      transaction.update(bucket.ref, {
        currentAllocatedMinor: nextAmounts.get(bucketId),
        version: Number(bucket.data().version) + 1,
        updatedAt: now,
      });
    }
    for (const line of plan.lines) {
      if (!line.bucketId || (line.type !== "bucket_allocation" && line.type !== "bucket_release")) continue;
      transaction.create(collection(database, userId, "financeAllocationEvents").doc(`${input.operationId}_${line.id}`), {
        operationId: input.operationId,
        bucketId: line.bucketId,
        accountId: plan.depositAccountId,
        deltaMinor: line.type === "bucket_allocation" ? line.amountMinor : -line.amountMinor,
        reason: "paycheck_plan",
        relatedBucketId: null,
        sourcePlanId: planId,
        note: line.label,
        effectiveAt: now,
        createdAt: now,
      });
    }
    transaction.update(reference, { status: "confirmed", confirmedAt: now, version: plan.version + 1, updatedAt: now });
    transaction.create(eventRef, { planId, action: input.action, previousStatus: plan.status, nextStatus: "confirmed", createdAt: now });
    nextState(transaction, state);
    return { planId, version: plan.version + 1, alreadyApplied: false };
  });
}

export async function getPaycheckPlans(database: Firestore, userId: string) {
  const snapshot = await collection(database, userId, "financePaycheckPlans").get();
  return snapshot.docs.map(planFromDocument)
    .sort((a, b) => b.incomeDate.localeCompare(a.incomeDate) || b.createdAt.localeCompare(a.createdAt));
}

export async function getStoredPaycheckPlansForSnapshot(database: Firestore, userId: string, limit: number) {
  const snapshot = await collection(database, userId, "financePaycheckPlans")
    .orderBy("updatedAt", "desc")
    .limit(limit + 1)
    .get();
  return {
    plans: snapshot.docs.slice(0, limit).map(planFromDocument),
    truncated: snapshot.size > limit,
  };
}

export async function getPaycheckPlanningContext(
  database: Firestore,
  userId: string,
  options: { asOfDate: string; dateFrom: string; dateTo: string; timeZone: string },
): Promise<PaycheckPlanningContext> {
  const [overview, income, obligationModel, plans] = await Promise.all([
    getFinanceOverview(database, userId),
    getIncomeReadModel(database, userId, options),
    getObligationReadModel(database, userId, {
      ...options,
      // Keep recent receipts selectable while including a full year of upcoming bills and overdue items.
      dateFrom: options.asOfDate,
      category: null,
      includeCompleted: true,
    }),
    getPaycheckPlans(database, userId),
  ]);
  const selectedIncomeDate = income.occurrences.find((item) => item.status === "expected" && item.expectedDate >= options.asOfDate)?.expectedDate
    ?? options.asOfDate;
  return {
    schemaVersion: 1,
    currency,
    asOfDate: options.asOfDate,
    timeZone: income.timeZone,
    overview,
    income,
    obligations: buildPaycheckFundingPreview({
      obligations: obligationModel.items,
      buckets: overview.accounts.flatMap((account) => account.buckets),
      accounts: [...overview.accounts, ...overview.archivedAccounts],
      lines: [],
      futureIncome: income.occurrences,
      selectedIncomeDate,
      asOfDate: options.asOfDate,
    }),
    plans,
  };
}
