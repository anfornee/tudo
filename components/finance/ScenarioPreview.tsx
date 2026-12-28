"use client";

import { useState } from "react";
import { moneySuite } from "@/lib/finance/fixtures/money";
import { parseMoneyToMinor } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import { FinanceModal } from "./FinanceModal";
import { SpendingDashboard, SpendingSelect } from "./SpendingDashboard";
import { spendingSuite } from "@/lib/finance/fixtures/spending";
import { saveEntry, periodTotals } from "@/lib/finance/spending";
import { formatMinorCurrency } from "@/lib/finance/money";
import { RotateCcw } from "lucide-react";

function SpendingSession({ scenario }: { scenario: typeof spendingSuite.scenarios[number] }) {
  const { entries, range, categories } = scenario.input;
  const [items, setItems] = useState(entries);
  return <SpendingDashboard entries={items} initialRange={range} today={scenario.referenceDate} categories={categories}
    onDelete={id => setItems(items.filter(item => item.id !== id))}
    onSave={(draft, amount, id) => {
      const next = saveEntry(items, categories, { ...draft, id: id ?? crypto.randomUUID() }, amount);
      periodTotals(next);
      setItems(next);
    }} />;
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
