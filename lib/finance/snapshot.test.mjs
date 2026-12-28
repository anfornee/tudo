import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildFinancialSnapshot } from "./snapshot.ts";
import { readWithConsistentFinanceRevision } from "./snapshot-store.ts";
import { parseFinancialSnapshotOptions, validateFinancialSnapshot } from "./snapshot-validation.ts";

const instant = "2026-12-22T15:00:00.000Z";

function source() {
  const account = {
    id: "checking", name: "Example checking", type: "checking", currency: "USD",
    currentBalanceMinor: 200000, balanceAsOf: instant, lastReconciledAt: instant,
    isArchived: false, version: 3, createdAt: instant, updatedAt: instant,
  };
  const buckets = [
    {
      id: "rent", accountId: "checking", name: "Rent", purpose: "obligation",
      availabilityClass: "committed", currentAllocatedMinor: 131500,
      targetAmountMinor: 227500, targetDate: "2027-01-15", isArchived: false,
      version: 2, createdAt: instant, updatedAt: instant,
    },
    {
      id: "subscriptions", accountId: "checking", name: "Subscriptions", purpose: "obligation",
      availabilityClass: "committed", currentAllocatedMinor: 5100,
      targetAmountMinor: null, targetDate: null, isArchived: false,
      version: 2, createdAt: instant, updatedAt: instant,
    },
  ];
  const overviewAccount = {
    ...account,
    allocatedMinor: 136600,
    unallocatedMinor: 63400,
    isOverallocated: false,
    buckets,
  };
  const obligations = [
    {
      id: "rent-obligation", name: "Example rent", category: "housing", expectedAmountMinor: 227500,
      currency: "USD", amountCertainty: "fixed", recurrence: { type: "monthly", dayOfMonth: 15 },
      startDate: "2026-01-01", endDate: null, accountId: "checking", fundingBucketId: "rent",
      fundingPriority: 1, isAutopay: false, isSubscription: false, notificationsEnabled: true,
      isActive: true, notes: null, legacyBillId: null, version: 2, createdAt: instant, updatedAt: instant,
    },
    {
      id: "stream-a", name: "Example stream A", category: "entertainment", expectedAmountMinor: 3000,
      currency: "USD", amountCertainty: "fixed", recurrence: { type: "one_time", date: "2027-01-05" },
      startDate: "2027-01-05", endDate: null, accountId: "checking", fundingBucketId: "subscriptions",
      fundingPriority: 2, isAutopay: true, isSubscription: true, notificationsEnabled: false,
      isActive: true, notes: null, legacyBillId: null, version: 1, createdAt: instant, updatedAt: instant,
    },
    {
      id: "stream-b", name: "Example stream B", category: "entertainment", expectedAmountMinor: 3000,
      currency: "USD", amountCertainty: "fixed", recurrence: { type: "one_time", date: "2027-01-06" },
      startDate: "2027-01-06", endDate: null, accountId: "checking", fundingBucketId: "subscriptions",
      fundingPriority: 2, isAutopay: true, isSubscription: true, notificationsEnabled: false,
      isActive: true, notes: null, legacyBillId: null, version: 1, createdAt: instant, updatedAt: instant,
    },
  ];
  const schedule = {
    id: "paycheck", name: "Example paycheck", expectedAmountMinor: 193100, currency: "USD",
    destinationAccountId: "checking", recurrence: { type: "one_time", date: "2027-01-09" },
    startDate: "2027-01-09", endDate: null, isActive: true, notes: null, version: 1,
    createdAt: instant, updatedAt: instant,
  };
  const incomeOccurrence = {
    id: "paycheck_2027-01-09", scheduleId: "paycheck", sourceName: "Example paycheck",
    scheduledDate: "2027-01-09", expectedDate: "2027-01-09", expectedAmountMinor: 193100,
    templateExpectedAmountMinor: 193100, amountOverrideMinor: null, currency: "USD",
    destinationAccountId: "checking", status: "expected", receiptId: null, adjustmentNote: null,
    templateVersion: 1, version: 1, createdAt: instant, updatedAt: instant,
  };
  const plan = {
    id: "plan", sourceType: "expected_income", incomeOccurrenceId: incomeOccurrence.id, incomeReceiptId: null,
    sourceName: "Example paycheck", incomeDate: "2027-01-09", depositAccountId: "checking",
    amountMinor: 193100, currency: "USD", status: "planned",
    lines: [{
      id: "rent-line", type: "bucket_allocation", amountMinor: 96000, label: "Finish rent funding",
      bucketId: "rent", destinationAccountId: null, obligationOccurrenceId: "rent-obligation_2027-01-15",
      execution: "virtual_allocation",
    }],
    paycheckAllocatedMinor: 96000, releasedExistingMinor: 0, unallocatedMinor: 97100,
    sourceAccountVersion: 3, sourceBucketVersions: { rent: 2, subscriptions: 2 },
    sourceOccurrenceVersions: {}, notes: null, version: 1, plannedAt: instant,
    confirmedAt: null, cancelledAt: null, createdAt: instant, updatedAt: instant,
  };
  return {
    overview: {
      schemaVersion: 1, currency: "USD", revision: 18, updatedAt: instant, timeZone: "America/New_York",
      totals: { cashBalanceMinor: 200000, liabilityBalanceMinor: 0, allocatedMinor: 136600, unallocatedMinor: 63400 },
      accounts: [overviewAccount], archivedAccounts: [], warnings: [],
      obligationMetrics: { upcomingTotalMinor: 0, fundedAmountMinor: 0, remainingFundingMinor: 0, unpaidCount: 0, overdueCount: 0, dueWithin7DaysCount: 0, dueWithin14DaysCount: 0, dueWithin30DaysCount: 0, nextDueDate: null },
      upcomingObligations: [],
    },
    obligations,
    obligationOccurrences: [],
    incomeSchedules: [schedule],
    incomeOccurrences: [incomeOccurrence],
    incomeReceipts: [{
      id: "receipt", occurrenceId: "paycheck_2026-12-20", scheduleId: "paycheck", sourceName: "Example paycheck",
      actualAmountMinor: 193100, actualDate: "2026-12-20", destinationAccountId: "checking", notes: null,
      status: "active", correctionOfReceiptId: null, correctedByReceiptId: null,
      balanceEffect: "record_only", createdAt: instant,
    }],
    paycheckPlans: [plan],
  };
}

function options(overrides = {}) {
  return {
    asOfDate: "2026-12-23", dateFrom: "2026-12-23", dateTo: "2027-01-22",
    recentHistoryFrom: "2026-11-23", timeZone: "America/New_York",
    includeArchived: false, maxItemsPerSection: 250, ...overrides,
  };
}

function build(overrides = {}) {
  return buildFinancialSnapshot(source(), options(overrides), {
    snapshotId: "00000000-0000-4000-8000-000000000001",
    generatedAt: "2026-12-23T17:00:00.000Z",
  });
}

test("snapshot exposes exact money, a $960 rent shortfall, and expected income without double-counting cash", () => {
  const snapshot = build();
  assert.equal(validateFinancialSnapshot(snapshot), true);
  assert.equal(snapshot.summary.actual.totalCashAccountBalancesMinor, 200000);
  assert.equal(snapshot.summary.actual.recentReceivedIncomeMinor, 193100);
  assert.equal(snapshot.summary.projected.expectedUpcomingIncomeMinor, 193100);
  const rent = snapshot.obligations.find((item) => item.obligationId === "rent-obligation");
  assert.equal(rent.fundedAmountMinor, 131500);
  assert.equal(rent.fundingShortfallMinor, 96000);
  assert.equal(rent.expectedPaychecksRemainingBeforeDeadline, 1);
  assert.equal(snapshot.accounts[0].currentBalanceMinor, 200000);
  assert.equal(snapshot.income.received[0].balanceEffect, "record_only");
  const deposited = source();
  deposited.incomeReceipts[0].balanceEffect = "deposit";
  const depositedExport = buildFinancialSnapshot(deposited, options());
  assert.equal(depositedExport.income.received[0].balanceEffect, "deposit");
  assert.equal(depositedExport.summary.actual.totalCashAccountBalancesMinor, 200000);
  assert.equal(depositedExport.spending.netMinor, 0);
  assert.equal(depositedExport.warnings.some(row => row.section === "receivedIncome"), false);
  depositedExport.income.received[0].balanceEffect = "unspecified";
  assert.equal(validateFinancialSnapshot(depositedExport), false);
});

test("shared bucket funding uses each minor unit once in deterministic due-date order", () => {
  const snapshot = build();
  const first = snapshot.obligations.find((item) => item.obligationId === "stream-a");
  const second = snapshot.obligations.find((item) => item.obligationId === "stream-b");
  assert.equal(first.fundedAmountMinor, 3000);
  assert.equal(second.fundedAmountMinor, 2100);
  assert.equal(first.fundedAmountMinor + second.fundedAmountMinor, 5100);
});

test("hypothetical paycheck allocations remain proposed and preserve actual bucket balances", () => {
  const snapshot = build();
  assert.equal(snapshot.savingsBuckets.find((bucket) => bucket.id === "rent").currentAllocatedBalanceMinor, 131500);
  assert.equal(snapshot.paycheckPlans[0].proposedAllocations[0].effectStatus, "proposed");
  assert.equal(snapshot.paycheckPlans[0].confirmedVirtualAllocationsMinor, 0);
  assert.equal(snapshot.paycheckPlans[0].fundingPreview.obligationCountImproved > 0, true);
});

test("snapshot marks overallocations, stale reconciliations, unsupported capabilities, and truncation", () => {
  const input = source();
  input.overview.accounts[0].currentBalanceMinor = 100000;
  input.overview.accounts[0].unallocatedMinor = -36600;
  input.overview.accounts[0].isOverallocated = true;
  input.overview.accounts[0].lastReconciledAt = "2026-10-01T12:00:00.000Z";
  input.overview.totals.cashBalanceMinor = 100000;
  input.overview.totals.unallocatedMinor = -36600;
  const snapshot = buildFinancialSnapshot(input, options({ maxItemsPerSection: 1 }), {
    snapshotId: "00000000-0000-4000-8000-000000000002", generatedAt: "2026-12-23T17:00:00.000Z",
  });
  assert(snapshot.warnings.some((warning) => warning.code === "account_overallocated"));
  assert(snapshot.warnings.some((warning) => warning.code === "stale_account_reconciliation"));
  assert(snapshot.metadata.truncatedSections.includes("obligations"));
  assert.equal(snapshot.metadata.coverage.transactions, "unsupported");
  assert(snapshot.limitations.some((limitation) => limitation.code === "no_general_transaction_history"));
});

test("snapshot excludes infrastructure and authentication fields", () => {
  const serialized = JSON.stringify(build());
  for (const forbidden of ["accountNumber", "accessToken", "refreshToken", "firebaseUid", "firestorePath", "credentials"]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("consistent reads retry after a concurrent finance revision change", async () => {
  const revisions = [7, 8, 8, 8];
  let loads = 0;
  const result = await readWithConsistentFinanceRevision(
    async () => revisions.shift(),
    async () => ({ revision: ++loads === 1 ? 7 : 8, value: `read-${loads}` }),
  );
  assert.equal(result.attempts, 2);
  assert.equal(result.value, "read-2");
});

test("representative synthetic fixture satisfies the runtime snapshot schema", async () => {
  const fixture = JSON.parse(await readFile(new URL("./fixtures/financial-snapshot.v3.synthetic.json", import.meta.url), "utf8"));
  assert.equal(validateFinancialSnapshot(fixture), true);
});

test("snapshot options enforce date, timezone, and result-size bounds", () => {
  const parsed = parseFinancialSnapshotOptions("https://example.test/api/finance/snapshot?asOf=2026-12-23&from=2026-12-23&to=2027-01-22&historyFrom=2026-11-23&timeZone=America%2FNew_York&limit=50&archived=true");
  assert.equal(parsed.maxItemsPerSection, 50);
  assert.equal(parsed.includeArchived, true);
  assert.throws(() => parseFinancialSnapshotOptions("https://example.test/api/finance/snapshot?from=2026-01-01&to=2027-01-03"), /366 days/);
  assert.throws(() => parseFinancialSnapshotOptions("https://example.test/api/finance/snapshot?timeZone=Not%2FAZone"), /time zone/i);
  assert.throws(() => parseFinancialSnapshotOptions("https://example.test/api/finance/snapshot?limit=501"), /between 1 and 500/);
});

test("reporting date filters keep out-of-range projections out of the snapshot", () => {
  const snapshot = build({ dateTo: "2027-01-04" });
  assert.equal(snapshot.obligations.length, 0);
  assert.equal(snapshot.income.expected.length, 0);
  assert.equal(snapshot.summary.projected.expectedUpcomingIncomeMinor, 0);
});

test("v3 spending is complete within bounds, private and validated against exported cents", () => {
  const records = [
    { id: "later", date: "2027-01-01", kind: "refund", minor: 201 },
    { id: "earlier", date: "2026-12-23", kind: "expense", minor: 1100 },
    { id: "excluded", date: "2026-12-22", kind: "expense", minor: 4000 },
  ].map(item => ({ ...item, category: "old", description: "Bakery", notes: "private", tags: ["private"], accountId: "private" }));
  const input = { ...source(), spending: { entries: records, categories: [
    { id: "old", name: "Old", archived: true, color: "#123456", icon: "O" },
  ] } };
  const snapshot = buildFinancialSnapshot(input, options());
  assert.equal(snapshot.schemaVersion, "3.0.0");
  assert.equal(snapshot.metadata.coverage.spendingAnalytics, "supported");
  assert.equal(snapshot.spending.count, 2);
  assert.equal(snapshot.spending.entries[0].posting, "unposted");
  assert.equal(snapshot.spending.entries[0].postedAccountId, null);
  assert.equal(snapshot.spending.entries[0].balanceEffectMinor, 0);
  input.spending.entries[0].postedAccountId = "checking";
  input.spending.entries[0].accountId = "checking";
  input.spending.entries[0].effectMinor = 201;
  const posted = buildFinancialSnapshot(input, options());
  assert.equal(posted.spending.entries[0].postedAccountId, "checking");
  assert.equal(posted.spending.entries[0].balanceEffectMinor, 201);
  assert.equal(posted.spending.netMinor, snapshot.spending.netMinor);
  assert.deepEqual(posted.summary, snapshot.summary);
  assert.deepEqual(posted.accounts, snapshot.accounts);
  for (const patch of [{ posting: "unposted" }, { postedAccountId: null }, { balanceEffectMinor: -201 }, { postedAccountId: "missing" },
    { balanceEffectMinor: 0 }, { tags: ["private"] }, { accountId: "legacy" }]) {
    const modified = structuredClone(posted);
    Object.assign(modified.spending.entries[0], patch);
    assert.equal(validateFinancialSnapshot(modified), false);
  }
  const hidden = structuredClone(input);
  hidden.overview.accounts[0].isArchived = true;
  const omitted = buildFinancialSnapshot(hidden, options());
  assert.equal(omitted.spending.entries[0].posting, "posted");
  assert.equal(omitted.spending.entries[0].postedAccountId, null);
  assert.equal(omitted.spending.entries[0].balanceEffectMinor, 201);
  assert.deepEqual(snapshot.spending.monthly.map(item => item.netMinor), [1100, -201]);
  assert.equal(snapshot.spending.netMinor, 899);
  assert.equal(snapshot.spending.byCategory[0].netMinor, 899);
  assert.equal(JSON.stringify(snapshot.spending).includes("private"), false);
  assert.equal(validateFinancialSnapshot(JSON.parse(JSON.stringify(snapshot))), true);
  for (const patch of [{ amountMinor: 1.5 }, { currency: "EUR" }, { date: "2026-02-30" }, { notes: "secret" }]) {
    const modified = structuredClone(snapshot);
    Object.assign(modified.spending.entries[0], patch);
    assert.equal(validateFinancialSnapshot(modified), false);
  }
  snapshot.spending.netMinor++;
  assert.equal(validateFinancialSnapshot(snapshot), false);
  const limited = buildFinancialSnapshot(input, options({ maxItemsPerSection: 1 }));
  assert.equal(limited.spending.count, 1);
  assert.equal(limited.spending.netMinor, -201);
  assert(limited.metadata.truncatedSections.includes("spendingAnalytics"));
  assert.equal(limited.spending.truncated, true);
});
