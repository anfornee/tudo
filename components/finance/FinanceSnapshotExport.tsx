"use client";

import { AlertTriangle, Download, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  downloadFinancialSnapshot,
  financeDateContext,
  loadFinancialSnapshot,
  type FinancialSnapshotRequest,
} from "@/lib/finance/client";
import { formatMinorCurrency } from "@/lib/finance/money";
import type { FinancialSnapshot } from "@/lib/finance/snapshot-types";

function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function initialRequest(): FinancialSnapshotRequest {
  const context = financeDateContext(30);
  return {
    asOf: context.asOf,
    from: context.asOf,
    to: context.to,
    historyFrom: addDays(context.asOf, -30),
    timeZone: context.timeZone,
    includeArchived: false,
  };
}

export function FinanceSnapshotExport() {
  const [options, setOptions] = useState<FinancialSnapshotRequest>(initialRequest);
  const [snapshot, setSnapshot] = useState<FinancialSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setSnapshot(await loadFinancialSnapshot(options)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to preview the snapshot."); }
    finally { setLoading(false); }
  }, [options]);

  useEffect(() => {
    let active = true;
    loadFinancialSnapshot(options)
      .then((result) => { if (active) { setSnapshot(result); setError(null); } })
      .catch((failure) => { if (active) setError(failure instanceof Error ? failure.message : "Unable to preview the snapshot."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [options]);

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      const result = await downloadFinancialSnapshot(options);
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to download the snapshot.");
    } finally {
      setDownloading(false);
    }
  }

  function updateOptions(update: (current: FinancialSnapshotRequest) => FinancialSnapshotRequest) {
    setSnapshot(null);
    setLoading(true);
    setOptions(update);
  }

  return <div className="space-y-5">
    <div className="rounded-2xl border bg-muted/30 p-4 text-sm">
      <div className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /><div><p className="font-medium">Private, local download</p><p className="mt-1 text-muted-foreground">Tudo creates this read-only JSON file only after you click download. It is not stored in the cloud or sent to an AI provider.</p></div></div>
    </div>

    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2"><Label htmlFor="snapshot-from">Reporting start</Label><Input id="snapshot-from" type="date" value={options.from} onChange={(event) => updateOptions((current) => ({ ...current, from: event.target.value }))} /></div>
      <div className="grid gap-2"><Label htmlFor="snapshot-to">Reporting end</Label><Input id="snapshot-to" type="date" value={options.to} onChange={(event) => updateOptions((current) => ({ ...current, to: event.target.value }))} /></div>
      <div className="grid gap-2"><Label htmlFor="snapshot-history">Recent-history start</Label><Input id="snapshot-history" type="date" value={options.historyFrom} onChange={(event) => updateOptions((current) => ({ ...current, historyFrom: event.target.value }))} /></div>
      <div className="grid gap-2"><Label htmlFor="snapshot-as-of">Financial as-of date</Label><Input id="snapshot-as-of" type="date" value={options.asOf} onChange={(event) => updateOptions((current) => ({ ...current, asOf: event.target.value }))} /></div>
    </div>
    <label className="flex min-h-11 items-center gap-3 rounded-2xl border px-3 text-sm"><input type="checkbox" checked={options.includeArchived} onChange={(event) => updateOptions((current) => ({ ...current, includeArchived: event.target.checked }))} className="size-4" />Include archived accounts and buckets</label>

    <div>
      <p className="font-medium">Included information</p>
      <p className="mt-1 text-sm text-muted-foreground">Current account balances and buckets, obligation funding, expected and received income, recent paycheck plans, spending records with merchant descriptions, data-quality warnings, and explicit capability limitations.</p>
    </div>

    {error && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {loading ? <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Building read-only preview…</div> : snapshot && <>
      <div className="grid grid-cols-2 gap-3 rounded-2xl border p-4 text-sm">
        <div><p className="text-muted-foreground">Cash balances</p><p className="font-semibold tabular-nums">{formatMinorCurrency(snapshot.summary.actual.totalCashAccountBalancesMinor)}</p></div>
        <div><p className="text-muted-foreground">Unallocated cash</p><p className="font-semibold tabular-nums">{formatMinorCurrency(snapshot.summary.actual.totalUnallocatedCashMinor)}</p></div>
        <div><p className="text-muted-foreground">Upcoming obligations</p><p className="font-semibold tabular-nums">{formatMinorCurrency(snapshot.summary.projected.upcomingObligationTotalMinor)}</p></div>
        <div><p className="text-muted-foreground">Expected income</p><p className="font-semibold tabular-nums">{formatMinorCurrency(snapshot.summary.projected.expectedUpcomingIncomeMinor)}</p></div>
        <div><p className="text-muted-foreground">Net spending {snapshot.spending.truncated && "(partial)"}</p><p className="font-semibold tabular-nums">{formatMinorCurrency(snapshot.spending.netMinor)}</p></div>
      </div>
      <div>
        <p className="font-medium">Warnings and limitations</p>
        {snapshot.warnings.length ? <div className="mt-2 max-h-44 space-y-2 overflow-y-auto pr-1">{snapshot.warnings.map((warning, index) => <div key={`${warning.code}-${warning.entityId}-${index}`} className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300" /><p>{warning.message}</p></div>)}</div> : <p className="mt-1 text-sm text-muted-foreground">No data-quality warnings were detected for this range.</p>}
        <p className="mt-2 text-xs text-muted-foreground">{snapshot.limitations.length} documented limitations · schema {snapshot.schemaVersion} · finance revision {snapshot.metadata.financialStateVersion}</p>
      </div>
    </>}

    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" disabled={loading || downloading} onClick={() => void preview()}><RefreshCw />Refresh preview</Button>
      <Button disabled={!snapshot || loading || downloading} onClick={() => void download()}>{downloading ? <Loader2 className="animate-spin" /> : <Download />}Download JSON</Button>
    </div>
  </div>;
}
