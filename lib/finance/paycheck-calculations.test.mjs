import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPaycheckFundingPreview,
  calculatePaycheckPlanTotals,
  executionForAllocationType,
  projectedBucketsForPlan,
  suggestUpcomingFunding,
} from "./paycheck-calculations.ts";

function line(id, type, amountMinor, bucketId = null) {
  return { id, type, amountMinor, label: id, bucketId, destinationAccountId: null, obligationOccurrenceId: null, execution: "virtual_allocation" };
}

const account = { id: "checking", name: "Checking", type: "checking", currency: "USD", currentBalanceMinor: 500000, balanceAsOf: "", lastReconciledAt: "", isArchived: false, version: 1, createdAt: "", updatedAt: "" };
const rentBucket = { id: "rent", accountId: "checking", name: "Rent", purpose: "obligation", availabilityClass: "committed", currentAllocatedMinor: 131500, targetAmountMinor: null, targetDate: null, isArchived: false, version: 1, createdAt: "", updatedAt: "" };
const gasBucket = { ...rentBucket, id: "gas", name: "Gas", currentAllocatedMinor: 5000 };
const tripBucket = { ...rentBucket, id: "trip", name: "Trip", currentAllocatedMinor: 0 };
const rent = { id: "rent-jan", obligationId: "rent-obligation", obligationName: "Rent", category: "housing", dueDate: "2027-01-01", expectedAmountMinor: 227500, templateExpectedAmountMinor: 227500, amountOverrideMinor: null, currency: "USD", accountId: "checking", fundingBucketId: "rent", fundingPriority: 1, status: "expected", actualPaymentMinor: null, paidDate: null, paymentNote: null, paymentSource: null, templateVersion: 1, version: 1, createdAt: "", updatedAt: "", displayStatus: "upcoming", fundedAmountMinor: 131500, remainingFundingMinor: 96000, fundingPercent: 57.8, fundingStatus: "partially_funded", fundingBucketName: "Rent", fundingAccountName: "Checking" };

test("basic paycheck allocations preserve the acceptance-scenario remainder", () => {
  const totals = calculatePaycheckPlanTotals(193100, [
    line("groceries", "everyday_spending", 40000),
    line("rent", "bucket_allocation", 65000, "rent"),
    line("loans", "external_commitment", 17000),
    line("accessories", "external_commitment", 11500),
    line("vacation", "bucket_allocation", 10000, "trip"),
  ]);
  assert.equal(totals.paycheckAllocatedMinor, 143500);
  assert.equal(totals.unallocatedMinor, 49600);
});

test("funding preview applies proposed bucket allocation without mutating current input", () => {
  const preview = buildPaycheckFundingPreview({
    obligations: [rent], buckets: [rentBucket], accounts: [account],
    lines: [line("rent-line", "bucket_allocation", 65000, "rent")],
    futureIncome: [], selectedIncomeDate: "2026-12-17", asOfDate: "2026-12-17",
  })[0];
  assert.equal(preview.fundedAmountMinor, 131500);
  assert.equal(preview.remainingFundingMinor, 96000);
  assert.equal(preview.projectedFundedAmountMinor, 196500);
  assert.equal(preview.projectedRemainingFundingMinor, 31000);
  assert.equal(rentBucket.currentAllocatedMinor, 131500);
});

test("released existing funds offset new paycheck use without being misreported as paycheck money", () => {
  const lines = [
    line("release-gas", "bucket_release", 5000, "gas"),
    line("fund-trip", "bucket_allocation", 10000, "trip"),
  ];
  const totals = calculatePaycheckPlanTotals(5000, lines);
  assert.equal(totals.releasedExistingMinor, 5000);
  assert.equal(totals.paycheckAllocatedMinor, 5000);
  assert.equal(totals.unallocatedMinor, 0);
  const projected = projectedBucketsForPlan([gasBucket, tripBucket], lines);
  assert.equal(projected.find((item) => item.id === "gas").currentAllocatedMinor, 0);
  assert.equal(projected.find((item) => item.id === "trip").currentAllocatedMinor, 10000);
});

test("shared-bucket funding suggestions never reuse a paycheck dollar", () => {
  const second = { ...rent, id: "rent-feb", dueDate: "2027-02-01", fundedAmountMinor: 0, remainingFundingMinor: 227500 };
  const suggestion = suggestUpcomingFunding(100000, [rent, second]);
  assert.equal([...suggestion.totals.values()].reduce((sum, value) => sum + value.amountMinor, 0), 100000);
  assert.equal(suggestion.remainingMinor, 0);
});

test("future expected paychecks are counted but never added to funding", () => {
  const futureIncome = [
    { status: "expected", expectedDate: "2026-12-23" },
    { status: "expected", expectedDate: "2026-12-30" },
  ];
  const preview = buildPaycheckFundingPreview({ obligations: [rent], buckets: [rentBucket], accounts: [account], lines: [], futureIncome, selectedIncomeDate: "2026-12-17", asOfDate: "2026-12-17" })[0];
  assert.equal(preview.expectedPaychecksRemaining, 2);
  assert.equal(preview.projectedFundedAmountMinor, 131500);
});

test("physical transfers and spending commitments remain external actions", () => {
  assert.equal(executionForAllocationType("account_transfer"), "external_action");
  assert.equal(executionForAllocationType("everyday_spending"), "external_action");
  assert.equal(executionForAllocationType("external_commitment"), "external_action");
  assert.equal(executionForAllocationType("bucket_allocation"), "virtual_allocation");
  assert.equal(executionForAllocationType("unallocated_buffer"), "retained_cash");
});
