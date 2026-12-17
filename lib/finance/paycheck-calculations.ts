import { calculateObligationFunding } from "./obligation-calculations.ts";
import { assertMinorUnits } from "./money.ts";
import type {
  FinanceAccount,
  FinanceBucket,
  FinanceIncomeOccurrence,
  ObligationFundingStatus,
  ObligationFundingView,
  PaycheckAllocationType,
  PaycheckObligationPreview,
  PaycheckPlanLine,
} from "./types.ts";

export const paycheckAllocationTypes = [
  "bucket_allocation",
  "bucket_release",
  "account_transfer",
  "everyday_spending",
  "external_commitment",
  "unallocated_buffer",
] as const satisfies readonly PaycheckAllocationType[];

export function executionForAllocationType(type: PaycheckAllocationType): PaycheckPlanLine["execution"] {
  if (type === "bucket_allocation" || type === "bucket_release") return "virtual_allocation";
  if (type === "unallocated_buffer") return "retained_cash";
  return "external_action";
}

export function calculatePaycheckPlanTotals(amountMinor: number, lines: readonly PaycheckPlanLine[]) {
  assertMinorUnits(amountMinor, { positive: true });
  const releasedExistingMinor = lines
    .filter((line) => line.type === "bucket_release")
    .reduce((sum, line) => sum + assertMinorUnits(line.amountMinor, { positive: true }), 0);
  const proposedUsesMinor = lines
    .filter((line) => line.type !== "bucket_release")
    .reduce((sum, line) => sum + assertMinorUnits(line.amountMinor, { positive: true }), 0);
  const paycheckAllocatedMinor = Math.max(0, proposedUsesMinor - releasedExistingMinor);
  const unallocatedMinor = amountMinor - paycheckAllocatedMinor;
  return {
    proposedUsesMinor: assertMinorUnits(proposedUsesMinor, { nonNegative: true }),
    releasedExistingMinor: assertMinorUnits(releasedExistingMinor, { nonNegative: true }),
    paycheckAllocatedMinor: assertMinorUnits(paycheckAllocatedMinor, { nonNegative: true }),
    unallocatedMinor: assertMinorUnits(unallocatedMinor),
    resourcesRemainingMinor: assertMinorUnits(amountMinor + releasedExistingMinor - proposedUsesMinor),
  };
}

export function projectedBucketsForPlan(buckets: readonly FinanceBucket[], lines: readonly PaycheckPlanLine[]) {
  const deltaByBucket = new Map<string, number>();
  for (const line of lines) {
    if (!line.bucketId || (line.type !== "bucket_allocation" && line.type !== "bucket_release")) continue;
    const delta = line.type === "bucket_allocation" ? line.amountMinor : -line.amountMinor;
    deltaByBucket.set(line.bucketId, (deltaByBucket.get(line.bucketId) ?? 0) + delta);
  }
  return buckets.map((bucket) => ({
    ...bucket,
    currentAllocatedMinor: assertMinorUnits(
      bucket.currentAllocatedMinor + (deltaByBucket.get(bucket.id) ?? 0),
      { nonNegative: true },
    ),
  }));
}

function fundingStatus(amount: number, remaining: number, linked: boolean): ObligationFundingStatus {
  if (!linked) return "unlinked";
  if (remaining === 0) return "funded";
  return amount > 0 ? "partially_funded" : "unfunded";
}

export function buildPaycheckFundingPreview(options: {
  obligations: readonly ObligationFundingView[];
  buckets: readonly FinanceBucket[];
  accounts: readonly FinanceAccount[];
  lines: readonly PaycheckPlanLine[];
  futureIncome: readonly FinanceIncomeOccurrence[];
  selectedIncomeDate: string;
  asOfDate: string;
}) {
  const projectedBuckets = projectedBucketsForPlan(options.buckets, options.lines);
  const projected = calculateObligationFunding(options.obligations, projectedBuckets, options.accounts, options.asOfDate);
  const projectedById = new Map(projected.map((item) => [item.id, item]));
  const futureDates = [...new Set(options.futureIncome
    .filter((item) => item.status === "expected" && item.expectedDate > options.selectedIncomeDate)
    .map((item) => item.expectedDate))].sort();
  const nextPaycheck = futureDates[0] ?? null;
  return options.obligations.map((item): PaycheckObligationPreview => {
    const after = projectedById.get(item.id) as ObligationFundingView;
    const expectedPaychecksRemaining = futureDates.filter((date) => date <= item.dueDate).length;
    const timingIndicator = item.dueDate < options.asOfDate
      ? "overdue"
      : nextPaycheck === null
        ? "no_future_paycheck"
        : item.dueDate < nextPaycheck
          ? "due_before_next_paycheck"
          : "due_after_next_paycheck";
    return {
      ...item,
      projectedFundedAmountMinor: after.fundedAmountMinor,
      projectedRemainingFundingMinor: after.remainingFundingMinor,
      projectedFundingStatus: item.status === "expected"
        ? fundingStatus(after.fundedAmountMinor, after.remainingFundingMinor, Boolean(item.fundingBucketId))
        : "not_applicable",
      expectedPaychecksRemaining,
      timingIndicator,
    };
  });
}

export function suggestUpcomingFunding(
  amountMinor: number,
  obligations: readonly ObligationFundingView[],
) {
  let remaining = amountMinor;
  const totals = new Map<string, { amountMinor: number; obligationOccurrenceId: string }>();
  for (const item of [...obligations].filter((item) => item.status === "expected" && item.fundingBucketId)
    .sort((a, b) => a.fundingPriority - b.fundingPriority || a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))) {
    if (remaining <= 0) break;
    const amount = Math.min(item.remainingFundingMinor, remaining);
    if (amount <= 0 || !item.fundingBucketId) continue;
    const previous = totals.get(item.fundingBucketId);
    totals.set(item.fundingBucketId, {
      amountMinor: (previous?.amountMinor ?? 0) + amount,
      obligationOccurrenceId: previous?.obligationOccurrenceId ?? item.id,
    });
    remaining -= amount;
  }
  return { totals, remainingMinor: remaining };
}
