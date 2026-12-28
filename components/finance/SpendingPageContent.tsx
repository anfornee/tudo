"use client";

import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { financeDateContext, loadSpending, writeSpending } from "@/lib/finance/client";
import type { SpendingCommand, SpendingData } from "@/lib/finance/spending";
import { SpendingDashboard } from "./SpendingDashboard";
import { SpendingCategories } from "./SpendingCategories";

export function SpendingPageContent({ accountId = "", onChanged }: { accountId?: string; onChanged?: () => Promise<void> }) {
  const [today] = useState(() => financeDateContext().asOf);
  const monthStart = today.slice(0, 7) + "-01";
  const yearAgo = String(Number(today.slice(0, 4)) - 1) + monthStart.slice(4);
  const [dates, setDates] = useState({ from: accountId ? yearAgo : monthStart, to: today });
  const [data, setData] = useState<SpendingData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await loadSpending(dates.from, dates.to, controller.signal, accountId);
        if (controller.signal.aborted) return;
        if (result.truncated) throw new Error("Over 5,000 records. Choose a shorter date range.");
        setData(result);
        setError("");
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Unable to load spending.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [dates, reload, accountId]);

  function refresh() {
    setLoading(true);
    setReload(value => value + 1);
  }

  async function commit(command: SpendingCommand) {
    await writeSpending(command);
    refresh();
    await onChanged?.();
  }

  return <div className="mx-auto max-w-3xl space-y-5">
    {!accountId && <Link href="/finance" className={buttonVariants({ variant: "outline" })}><ArrowLeft />Finance</Link>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>{accountId ? <h2 className="text-xl font-semibold tracking-tight">Account activity</h2>
        : <h1 className="text-2xl font-semibold tracking-tight">Spending</h1>}
        <p className="text-sm text-muted-foreground">{accountId ? "Expenses, refunds and recent balance adjustments. Use Reconciliations for the original balance checks." : "Select a payment account to update its balance."}</p></div>
      {data && !accountId && <SpendingCategories key={data.catalogVersion} categories={data.categories}
        onSave={categories => commit({ action: "categories", id: "categories", categories, version: data.catalogVersion })} />}
    </div>
    {loading && <p role="status">Loading spending…</p>}
    {error && <div role="alert" className="space-y-2 text-destructive"><p>{error}</p>
      <Button type="button" variant="outline" onClick={refresh}><RefreshCw />Retry</Button></div>}
    <SpendingDashboard accountId={accountId} entries={data?.entries ?? []} categories={data?.categories ?? []} accounts={data?.accounts} deposits={data?.deposits} reconciliations={data?.reconciliations}
      today={today} initialRange={{ ...dates, category: "" }} pending={loading || !!error}
      onDatesChange={(from, to) => { setLoading(true); setDates({ from, to }); }}
      onSave={(draft, amount, id, operationId) => commit({ action: id ? "edit" : "create", id: id || operationId,
        version: draft.version, draft, amount })}
      onDelete={(id, version) => commit({ action: "delete", id, version })} />
  </div>;
}
