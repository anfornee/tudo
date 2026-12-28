import assert from "node:assert/strict";
import test from "node:test";
import { spendingSuite } from "./fixtures/spending.ts";
import { spendingAnalytics, defaultCategories, saveEntry, spendingReport } from "./spending.ts";

for (const { id, input, expected } of spendingSuite.scenarios) {
  test("spending " + id, () => {
    const { rows, byCategory, ...totals } = spendingReport(input.entries, input.range);
    assert.deepEqual({ ...totals, count: rows.length, byCategory: Object.fromEntries(byCategory) }, expected);
  });
}

const { entries, categories, range } = spendingSuite.scenarios[1].input;
const draft = { id: "new", date: range.to, category: "Home", kind: "expense" };
test("edits and deletes leave the reset source intact", () => {
  const added = saveEntry(entries, categories, draft, "10.01");
  assert.equal(spendingReport(added, range).net, 2251);
  const edited = saveEntry(added, categories, draft, "20");
  assert.equal(spendingReport(edited, range).net, 3250);
  const returned = saveEntry(edited, categories, { ...draft, id: "return", kind: "refund" }, "21");
  assert.equal(spendingReport(returned, { ...range, category: "Home" }).net, -100);
  assert.equal(spendingReport(returned.filter(item => item.id !== draft.id), range).net, -850);
  assert.deepEqual(edited.slice(1), entries);
  assert.equal(entries.length, 1);
  assert.equal(spendingReport(entries, range).net, 1250);
});

test("invalid drafts, invalid ranges and unsafe totals fail", () => {
  for (const amount of ["0", "-1", "1.005", ""]) {
    assert.throws(() => saveEntry(entries, categories, draft, amount));
  }
  for (const date of ["2023-02-29", "2024-02-30", ""]) {
    assert.throws(() => saveEntry(entries, categories, { ...draft, date }, "1"), /calendar|YYYY-MM-DD/);
  }
  assert.throws(() => spendingReport(entries, { ...range, from: "2024-03-01" }), /Start date/);
  assert.throws(() => spendingReport([...entries, { ...draft, minor: Number.MAX_SAFE_INTEGER }], range), /safe integer/);
});

test("archived history can be corrected but new assignments fail", () => {
  const archived = { ...draft, category: "Old hobbies" };
  assert.throws(() => saveEntry(entries, categories, archived, "2"), /active/);
  const history = saveEntry([{ ...archived, minor: 1 }], categories, archived, "2");
  assert.equal(history[0].minor, 200);
});

test("complete months include zero activity and exclude partial months from averages", () => {
  const { entries, range } = spendingSuite.scenarios.find(item => item.id === "months").input;
  const report = spendingReport(entries, range);
  const analysis = spendingAnalytics(report.rows, range, "2024-03-31");
  assert.deepEqual(analysis.monthly.map(item => item.netMinor), [6000, -2000, 3000, 500]);
  assert.deepEqual(analysis.monthly.map(item => item.partial), [false, false, false, true]);
  assert.equal(analysis.completeMonths, 3);
  assert.equal(analysis.categories.find(item => item.id === "Home").averageMinor, 1333);
  assert.equal(analysis.categories.find(item => item.id === "Food").averageMinor, 1000);
  const shorter = spendingAnalytics(report.rows, { ...range, from: "2023-12-02" }, "2024-04-01");
  assert.equal(shorter.completeMonths, 3);
  assert.equal(shorter.categories.find(item => item.id === "Home").averageMinor, -667);
});

test("weekly and category breakdowns use calendar days and gross shares", () => {
  const { entries, range } = spendingSuite.scenarios.find(item => item.id === "week").input;
  const result = spendingAnalytics(spendingReport(entries, range).rows, range, "2024-02-10");
  assert.deepEqual(result.weekly.map(item => [item.start, item.netMinor, item.partial]),
    [["2024-02-05", 1800, true], ["2024-01-29", 12200, true]]);
  assert.equal(result.categories.find(item => item.id === "Transit").percent, 5);
  assert.equal(result.categories[0].averageMinor, null);
  const row = { ...entries[0], description: "Local market" };
  assert.equal(spendingReport([row], { ...range, search: " MARKET " }).net, 8250);
  assert.equal(spendingReport([row], { ...range, search: "shoe" }).net, 0);
});

test("category changes preserve stable IDs and immutable preview inputs", () => {
  const renamed = defaultCategories.map(category => ({ ...category, name: "New " + category.name }));
  const fresh = saveEntry([], renamed, { ...draft, category: renamed[0].id }, "0.01");
  assert.equal(fresh[0].category, defaultCategories[0].id);
  assert.notEqual(renamed[0].name, defaultCategories[0].name);
  assert.equal(spendingSuite.scenarios[0].input.entries.length, 0);
});


test("the preview can change dates and restore a shared draft without production state", () => {
  const original = structuredClone(spendingSuite.scenarios[1].input);
  const edited = saveEntry(entries, categories, { ...draft, date: "2024-03-01" }, "2");
  assert.equal(spendingReport(edited, range).net, 1250);
  assert.equal(spendingReport(edited, { ...range, to: "2024-03-01" }).net, 1450);
  assert.deepEqual(spendingSuite.scenarios[1].input, original);
  assert.throws(() => saveEntry(entries, categories, { ...draft, kind: "deposit" }, "2"));
  assert.throws(() => saveEntry(entries, categories, { ...draft, tags: Array(13).fill("a") }, "2"));
});

test("category monthly averages round negative half cents away from zero", () => {
  const item = { ...draft, date: "2024-02-29", minor: 1, kind: "refund" };
  const dates = { from: "2024-02-01", to: "2024-03-31", category: "" };
  const result = spendingAnalytics([item], dates, "2024-04-01");
  assert.equal(result.categories[0].averageMinor, -1);
  assert.equal(result.categories[0].percent, null);
  assert.equal(result.completeMonths, 2);
  assert.equal(result.weekly[0].start, "2024-02-26");
});

test("shared checking, card, overdraft, reference and deposit scenarios reverse without mutating seeds", async () => {
  const { postingCases } = await import("./fixtures/spending.ts");
  const { planPosting } = await import("./spending.ts");
  for (const fixture of postingCases) {
    const [row] = fixture.input.entries;
    const accounts = structuredClone(fixture.accounts);
    const changes = planPosting(accounts, row);
    if (!row.postedAccountId) assert.deepEqual(changes, []);
    else {
      const original = fixture.id === "activity" ? 55000 : fixture.id === "credit" ? 8000 : fixture.id === "overdraft" ? 1000 : 50000;
      assert.equal(changes[0].balance, original);
      assert.equal(planPosting(accounts, row, { ...row, notes: "edit" })[0].delta, 0);
    }
    assert.deepEqual(accounts, fixture.accounts);
  }
});

test("projection preserves cents, rejects missing and archived accounts and uses the card sign", async () => {
  const { exampleAccounts } = await import("./fixtures/spending.ts");
  const { planPosting } = await import("./spending.ts");
  const link = (accountId, kind = "expense") => ({ ...draft, minor: 2001, kind, accountId, postedAccountId: accountId });
  const prior = { ...link("checking"), effectMinor: -2001 };
  const move = planPosting(exampleAccounts, prior, link("card"));
  assert.deepEqual(move.map(item => item.delta), [2001, 2001]);
  assert.equal(planPosting(exampleAccounts, prior, link("checking", "refund"))[0].delta, 4002);
  assert.equal(planPosting(exampleAccounts, undefined, link("card", "refund"))[0].balance, 5999);
  assert.throws(() => planPosting(exampleAccounts, prior, link("missing")));
  assert.throws(() => planPosting(exampleAccounts, prior, link("archived")));
  assert.throws(() => planPosting(exampleAccounts, { ...prior, effectMinor: 0 }));
  assert.throws(() => planPosting([{ ...exampleAccounts[0], currentBalanceMinor: Number.MAX_SAFE_INTEGER }], prior));
  assert.deepEqual(planPosting(exampleAccounts, { ...prior, postedAccountId: "", effectMinor: 0 }), []);
  for (const type of ["savings", "checking", "cash", "wallet"]) {
    const available = [{ ...exampleAccounts[0], type }];
    assert.equal(planPosting(available, undefined, link("checking"))[0].balance, 47999);
    assert.equal(planPosting(available, undefined, link("checking", "refund"))[0].balance, 52001);
  }
});
