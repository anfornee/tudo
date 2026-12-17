import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Firestore } from "@google-cloud/firestore";

import { createIncomeSchedule } from "./income-store.ts";
import { createFinanceObligation } from "./obligation-store.ts";
import { buildFinancialSnapshotForUser } from "./snapshot-store.ts";
import { adjustFinanceBucket, createFinanceAccount, createFinanceBucket, getFinanceRevision } from "./store.ts";

const database = new Firestore({ projectId: "demo-tudo" });
const userIds = [];

after(async () => {
  await Promise.all(userIds.map((userId) => database.recursiveDelete(database.collection("users").doc(userId))));
  await database.terminate();
});

test("snapshot generation is UID-scoped, revision-consistent, and side-effect free", async () => {
  const userId = `snapshot-owner-${randomUUID()}`;
  const otherUserId = `snapshot-other-${randomUUID()}`;
  userIds.push(userId, otherUserId);
  await createFinanceAccount(database, userId, {
    operationId: "checking", name: "Owner checking", type: "checking", openingBalanceMinor: 250000,
  });
  await createFinanceBucket(database, userId, {
    operationId: "rent-bucket", accountId: "checking", name: "Owner rent", purpose: "obligation",
    availabilityClass: "committed", targetAmountMinor: 100000, targetDate: "2027-01-10",
  });
  await adjustFinanceBucket(database, userId, {
    operationId: "allocate-rent", bucketId: "rent-bucket", direction: "allocate", amountMinor: 60000,
    note: null, expectedBucketVersion: 1, expectedAccountVersion: 1,
  });
  await createFinanceObligation(database, userId, {
    operationId: "rent", name: "Owner rent", category: "housing", expectedAmountMinor: 100000,
    amountCertainty: "fixed", recurrence: { type: "one_time", date: "2027-01-10" },
    startDate: "2027-01-10", endDate: null, accountId: "checking", fundingBucketId: "rent-bucket",
    fundingPriority: 1, isAutopay: false, isSubscription: false, notificationsEnabled: true,
    notes: null, timeZone: "America/New_York",
  });
  await createIncomeSchedule(database, userId, {
    operationId: "income", name: "Owner income", expectedAmountMinor: 150000,
    destinationAccountId: "checking", recurrence: { type: "one_time", date: "2027-01-05" },
    startDate: "2027-01-05", endDate: null, notes: null, timeZone: "America/New_York",
  });
  await createFinanceAccount(database, otherUserId, {
    operationId: "private-account", name: "Other user's private account", type: "checking", openingBalanceMinor: 999999,
  });

  const userRoot = database.collection("users").doc(userId);
  const beforeRevision = await getFinanceRevision(database, userId);
  const beforeObligationOccurrences = await userRoot.collection("financeObligationOccurrences").get();
  const beforeIncomeOccurrences = await userRoot.collection("financeIncomeOccurrences").get();
  const snapshot = await buildFinancialSnapshotForUser(database, userId, {
    asOfDate: "2026-12-23", dateFrom: "2026-12-23", dateTo: "2027-01-22",
    recentHistoryFrom: "2026-11-23", timeZone: "America/New_York",
    includeArchived: false, maxItemsPerSection: 250,
  });
  const afterRevision = await getFinanceRevision(database, userId);
  const afterObligationOccurrences = await userRoot.collection("financeObligationOccurrences").get();
  const afterIncomeOccurrences = await userRoot.collection("financeIncomeOccurrences").get();

  assert.equal(snapshot.accounts.length, 1);
  assert.equal(snapshot.accounts[0].name, "Owner checking");
  assert.equal(snapshot.accounts.some((account) => account.name.includes("Other user")), false);
  assert.equal(snapshot.obligations[0].fundingShortfallMinor, 40000);
  assert.equal(snapshot.income.expected[0].expectedAmountMinor, 150000);
  assert.equal(snapshot.metadata.financialStateVersion, beforeRevision.revision);
  assert.equal(afterRevision.revision, beforeRevision.revision);
  assert.equal(beforeObligationOccurrences.size, 0);
  assert.equal(afterObligationOccurrences.size, 0);
  assert.equal(beforeIncomeOccurrences.size, 0);
  assert.equal(afterIncomeOccurrences.size, 0);
});
