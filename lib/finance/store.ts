import {
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Transaction,
} from "@google-cloud/firestore";

import { calculateFinanceOverview, isAssetAccount } from "./calculations.ts";
import { FinanceError } from "./errors.ts";
import { assertMinorUnits } from "./money.ts";
import type {
  AccountReconciliation,
  AdjustBucketInput,
  BucketAllocationEvent,
  CreateAccountInput,
  CreateBucketInput,
  FinanceAccount,
  FinanceBucket,
  MoveBucketAllocationInput,
  ReconcileAccountInput,
  UpdateAccountInput,
  UpdateBucketInput,
} from "./types.ts";

const schemaVersion = 1;
const currency = "USD" as const;

export function nowTimestamp() {
  return new Date();
}

function userCollection(database: Firestore, userId: string, name: string) {
  return database.collection("users").doc(userId).collection(name);
}

function stateReference(database: Firestore, userId: string) {
  return userCollection(database, userId, "financeState").doc("current");
}

function accountReference(database: Firestore, userId: string, accountId: string) {
  return userCollection(database, userId, "financeAccounts").doc(accountId);
}

function bucketReference(database: Firestore, userId: string, bucketId: string) {
  return userCollection(database, userId, "financeBuckets").doc(bucketId);
}

function reconciliationReference(database: Firestore, userId: string, operationId: string) {
  return userCollection(database, userId, "financeAccountReconciliations").doc(operationId);
}

function allocationReference(database: Firestore, userId: string, eventId: string) {
  return userCollection(database, userId, "financeAllocationEvents").doc(eventId);
}

function storedVersion(snapshot: DocumentSnapshot) {
  const value = snapshot.data()?.version;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : 0;
}

function requireDocument(snapshot: DocumentSnapshot, entity: string) {
  if (!snapshot.exists) throw new FinanceError(`${entity} could not be found.`, 404, "not_found");
  return snapshot.data() as DocumentData;
}

function requireVersion(snapshot: DocumentSnapshot, expectedVersion: number) {
  if (storedVersion(snapshot) !== expectedVersion) {
    throw new FinanceError("This financial record changed. Refresh and try again.", 409, "stale_version");
  }
}

function persistedTimeZone(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

// Called only after the transaction reads all affected accounts. A posting is not a reconciliation.
export function writeBalanceChanges(transaction: Transaction, database: Firestore, userId: string, now: Date,
  changes: readonly { account: FinanceAccount; delta: number; balance: number }[]) {
  for (const { account, delta, balance } of changes) {
    if (!delta) continue;
    transaction.update(accountReference(database, userId, account.id), {
      currentBalanceMinor: assertMinorUnits(balance),
      balanceAsOf: now,
      updatedAt: now,
      version: assertMinorUnits(account.version + 1),
    });
  }
}

export function nextState(transaction: Transaction, snapshot: DocumentSnapshot) {
  const revision = snapshot.exists && Number.isSafeInteger(snapshot.data()?.revision)
    ? snapshot.data()?.revision as number
    : 0;
  transaction.set(snapshot.ref, {
    schemaVersion,
    currency,
    timeZone: persistedTimeZone(snapshot.data()?.timeZone),
    revision: revision + 1,
    updatedAt: nowTimestamp(),
  }, { merge: true });
}

function timestampIso(value: unknown, field: string) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return (value.toDate as () => Date)().toISOString();
  }
  throw new FinanceError(`Stored finance ${field} is invalid.`, 500, "invalid_stored_data");
}

function optionalTimestampIso(value: unknown) {
  if (value === null || value === undefined) return null;
  return timestampIso(value, "timestamp");
}

export function accountFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceAccount {
  const data = requireDocument(snapshot, "Account");
  const currentBalanceMinor = assertMinorUnits(data.currentBalanceMinor as number);
  return {
    id: snapshot.id,
    name: String(data.name),
    type: data.type,
    currency: data.currency,
    currentBalanceMinor,
    balanceAsOf: timestampIso(data.balanceAsOf, "balance timestamp"),
    lastReconciledAt: timestampIso(data.lastReconciledAt, "reconciliation timestamp"),
    isArchived: data.isArchived === true,
    version: storedVersion(snapshot),
    createdAt: timestampIso(data.createdAt, "creation timestamp"),
    updatedAt: timestampIso(data.updatedAt, "update timestamp"),
  } as FinanceAccount;
}

function bucketFromDocument(snapshot: QueryDocumentSnapshot | DocumentSnapshot): FinanceBucket {
  const data = requireDocument(snapshot, "Bucket");
  const currentAllocatedMinor = assertMinorUnits(data.currentAllocatedMinor as number, { nonNegative: true });
  const targetAmountMinor = data.targetAmountMinor === null
    ? null
    : assertMinorUnits(data.targetAmountMinor as number, { nonNegative: true });
  return {
    id: snapshot.id,
    accountId: String(data.accountId),
    name: String(data.name),
    purpose: data.purpose,
    availabilityClass: data.availabilityClass,
    currentAllocatedMinor,
    targetAmountMinor,
    targetDate: typeof data.targetDate === "string" ? data.targetDate : null,
    isArchived: data.isArchived === true,
    version: storedVersion(snapshot),
    createdAt: timestampIso(data.createdAt, "creation timestamp"),
    updatedAt: timestampIso(data.updatedAt, "update timestamp"),
  } as FinanceBucket;
}

function reconciliationFromDocument(snapshot: QueryDocumentSnapshot): AccountReconciliation {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    accountId: String(data.accountId),
    previousBalanceMinor: assertMinorUnits(data.previousBalanceMinor),
    reconciledBalanceMinor: assertMinorUnits(data.reconciledBalanceMinor),
    differenceMinor: assertMinorUnits(data.differenceMinor),
    note: typeof data.note === "string" ? data.note : null,
    reconciledAt: timestampIso(data.reconciledAt, "reconciliation timestamp"),
    createdAt: timestampIso(data.createdAt, "creation timestamp"),
  };
}

function allocationFromDocument(snapshot: QueryDocumentSnapshot): BucketAllocationEvent {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    operationId: String(data.operationId),
    bucketId: String(data.bucketId),
    accountId: String(data.accountId),
    deltaMinor: assertMinorUnits(data.deltaMinor),
    reason: data.reason,
    relatedBucketId: typeof data.relatedBucketId === "string" ? data.relatedBucketId : null,
    note: typeof data.note === "string" ? data.note : null,
    effectiveAt: timestampIso(data.effectiveAt, "effective timestamp"),
    createdAt: timestampIso(data.createdAt, "creation timestamp"),
  } as BucketAllocationEvent;
}

function sumAllocated(snapshot: QuerySnapshot) {
  const total = snapshot.docs.reduce((sum, item) => {
    return sum + assertMinorUnits(item.data().currentAllocatedMinor, { nonNegative: true });
  }, 0);
  return assertMinorUnits(total, { nonNegative: true });
}

export async function getFinanceOverview(database: Firestore, userId: string) {
  const [state, accountSnapshot, bucketSnapshot] = await Promise.all([
    stateReference(database, userId).get(),
    userCollection(database, userId, "financeAccounts").get(),
    userCollection(database, userId, "financeBuckets").get(),
  ]);
  const accounts = accountSnapshot.docs.map(accountFromDocument);
  const buckets = bucketSnapshot.docs.map(bucketFromDocument);
  return calculateFinanceOverview(accounts, buckets, {
    revision: state.exists && Number.isSafeInteger(state.data()?.revision) ? state.data()?.revision as number : 0,
    updatedAt: optionalTimestampIso(state.data()?.updatedAt),
    currency,
  });
}

export async function getFinanceRevision(database: Firestore, userId: string) {
  const state = await stateReference(database, userId).get();
  return {
    revision: state.exists && Number.isSafeInteger(state.data()?.revision) ? Number(state.data()?.revision) : 0,
    timeZone: typeof state.data()?.timeZone === "string" ? String(state.data()?.timeZone) : null,
    updatedAt: optionalTimestampIso(state.data()?.updatedAt),
  };
}

export async function createFinanceAccount(database: Firestore, userId: string, input: CreateAccountInput) {
  assertMinorUnits(input.openingBalanceMinor);
  const accountRef = accountReference(database, userId, input.operationId);
  const reconciliationRef = reconciliationReference(database, userId, input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [account, reconciliation, state] = await Promise.all([
      transaction.get(accountRef),
      transaction.get(reconciliationRef),
      transaction.get(stateRef),
    ]);
    if (account.exists) return { accountId: account.id, alreadyApplied: true };
    if (reconciliation.exists) throw new FinanceError("Account operation is inconsistent.", 409, "operation_conflict");
    const now = nowTimestamp();
    transaction.create(accountRef, {
      name: input.name,
      type: input.type,
      currency,
      currentBalanceMinor: input.openingBalanceMinor,
      balanceAsOf: now,
      lastReconciledAt: now,
      isArchived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    transaction.create(reconciliationRef, {
      accountId: accountRef.id,
      previousBalanceMinor: 0,
      reconciledBalanceMinor: input.openingBalanceMinor,
      differenceMinor: input.openingBalanceMinor,
      note: "Opening balance",
      reconciledAt: now,
      createdAt: now,
    });
    nextState(transaction, state);
    return { accountId: accountRef.id, alreadyApplied: false };
  });
}

export async function updateFinanceAccount(
  database: Firestore,
  userId: string,
  accountId: string,
  input: UpdateAccountInput,
) {
  const accountRef = accountReference(database, userId, accountId);
  const stateRef = stateReference(database, userId);
  const bucketsQuery = userCollection(database, userId, "financeBuckets").where("accountId", "==", accountId);
  return database.runTransaction(async (transaction) => {
    const [account, state, buckets] = await Promise.all([
      transaction.get(accountRef),
      transaction.get(stateRef),
      transaction.get(bucketsQuery),
    ]);
    const current = requireDocument(account, "Account");
    requireVersion(account, input.expectedVersion);
    if ((current.type === "credit_card") !== (input.type === "credit_card")) {
      const posted = await transaction.get(userCollection(database, userId, "financeSpending")
        .where("postedAccountId", "==", accountId).limit(1));
      const deposits = await transaction.get(userCollection(database, userId, "financeIncomeReceipts")
        .where("destinationAccountId", "==", accountId).where("balanceEffect", "==", "deposit")
        .where("status", "==", "active").limit(1));
      if (!deposits.empty) throw new FinanceError("Move or reverse posted income before changing the account type.", 409, "posted_income");
      if (!posted.empty) throw new FinanceError("Move or unlink posted spending before switching between asset and credit accounts.", 409, "posted_spending");
    }
    const hasBlockingBuckets = buckets.docs.some((item) => {
      const data = item.data();
      return data.isArchived !== true || data.currentAllocatedMinor !== 0;
    });
    if ((input.isArchived || input.type === "credit_card") && hasBlockingBuckets) {
      throw new FinanceError(
        input.isArchived
          ? "Archive or empty this account's buckets first."
          : "An account with buckets cannot be changed to a credit card.",
        409,
        "account_has_buckets",
      );
    }
    if (current.isArchived === true && !input.isArchived && input.type !== "credit_card" && buckets.docs.some((item) => item.data().isArchived !== true)) {
      throw new FinanceError("Restore bucket state before restoring this account.", 409, "account_has_buckets");
    }
    transaction.update(accountRef, {
      name: input.name,
      type: input.type,
      isArchived: input.isArchived,
      version: input.expectedVersion + 1,
      updatedAt: nowTimestamp(),
    });
    nextState(transaction, state);
    return { accountId, version: input.expectedVersion + 1 };
  });
}

export async function reconcileFinanceAccount(
  database: Firestore,
  userId: string,
  accountId: string,
  input: ReconcileAccountInput,
) {
  assertMinorUnits(input.reconciledBalanceMinor);
  const accountRef = accountReference(database, userId, accountId);
  const reconciliationRef = reconciliationReference(database, userId, input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [account, reconciliation, state] = await Promise.all([
      transaction.get(accountRef),
      transaction.get(reconciliationRef),
      transaction.get(stateRef),
    ]);
    if (reconciliation.exists) return { reconciliationId: reconciliation.id, alreadyApplied: true };
    const current = requireDocument(account, "Account");
    requireVersion(account, input.expectedVersion);
    if (current.isArchived === true) throw new FinanceError("Archived accounts cannot be reconciled.", 409, "account_archived");
    const previousBalanceMinor = assertMinorUnits(current.currentBalanceMinor);
    const differenceMinor = assertMinorUnits(input.reconciledBalanceMinor - previousBalanceMinor);
    const now = nowTimestamp();
    transaction.create(reconciliationRef, {
      accountId,
      previousBalanceMinor,
      reconciledBalanceMinor: input.reconciledBalanceMinor,
      differenceMinor,
      note: input.note,
      reconciledAt: now,
      createdAt: now,
    });
    transaction.update(accountRef, {
      currentBalanceMinor: input.reconciledBalanceMinor,
      balanceAsOf: now,
      lastReconciledAt: now,
      version: input.expectedVersion + 1,
      updatedAt: now,
    });
    nextState(transaction, state);
    return { reconciliationId: reconciliationRef.id, alreadyApplied: false };
  });
}

export async function createFinanceBucket(database: Firestore, userId: string, input: CreateBucketInput) {
  if (input.targetAmountMinor !== null) assertMinorUnits(input.targetAmountMinor, { nonNegative: true });
  const bucketRef = bucketReference(database, userId, input.operationId);
  const accountRef = accountReference(database, userId, input.accountId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [bucket, account, state] = await Promise.all([
      transaction.get(bucketRef),
      transaction.get(accountRef),
      transaction.get(stateRef),
    ]);
    if (bucket.exists) return { bucketId: bucket.id, alreadyApplied: true };
    const accountData = requireDocument(account, "Account");
    if (accountData.isArchived === true) throw new FinanceError("Buckets cannot be added to an archived account.", 409, "account_archived");
    if (!isAssetAccount({ type: accountData.type })) throw new FinanceError("Buckets require a cash asset account.", 409, "invalid_bucket_account");
    const now = nowTimestamp();
    transaction.create(bucketRef, {
      accountId: input.accountId,
      name: input.name,
      purpose: input.purpose,
      availabilityClass: input.availabilityClass,
      currentAllocatedMinor: 0,
      targetAmountMinor: input.targetAmountMinor,
      targetDate: input.targetDate,
      isArchived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    nextState(transaction, state);
    return { bucketId: bucketRef.id, alreadyApplied: false };
  });
}

export async function updateFinanceBucket(
  database: Firestore,
  userId: string,
  bucketId: string,
  input: UpdateBucketInput,
) {
  if (input.targetAmountMinor !== null) assertMinorUnits(input.targetAmountMinor, { nonNegative: true });
  const bucketRef = bucketReference(database, userId, bucketId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [bucket, state] = await Promise.all([transaction.get(bucketRef), transaction.get(stateRef)]);
    const current = requireDocument(bucket, "Bucket");
    requireVersion(bucket, input.expectedVersion);
    const account = requireDocument(
      await transaction.get(accountReference(database, userId, current.accountId)),
      "Account",
    );
    if (!input.isArchived && account.isArchived) {
      throw new FinanceError("Restore the account before restoring this bucket.", 409, "account_archived");
    }
    if (input.isArchived && current.currentAllocatedMinor !== 0) {
      throw new FinanceError("Release this bucket's allocation before archiving it.", 409, "bucket_has_allocation");
    }
    transaction.update(bucketRef, {
      name: input.name,
      purpose: input.purpose,
      availabilityClass: input.availabilityClass,
      targetAmountMinor: input.targetAmountMinor,
      targetDate: input.targetDate,
      isArchived: input.isArchived,
      version: input.expectedVersion + 1,
      updatedAt: nowTimestamp(),
    });
    nextState(transaction, state);
    return { bucketId, version: input.expectedVersion + 1 };
  });
}

export async function adjustFinanceBucket(database: Firestore, userId: string, input: AdjustBucketInput) {
  assertMinorUnits(input.amountMinor, { positive: true });
  const bucketRef = bucketReference(database, userId, input.bucketId);
  const eventRef = allocationReference(database, userId, input.operationId);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [event, bucket, state] = await Promise.all([
      transaction.get(eventRef),
      transaction.get(bucketRef),
      transaction.get(stateRef),
    ]);
    if (event.exists) return { eventId: event.id, alreadyApplied: true };
    const bucketData = requireDocument(bucket, "Bucket");
    requireVersion(bucket, input.expectedBucketVersion);
    if (bucketData.isArchived === true) throw new FinanceError("Archived buckets cannot be changed.", 409, "bucket_archived");
    const accountRef = accountReference(database, userId, bucketData.accountId);
    const account = await transaction.get(accountRef);
    const accountData = requireDocument(account, "Account");
    requireVersion(account, input.expectedAccountVersion);
    if (accountData.isArchived === true) throw new FinanceError("Archived accounts cannot be allocated.", 409, "account_archived");
    const current = assertMinorUnits(bucketData.currentAllocatedMinor, { nonNegative: true });
    const delta = input.direction === "allocate" ? input.amountMinor : -input.amountMinor;
    const next = assertMinorUnits(current + delta, { nonNegative: true });
    if (input.direction === "release" && input.amountMinor > current) {
      throw new FinanceError("A bucket cannot release more than its current allocation.", 409, "insufficient_bucket_allocation");
    }
    if (input.direction === "allocate") {
      const buckets = await transaction.get(
        userCollection(database, userId, "financeBuckets").where("accountId", "==", bucketData.accountId),
      );
      const allocated = sumAllocated(buckets);
      const accountBalance = assertMinorUnits(accountData.currentBalanceMinor);
      if (allocated + input.amountMinor > accountBalance) {
        throw new FinanceError("This account does not have enough unallocated money.", 409, "insufficient_unallocated_funds");
      }
    }
    const now = nowTimestamp();
    transaction.update(bucketRef, {
      currentAllocatedMinor: next,
      version: input.expectedBucketVersion + 1,
      updatedAt: now,
    });
    transaction.create(eventRef, {
      operationId: input.operationId,
      bucketId: input.bucketId,
      accountId: bucketData.accountId,
      deltaMinor: delta,
      reason: input.direction === "allocate" ? "manual_allocation" : "manual_release",
      relatedBucketId: null,
      note: input.note,
      effectiveAt: now,
      createdAt: now,
    });
    nextState(transaction, state);
    return { eventId: eventRef.id, alreadyApplied: false };
  });
}

export async function moveFinanceBucketAllocation(
  database: Firestore,
  userId: string,
  input: MoveBucketAllocationInput,
) {
  assertMinorUnits(input.amountMinor, { positive: true });
  if (input.sourceBucketId === input.destinationBucketId) {
    throw new FinanceError("Choose two different buckets.", 400, "same_bucket");
  }
  const sourceRef = bucketReference(database, userId, input.sourceBucketId);
  const destinationRef = bucketReference(database, userId, input.destinationBucketId);
  const sourceEventRef = allocationReference(database, userId, `${input.operationId}_source`);
  const destinationEventRef = allocationReference(database, userId, `${input.operationId}_destination`);
  const stateRef = stateReference(database, userId);
  return database.runTransaction(async (transaction) => {
    const [existingSourceEvent, existingDestinationEvent, source, destination, state] = await Promise.all([
      transaction.get(sourceEventRef),
      transaction.get(destinationEventRef),
      transaction.get(sourceRef),
      transaction.get(destinationRef),
      transaction.get(stateRef),
    ]);
    if (existingSourceEvent.exists && existingDestinationEvent.exists) {
      return { operationId: input.operationId, alreadyApplied: true };
    }
    if (existingSourceEvent.exists || existingDestinationEvent.exists) {
      throw new FinanceError("Allocation move is inconsistent.", 409, "operation_conflict");
    }
    const sourceData = requireDocument(source, "Source bucket");
    const destinationData = requireDocument(destination, "Destination bucket");
    requireVersion(source, input.expectedSourceVersion);
    requireVersion(destination, input.expectedDestinationVersion);
    if (sourceData.isArchived === true || destinationData.isArchived === true) {
      throw new FinanceError("Archived buckets cannot be changed.", 409, "bucket_archived");
    }
    if (sourceData.accountId !== destinationData.accountId) {
      throw new FinanceError("Moving money between physical accounts requires a real transfer.", 409, "cross_account_move");
    }
    const accountRef = accountReference(database, userId, sourceData.accountId);
    const account = await transaction.get(accountRef);
    requireDocument(account, "Account");
    requireVersion(account, input.expectedAccountVersion);
    const sourceAmount = assertMinorUnits(sourceData.currentAllocatedMinor, { nonNegative: true });
    const destinationAmount = assertMinorUnits(destinationData.currentAllocatedMinor, { nonNegative: true });
    if (input.amountMinor > sourceAmount) {
      throw new FinanceError("The source bucket does not have enough allocated money.", 409, "insufficient_bucket_allocation");
    }
    const now = nowTimestamp();
    transaction.update(sourceRef, {
      currentAllocatedMinor: sourceAmount - input.amountMinor,
      version: input.expectedSourceVersion + 1,
      updatedAt: now,
    });
    transaction.update(destinationRef, {
      currentAllocatedMinor: assertMinorUnits(destinationAmount + input.amountMinor, { nonNegative: true }),
      version: input.expectedDestinationVersion + 1,
      updatedAt: now,
    });
    const common = {
      operationId: input.operationId,
      accountId: sourceData.accountId,
      reason: "reallocation",
      note: input.note,
      effectiveAt: now,
      createdAt: now,
    };
    transaction.create(sourceEventRef, {
      ...common,
      bucketId: input.sourceBucketId,
      deltaMinor: -input.amountMinor,
      relatedBucketId: input.destinationBucketId,
    });
    transaction.create(destinationEventRef, {
      ...common,
      bucketId: input.destinationBucketId,
      deltaMinor: input.amountMinor,
      relatedBucketId: input.sourceBucketId,
    });
    nextState(transaction, state);
    return { operationId: input.operationId, alreadyApplied: false };
  });
}

export async function getAccountReconciliations(
  database: Firestore,
  userId: string,
  accountId: string,
  limit: number,
) {
  const account = await accountReference(database, userId, accountId).get();
  requireDocument(account, "Account");
  const snapshot = await userCollection(database, userId, "financeAccountReconciliations")
    .where("accountId", "==", accountId)
    .orderBy("reconciledAt", "desc")
    .limit(limit)
    .get();
  return snapshot.docs.map(reconciliationFromDocument);
}

export async function getBucketAllocationEvents(
  database: Firestore,
  userId: string,
  bucketId: string,
  limit: number,
) {
  const bucket = await bucketReference(database, userId, bucketId).get();
  requireDocument(bucket, "Bucket");
  const snapshot = await userCollection(database, userId, "financeAllocationEvents")
    .where("bucketId", "==", bucketId)
    .orderBy("effectiveAt", "desc")
    .limit(limit)
    .get();
  return snapshot.docs.map(allocationFromDocument);
}
