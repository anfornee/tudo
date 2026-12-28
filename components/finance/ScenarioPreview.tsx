"use client";

import { useState } from "react";
import { moneySuite } from "@/lib/finance/fixtures/money";
import { parseMoneyToMinor } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import { FinanceModal } from "./FinanceModal";
import { SpendingDashboard, SpendingSelect } from "./SpendingDashboard";
import { exampleAccounts, spendingSuite } from "@/lib/finance/fixtures/spending";
import { saveEntry, periodTotals, planPosting } from "@/lib/finance/spending";
import { formatMinorCurrency } from "@/lib/finance/money";
import { RotateCcw } from "lucide-react";

function SpendingSession({ scenario }: { scenario: typeof spendingSuite.scenarios[number] }) {
  const { entries, range, categories } = scenario.input;
  const [items, setItems] = useState(entries);
  const [accounts, setAccounts] = useState(scenario.accounts ?? exampleAccounts);
  const [accountId, setAccountId] = useState("");
  const filters = accountId ? items.filter(item => item.accountId === accountId) : items;
  function apply(next: typeof items, id: string) {
    periodTotals(next);
    const before = items.find(item => item.id === id);
    const after = next.find(item => item.id === id);
    const changes = planPosting(accounts, before, after);
    setAccounts(accounts.map(account => {
      const change = changes.find(item => item.account.id === account.id);
      return change ? { ...account, currentBalanceMinor: change.balance } : account;
    }));
    setItems(next.map(item => item.id === id ? {
      ...item, effectMinor: changes.find(change => change.account.id === item.postedAccountId)?.effect ?? 0,
    } : item));
  }
  return <>
    <div className="my-3 flex flex-wrap gap-2">
      <Button type="button" variant={!accountId ? "default" : "outline"} onClick={() => setAccountId("")}>Spending</Button>
      {accounts.filter(row => !row.isArchived).map(row => <Button key={row.id} type="button"
        variant={accountId === row.id ? "default" : "outline"} onClick={() => setAccountId(row.id)}>
        {row.name} {row.type === "credit_card" && "owed"} {formatMinorCurrency(row.currentBalanceMinor)}
      </Button>)}
    </div>
    {scenario.id === "activity" && <p>Includes a separate $50 balance adjustment.</p>}
    <p className="mb-3 text-sm">All records net: {formatMinorCurrency(periodTotals(items).netMinor)}</p>
    <SpendingDashboard key={accountId} entries={filters} accounts={accounts} accountId={accountId}
      reconciliations={scenario.id === "activity" && accountId === "checking"
        ? [{ id: "deposit", reconciledAt: "2024-02-03T12:00:00.000Z", differenceMinor: 5000, reconciledBalanceMinor: 53000 }] : []}
      initialRange={{ ...range, category: accountId ? "" : range.category }} today={scenario.referenceDate} categories={categories}
      onDelete={id => apply(items.filter(item => item.id !== id), id)}
      onSave={(draft, amount, id, operationId) => {
        const key = id ?? operationId;
        apply(saveEntry(items, categories, { ...draft, id: key }, amount), key);
      }} />
  </>;
}

function preview(input: string) {
  try {
    return `${parseMoneyToMinor(input)} cents`;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid amount";
  }
}

export function ScenarioPreview() {
  const [scenario, setScenario] = useState<typeof spendingSuite.scenarios[number] | null>(null);
  const [reset, setReset] = useState(0);
  const [active, setActive] = useState<typeof moneySuite.scenarios[number] | null>(null);
  return <>
    <Button type="button" variant="outline" onClick={() => setScenario(spendingSuite.scenarios[0])}>Dev · Spending scenarios</Button>
    {scenario && <FinanceModal title="Scenario mode · Synthetic spending" onClose={() => setScenario(null)}>
      <div className="mb-4 space-y-2 border-b pb-4">
        <SpendingSelect label="Spending scenario" value={scenario.title}
          options={spendingSuite.scenarios.map(item => item.title)}
          onChange={title => setScenario(spendingSuite.scenarios.find(item => item.title === title) ?? null)} />
        <p className="text-xs text-muted-foreground">Starting net {formatMinorCurrency(scenario.expected.net)} · Changes stay in memory.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setReset(reset + 1)}><RotateCcw />Reset scenario</Button>
          <Button type="button" variant="ghost" onClick={() => setScenario(null)}>Exit scenario</Button>
        </div>
      </div>
      <SpendingSession key={scenario.id + ":" + reset} scenario={scenario} />
    </FinanceModal>}
    <Button type="button" variant="outline" onClick={() => setActive(moneySuite.scenarios[0])}>Dev · Money scenarios</Button>
    {active && <FinanceModal title="Scenario mode · Synthetic amounts" onClose={() => setActive(null)}>
      <select aria-label="Money scenario" className="w-full bg-card p-2" value={active.id}
        onChange={event => setActive(moneySuite.scenarios[event.target.selectedIndex])}>
        {moneySuite.scenarios.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
      <p>Input {active.input}</p>
      <p>Expected {"minor" in active.expected ? `${active.expected.minor} cents` : active.expected.error}</p>
      <p aria-live="polite">Actual {preview(active.input)}</p>
    </FinanceModal>}
  </>;
}
