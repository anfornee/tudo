import assert from "node:assert/strict";
import test from "node:test";

import { calculateFinanceOverview } from "./calculations.ts";

const timestamp = "2026-12-17T12:00:00.000Z";
const account = (id, name, type, balance) => ({
  id, name, type, currency: "USD", currentBalanceMinor: balance,
  balanceAsOf: timestamp, lastReconciledAt: timestamp, isArchived: false,
  version: 1, createdAt: timestamp, updatedAt: timestamp,
});
const bucket = (id, accountId, name, amount) => ({
  id, accountId, name, purpose: "reserve", availabilityClass: "committed",
  currentAllocatedMinor: amount, targetAmountMinor: null, targetDate: null,
  isArchived: false, version: 1, createdAt: timestamp, updatedAt: timestamp,
});
test("virtual buckets partition a physical balance without inflating it", () => {
  const overview = calculateFinanceOverview(
    [account("savings", "Savings", "savings", 100000)],
    [
      bucket("rent", "savings", "Rent", 40000),
      bucket("insurance", "savings", "Insurance", 20000),
      bucket("vacation", "savings", "Vacation", 15000),
      bucket("maintenance", "savings", "Vehicle maintenance", 10000),
    ],
    { revision: 5, updatedAt: timestamp },
  );
  assert.equal(overview.totals.cashBalanceMinor, 100000);
  assert.equal(overview.totals.allocatedMinor, 85000);
  assert.equal(overview.totals.unallocatedMinor, 15000);
  assert.equal(overview.accounts[0].buckets.length, 4);
});
test("liabilities remain separate from cash and allocations", () => {
  const overview = calculateFinanceOverview([
    account("checking", "Checking", "checking", 25000),
    account("card", "Card", "credit_card", 12000),
  ], []);
  assert.equal(overview.totals.cashBalanceMinor, 25000);
  assert.equal(overview.totals.liabilityBalanceMinor, 12000);
  assert.equal(overview.totals.unallocatedMinor, 25000);
});
test("reconciliation shortfalls stay visible instead of changing allocations", () => {
  const overview = calculateFinanceOverview(
    [account("savings", "Savings", "savings", 80000)],
    [bucket("rent", "savings", "Rent", 85000)],
  );
  assert.equal(overview.accounts[0].unallocatedMinor, -5000);
  assert.equal(overview.accounts[0].allocatedMinor, 85000);
  assert.deepEqual(overview.warnings.map((warning) => warning.code), ["account_overallocated"]);
});
