import { mutateSpending, readSpending } from "./spending-store.ts";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Firestore } from "@google-cloud/firestore";

import { createIncomeSchedule } from "./income-store.ts";
import { createFinanceObligation } from "./obligation-store.ts";
import { buildFinancialSnapshotForUser } from "./snapshot-store.ts";
import { updateFinanceAccount, reconcileFinanceAccount, getFinanceOverview, adjustFinanceBucket, createFinanceAccount, createFinanceBucket, getFinanceRevision } from "./store.ts";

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
  assert.equal(snapshot.accounts[0].currentBalanceMinor, 250000);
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

test("canonical spending applies once, survives reconciliation and moves atomically between accounts", async () => {
  const uid = "posting-" + randomUUID();
  userIds.push(uid);
  for (const [id, type, openingBalanceMinor] of [["checking", "checking", 50000], ["card", "credit_card", 0], ["old", "cash", 1000]]) {
    await createFinanceAccount(database, uid, { operationId: id, name: id, type, openingBalanceMinor });
  }
  const root = database.collection("users").doc(uid);
  const account = async id => (await root.collection("financeAccounts").doc(id).get()).data();
  const balance = async (expected, id = "checking") => assert.equal((await account(id)).currentBalanceMinor, expected);
  const send = command => mutateSpending(database, uid, command);
  const draft = { kind: "expense", accountId: "checking", postedAccountId: "checking", category: "default-0", date: "2024-02-29" };
  const purchase = { id: "movies", action: "create", amount: "20", draft };
  const edit = (version, amount, patch = {}) => send({ ...purchase, amount, action: "edit", version, draft: { ...draft, ...patch } });
  const remove = (id, version) => send({ action: "delete", id, version });
  const link = id => ({ accountId: id, postedAccountId: id });
  const history = id => readSpending(database, uid, draft.date, draft.date, 25, id);

  const attempts = await Promise.allSettled([send(purchase), send(purchase)]);
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  await balance(48000);
  assert.equal((await history("checking")).entries[0].id, "movies");
  await edit(1, "30");
  await balance(47000);
  await assert.rejects(edit(1, "11"));
  const refund = { ...purchase, amount: "10", id: "return", draft: { ...draft, kind: "refund" } };
  await send(refund);
  await balance(48000);
  await send({ ...refund, action: "edit", version: 1, amount: "12.01" });
  await balance(48201);
  await send({ ...refund, action: "edit", version: 2 });
  await remove("return", 3);
  await balance(47000);
  await remove("movies", 2);
  await balance(50000);
  await assert.rejects(send(purchase));
  await assert.rejects(remove("movies", 2));

  const legacy = { ...purchase, id: "legacy", draft: { ...draft } };
  delete legacy.draft.postedAccountId;
  await send(legacy);
  await send({ ...legacy, action: "edit", version: 1, amount: "21" });
  await balance(50000);
  const old = (await history("checking")).entries[0];
  assert.equal(old.effectMinor, 0);
  assert.equal(old.postedAccountId, "");
  const linked = { ...purchase, id: "legacy", action: "edit", version: 2 };
  await send(linked);
  await balance(48000);
  const checking = await account("checking");
  await reconcileFinanceAccount(database, uid, "checking", {
    operationId: "deposit", reconciledBalanceMinor: 53000, note: "External deposit", expectedVersion: checking.version,
  });
  await send({ ...linked, version: 3, draft: { ...draft, notes: "Metadata" } });
  assert.equal((await account("checking")).version, checking.version + 1);
  await assert.rejects(send({ ...linked, version: 4, draft: { ...draft, ...link("missing") } }));
  await balance(53000);
  await send({ ...linked, version: 4, draft: { ...draft, ...link("card") } });
  await balance(55000);
  await balance(2000, "card");
  assert.equal((await history("checking")).entries.length, 0);
  assert.equal((await history("card")).entries[0].id, "legacy");
  await send({ ...linked, version: 5, draft: { ...draft, ...link("") } });
  await balance(0, "card");
  await remove("legacy", 6);

  await Promise.all([send({ ...purchase, id: "one", amount: "600" }), send({ ...purchase, id: "two", amount: "0.01" })]);
  await balance(-5001);
  await updateFinanceAccount(database, uid, "old", { type: "cash", isArchived: true, name: "Old", expectedVersion: 1 });
  const version = (await account("checking")).version;
  const other = "foreign-" + randomUUID();
  userIds.push(other);
  await createFinanceAccount(database, other, { operationId: "foreign", name: "Foreign account", type: "checking", openingBalanceMinor: 123 });
  await assert.rejects(mutateSpending(database, other, { ...purchase, id: "test-cross-user" }));
  assert.equal((await readSpending(database, other, draft.date, draft.date, 10, "checking")).entries.length, 0);
  await assert.rejects(updateFinanceAccount(database, uid, "checking", {
    name: "Checking", type: "credit_card", isArchived: false, expectedVersion: version,
  }), /posted/);
  const failedMove = { ...purchase, action: "edit", id: "one", version: 1, draft: { ...draft, ...link("old") } };
  await assert.rejects(send(failedMove), /archived/);
  await assert.rejects(send({ ...failedMove, draft: { ...draft, ...link("card"), postedAccountId: "checking" } }));
  await assert.rejects(send({ ...purchase, id: "invalid", draft: { ...draft, kind: "transfer" } }));
  await assert.rejects(send({ ...purchase, id: "precision", amount: "0.001" }));
  await assert.rejects(send({ ...purchase, id: "overflow", amount: "90071992547409.91" }));
  assert.equal((await account("checking")).version, version);
  await balance(1000, "old");
  await assert.rejects(edit(1, "1", link("old")));
  await assert.rejects(send({ ...purchase, id: "three", draft: { ...draft, ...link("old") } }));
  await assert.rejects(send({ ...purchase, id: "four", draft: { ...draft, ...link("foreign") } }));
  const foreign = { ...purchase, id: "outside", draft: { ...draft, ...link("foreign") } };
  await assert.rejects(send(foreign));
  await assert.rejects(send({ ...purchase, id: "five", draft: { ...draft, ...link("../other") } }));
  await balance(-5001);
  assert.equal((await history("checking")).entries.length, 2);
  await send({ ...purchase, id: "card-entry", draft: { ...draft, ...link("card") } });
  await balance(2000, "card");
  const card = await account("card");
  await updateFinanceAccount(database, uid, "card", { type: "credit_card", isArchived: true, name: "Card", expectedVersion: card.version });
  await assert.rejects(remove("card-entry", 1), /archived/);
  await assert.rejects(send({ ...purchase, id: "card-entry", version: 1, action: "edit" }), /archived/);
  await balance(2000, "card");
  await balance(-5001);
  await updateFinanceAccount(database, uid, "card", { type: "credit_card", isArchived: false, name: "Card", expectedVersion: card.version + 1 });
  await remove("card-entry", 1);
  await balance(0, "card");
  const revision = await getFinanceRevision(database, uid);
  const exported = await buildFinancialSnapshotForUser(database, uid, {
    asOfDate: draft.date, dateFrom: draft.date, dateTo: draft.date, recentHistoryFrom: draft.date,
    timeZone: "UTC", includeArchived: false, maxItemsPerSection: 100,
  });
  assert.equal(exported.spending.netMinor, 60001);
  assert.equal(exported.spending.entries[0].postedAccountId, "checking");
  assert.equal(exported.spending.entries.reduce((total, row) => total + row.balanceEffectMinor, 0), -60001);
  assert.equal(exported.accounts.find(item => item.id === "checking").currentBalanceMinor, -5001);
  assert.equal((await getFinanceRevision(database, uid)).revision, revision.revision);
});
