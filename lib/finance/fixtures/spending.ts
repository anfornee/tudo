import type { PaymentAccount, SpendingCategory, SpendingEntry, SpendingRange } from "../spending";

const categories = [
  { name: "Food", archived: false },
  { name: "Transit", archived: false },
  { name: "Home", archived: false },
  { name: "Old hobbies", archived: true },
] satisfies SpendingCategory[];

type Scenario = {
  accounts?: readonly PaymentAccount[];
  id: string;
  title: string;
  referenceDate: string;
  timeZone: string;
  input: { entries: readonly SpendingEntry[]; range: SpendingRange; categories: readonly SpendingCategory[] };
  expected: { count: number; expenses: number; refunds: number; net: number; byCategory: Record<string, number> };
};

function entry(date: string, minor: number, category = "Food", kind: SpendingEntry["kind"] = "expense") {
  return { date, minor, category, kind };
}

function scenario(id: string, title: string, from: string, to: string,
  rows: Omit<SpendingEntry, "id">[], expected: Scenario["expected"], category = ""): Scenario {
  const entries = rows.map((row, index) => ({ ...row, id: String(index) }));
  return { id, title, referenceDate: to, timeZone: "America/New_York",
    input: { entries, categories, range: { from, to, category } }, expected };
}

const start = "2024-02-01";
const end = "2024-02-29";
const returns = [entry("2023-12-31", 6000, "Home"), entry("2024-01-01", 2000, "Home", "refund")];

export const exampleAccounts: readonly PaymentAccount[] = [
  { id: "checking", name: "Checking", currentBalanceMinor: 50000, type: "checking", isArchived: false },
  { id: "cash", name: "Cash", currentBalanceMinor: 1000, type: "cash", isArchived: false },
  { id: "card", name: "Card", currentBalanceMinor: 8000, type: "credit_card", isArchived: false },
  { id: "archived", name: "Old savings", currentBalanceMinor: 500, type: "savings", isArchived: true },
];

export const postingCases = [
  { id: "unlinked", title: "Link an unposted expense", accountId: "", posted: false, effect: 0, balance: 50000 },
  { id: "legacy", title: "Historical reference only", accountId: "checking", posted: false, effect: 0, balance: 50000 },
  { id: "posted", title: "Movies from checking", accountId: "checking", posted: true, effect: -2000, balance: 48000 },
  { id: "overdraft", title: "Cash below zero", accountId: "cash", posted: true, effect: -2000, balance: -1000 },
  { id: "credit", title: "Card purchase", accountId: "card", posted: true, effect: 2000, balance: 10000 },
  { id: "activity", title: "Checking after a separate deposit", accountId: "checking", posted: true, effect: -2000, balance: 53000 },
].map(({ id, title, accountId, posted, effect, balance }): Scenario => {
  const base = scenario(id, title, start, end, [
    { ...entry(start, 2000, "Entertainment"), accountId, postedAccountId: posted ? accountId : "",
      effectMinor: effect, description: "Movies" },
  ], { count: 1, expenses: 2000, refunds: 0, net: 2000, byCategory: { Entertainment: 2000 } });
  const accounts = exampleAccounts.map(item => item.id === (accountId || "checking")
    ? { ...item, currentBalanceMinor: balance } : item);
  return { ...base, accounts, input: { ...base.input,
    categories: [...base.input.categories, { name: "Entertainment", archived: false }] } };
});

export const spendingSuite = {
  domain: "finance.spending",
  description: "Household spending in USD cents.",
  rules: ["Include both local calendar dates", "Subtract refunds on their posting date"],
  scenarios: [
    scenario("empty", "Empty history", start, end, [],
      { count: 0, expenses: 0, refunds: 0, net: 0, byCategory: {} }),
    scenario("single", "Single expense", start, end, [entry(end, 1250)],
      { count: 1, expenses: 1250, refunds: 0, net: 1250, byCategory: { Food: 1250 } }),
    scenario("week", "Household week", start, "2024-02-07", [
      entry(start, 8250), entry("2024-02-02", 350, "Transit"), entry("2024-02-03", 1200),
      entry("2024-02-04", 2400, "Home"), entry("2024-02-05", 350, "Transit"),
      entry("2024-02-06", 550), entry("2024-02-07", 900, "Home"),
    ], { count: 7, expenses: 14000, refunds: 0, net: 14000, byCategory: { Food: 10000, Transit: 700, Home: 3300 } }),
    scenario("months", "Four months", "2023-12-01", "2024-03-31",
      [...returns, entry(end, 3000), entry("2024-03-01", 500)],
      { count: 4, expenses: 9500, refunds: 2000, net: 7500, byCategory: { Home: 4000, Food: 3500 } }),
    scenario("refund", "Partial refund", start, end, [entry(start, 1999), entry(end, 499, "Food", "refund")],
      { count: 2, expenses: 1999, refunds: 499, net: 1500, byCategory: { Food: 1500 } }),
    scenario("january", "January refund for December purchase", "2024-01-01", "2024-01-31", returns,
      { count: 1, expenses: 0, refunds: 2000, net: -2000, byCategory: { Home: -2000 } }),
    scenario("archive", "Archived category", start, end, [entry(start, 700, "Old hobbies"), entry(end, 900)],
      { count: 1, expenses: 700, refunds: 0, net: 700, byCategory: { "Old hobbies": 700 } }, "Old hobbies"),
    scenario("large", "Major purchase", start, end, [entry(end, 123456789, "Home")],
      { count: 1, expenses: 123456789, refunds: 0, net: 123456789, byCategory: { Home: 123456789 } }),
    scenario("partial", "Midmonth through February 14", start, "2024-02-14",
      [entry(start, 100), entry("2024-02-14", 200), entry("2024-02-15", 400)],
      { count: 2, expenses: 300, refunds: 0, net: 300, byCategory: { Food: 300 } }),
    scenario("volume", "2,000 purchases", start, end,
      Array.from({ length: 2000 }, (_, i) => entry(i % 2 ? start : end, 125, i % 2 ? "Food" : "Transit")),
      { count: 2000, expenses: 250000, refunds: 0, net: 250000, byCategory: { Food: 125000, Transit: 125000 } }),
    ...postingCases,
  ],
};
