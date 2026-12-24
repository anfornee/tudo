import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Firestore } from "@google-cloud/firestore";

import {
  adjustFinanceBucket,
  createFinanceAccount,
  createFinanceBucket,
  getAccountReconciliations,
  getBucketAllocationEvents,
  getFinanceOverview,
  moveFinanceBucketAllocation,
  reconcileFinanceAccount,
  updateFinanceAccount,
  updateFinanceBucket,
} from "./store.ts";

const projectId = "demo-tudo";
const database = new Firestore({ projectId });
const userIds = [];

after(async () => {
  await Promise.all(userIds.map((userId) => database.recursiveDelete(database.collection("users").doc(userId))));
  await database.terminate();
});
function inputBucket(operationId, accountId, name) {
  return { operationId, accountId, name, purpose: "reserve", availabilityClass: "committed", targetAmountMinor: null, targetDate: null };
}

test("account reconciliation and bucket operations preserve physical and virtual invariants", async () => {
  const userId = `finance-store-${randomUUID()}`;
  userIds.push(userId);
  const accountId = "savings-account";
  await createFinanceAccount(database, userId, { operationId: accountId, name: "Savings", type: "savings", openingBalanceMinor: 100000 });
  for (const [id, name] of [["rent", "Rent"], ["insurance", "Insurance"], ["vacation", "Vacation"], ["maintenance", "Vehicle maintenance"]]) {
    await createFinanceBucket(database, userId, inputBucket(id, accountId, name));
  }
  const allocations = [["rent", 40000], ["insurance", 20000], ["vacation", 15000], ["maintenance", 10000]];
  for (const [bucketId, amountMinor] of allocations) {
    await adjustFinanceBucket(database, userId, {
      operationId: `allocate-${bucketId}`, bucketId, direction: "allocate", amountMinor,
      note: null, expectedBucketVersion: 1, expectedAccountVersion: 1,
    });
  }
  await moveFinanceBucketAllocation(database, userId, {
    operationId: "move-vacation-maintenance", sourceBucketId: "vacation", destinationBucketId: "maintenance",
    amountMinor: 5000, note: null, expectedSourceVersion: 2, expectedDestinationVersion: 2, expectedAccountVersion: 1,
  });
  let overview = await getFinanceOverview(database, userId);
  assert.equal(overview.totals.cashBalanceMinor, 100000);
  assert.equal(overview.totals.allocatedMinor, 85000);
  assert.equal(overview.totals.unallocatedMinor, 15000);
  const savings = overview.accounts.find((account) => account.id === accountId);
  assert.equal(savings.buckets.find((bucket) => bucket.id === "vacation").currentAllocatedMinor, 10000);
  assert.equal(savings.buckets.find((bucket) => bucket.id === "maintenance").currentAllocatedMinor, 15000);

  await reconcileFinanceAccount(database, userId, accountId, {
    operationId: "reconcile-lower", reconciledBalanceMinor: 80000, note: "Observed balance", expectedVersion: 1,
  });
  overview = await getFinanceOverview(database, userId);
  assert.equal(overview.totals.cashBalanceMinor, 80000);
  assert.equal(overview.totals.allocatedMinor, 85000);
  assert.equal(overview.totals.unallocatedMinor, -5000);
  assert.equal(overview.warnings[0].code, "account_overallocated");

  const reconciliations = await getAccountReconciliations(database, userId, accountId, 10);
  assert.equal(reconciliations.length, 2);
  assert.equal(reconciliations[0].previousBalanceMinor, 100000);
  assert.equal(reconciliations[0].differenceMinor, -20000);
  const allocationHistory = await getBucketAllocationEvents(database, userId, "vacation", 10);
  assert.deepEqual(allocationHistory.map((event) => event.deltaMinor).sort((a, b) => a - b), [-5000, 15000]);
});
test("account and bucket metadata, releases, and archives follow lifecycle rules", async () => {
  const userId = `finance-lifecycle-${randomUUID()}`;
  userIds.push(userId);
  await createFinanceAccount(database, userId, {
    operationId: "account", name: "Old name", type: "checking", openingBalanceMinor: 25000,
  });
  await updateFinanceAccount(database, userId, "account", {
    name: "Everyday checking", type: "checking", isArchived: false, expectedVersion: 1,
  });
  await createFinanceBucket(database, userId, inputBucket("reserve", "account", "Reserve"));
  await updateFinanceBucket(database, userId, "reserve", {
    name: "Emergency reserve", purpose: "goal", availabilityClass: "committed",
    targetAmountMinor: 100000, targetDate: "2027-12-31", isArchived: false, expectedVersion: 1,
  });
  await adjustFinanceBucket(database, userId, {
    operationId: "allocate", bucketId: "reserve", direction: "allocate", amountMinor: 5000,
    note: "Initial allocation", expectedBucketVersion: 2, expectedAccountVersion: 2,
  });
  await adjustFinanceBucket(database, userId, {
    operationId: "release-part", bucketId: "reserve", direction: "release", amountMinor: 2000,
    note: "Partial release", expectedBucketVersion: 3, expectedAccountVersion: 2,
  });
  await assert.rejects(
    () => updateFinanceBucket(database, userId, "reserve", {
      name: "Emergency reserve", purpose: "goal", availabilityClass: "committed",
      targetAmountMinor: 100000, targetDate: "2027-12-31", isArchived: true, expectedVersion: 4,
    }),
    /release this bucket/i,
  );
  await adjustFinanceBucket(database, userId, {
    operationId: "release-rest", bucketId: "reserve", direction: "release", amountMinor: 3000,
    note: null, expectedBucketVersion: 4, expectedAccountVersion: 2,
  });
  await updateFinanceBucket(database, userId, "reserve", {
    name: "Emergency reserve", purpose: "goal", availabilityClass: "committed",
    targetAmountMinor: 100000, targetDate: "2027-12-31", isArchived: true, expectedVersion: 5,
  });
  await updateFinanceAccount(database, userId, "account", {
    name: "Everyday checking", type: "checking", isArchived: true, expectedVersion: 2,
  });

  const overview = await getFinanceOverview(database, userId);
  assert.equal(overview.accounts.length, 0);
  assert.equal(overview.archivedAccounts[0].name, "Everyday checking");
  assert.equal(overview.archivedAccounts[0].buckets[0].name, "Emergency reserve");
  assert.equal(overview.archivedAccounts[0].buckets[0].currentAllocatedMinor, 0);
  const events = await getBucketAllocationEvents(database, userId, "reserve", 10);
  assert.deepEqual(events.map((event) => event.deltaMinor).sort((a, b) => a - b), [-3000, -2000, 5000]);
});
test("concurrent allocations cannot overallocate one physical account", async () => {
  const userId = `finance-concurrency-${randomUUID()}`;
  userIds.push(userId);
  await createFinanceAccount(database, userId, { operationId: "account", name: "Savings", type: "savings", openingBalanceMinor: 100000 });
  await createFinanceBucket(database, userId, inputBucket("first", "account", "First"));
  await createFinanceBucket(database, userId, inputBucket("second", "account", "Second"));
  const results = await Promise.allSettled([
    adjustFinanceBucket(database, userId, { operationId: "allocate-first", bucketId: "first", direction: "allocate", amountMinor: 60000, note: null, expectedBucketVersion: 1, expectedAccountVersion: 1 }),
    adjustFinanceBucket(database, userId, { operationId: "allocate-second", bucketId: "second", direction: "allocate", amountMinor: 60000, note: null, expectedBucketVersion: 1, expectedAccountVersion: 1 }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  const overview = await getFinanceOverview(database, userId);
  assert.equal(overview.totals.allocatedMinor, 60000);
  assert.equal(overview.totals.unallocatedMinor, 40000);
});

test("account creation succeeds when existing state has malformed timezone", async () => {
  const userId = `finance-timezone-${randomUUID()}`;
  userIds.push(userId);
  await database.collection("users").doc(userId).collection("financeState").doc("current").set({
    revision: 3,
    timeZone: { invalid: true },
  });

  await createFinanceAccount(database, userId, {
    operationId: "checking",
    name: "Checking",
    type: "checking",
    openingBalanceMinor: 1000,
  });

  const state = await database.collection("users").doc(userId).collection("financeState").doc("current").get();
  assert.equal(state.data()?.timeZone ?? null, null);
  assert.equal(state.data()?.revision, 4);
});
