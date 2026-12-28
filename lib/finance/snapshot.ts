import { spendingSnapshot, type SpendingSource } from "./spending-snapshot.ts";
import { randomUUID } from "node:crypto";

import { calculateObligationFunding } from "./obligation-calculations.ts";
import {
  calendarDateInTimeZone,
  calendarDayDifference,
  generateOccurrenceDates,
  occurrenceDocumentId,
} from "./obligation-dates.ts";
import { generateIncomeOccurrenceDates, incomeOccurrenceDocumentId } from "./income-dates.ts";
import { assertMinorUnits } from "./money.ts";
import { buildPaycheckFundingPreview } from "./paycheck-calculations.ts";
import {
  financialSnapshotSchemaVersion,
  type FinancialSnapshot,
  type FinancialSnapshotOptions,
  type SnapshotNotice,
  type SnapshotSection,
} from "./snapshot-types.ts";
import { assertValidFinancialSnapshot } from "./snapshot-validation.ts";
import type {
  FinanceIncomeOccurrence,
  FinanceIncomeReceipt,
  FinanceIncomeSchedule,
  FinanceObligation,
  FinanceOverview,
  ObligationOccurrence,
  PaycheckPlan,
} from "./types.ts";

export interface FinancialSnapshotSource {
  spending?: SpendingSource;
  overview: FinanceOverview;
  obligations: FinanceObligation[];
  obligationOccurrences: ObligationOccurrence[];
  incomeSchedules: FinanceIncomeSchedule[];
  incomeOccurrences: FinanceIncomeOccurrence[];
  incomeReceipts: FinanceIncomeReceipt[];
  paycheckPlans: PaycheckPlan[];
  truncatedSections?: SnapshotSection[];
}

export interface FinancialSnapshotBuildContext {
  generatedAt?: string;
  snapshotId?: string;
  consistencyAttempts?: number;
}

function checkedSum(values: readonly number[]) {
  return assertMinorUnits(values.reduce((total, value) => total + assertMinorUnits(value), 0));
}

function projectedObligationOccurrence(obligation: FinanceObligation, dueDate: string): ObligationOccurrence {
  return {
    id: occurrenceDocumentId(obligation.id, dueDate),
    obligationId: obligation.id,
    obligationName: obligation.name,
    category: obligation.category,
    dueDate,
    expectedAmountMinor: obligation.expectedAmountMinor,
    templateExpectedAmountMinor: obligation.expectedAmountMinor,
    amountOverrideMinor: null,
    currency: "USD",
    accountId: obligation.accountId,
    fundingBucketId: obligation.fundingBucketId,
    fundingPriority: obligation.fundingPriority,
    status: "expected",
    actualPaymentMinor: null,
    paidDate: null,
    paymentNote: null,
    paymentSource: null,
    templateVersion: obligation.version,
    version: 0,
    createdAt: obligation.updatedAt,
    updatedAt: obligation.updatedAt,
  };
}

function projectedIncomeOccurrence(schedule: FinanceIncomeSchedule, scheduledDate: string): FinanceIncomeOccurrence {
  return {
    id: incomeOccurrenceDocumentId(schedule.id, scheduledDate),
    scheduleId: schedule.id,
    sourceName: schedule.name,
    scheduledDate,
    expectedDate: scheduledDate,
    expectedAmountMinor: schedule.expectedAmountMinor,
    templateExpectedAmountMinor: schedule.expectedAmountMinor,
    amountOverrideMinor: null,
    currency: "USD",
    destinationAccountId: schedule.destinationAccountId,
    status: "expected",
    receiptId: null,
    adjustmentNote: null,
    templateVersion: schedule.version,
    version: 0,
    createdAt: schedule.updatedAt,
    updatedAt: schedule.updatedAt,
  };
}

function mergeObligationOccurrences(source: FinancialSnapshotSource, options: FinancialSnapshotOptions) {
  const stored = new Map(source.obligationOccurrences.map((item) => [item.id, item]));
  const projected = source.obligations.filter((item) => item.isActive).flatMap((obligation) =>
    generateOccurrenceDates(obligation.recurrence, obligation.startDate, obligation.endDate, options.dateFrom, options.dateTo)
      .map((dueDate) => projectedObligationOccurrence(obligation, dueDate)));
  const combined = new Map(projected.map((item) => [item.id, item]));
  source.obligationOccurrences.forEach((item) => combined.set(item.id, item));
  return [...combined.values()]
    .filter((item) => item.dueDate <= options.dateTo
      && (item.dueDate >= options.dateFrom || (item.status === "expected" && item.dueDate < options.asOfDate)))
    .sort((first, second) => first.dueDate.localeCompare(second.dueDate)
      || first.fundingPriority - second.fundingPriority || first.id.localeCompare(second.id))
    .map((item) => ({ item, source: stored.has(item.id) ? "stored_occurrence" as const : "projected_from_schedule" as const }));
}

function mergeIncomeOccurrences(source: FinancialSnapshotSource, options: FinancialSnapshotOptions) {
  const stored = new Map(source.incomeOccurrences.map((item) => [item.id, item]));
  const projected = source.incomeSchedules.filter((item) => item.isActive).flatMap((schedule) =>
    generateIncomeOccurrenceDates(schedule.recurrence, schedule.startDate, schedule.endDate, options.dateFrom, options.dateTo)
      .map((date) => projectedIncomeOccurrence(schedule, date)));
  const combined = new Map(projected.map((item) => [item.id, item]));
  source.incomeOccurrences.forEach((item) => combined.set(item.id, item));
  return [...combined.values()]
    .filter((item) => item.expectedDate >= options.dateFrom && item.expectedDate <= options.dateTo)
    .sort((first, second) => first.expectedDate.localeCompare(second.expectedDate)
      || first.sourceName.localeCompare(second.sourceName) || first.id.localeCompare(second.id))
    .map((item) => ({ item, source: stored.has(item.id) ? "stored_occurrence" as const : "projected_from_schedule" as const }));
}

function activePlans(source: FinancialSnapshotSource, options: FinancialSnapshotOptions) {
  return source.paycheckPlans.filter((plan) => plan.status === "draft" || plan.status === "planned"
    || plan.incomeDate >= options.recentHistoryFrom || plan.updatedAt.slice(0, 10) >= options.recentHistoryFrom)
    .sort((first, second) => second.incomeDate.localeCompare(first.incomeDate)
      || second.updatedAt.localeCompare(first.updatedAt) || first.id.localeCompare(second.id));
}

function sectioned<T>(items: readonly T[], section: SnapshotSection, limit: number, truncated: Set<SnapshotSection>) {
  if (items.length > limit) truncated.add(section);
  return items.slice(0, limit);
}

export function buildFinancialSnapshot(
  source: FinancialSnapshotSource,
  options: FinancialSnapshotOptions,
  context: FinancialSnapshotBuildContext = {},
): FinancialSnapshot {
  const generatedAt = context.generatedAt ?? new Date().toISOString();
  const snapshotId = context.snapshotId ?? randomUUID();
  const accounts = [...source.overview.accounts, ...source.overview.archivedAccounts];
  const includedAccounts = accounts.filter((account) => options.includeArchived || !account.isArchived);
  const allBuckets = accounts.flatMap((account) => account.buckets);
  const includedBuckets = allBuckets.filter((bucket) => options.includeArchived || !bucket.isArchived);
  const obligationSources = mergeObligationOccurrences(source, options);
  const funded = calculateObligationFunding(
    obligationSources.map(({ item }) => item),
    allBuckets,
    accounts,
    options.asOfDate,
  );
  const occurrenceSource = new Map(obligationSources.map(({ item, source: itemSource }) => [item.id, itemSource]));
  const incomeSources = mergeIncomeOccurrences(source, options);
  const currentExpectedIncome = incomeSources.map(({ item }) => item).filter((item) => item.status === "expected");
  const receiptItems = source.incomeReceipts
    .filter((item) => item.actualDate >= options.recentHistoryFrom && item.actualDate <= options.asOfDate)
    .sort((first, second) => second.actualDate.localeCompare(first.actualDate) || second.createdAt.localeCompare(first.createdAt));
  const plans = activePlans(source, options);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const scheduleById = new Map(source.incomeSchedules.map((schedule) => [schedule.id, schedule]));
  const linkedObligations = new Map<string, string[]>();
  for (const obligation of source.obligations) {
    if (!obligation.fundingBucketId) continue;
    const existing = linkedObligations.get(obligation.fundingBucketId) ?? [];
    existing.push(obligation.id);
    linkedObligations.set(obligation.fundingBucketId, existing);
  }
  const basePreview = buildPaycheckFundingPreview({
    obligations: funded,
    buckets: allBuckets,
    accounts,
    lines: [],
    futureIncome: currentExpectedIncome,
    selectedIncomeDate: options.asOfDate,
    asOfDate: options.asOfDate,
  });
  const paychecksRemaining = new Map(basePreview.map((item) => [item.id, item.expectedPaychecksRemaining]));
  const truncated = new Set(source.truncatedSections ?? []);

  const accountOutput = includedAccounts.map((account) => ({
    id: account.id,
    name: account.name,
    accountType: account.type,
    currentBalanceMinor: account.currentBalanceMinor,
    balanceAsOf: account.balanceAsOf,
    lastReconciliationAt: account.lastReconciledAt,
    allocatedBalanceMinor: account.allocatedMinor,
    unallocatedBalanceMinor: account.unallocatedMinor,
    allocationDiscrepancyMinor: account.isOverallocated ? Math.abs(account.unallocatedMinor) : 0,
    warnings: account.isOverallocated ? ["Virtual allocations exceed the current account balance."] : [],
    status: account.isArchived ? "archived" as const : "active" as const,
  }));
  const bucketOutput = includedBuckets.map((bucket) => ({
    id: bucket.id,
    name: bucket.name,
    associatedAccountId: bucket.accountId,
    purpose: bucket.purpose,
    availabilityClass: bucket.availabilityClass,
    currentAllocatedBalanceMinor: bucket.currentAllocatedMinor,
    linkedObligationIds: [...(linkedObligations.get(bucket.id) ?? [])].sort(),
    targetAmountMinor: bucket.targetAmountMinor,
    targetDate: bucket.targetDate,
    status: bucket.isArchived ? "archived" as const : "active" as const,
  }));
  const obligationOutput = funded.map((item) => ({
    occurrenceId: item.id,
    obligationId: item.obligationId,
    name: item.obligationName,
    category: item.category,
    expectedAmountMinor: item.expectedAmountMinor,
    actualPaymentAmountMinor: item.actualPaymentMinor,
    dueDate: item.dueDate,
    associatedFundingBucketId: item.fundingBucketId,
    fundedAmountMinor: item.fundedAmountMinor,
    fundingShortfallMinor: item.remainingFundingMinor,
    fundingPercent: item.fundingPercent,
    paymentStatus: item.status,
    displayStatus: item.displayStatus,
    fundingStatus: item.fundingStatus,
    expectedPaychecksRemainingBeforeDeadline: paychecksRemaining.get(item.id) ?? 0,
    source: occurrenceSource.get(item.id) ?? "stored_occurrence" as const,
    paymentFactEffect: item.paymentSource === "external_fact" ? "external_fact_only" as const : "none" as const,
  }));
  const scheduleOutput = source.incomeSchedules.filter((schedule) => schedule.isActive).map((schedule) => ({
    id: schedule.id,
    name: schedule.name,
    expectedAmountMinor: schedule.expectedAmountMinor,
    destinationAccountId: schedule.destinationAccountId,
    recurrence: schedule.recurrence,
    startDate: schedule.startDate,
    endDate: schedule.endDate,
    status: "active" as const,
  })).sort((first, second) => first.name.localeCompare(second.name) || first.id.localeCompare(second.id));
  const expectedOutput = incomeSources.map(({ item, source: itemSource }) => ({
    occurrenceId: item.id,
    scheduleId: item.scheduleId,
    name: item.sourceName,
    scheduledDate: item.scheduledDate,
    expectedDate: item.expectedDate,
    expectedAmountMinor: item.expectedAmountMinor,
    destinationAccountId: item.destinationAccountId,
    occurrenceStatus: item.status,
    manualDateOverride: item.expectedDate !== item.scheduledDate,
    manualAmountOverrideMinor: item.amountOverrideMinor,
    manualDestinationAccountOverride: scheduleById.get(item.scheduleId)?.destinationAccountId !== item.destinationAccountId,
    source: itemSource,
  }));
  const receivedOutput = receiptItems.map((receipt) => ({
    receiptId: receipt.id,
    occurrenceId: receipt.occurrenceId,
    scheduleId: receipt.scheduleId,
    name: receipt.sourceName,
    actualReceivedAmountMinor: receipt.actualAmountMinor,
    actualReceiptDate: receipt.actualDate,
    destinationAccountId: receipt.destinationAccountId,
    receiptStatus: receipt.status,
    correctionOfReceiptId: receipt.correctionOfReceiptId,
    balanceEffect: receipt.balanceEffect,
  }));
  const paycheckOutput = plans.map((plan) => {
    const depositAccount = accountById.get(plan.depositAccountId);
    const isProposal = plan.status === "draft" || plan.status === "planned";
    const bucketAllocations = plan.lines.filter((line) => line.type === "bucket_allocation");
    const bucketReleases = plan.lines.filter((line) => line.type === "bucket_release");
    const preview = isProposal ? buildPaycheckFundingPreview({
      obligations: funded,
      buckets: allBuckets,
      accounts,
      lines: plan.lines,
      futureIncome: currentExpectedIncome,
      selectedIncomeDate: plan.incomeDate,
      asOfDate: options.asOfDate,
    }) : null;
    const projectedRequirement = preview
      ? checkedSum(preview.filter((item) => item.status === "expected").map((item) => item.projectedRemainingFundingMinor))
      : null;
    const virtualDelta = checkedSum(bucketAllocations.map((line) => line.amountMinor))
      - checkedSum(bucketReleases.map((line) => line.amountMinor));
    return {
      id: plan.id,
      associatedIncomeOccurrenceId: plan.incomeOccurrenceId,
      planStatus: plan.status,
      sourceType: plan.sourceType,
      incomeAmountMinor: plan.amountMinor,
      incomeDate: plan.incomeDate,
      depositAccountId: plan.depositAccountId,
      proposedAllocations: plan.lines.map((line) => ({
        lineId: line.id,
        type: line.type,
        amountMinor: line.amountMinor,
        label: line.label,
        bucketId: line.bucketId,
        destinationAccountId: line.destinationAccountId,
        obligationOccurrenceId: line.obligationOccurrenceId,
        execution: line.execution,
        effectStatus: plan.status !== "confirmed" ? "proposed" as const
          : line.execution === "virtual_allocation" ? "applied_virtual_allocation" as const
          : "recorded_intention_only" as const,
      })),
      confirmedVirtualAllocationsMinor: plan.status === "confirmed" ? checkedSum(bucketAllocations.map((line) => line.amountMinor)) : 0,
      confirmedVirtualReleasesMinor: plan.status === "confirmed" ? checkedSum(bucketReleases.map((line) => line.amountMinor)) : 0,
      externalTransferIntentionsMinor: checkedSum(plan.lines.filter((line) => line.type === "account_transfer").map((line) => line.amountMinor)),
      externalSpendingCommitmentsMinor: checkedSum(plan.lines.filter((line) => line.type === "everyday_spending" || line.type === "external_commitment").map((line) => line.amountMinor)),
      remainingUnallocatedIncomeMinor: plan.unallocatedMinor,
      projectedDepositAccountUnallocatedMinor: depositAccount
        ? plan.status === "cancelled" || plan.status === "confirmed"
          ? depositAccount.unallocatedMinor
          : plan.sourceType === "expected_income" ? plan.unallocatedMinor : depositAccount.unallocatedMinor - virtualDelta
        : null,
      fundingPreview: preview && projectedRequirement !== null ? {
        basis: "current_financial_state" as const,
        obligationCountImproved: preview.filter((item) => item.projectedRemainingFundingMinor < item.remainingFundingMinor).length,
        projectedRemainingRequirementMinor: projectedRequirement,
      } : null,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      plannedAt: plan.plannedAt,
      confirmedAt: plan.confirmedAt,
    };
  });

  for (const [section, length] of [
    ["accounts", accountOutput.length],
    ["savingsBuckets", bucketOutput.length],
    ["obligations", obligationOutput.length],
    ["incomeSchedules", scheduleOutput.length],
    ["expectedIncome", expectedOutput.length],
    ["receivedIncome", receivedOutput.length],
    ["paycheckPlans", paycheckOutput.length],
  ] as const) {
    if (length > options.maxItemsPerSection) truncated.add(section);
  }

  const warnings: SnapshotNotice[] = [];
  for (const account of includedAccounts.filter((item) => !item.isArchived)) {
    const reconciledDate = calendarDateInTimeZone(new Date(account.lastReconciledAt), options.timeZone);
    if (calendarDayDifference(reconciledDate, options.asOfDate) > 30) warnings.push({
      code: "stale_account_reconciliation", severity: "warning", section: "accounts", entityId: account.id,
      message: `${account.name} was last reconciled more than 30 days before the financial as-of date.`,
    });
    if (account.isOverallocated) warnings.push({
      code: "account_overallocated", severity: "critical", section: "accounts", entityId: account.id,
      message: `${account.name} has virtual allocations above its reconciled balance.`,
    });
  }
  for (const item of funded.filter((occurrence) => occurrence.status === "expected")) {
    if (item.displayStatus === "overdue") warnings.push({
      code: "overdue_obligation", severity: "critical", section: "obligations", entityId: item.id,
      message: `${item.obligationName} is overdue and is not recorded as paid.`,
    });
    if (!item.fundingBucketId) warnings.push({
      code: "obligation_without_funding_bucket", severity: "warning", section: "obligations", entityId: item.id,
      message: `${item.obligationName} has no associated funding bucket.`,
    });
    else if (item.remainingFundingMinor > 0) warnings.push({
      code: "underfunded_obligation", severity: "warning", section: "obligations", entityId: item.id,
      message: `${item.obligationName} has a remaining funding requirement of ${item.remainingFundingMinor} minor units.`,
    });
  }
  if (!scheduleOutput.length) warnings.push({
    code: "missing_expected_income_schedules", severity: "warning", section: "incomeSchedules", entityId: null,
    message: "No active expected-income schedule is available for this snapshot.",
  });
  if (receiptItems.some((item) => item.status === "active" && item.balanceEffect !== "deposit")) warnings.push({
    code: "received_income_balance_reconciliation_unknown", severity: "info", section: "receivedIncome", entityId: null,
    message: "Some income was recorded without posting. Check whether the account already includes it.",
  });
  if (funded.some((item) => item.paymentSource === "external_fact")) warnings.push({
    code: "external_payment_reconciliation_unknown", severity: "info", section: "obligations", entityId: null,
    message: "External payment facts do not automatically change account balances or release bucket allocations; reconciliation status is unknown.",
  });
  for (const plan of plans.filter((item) => item.status === "draft" || item.status === "planned")) {
    const updatedDate = calendarDateInTimeZone(new Date(plan.updatedAt), options.timeZone);
    if (calendarDayDifference(updatedDate, options.asOfDate) > 14) warnings.push({
      code: "stale_paycheck_plan", severity: "warning", section: "paycheckPlans", entityId: plan.id,
      message: `Paycheck plan ${plan.id} has not been updated for more than 14 days.`,
    });
  }
  const spending = spendingSnapshot(source.spending ?? { entries: [], categories: [] }, {
    ...options, accounts: accountOutput.slice(0, options.maxItemsPerSection),
  });
  if (spending.truncated) truncated.add("spendingAnalytics");
  if (truncated.size) warnings.push({
    code: "snapshot_results_truncated", severity: "warning", section: "accounts", entityId: null,
    message: "One or more snapshot sections were truncated at the configured result limit; inspect metadata.truncatedSections.",
  });

  const unsupported: SnapshotSection[] = ["transactions", "budgets", "debtDetails"];
  const coverage = {
    accounts: "supported", savingsBuckets: "supported", obligations: "supported",
    incomeSchedules: "supported", expectedIncome: "supported", receivedIncome: "supported",
    paycheckPlans: "supported", transactions: "unsupported", spendingAnalytics: "supported",
    budgets: "unsupported", debtDetails: "unsupported",
  } as const;
  const expectedUnpaid = funded.filter((item) => item.status === "expected");
  const overdue = expectedUnpaid.filter((item) => item.displayStatus === "overdue");
  const activeAssetBuckets = includedBuckets.filter((bucket) => !bucket.isArchived);
  const snapshot: FinancialSnapshot = {
    spending,
    schemaVersion: financialSnapshotSchemaVersion,
    metadata: {
      snapshotId,
      generatedAt,
      financialAsOfDate: options.asOfDate,
      userTimeZone: options.timeZone,
      currency: "USD",
      monetaryRepresentation: { type: "integer_minor_units", minorUnitName: "cent", minorUnitsPerMajorUnit: 100 },
      requestedRange: {
        dateFrom: options.dateFrom, dateTo: options.dateTo, recentHistoryFrom: options.recentHistoryFrom,
        includeArchived: options.includeArchived, maxItemsPerSection: options.maxItemsPerSection,
      },
      financialStateVersion: source.overview.revision,
      financialStateUpdatedAt: source.overview.updatedAt,
      consistency: { strategy: "finance_revision_retry", attempts: context.consistencyAttempts ?? 1, internallyConsistent: true },
      coverage,
      truncatedSections: [...truncated].sort(),
      omittedSections: unsupported,
    },
    summary: {
      actual: {
        totalCashAccountBalancesMinor: source.overview.totals.cashBalanceMinor,
        totalLiabilityBalancesMinor: source.overview.totals.liabilityBalanceMinor,
        totalAllocatedFundsMinor: source.overview.totals.allocatedMinor,
        totalCommittedAllocationsMinor: checkedSum(activeAssetBuckets.filter((bucket) => bucket.availabilityClass === "committed").map((bucket) => bucket.currentAllocatedMinor)),
        totalDiscretionaryAllocationsMinor: checkedSum(activeAssetBuckets.filter((bucket) => bucket.availabilityClass === "discretionary").map((bucket) => bucket.currentAllocatedMinor)),
        totalUnallocatedCashMinor: source.overview.totals.unallocatedMinor,
        totalOverallocationDiscrepancyMinor: checkedSum(source.overview.accounts.filter((account) => account.isOverallocated).map((account) => Math.abs(account.unallocatedMinor))),
        recentReceivedIncomeMinor: checkedSum(receiptItems.filter((receipt) => receipt.status === "active").map((receipt) => receipt.actualAmountMinor)),
      },
      projected: {
        upcomingObligationTotalMinor: checkedSum(expectedUnpaid.map((item) => item.expectedAmountMinor)),
        fundedObligationTotalMinor: checkedSum(expectedUnpaid.map((item) => item.fundedAmountMinor)),
        remainingObligationFundingRequirementMinor: checkedSum(expectedUnpaid.map((item) => item.remainingFundingMinor)),
        overdueObligationCount: overdue.length,
        overdueObligationTotalMinor: checkedSum(overdue.map((item) => item.expectedAmountMinor)),
        expectedUpcomingIncomeMinor: checkedSum(currentExpectedIncome.map((item) => item.expectedAmountMinor)),
      },
      interpretation: "Unallocated cash is not labeled safe discretionary spending. Expected income and proposed plans do not change actual balances or bucket allocations.",
    },
    accounts: sectioned(accountOutput, "accounts", options.maxItemsPerSection, truncated),
    savingsBuckets: sectioned(bucketOutput, "savingsBuckets", options.maxItemsPerSection, truncated),
    obligations: sectioned(obligationOutput, "obligations", options.maxItemsPerSection, truncated),
    income: {
      schedules: sectioned(scheduleOutput, "incomeSchedules", options.maxItemsPerSection, truncated),
      expected: sectioned(expectedOutput, "expectedIncome", options.maxItemsPerSection, truncated),
      received: sectioned(receivedOutput, "receivedIncome", options.maxItemsPerSection, truncated),
    },
    paycheckPlans: sectioned(paycheckOutput, "paycheckPlans", options.maxItemsPerSection, truncated),
    warnings,
    limitations: [
      { code: "no_general_transaction_history", section: "transactions", description: "Tudo does not yet store a comprehensive normalized transaction ledger." },
      { code: "manual_spending", section: "spendingAnalytics", description: "Posted effects are already in current balances. Totals cover included rows only. Account links are limited to included accounts. Historical labels, tags and notes are excluded." },
      { code: "no_budget_model", section: "budgets", description: "Tudo does not yet store budget period targets." },
      { code: "no_debt_detail_model", section: "debtDetails", description: "Liability account balances are available, but APR, payoff terms, and principal-versus-interest detail are not stored." },
      { code: "external_fact_reconciliation_not_provable", section: "accounts", description: "The current model cannot reliably prove that every external income or payment fact is reflected in a later account reconciliation." },
      { code: "paycheck_external_actions_not_verified", section: "paycheckPlans", description: "Confirming a paycheck plan applies virtual bucket changes only; transfer and spending lines remain unverified intentions." },
      { code: "occurrences_projected_without_writes", section: "obligations", description: "Missing scheduled occurrences in the requested range are projected in memory from current templates so snapshot generation remains side-effect free." },
    ],
  };
  snapshot.metadata.truncatedSections = [...truncated].sort();
  assertValidFinancialSnapshot(snapshot);
  return snapshot;
}
