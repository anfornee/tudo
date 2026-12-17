import assert from "node:assert/strict";
import test from "node:test";

import { calculateObligationFunding, calculateObligationMetrics } from "./obligation-calculations.ts";
import { calendarDateInTimeZone, generateOccurrenceDates, occurrenceDocumentId } from "./obligation-dates.ts";

const timestamp = "2026-12-17T12:00:00.000Z";
const bucket = (id, amount) => ({ id, accountId: "checking", name: id, purpose: "obligation", availabilityClass: "committed", currentAllocatedMinor: amount, targetAmountMinor: null, targetDate: null, isArchived: false, version: 1, createdAt: timestamp, updatedAt: timestamp });
const account = { id: "checking", name: "Checking", type: "checking", currency: "USD", currentBalanceMinor: 100000, balanceAsOf: timestamp, lastReconciledAt: timestamp, isArchived: false, version: 1, createdAt: timestamp, updatedAt: timestamp };
const occurrence = (id, dueDate, amount, bucketId = "shared", priority = 100, status = "expected") => ({ id, obligationId: `template-${id}`, obligationName: id, category: "other", dueDate, expectedAmountMinor: amount, templateExpectedAmountMinor: amount, amountOverrideMinor: null, currency: "USD", accountId: "checking", fundingBucketId: bucketId, fundingPriority: priority, status, actualPaymentMinor: status === "paid" ? amount : null, paidDate: status === "paid" ? dueDate : null, paymentNote: null, paymentSource: status === "paid" ? "external_fact" : null, templateVersion: 1, version: 1, createdAt: timestamp, updatedAt: timestamp });

test("monthly recurrence clamps month ends and remains deterministic across leap years", () => {
  assert.deepEqual(generateOccurrenceDates({ type: "monthly", dayOfMonth: 31 }, "2027-01-01", null, "2027-01-01", "2027-03-31"), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(generateOccurrenceDates({ type: "monthly", dayOfMonth: 31 }, "2028-02-01", "2028-02-29", "2028-01-01", "2028-03-31"), ["2028-02-29"]);
  assert.equal(occurrenceDocumentId("rent", "2027-01-31"), "rent_2027-01-31");
});

test("one-time recurrence respects inclusive ranges and configured timezone dates", () => {
  assert.deepEqual(generateOccurrenceDates({ type: "one_time", date: "2027-06-15" }, "2027-01-01", null, "2027-06-15", "2027-06-15"), ["2027-06-15"]);
  assert.equal(calendarDateInTimeZone(new Date("2027-01-01T02:00:00Z"), "America/New_York"), "2026-12-31");
  assert.equal(calendarDateInTimeZone(new Date("2027-01-01T02:00:00Z"), "UTC"), "2027-01-01");
});

test("shared bucket funding uses priority, due date, and stable ID without double counting", () => {
  const items = [occurrence("music", "2027-01-01", 1800), occurrence("netflix", "2027-01-02", 900), occurrence("apple", "2027-01-03", 400), occurrence("zwift", "2027-01-04", 2000), occurrence("extra", "2027-01-05", 1700)];
  const funded = calculateObligationFunding(items, [bucket("shared", 5100)], [account], "2026-12-17");
  assert.deepEqual(funded.map((item) => item.fundedAmountMinor), [1800, 900, 400, 2000, 0]);
  assert.equal(funded.reduce((sum, item) => sum + item.fundedAmountMinor, 0), 5100);
  assert.equal(funded[4].remainingFundingMinor, 1700);
});

test("funded and paid remain separate states while underfunding stays explicit", () => {
  const items = [occurrence("rent", "2027-01-01", 227500), occurrence("paid", "2027-01-02", 15500, "paid-bucket", 100, "paid")];
  const funded = calculateObligationFunding(items, [bucket("shared", 131500), bucket("paid-bucket", 15500)], [account], "2026-12-17");
  assert.equal(funded[0].fundedAmountMinor, 131500);
  assert.equal(funded[0].remainingFundingMinor, 96000);
  assert.equal(funded[0].fundingPercent, 57.8);
  assert.equal(funded[0].status, "expected");
  assert.equal(funded[1].displayStatus, "paid");
  assert.equal(funded[1].fundingStatus, "not_applicable");
  const metrics = calculateObligationMetrics(funded, "2026-12-17");
  assert.equal(metrics.unpaidCount, 1);
  assert.equal(metrics.remainingFundingMinor, 96000);
});
