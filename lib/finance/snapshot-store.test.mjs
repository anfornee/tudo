import { mutateSpending, readSpending } from "./spending-store.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Firestore } from "@google-cloud/firestore";

import { createIncomeSchedule } from "./income-store.ts";
import { createFinanceObligation } from "./obligation-store.ts";
import { buildFinancialSnapshotForUser } from "./snapshot-store.ts";
import { getFinanceOverview, adjustFinanceBucket, createFinanceAccount, createFinanceBucket, getFinanceRevision } from "./store.ts";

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
  const draft = { date: "2026-12-23", category: "default-0", kind: "expense", notes: "private notes", accountId: "checking" };
  await mutateSpending(database, userId, { action: "create", id: "owner-entry", amount: "12.35", draft });
  await mutateSpending(database, otherUserId, { action: "create", id: "other-entry", amount: "44", draft: { ...draft, accountId: "" } });
  const invalidCreate = { action: "create", id: "invalid-entry", draft, amount: "11.001" };
  await assert.rejects(mutateSpending(database, userId, invalidCreate), /decimal/);
  for (const patch of [{ kind: "transfer" }, { date: "2026-02-29" }, { tags: [123] }, { category: "../outside" }]) {
    await assert.rejects(mutateSpending(database, userId, { ...invalidCreate, amount: "1", draft: { ...draft, ...patch } }));
  }
  await assert.rejects(mutateSpending(database, userId, { ...invalidCreate, id: "owner-entry", amount: "10" }));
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

  assert.equal(snapshot.spending.netMinor, 1235);
  assert.equal(snapshot.spending.entries.length, 1);
  assert.equal(JSON.stringify(snapshot.spending).includes("private notes"), false);
  assert.equal(snapshot.accounts[0].currentReconciledBalanceMinor, 250000);
  const records = await readSpending(database, userId, draft.date, draft.date, 10);
  assert.equal(records.catalogVersion, 0);
  assert.equal(records.entries[0].currency, "USD");
  assert.equal(records.entries[0].notes, "private notes");
  assert.equal(records.entries[0].createdAt, records.entries[0].updatedAt);
  const updated = records.categories.map((row, index) => index ? row : { ...row, name: "Renamed", archived: true });
  await mutateSpending(database, userId, { action: "categories", id: "categories", categories: updated, version: 0 });
  await assert.rejects(mutateSpending(database, userId, { action: "categories", id: "categories", categories: updated, version: 0 }));
  await assert.rejects(mutateSpending(database, userId, { action: "create", id: "archived", draft, amount: "1" }), /active/);
  await assert.rejects(mutateSpending(database, userId, { action: "create", id: "foreign", draft: { ...draft, category: "default-1", accountId: "private-account" }, amount: "1" }), /account/);
  const edit = { action: "edit", version: 1, id: "owner-entry", draft, amount: "0.01" };
  await mutateSpending(database, userId, edit);
  await assert.rejects(mutateSpending(database, userId, edit));
  await assert.rejects(mutateSpending(database, otherUserId, edit));
  const changed = await readSpending(database, userId, draft.date, draft.date, 10);
  assert.equal(changed.categories[0].archived, true);
  assert.equal(changed.categories[0].name, "Renamed");
  assert.equal(changed.entries[0].minor, 1);
  assert.equal(changed.entries[0].createdAt, records.entries[0].createdAt);
  await mutateSpending(database, userId, { action: "delete", id: edit.id, version: 2 });
  assert.equal((await readSpending(database, userId, draft.date, draft.date, 10)).entries.length, 0);
  const finalOverview = await getFinanceOverview(database, userId);
  assert.equal(finalOverview.accounts[0].currentBalanceMinor, 250000);
  assert.equal(finalOverview.totals.allocatedMinor, 60000);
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
