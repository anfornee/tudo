import { assetAccountTypes, type AccountOverview, type FinanceAccount, type FinanceBucket, type FinanceOverview } from "./types.ts";
import { assertMinorUnits } from "./money.ts";

const assetTypes = new Set<string>(assetAccountTypes);

export function isAssetAccount(account: Pick<FinanceAccount, "type">) {
  return assetTypes.has(account.type);
}
export function calculateAccountOverview(account: FinanceAccount, buckets: readonly FinanceBucket[]): AccountOverview {
  const accountBuckets = buckets
    .filter((bucket) => bucket.accountId === account.id)
    .sort((first, second) => first.name.localeCompare(second.name) || first.id.localeCompare(second.id));
  const allocatedMinor = accountBuckets.reduce((total, bucket) => {
    assertMinorUnits(bucket.currentAllocatedMinor, { nonNegative: true });
    return total + bucket.currentAllocatedMinor;
  }, 0);
  assertMinorUnits(allocatedMinor, { nonNegative: true });
  const unallocatedMinor = isAssetAccount(account)
    ? account.currentBalanceMinor - allocatedMinor
    : 0;
  assertMinorUnits(unallocatedMinor);
  return {
    ...account,
    allocatedMinor,
    unallocatedMinor,
    isOverallocated: isAssetAccount(account) && unallocatedMinor < 0,
    buckets: accountBuckets,
  };
}
export function calculateFinanceOverview(
  accounts: readonly FinanceAccount[],
  buckets: readonly FinanceBucket[],
  state: { revision: number; updatedAt: string | null; currency?: "USD" } = { revision: 0, updatedAt: null },
): FinanceOverview {
  const detailed = accounts
    .map((account) => calculateAccountOverview(account, buckets))
    .sort((first, second) => first.name.localeCompare(second.name) || first.id.localeCompare(second.id));
  const active = detailed.filter((account) => !account.isArchived);
  const archived = detailed.filter((account) => account.isArchived);
  const assets = active.filter(isAssetAccount);
  const liabilities = active.filter((account) => !isAssetAccount(account));
  const totals = {
    cashBalanceMinor: assets.reduce((sum, account) => sum + account.currentBalanceMinor, 0),
    liabilityBalanceMinor: liabilities.reduce((sum, account) => sum + account.currentBalanceMinor, 0),
    allocatedMinor: assets.reduce((sum, account) => sum + account.allocatedMinor, 0),
    unallocatedMinor: assets.reduce((sum, account) => sum + account.unallocatedMinor, 0),
  };
  Object.values(totals).forEach((value) => assertMinorUnits(value));
  const warnings = assets.flatMap((account) => account.isOverallocated ? [{
    code: "account_overallocated" as const,
    accountId: account.id,
    message: `${account.name} has more allocated than its physical balance.`,
    amountMinor: Math.abs(account.unallocatedMinor),
  }] : []);
  return {
    schemaVersion: 1,
    currency: state.currency ?? "USD",
    revision: state.revision,
    updatedAt: state.updatedAt,
    timeZone: null,
    totals,
    accounts: active,
    archivedAccounts: archived,
    warnings,
    obligationMetrics: {
      upcomingTotalMinor: 0,
      fundedAmountMinor: 0,
      remainingFundingMinor: 0,
      unpaidCount: 0,
      overdueCount: 0,
      dueWithin7DaysCount: 0,
      dueWithin14DaysCount: 0,
      dueWithin30DaysCount: 0,
      nextDueDate: null,
    },
    upcomingObligations: [],
  };
}
