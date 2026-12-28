import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Firestore } from "@google-cloud/firestore";

import {
  readAccountDeposits,
  correctIncomeReceipt,
  createIncomeSchedule,
  getIncomeReadModel,
  recordIncomeReceipt,
  updateIncomeOccurrence,
} from "./income-store.ts";
import { savePaycheckPlan, transitionPaycheckPlan } from "./paycheck-store.ts";
import { adjustFinanceBucket, createFinanceAccount, createFinanceBucket } from "./store.ts";

const database = new Firestore({ projectId: "demo-tudo" });
const userIds = [];
const timeZone = "America/New_York";

after(async () => {
  await Promise.all(userIds.map((userId) => database.recursiveDelete(database.collection("users").doc(userId))));
  await database.terminate();
});

async function setup() {
  const userId = `planning-${randomUUID()}`;
  userIds.push(userId);
  await createFinanceAccount(database, userId, { operationId: "checking", name: "Checking", type: "checking", openingBalanceMinor: 300000 });
  await createFinanceBucket(database, userId, { operationId: "rent", accountId: "checking", name: "Rent", purpose: "obligation", availabilityClass: "committed", targetAmountMinor: null, targetDate: null });
  await createIncomeSchedule(database, userId, {
    operationId: "paycheck", name: "Paycheck", expectedAmountMinor: 193100, destinationAccountId: "checking",
    recurrence: { type: "weekly", intervalWeeks: 1, weekday: 4 }, startDate: "2026-12-17", endDate: null, notes: null, timeZone,
  });
  const income = await getIncomeReadModel(database, userId, { asOfDate: "2026-12-17", dateFrom: "2026-12-17", dateTo: "2027-01-31", timeZone });
  return { userId, occurrence: income.occurrences[0] };
}

function planInput(operationId, occurrence, overrides = {}) {
  return {
    operationId,
    sourceType: "expected_income",
    incomeOccurrenceId: occurrence.id,
    incomeReceiptId: null,
    status: "draft",
    lines: [{ id: "rent-line", type: "bucket_allocation", amountMinor: 65000, label: "Rent", bucketId: "rent", destinationAccountId: null, obligationOccurrenceId: null, execution: "virtual_allocation" }],
    notes: null,
    expectedVersion: null,
    ...overrides,
  };
}

test("income occurrences materialize once and support occurrence-only payday adjustment", async () => {
  const { userId, occurrence } = await setup();
  assert.equal(occurrence.expectedDate, "2026-12-17");
  await updateIncomeOccurrence(database, userId, occurrence.id, {
    operationId: "holiday-adjustment", action: "override", expectedVersion: occurrence.version,
    expectedDate: "2026-12-16", expectedAmountMinor: occurrence.expectedAmountMinor,
    destinationAccountId: occurrence.destinationAccountId, note: "Holiday payroll",
  });
  const adjusted = await getIncomeReadModel(database, userId, { asOfDate: "2026-12-16", dateFrom: "2026-12-01", dateTo: "2027-01-31", timeZone });
  const item = adjusted.occurrences.find((candidate) => candidate.id === occurrence.id);
  assert.equal(item.expectedDate, "2026-12-16");
  assert.equal(item.scheduledDate, "2026-12-17");
  assert.equal(item.adjustmentNote, "Holiday payroll");
  const count = await database.collection("users").doc(userId).collection("financeIncomeOccurrences").count().get();
  await getIncomeReadModel(database, userId, { asOfDate: "2026-12-16", dateFrom: "2026-12-01", dateTo: "2027-01-31", timeZone });
  assert.equal((await database.collection("users").doc(userId).collection("financeIncomeOccurrences").count().get()).data().count, count.data().count);
});

test("received income and corrections preserve facts without changing account balance", async () => {
  const { userId, occurrence } = await setup();
  const accountBefore = await database.collection("users").doc(userId).collection("financeAccounts").doc("checking").get();
  const receipt = await recordIncomeReceipt(database, userId, occurrence.id, {
    operationId: "receipt-one", expectedOccurrenceVersion: occurrence.version, actualAmountMinor: 190000,
    actualDate: "2026-12-17", destinationAccountId: "checking", notes: "Net pay",
  });
  assert.equal(receipt.balanceEffect, "record_only");
  const repeatedReceipt = await recordIncomeReceipt(database, userId, occurrence.id, {
    operationId: "receipt-one", expectedOccurrenceVersion: occurrence.version, actualAmountMinor: 190000,
    actualDate: "2026-12-17", destinationAccountId: "checking", notes: "Net pay",
  });
  assert.equal(repeatedReceipt.alreadyApplied, true);
  const received = await database.collection("users").doc(userId).collection("financeIncomeOccurrences").doc(occurrence.id).get();
  await correctIncomeReceipt(database, userId, occurrence.id, {
    operationId: "receipt-two", expectedOccurrenceVersion: received.data().version, previousReceiptId: receipt.receiptId,
    actualAmountMinor: 191000, actualDate: "2026-12-17", destinationAccountId: "checking", notes: "Corrected net pay",
  });
  const receipts = await database.collection("users").doc(userId).collection("financeIncomeReceipts").get();
  assert.equal(receipts.size, 2);
  assert.equal(receipts.docs.find((item) => item.id === "receipt-one").data().status, "corrected");
  assert.equal(receipts.docs.find((item) => item.id === "receipt-two").data().status, "active");
  const accountAfter = await database.collection("users").doc(userId).collection("financeAccounts").doc("checking").get();
  assert.equal(accountAfter.data().currentBalanceMinor, accountBefore.data().currentBalanceMinor);
  assert.equal(accountAfter.data().version, accountBefore.data().version);
});

test("draft plans are isolated and confirmation is atomic and idempotent", async () => {
  const { userId, occurrence } = await setup();
  await savePaycheckPlan(database, userId, null, planInput("draft-plan", occurrence));
  let bucket = await database.collection("users").doc(userId).collection("financeBuckets").doc("rent").get();
  assert.equal(bucket.data().currentAllocatedMinor, 0);

  const receipt = await recordIncomeReceipt(database, userId, occurrence.id, {
    operationId: "pay-receipt", expectedOccurrenceVersion: occurrence.version, actualAmountMinor: 193100,
    actualDate: "2026-12-17", destinationAccountId: "checking", notes: null,
  });
  const receivedOccurrence = { ...occurrence, version: occurrence.version + 1 };
  await savePaycheckPlan(database, userId, null, planInput("ready-plan", receivedOccurrence, {
    sourceType: "received_income", incomeReceiptId: receipt.receiptId, status: "planned",
  }));
  const transition = { operationId: "confirm-ready", action: "confirm", expectedVersion: 1 };
  const concurrent = await Promise.all([
    transitionPaycheckPlan(database, userId, "ready-plan", transition),
    transitionPaycheckPlan(database, userId, "ready-plan", transition),
  ]);
  assert.equal(concurrent.filter((result) => result.alreadyApplied === false).length, 1);
  assert.equal(concurrent.filter((result) => result.alreadyApplied === true).length, 1);
  bucket = await database.collection("users").doc(userId).collection("financeBuckets").doc("rent").get();
  assert.equal(bucket.data().currentAllocatedMinor, 65000);
  const events = await database.collection("users").doc(userId).collection("financeAllocationEvents").where("sourcePlanId", "==", "ready-plan").get();
  assert.equal(events.size, 1);
});

test("paycheck plans follow draft, planned, and cancelled lifecycle without allocation effects", async () => {
  const { userId, occurrence } = await setup();
  await savePaycheckPlan(database, userId, null, planInput("cancel-plan", occurrence));
  const planned = await transitionPaycheckPlan(database, userId, "cancel-plan", {
    operationId: "mark-plan-ready", action: "mark_planned", expectedVersion: 1,
  });
  assert.equal(planned.version, 2);
  const cancelled = await transitionPaycheckPlan(database, userId, "cancel-plan", {
    operationId: "cancel-ready-plan", action: "cancel", expectedVersion: 2,
  });
  assert.equal(cancelled.version, 3);
  const plan = await database.collection("users").doc(userId).collection("financePaycheckPlans").doc("cancel-plan").get();
  const bucket = await database.collection("users").doc(userId).collection("financeBuckets").doc("rent").get();
  assert.equal(plan.data().status, "cancelled");
  assert.equal(bucket.data().currentAllocatedMinor, 0);
});

test("confirmation rejects stale bucket state", async () => {
  const { userId, occurrence } = await setup();
  const receipt = await recordIncomeReceipt(database, userId, occurrence.id, {
    operationId: "stale-receipt", expectedOccurrenceVersion: occurrence.version, actualAmountMinor: 193100,
    actualDate: "2026-12-17", destinationAccountId: "checking", notes: null,
  });
  await savePaycheckPlan(database, userId, null, planInput("stale-plan", occurrence, {
    sourceType: "received_income", incomeReceiptId: receipt.receiptId, status: "planned",
  }));
  await adjustFinanceBucket(database, userId, {
    operationId: "outside-change", bucketId: "rent", direction: "allocate", amountMinor: 1000,
    note: null, expectedBucketVersion: 1, expectedAccountVersion: 1,
  });
  await assert.rejects(
    transitionPaycheckPlan(database, userId, "stale-plan", { operationId: "stale-confirm", action: "confirm", expectedVersion: 1 }),
    /changed after this plan|stale/i,
  );
  const bucket = await database.collection("users").doc(userId).collection("financeBuckets").doc("rent").get();
  assert.equal(bucket.data().currentAllocatedMinor, 1000);
});

test("a confirmed deposit posts exactly once and corrections follow the active receipt", async () => {
  const { userId, occurrence } = await setup();
  const root = database.collection("users").doc(userId);
  const balance = async id => (await root.collection("financeAccounts").doc(id).get()).data().currentBalanceMinor;
  const version = async () => (await root.collection("financeIncomeOccurrences").doc(occurrence.id).get()).data().version;
  const destination = { operationId: "savings", name: "Savings", type: "savings", openingBalanceMinor: 100 };
  await createFinanceAccount(database, userId, destination);
  await createFinanceAccount(database, userId, { ...destination, operationId: "card", type: "credit_card" });
  const payment = {
    operationId: "deposit", expectedOccurrenceVersion: occurrence.version, actualAmountMinor: 193101,
    destinationAccountId: "checking", actualDate: "2026-12-17", notes: null, postToAccount: true,
  };
  const confirm = input => recordIncomeReceipt(database, userId, occurrence.id, input);
  const correct = input => correctIncomeReceipt(database, userId, occurrence.id, input);
  const history = id => readAccountDeposits(database, userId, id, payment.actualDate, payment.actualDate);
  await assert.rejects(confirm({ ...payment, destinationAccountId: "card" }));
  await assert.rejects(confirm({ ...payment, destinationAccountId: "not-mine" }));
  await assert.rejects(confirm({ ...payment, actualAmountMinor: Number.MAX_SAFE_INTEGER }));
  assert.equal(await balance("checking"), 300000);
  assert.equal(await version(), occurrence.version);
  const results = await Promise.all([confirm(payment), confirm(payment)]);
  assert.equal(results.filter(result => result.alreadyApplied).length, 1);
  assert.equal(results[0].balanceEffect, "deposit");
  await assert.rejects(confirm({ ...payment, actualAmountMinor: 1 }));
  await assert.rejects(confirm({ ...payment, operationId: "other" }));
  assert.equal(await balance("checking"), 493101);
  assert.equal((await history("checking")).length, 1);
  const change = { ...payment, previousReceiptId: "deposit", operationId: "adjust",
    expectedOccurrenceVersion: await version(), actualAmountMinor: 200001 };
  await correct(change);
  await correct(change);
  assert.equal(await balance("checking"), 500001);
  const move = { ...change, previousReceiptId: "adjust", operationId: "move",
    expectedOccurrenceVersion: await version(), actualAmountMinor: 180001, destinationAccountId: "savings" };
  await assert.rejects(correct({ ...move, destinationAccountId: "card" }));
  await assert.rejects(correct({ ...move, postToAccount: undefined }));
  await correct(move);
  assert.equal(await balance("checking"), 300000);
  assert.equal(await balance("savings"), 180101);
  assert.equal((await history("checking")).length, 0);
  assert.equal((await history("savings"))[0].actualAmountMinor, 180001);
  const unpost = { ...move, previousReceiptId: "move", operationId: "record", expectedOccurrenceVersion: await version(), postToAccount: false };
  await correct(unpost);
  assert.equal(await balance("savings"), 100);
  assert.equal((await history("savings")).length, 0);
  await correct({ ...unpost, previousReceiptId: "record", operationId: "post", expectedOccurrenceVersion: await version(), postToAccount: true });
  assert.equal(await balance("savings"), 180101);
  assert.equal((await root.collection("financeSpending").get()).size, 0);
  assert.equal((await root.collection("financeBuckets").doc("rent").get()).data().currentAllocatedMinor, 0);
  const result = await getIncomeReadModel(database, userId, { asOfDate: payment.actualDate, dateFrom: payment.actualDate, dateTo: "2027-01-31", timeZone });
  assert.equal(result.receipts.find(row => row.status === "active").balanceEffect, "deposit");
});
