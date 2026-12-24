import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { FieldValue, Firestore, Timestamp } from "@google-cloud/firestore";

import { adjustFinanceBucket, createFinanceAccount, createFinanceBucket } from "./store.ts";
import {
  coerceLegacyTimestampForWrite,
  createFinanceObligation,
  getObligationReadModel,
  migrateLegacyBills,
  previewLegacyBillMigration,
  updateFinanceObligation,
  updateObligationOccurrence,
} from "./obligation-store.ts";

const database = new Firestore({ projectId: "demo-tudo" });
const userIds = [];
const timeZone = "America/New_York";

after(async () => {
  await Promise.all(userIds.map((userId) => database.recursiveDelete(database.collection("users").doc(userId))));
  await database.terminate();
});

function obligationInput(operationId, overrides = {}) {
  return {
    operationId,
    name: "Rent",
    category: "housing",
    expectedAmountMinor: 227500,
    amountCertainty: "fixed",
    recurrence: { type: "monthly", dayOfMonth: 1 },
    startDate: "2027-01-01",
    endDate: null,
    accountId: "checking",
    fundingBucketId: "rent-bucket",
    fundingPriority: 10,
    isAutopay: false,
    isSubscription: false,
    notificationsEnabled: true,
    notes: null,
    timeZone,
    ...overrides,
  };
}

test("obligations materialize idempotently, fund deterministically, and preserve paid history", async () => {
  const userId = `obligation-${randomUUID()}`;
  userIds.push(userId);
  await createFinanceAccount(database, userId, { operationId: "checking", name: "Checking", type: "checking", openingBalanceMinor: 300000 });
  await createFinanceBucket(database, userId, { operationId: "rent-bucket", accountId: "checking", name: "Rent", purpose: "obligation", availabilityClass: "committed", targetAmountMinor: 227500, targetDate: null });
  await adjustFinanceBucket(database, userId, { operationId: "initial-funding", bucketId: "rent-bucket", direction: "allocate", amountMinor: 131500, note: null, expectedBucketVersion: 1, expectedAccountVersion: 1 });
  await createFinanceObligation(database, userId, obligationInput("rent"));

  let model = await getObligationReadModel(database, userId, { asOfDate: "2026-12-17", dateFrom: "2026-12-17", dateTo: "2027-03-31", timeZone });
  assert.equal(model.items.length, 3);
  assert.equal(model.items[0].fundedAmountMinor, 131500);
  assert.equal(model.items[0].remainingFundingMinor, 96000);
  assert.equal(model.items[0].fundingPercent, 57.8);
  const occurrenceCount = await database.collection("users").doc(userId).collection("financeObligationOccurrences").count().get();
  await getObligationReadModel(database, userId, { asOfDate: "2026-12-17", dateFrom: "2026-12-17", dateTo: "2027-03-31", timeZone });
  const repeatedCount = await database.collection("users").doc(userId).collection("financeObligationOccurrences").count().get();
  assert.equal(repeatedCount.data().count, occurrenceCount.data().count);

  await adjustFinanceBucket(database, userId, { operationId: "more-funding", bucketId: "rent-bucket", direction: "allocate", amountMinor: 65000, note: null, expectedBucketVersion: 2, expectedAccountVersion: 1 });
  model = await getObligationReadModel(database, userId, { asOfDate: "2026-12-17", dateFrom: "2026-12-17", dateTo: "2027-03-31", timeZone });
  assert.equal(model.items[0].fundedAmountMinor, 196500);
  assert.equal(model.items[0].remainingFundingMinor, 31000);
  assert.equal(model.items[0].fundingPercent, 86.4);

  const january = model.items[0];
  const payment = { action: "record_payment", expectedVersion: january.version, actualPaymentMinor: 227500, paidDate: "2026-12-30", note: "Paid externally", overrideAmountMinor: null };
  const concurrent = await Promise.allSettled([
    updateObligationOccurrence(database, userId, january.id, { ...payment, operationId: "payment-one" }),
    updateObligationOccurrence(database, userId, january.id, { ...payment, operationId: "payment-two" }),
  ]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(concurrent.filter((result) => result.status === "rejected").length, 1);

  await updateFinanceObligation(database, userId, "rent", {
    ...obligationInput("unused", { expectedAmountMinor: 250000 }),
    isActive: false,
    expectedVersion: 1,
    effectiveDate: "2026-12-17",
  });
  model = await getObligationReadModel(database, userId, { asOfDate: "2026-12-17", dateFrom: "2026-12-17", dateTo: "2027-03-31", timeZone, includeCompleted: true });
  assert.equal(model.items.find((item) => item.id === january.id).status, "paid");
  assert.equal(model.items.find((item) => item.id === january.id).expectedAmountMinor, 227500);
  assert.deepEqual(model.items.filter((item) => item.id !== january.id).map((item) => item.status), ["cancelled", "cancelled"]);
});

test("legacy migration previews errors, preserves source records, and is idempotent", async () => {
  const userId = `migration-${randomUUID()}`;
  userIds.push(userId);
  const bills = database.collection("users").doc(userId).collection("bills");
  await bills.doc("valid").set({ name: "Month end", amount: 12.34, dueDay: 31, category: "utilities", isAutopay: true, isSubscription: false, notificationsEnabled: true, isActive: true, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
  await bills.doc("invalid").set({ name: "Invalid", amount: 1.001, dueDay: 5, category: "other", isActive: true, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
  await bills.doc("inactive").set({ name: "Old loan", amount: 155, dueDay: 10, category: "debt", isAutopay: false, isSubscription: false, notificationsEnabled: false, isActive: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });

  let preview = await previewLegacyBillMigration(database, userId);
  assert.equal(preview.find((item) => item.legacyBillId === "valid").amountMinor, 1234);
  assert.equal(preview.find((item) => item.legacyBillId === "invalid").eligible, false);
  const first = await migrateLegacyBills(database, userId, { asOfDate: "2027-01-15", timeZone });
  assert.equal(first.results.filter((item) => item.status === "migrated").length, 2);
  assert.equal((await bills.doc("valid").get()).exists, true);
  preview = await previewLegacyBillMigration(database, userId);
  assert.equal(preview.find((item) => item.legacyBillId === "valid").alreadyMigrated, true);
  const second = await migrateLegacyBills(database, userId, { asOfDate: "2027-01-15", timeZone });
  assert.equal(second.results.filter((item) => item.status === "migrated").length, 0);
  const migrated = await database.collection("users").doc(userId).collection("financeObligations").where("legacyBillId", "==", "valid").get();
  assert.equal(migrated.size, 1);
  const occurrences = await database.collection("users").doc(userId).collection("financeObligationOccurrences").where("obligationId", "==", "legacy_valid").get();
  assert.equal(occurrences.docs.some((item) => item.data().dueDate === "2027-02-28"), true);
  const inactiveOccurrences = await database.collection("users").doc(userId).collection("financeObligationOccurrences").where("obligationId", "==", "legacy_inactive").get();
  assert.equal(inactiveOccurrences.empty, true);
});

test("legacy timestamp coercion converts custom toDate objects to Date values", () => {
  class LegacyTimestamp {
    toDate() {
      return new Date("2026-12-10T05:00:00.000Z");
    }
  }

  const fallback = FieldValue.serverTimestamp();
  const coerced = coerceLegacyTimestampForWrite(new LegacyTimestamp(), fallback);
  assert.equal(coerced instanceof Date, true);
  assert.equal(coerced.toISOString(), "2026-12-10T05:00:00.000Z");
});
