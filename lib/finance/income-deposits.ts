import { isAssetAccount } from "./calculations.ts";
import { assertMinorUnits } from "./money.ts";
import type { FinanceAccount, FinanceIncomeReceipt } from "./types.ts";

type Account = Pick<FinanceAccount, "id" | "type" | "isArchived" | "currentBalanceMinor">;
type Receipt = Pick<FinanceIncomeReceipt, "destinationAccountId" | "actualAmountMinor" | "balanceEffect">;

export function depositChanges<T extends Account>(accounts: readonly T[], previous: Receipt | undefined, next: Receipt) {
  const oldId = previous?.balanceEffect === "deposit" ? previous.destinationAccountId : "";
  const newId = next.balanceEffect === "deposit" ? next.destinationAccountId : "";
  const changes = [];
  for (const id of new Set([oldId, newId])) {
    if (!id) continue;
    const account = accounts.find(item => item.id === id);
    if (!account || account.isArchived || !isAssetAccount(account)) {
      throw new Error("Restore or choose an active cash account before changing a deposit.");
    }
    const prior = previous && oldId === id ? assertMinorUnits(previous.actualAmountMinor, { positive: true }) : 0;
    const amount = id === newId ? assertMinorUnits(next.actualAmountMinor, { positive: true }) : 0;
    const delta = assertMinorUnits(amount - prior);
    changes.push({ account, delta, balance: assertMinorUnits(account.currentBalanceMinor + delta) });
  }
  return changes;
}
