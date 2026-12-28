import { isAssetAccount } from "./calculations.ts";
import { financeAccountTypes, type FinanceAccount } from "./types.ts";
import { assertMinorUnits, parseMoneyToMinor } from "./money.ts";
import { addCalendarDays, assertCalendarDate } from "./obligation-dates.ts";

export type SpendingCategory = { name: string; archived: boolean; id?: string; icon?: string; color?: string };
export type Category = Required<SpendingCategory>;
export const defaultCategories: Category[] = [
  "Groceries", "Dining out", "Coffee & snacks", "Household", "Transportation", "Clothing",
  "Kids & family", "Entertainment", "Health", "Subscriptions", "Travel", "Gifts",
  "Maintenance", "Shopping", "Utilities", "Other",
].map((name, index) => ({
  name, id: "default-" + index, archived: false,
  icon: Array.from("🛒🍽☕🏠🚗👕👪🎬🩺📺✈🎁🔧🛍💡📦")[index],
  color: ["#16a34a", "#ea580c", "#a16207", "#2563eb", "#9333ea"][index % 5],
}));
export type SpendingEntry = {
  id: string;
  date: string;
  category: string;
  kind: "expense" | "refund";
  minor: number;
  description?: string;
  accountId?: string;
  postedAccountId?: string;
  effectMinor?: number;
  notes?: string;
  tags?: string[];
  version?: number;
};
export type SpendingRange = { from: string; to: string; category: string; search?: string };

export function saveEntry(entries: readonly SpendingEntry[], categories: readonly SpendingCategory[],
  draft: Omit<SpendingEntry, "minor">, amount: string) {
  assertCalendarDate(draft.date);
  const minor = assertMinorUnits(parseMoneyToMinor(amount), { positive: true });
  if (draft.kind !== "expense" && draft.kind !== "refund") throw new Error("Choose expense or refund.");
  if ((draft.description?.length ?? 0) > 120 || (draft.notes?.length ?? 0) > 500 ||
      (draft.tags?.length ?? 0) > 12 || draft.tags?.some(tag => tag.length > 32)) {
    throw new Error("Use a description up to 120 characters, 500 characters of notes and up to 12 tags of 32 characters each.");
  }
  const previous = entries.find(item => item.id === draft.id);
  const category = categories.find(item => (item.id ?? item.name) === draft.category);
  if (!category || (category.archived && previous?.category !== draft.category)) {
    throw new Error("Choose an active category.");
  }
  const entry = { ...draft, minor };
  return previous ? entries.map(item => item.id === entry.id ? entry : item) : [entry, ...entries];
}

export function spendingReport(entries: readonly SpendingEntry[], { from, to, category, search = "" }: SpendingRange) {
  assertCalendarDate(from);
  assertCalendarDate(to);
  if (from > to) throw new Error("Start date must precede or equal end date.");
  if (Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 100) throw new Error("Choose a range of at most 100 years.");
  const query = search.trim().toLowerCase();
  const rows = entries.filter(item => item.date >= from && item.date <= to &&
    (!category || item.category === category) && (!query || item.description?.toLowerCase().includes(query)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const { expensesMinor: expenses, refundsMinor: refunds } = periodTotals(rows);
  const byCategory = new Map<string, number>();
  for (const item of rows) {
    const amount = item.minor;
    const refund = item.kind === "refund";
    byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + (refund ? -amount : amount));
  }
  return { rows, expenses, refunds, net: expenses - refunds, byCategory };
}

export type BalanceActivity = Pick<import("./types.ts").AccountReconciliation,
  "id" | "reconciledAt" | "differenceMinor" | "reconciledBalanceMinor">;

export type DepositActivity = Pick<import("./types.ts").FinanceIncomeReceipt, "id" | "sourceName" | "actualAmountMinor" | "actualDate">;

export type SpendingData = {
  deposits: DepositActivity[];
  reconciliations: BalanceActivity[];
  entries: readonly SpendingEntry[];
  categories: readonly Category[];
  catalogVersion: number;
  accounts: PaymentAccount[];
};

export function periodTotals(rows: readonly SpendingEntry[]) {
  let expensesMinor = 0;
  let refundsMinor = 0;
  for (const row of rows) {
    if (row.kind !== "refund" && row.kind !== "expense") throw new Error("Invalid spending type.");
    const amount = assertMinorUnits(row.minor, { positive: true });
    if (row.kind === "refund") refundsMinor = assertMinorUnits(refundsMinor + amount);
    else expensesMinor = assertMinorUnits(expensesMinor + amount);
  }
  return { expensesMinor, refundsMinor, netMinor: expensesMinor - refundsMinor, count: rows.length };
}

function roundedAverage(total: number, count: number) {
  const divisor = BigInt(count);
  const rounded = (BigInt(Math.abs(total)) + divisor / BigInt(2)) / divisor;
  return Number(rounded) * Math.sign(total);
}

function monthlyPeriods(from: string, to: string, today: string) {
  const months = [];
  let start = from.slice(0, 7) + "-01";
  while (start <= to) {
    if (start === "9999-12-01") {
      months.push({ start, end: "9999-12-31", partial: true });
      break;
    }
    const next = addCalendarDays(start, 32).slice(0, 7) + "-01";
    const end = addCalendarDays(next, -1);
    months.push({ start, end, partial: start < from || end > to || end >= today });
    start = next;
  }
  return months;
}

export function spendingAnalytics(rows: readonly SpendingEntry[], range: SpendingRange, today: string) {
  assertCalendarDate(today);
  assertCalendarDate(range.from);
  assertCalendarDate(range.to);
  if (Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4)) > 100) throw new Error("Choose a shorter date range.");
  const groups = new Map<string, SpendingEntry[]>();
  const weeks = new Map<string, SpendingEntry[]>();
  const months = new Map<string, SpendingEntry[]>();
  function add(map: Map<string, SpendingEntry[]>, key: string, item: SpendingEntry) {
    const group = map.get(key);
    if (group) group.push(item);
    else map.set(key, [item]);
  }
  for (const row of rows) {
    const day = new Date(row.date).getUTCDay();
    add(weeks, addCalendarDays(row.date, -((day + 6) % 7)), row);
    add(months, row.date.slice(0, 7) + "-01", row);
    add(groups, row.category, row);
  }
  const monthly = monthlyPeriods(range.from, range.to, today).map(period => ({
    ...period, ...periodTotals(months.get(period.start) ?? []),
  }));
  const complete = new Set(monthly.filter(period => !period.partial).map(period => period.start.slice(0, 7)));
  const gross = periodTotals(rows).expensesMinor;
  const categories = Array.from(groups, ([id, items]) => {
    const totals = periodTotals(items);
    const history = items.filter(item => complete.has(item.date.slice(0, 7)));
    return { id, ...totals, percent: gross ? 100 * (totals.expensesMinor / gross) : null,
      averageMinor: complete.size ? roundedAverage(periodTotals(history).netMinor, complete.size) : null };
  });
  const weekly = Array.from(weeks, ([start, items]) => {
    const end = start > "9999-12-25" ? "9999-12-31" : addCalendarDays(start, 6);
    return { start, end, partial: start > "9999-12-25" || start < range.from || end > range.to || end >= today, ...periodTotals(items) };
  });
  return { monthly, weekly, categories, completeMonths: complete.size };
}

export type SpendingCommand =
  | { action: "categories"; id: string; categories: Category[]; version: number }
  | { action: "delete"; id: string; version: number }
  | { action: "create" | "edit"; id: string; version?: number; amount: string; draft: Omit<SpendingEntry, "id" | "minor"> };

export type PaymentAccount = Pick<FinanceAccount,
  "id" | "name" | "type" | "currentBalanceMinor" | "isArchived">;

export function postingAmount(row: Pick<SpendingEntry, "kind" | "minor">, type: PaymentAccount["type"]) {
  const amount = assertMinorUnits(row.minor, { positive: true });
  if (row.kind !== "expense" && row.kind !== "refund") throw new Error("Invalid spending type.");
  if (!financeAccountTypes.includes(type)) throw new Error("Unsupported payment account.");
  return isAssetAccount({ type }) === (row.kind === "expense") ? -amount : amount;
}

// Use the saved effect for reversals. A legacy payment reference has no effect.
export function planPosting<T extends PaymentAccount>(accounts: readonly T[], before?: SpendingEntry, after?: SpendingEntry) {
  const oldId = before?.postedAccountId;
  const newId = after?.postedAccountId;
  const changes = [];
  for (const id of new Set([oldId, newId])) {
    if (!id) continue;
    const account = accounts.find(item => item.id === id);
    if (!account) throw new Error("Payment account unavailable. Reload and try again.");
    const prior = before && id === oldId ? before.effectMinor : 0;
    if (before && id === oldId && (before.accountId !== id || prior !== postingAmount(before, account.type))) {
      throw new Error("The stored balance effect does not match the account.");
    }
    const effect = after && id === newId ? postingAmount(after, account.type) : 0;
    if (effect && after?.accountId !== id) throw new Error("Invalid payment account.");
    const delta = assertMinorUnits(effect - (prior ?? 0));
    if (account.isArchived && delta) throw new Error("Restore the archived account before changing its balance.");
    const balance = assertMinorUnits(account.currentBalanceMinor + delta);
    changes.push({ account, balance, delta, effect });
  }
  return changes;
}
