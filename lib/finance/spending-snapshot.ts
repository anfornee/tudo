import { postingAmount, spendingAnalytics, spendingReport, type Category, type SpendingEntry } from "./spending.ts";
import { assertCalendarDate } from "./obligation-dates.ts";

export type SpendingSource = {
  entries: readonly SpendingEntry[];
  categories: readonly Category[];
  truncated?: boolean;
};

type Options = {
  allowOmittedAccount?: boolean;
  accounts?: readonly { id: string; accountType: import("./types.ts").FinanceAccountType }[];
  dateFrom: string;
  dateTo: string;
  asOfDate: string;
  maxItemsPerSection: number;
};

export function spendingSnapshot(source: SpendingSource, options: Options) {
  const { dateFrom: from, dateTo: to, asOfDate, maxItemsPerSection: limit } = options;
  const range = { from, to, category: "" };
  const rows = spendingReport(source.entries, range).rows;
  const required = new Set(rows.slice(0, limit).map(row => row.category));
  const ordered = source.categories.length > limit
    ? [...source.categories].sort((a, b) => Number(required.has(b.id)) - Number(required.has(a.id)))
    : source.categories;
  const categories = ordered.slice(0, limit).map(({ id, name, archived, color, icon }) =>
    ({ id, name, archived, color, icon }));
  const included = new Set(categories.map(item => item.id));
  const accounts = new Map(options.accounts?.map(account => [account.id, account.accountType]));
  const selected = rows.slice(0, limit).filter(item => included.has(item.category));
  const entries = selected
    .map(({ id, category, date, minor, kind, description, postedAccountId, effectMinor }) => ({
      posting: postedAccountId ? "posted" as const : "unposted" as const,
      postedAccountId: postedAccountId && accounts.has(postedAccountId) ? postedAccountId : null,
      accountOmitted: !!postedAccountId && !accounts.has(postedAccountId),
      balanceEffectMinor: effectMinor ?? 0,
      id, categoryId: category, date, amountMinor: minor, kind, description: description ?? "", currency: "USD" as const,
    }));
  const { expenses, refunds, net } = spendingReport(selected, range);
  const analysis = spendingAnalytics(selected, range, asOfDate);
  return {
    truncated: !!source.truncated || entries.length !== rows.length || categories.length !== source.categories.length ||
      analysis.monthly.length > limit,
    categories, entries, expensesMinor: expenses, refundsMinor: refunds, netMinor: net, count: entries.length,
    byCategory: analysis.categories.map(({ id, expensesMinor, refundsMinor, netMinor, count }) =>
      ({ categoryId: id, expensesMinor, refundsMinor, netMinor, count })),
    monthly: analysis.monthly.slice(0, limit),
  };
}

export type SpendingSnapshot = ReturnType<typeof spendingSnapshot>;

export function validateSpendingSnapshot(value: unknown, options: Options) {
  try {
    if (!value || typeof value !== "object" || !("entries" in value) || !Array.isArray(value.entries) ||
        !("categories" in value) || !Array.isArray(value.categories) ||
        !("truncated" in value) || typeof value.truncated !== "boolean") return false;
    assertCalendarDate(options.dateFrom);
    assertCalendarDate(options.dateTo);
    if (options.dateFrom > options.dateTo || value.entries.length > options.maxItemsPerSection ||
        value.categories.length > options.maxItemsPerSection) return false;
    const validId = (id: unknown) => typeof id === "string" && /^[\w-]{1,128}$/.test(id);
    const categories: Category[] = value.categories.map(({ id, name, icon, color, archived }) => {
      if (!validId(id) || typeof name !== "string" || !name.trim() || name.length > 48 ||
          typeof icon !== "string" || !icon || icon.length > 12 || typeof color !== "string" ||
          !/^#[\da-f]{6}$/i.test(color) || typeof archived !== "boolean") throw Error();
      return { id, name, icon, color, archived };
    });
    const entries: SpendingEntry[] = value.entries.map(({ id, categoryId, date, amountMinor, kind, description, posting, postedAccountId, balanceEffectMinor }) => {
      if (!validId(id) || !validId(categoryId) || typeof description !== "string" || description.length > 120 ||
          typeof date !== "string" || (kind !== "expense" && kind !== "refund")) throw Error();
      if (posting !== "posted" && posting !== "unposted") throw Error();
      if (posting === "unposted" && (postedAccountId !== null || balanceEffectMinor !== 0)) throw Error();
      if (posting === "posted") {
        if (postedAccountId === null && !options.allowOmittedAccount) throw Error();
        if (Math.abs(balanceEffectMinor) !== amountMinor) throw Error();
        if (postedAccountId !== null) {
          const account = options.accounts?.find(row => row.id === postedAccountId);
          if (!account || postingAmount({ kind, minor: amountMinor }, account.accountType) !== balanceEffectMinor) throw Error();
        }
      }
      return { id, postedAccountId: posting === "posted" ? postedAccountId ?? ":omitted" : "", effectMinor: balanceEffectMinor, category: categoryId, date: assertCalendarDate(date), minor: amountMinor, kind, description };
    });
    if (new Set(entries.map(item => item.id)).size !== entries.length ||
        new Set(categories.map(item => item.id)).size !== categories.length) return false;
    const expected = spendingSnapshot({ entries, categories, truncated: value.truncated }, options);
    return sameFields(value, expected);
  } catch {
    return false;
  }
}

function sameFields(actual: unknown, expected: unknown): boolean {
  if (!expected || typeof expected !== "object") return actual === expected;
  if (!actual || typeof actual !== "object" || Array.isArray(actual) !== Array.isArray(expected)) return false;
  return Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => sameFields(Reflect.get(actual, key), value));
}
