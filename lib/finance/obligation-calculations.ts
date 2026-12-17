import { calendarDayDifference } from "./obligation-dates.ts";
import { assertMinorUnits } from "./money.ts";
import type {
  FinanceAccount,
  FinanceBucket,
  ObligationFundingView,
  ObligationMetrics,
  ObligationOccurrence,
} from "./types.ts";

export function calculateObligationFunding(
  occurrences: readonly ObligationOccurrence[],
  buckets: readonly FinanceBucket[],
  accounts: readonly FinanceAccount[],
  asOfDate: string,
) {
  const bucketById = new Map(buckets.map((bucket) => [bucket.id, bucket]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const remainingByBucket = new Map(buckets.map((bucket) => [bucket.id, bucket.isArchived ? 0 : bucket.currentAllocatedMinor]));
  const ordered = [...occurrences].sort((first, second) =>
    first.fundingPriority - second.fundingPriority
    || first.dueDate.localeCompare(second.dueDate)
    || first.id.localeCompare(second.id));
  const calculated = new Map<string, ObligationFundingView>();
  for (const occurrence of ordered) {
    const terminal = occurrence.status !== "expected";
    const bucket = occurrence.fundingBucketId ? bucketById.get(occurrence.fundingBucketId) : undefined;
    const available = bucket ? remainingByBucket.get(bucket.id) ?? 0 : 0;
    const fundedAmountMinor = terminal ? 0 : Math.min(occurrence.expectedAmountMinor, available);
    if (bucket && !terminal) remainingByBucket.set(bucket.id, available - fundedAmountMinor);
    const remainingFundingMinor = terminal ? 0 : occurrence.expectedAmountMinor - fundedAmountMinor;
    const displayStatus = occurrence.status === "expected"
      ? occurrence.dueDate < asOfDate ? "overdue" : occurrence.dueDate === asOfDate ? "due" : "upcoming"
      : occurrence.status;
    const fundingStatus = terminal
      ? "not_applicable"
      : !bucket ? "unlinked"
      : fundedAmountMinor === occurrence.expectedAmountMinor ? "funded"
      : fundedAmountMinor > 0 ? "partially_funded"
      : "unfunded";
    const fundingPercent = occurrence.expectedAmountMinor === 0
      ? 100
      : Math.round((fundedAmountMinor / occurrence.expectedAmountMinor) * 1000) / 10;
    calculated.set(occurrence.id, {
      ...occurrence,
      displayStatus,
      fundedAmountMinor: assertMinorUnits(fundedAmountMinor, { nonNegative: true }),
      remainingFundingMinor: assertMinorUnits(remainingFundingMinor, { nonNegative: true }),
      fundingPercent,
      fundingStatus,
      fundingBucketName: bucket?.name ?? null,
      fundingAccountName: bucket ? accountById.get(bucket.accountId)?.name ?? null : null,
    });
  }
  return occurrences.map((occurrence) => calculated.get(occurrence.id) as ObligationFundingView);
}

export function calculateObligationMetrics(items: readonly ObligationFundingView[], asOfDate: string): ObligationMetrics {
  const unpaid = items.filter((item) => item.status === "expected");
  const within = (days: number) => unpaid.filter((item) => {
    const difference = calendarDayDifference(asOfDate, item.dueDate);
    return difference >= 0 && difference <= days;
  }).length;
  return {
    upcomingTotalMinor: unpaid.reduce((sum, item) => sum + item.expectedAmountMinor, 0),
    fundedAmountMinor: unpaid.reduce((sum, item) => sum + item.fundedAmountMinor, 0),
    remainingFundingMinor: unpaid.reduce((sum, item) => sum + item.remainingFundingMinor, 0),
    unpaidCount: unpaid.length,
    overdueCount: unpaid.filter((item) => item.dueDate < asOfDate).length,
    dueWithin7DaysCount: within(7),
    dueWithin14DaysCount: within(14),
    dueWithin30DaysCount: within(30),
    nextDueDate: unpaid.filter((item) => item.dueDate >= asOfDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]?.dueDate ?? null,
  };
}
