"use client";

import { AlertTriangle, Archive, Check, CircleDollarSign, Clock, FileSearch, Loader2, Pencil, Plus, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FinanceModal } from "@/components/finance/FinanceModal";
import { ObligationForm, OverrideAmountForm, PaymentForm } from "@/components/finance/ObligationForms";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createObligation,
  loadFinanceOverview,
  loadMigrationPreview,
  loadObligations,
  migrateBills,
  updateObligation,
  updateOccurrence,
  type LegacyMigrationPreview,
  type ObligationReadModel,
} from "@/lib/finance/client";
import { formatMinorCurrency } from "@/lib/finance/money";
import { obligationCategories, type FinanceObligation, type FinanceOverview, type ObligationFundingView } from "@/lib/finance/types";

type Modal = { kind: "obligation"; obligation?: FinanceObligation } | { kind: "payment"; occurrence: ObligationFundingView } | { kind: "override"; occurrence: ObligationFundingView } | { kind: "migration" };

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
function formatDate(value: string) { return dateFormatter.format(new Date(`${value}T00:00:00Z`)); }
function monthLabel(value: string) { return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value.slice(0, 7)}-01T00:00:00Z`)); }

function Metric({ label, value, detail, warning = false }: { label: string; value: string; detail: string; warning?: boolean }) {
  return <Card size="sm" className={warning ? "ring-destructive/30" : undefined}><CardHeader><CardDescription>{label}</CardDescription><CardTitle className={`text-2xl tabular-nums ${warning ? "text-destructive" : ""}`}>{value}</CardTitle></CardHeader><CardContent><p className="text-xs text-muted-foreground">{detail}</p></CardContent></Card>;
}

function FundingBar({ item }: { item: ObligationFundingView }) {
  if (item.status !== "expected") return <p className="text-xs font-medium capitalize text-muted-foreground">{item.status}</p>;
  return <div className="space-y-1"><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.min(100, item.fundingPercent)}%` }} /></div><p className="text-xs"><span className="font-medium">{item.fundingStatus.replaceAll("_", " ")}</span> · {formatMinorCurrency(item.fundedAmountMinor)} funded · {formatMinorCurrency(item.remainingFundingMinor)} remaining</p></div>;
}

export function ObligationsPageContent() {
  const [data, setData] = useState<ObligationReadModel | null>(null);
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [horizonDays, setHorizonDays] = useState(90);
  const [category, setCategory] = useState("all");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [migration, setMigration] = useState<LegacyMigrationPreview[]>([]);
  const [migrationResult, setMigrationResult] = useState<Array<{ legacyBillId: string; status: "migrated" | "skipped" | "failed"; message?: string }>>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [next, financial] = await Promise.all([
        loadObligations({ horizonDays, category: category === "all" ? undefined : category, includeCompleted }),
        loadFinanceOverview(),
      ]);
      setData(next); setOverview(financial); setError(null);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to load obligations."); }
    finally { setLoading(false); }
  }, [category, horizonDays, includeCompleted]);
  useEffect(() => {
    let active = true;
    Promise.all([
      loadObligations({ horizonDays, category: category === "all" ? undefined : category, includeCompleted }),
      loadFinanceOverview(),
    ]).then(([next, financial]) => {
      if (active) { setData(next); setOverview(financial); setError(null); }
    }).catch((error) => {
      if (active) setError(error instanceof Error ? error.message : "Unable to load obligations.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [category, horizonDays, includeCompleted]);

  async function perform(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(null); setMessage(null);
    try { await action(); setModal(null); setMessage(success); await load(); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save this change."); }
    finally { setBusy(false); }
  }

  const groups = useMemo(() => {
    const result = new Map<string, ObligationFundingView[]>();
    for (const item of data?.items ?? []) {
      const key = item.dueDate.slice(0, 7);
      result.set(key, [...(result.get(key) ?? []), item]);
    }
    return [...result.entries()];
  }, [data]);

  async function openMigration() {
    setModal({ kind: "migration" }); setError(null); setMigrationResult([]);
    try { setMigration((await loadMigrationPreview()).items); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to preview migration."); }
  }

  async function runMigration() {
    setBusy(true); setError(null); setMessage(null);
    try {
      const result = await migrateBills();
      setMigrationResult(result.results);
      setMigration((await loadMigrationPreview()).items);
      const migrated = result.results.filter((item) => item.status === "migrated").length;
      const failed = result.results.filter((item) => item.status === "failed").length;
      setMessage(`${migrated} bill${migrated === 1 ? "" : "s"} migrated; ${failed} failed. Legacy Bills are unchanged.`);
      await load();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to migrate bills."); }
    finally { setBusy(false); }
  }

  const findTemplate = (item: ObligationFundingView) => data?.obligations.find((obligation) => obligation.id === item.obligationId);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Obligations</h1><p className="mt-1 text-sm text-muted-foreground">Upcoming deadlines, payment facts, and deterministic funding readiness.</p></div><div className="flex flex-wrap gap-2"><Link href="/finance" className={buttonVariants({ variant: "outline" })}>Finance overview</Link><Link href="/finance/paychecks" className={buttonVariants({ variant: "outline" })}>Paycheck planner</Link><Button variant="outline" onClick={() => void openMigration()}><FileSearch />Migrate bills</Button><Button onClick={() => setModal({ kind: "obligation" })}><Plus />Add obligation</Button></div></div>
    {message && <p role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {data && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Upcoming total" value={formatMinorCurrency(data.metrics.upcomingTotalMinor)} detail={`${data.metrics.unpaidCount} unpaid occurrences`} /><Metric label="Funded" value={formatMinorCurrency(data.metrics.fundedAmountMinor)} detail="Assigned once across shared buckets" /><Metric label="Funding required" value={formatMinorCurrency(data.metrics.remainingFundingMinor)} detail="Unfunded amount in this view" warning={data.metrics.remainingFundingMinor > 0} /><Metric label="Overdue" value={String(data.metrics.overdueCount)} detail={`${data.metrics.dueWithin7DaysCount} due within 7 days`} warning={data.metrics.overdueCount > 0} /></div>}
    <Card size="sm"><CardContent className="flex flex-wrap items-center gap-3 py-4"><Select value={String(horizonDays)} onValueChange={(value) => value && setHorizonDays(Number(value))}><SelectTrigger className="w-36" aria-label="Date range"><SelectValue className="min-w-0 truncate block">{new Map([[30,"Next 30 days"],[90,"Next 90 days"],[180,"Next 6 months"],[366,"Next year"]]).get(horizonDays)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="30">Next 30 days</SelectItem><SelectItem value="90">Next 90 days</SelectItem><SelectItem value="180">Next 6 months</SelectItem><SelectItem value="366">Next year</SelectItem></SelectContent></Select><Select value={category} onValueChange={(value) => value && setCategory(value)}><SelectTrigger className="w-40" aria-label="Category"><SelectValue className="min-w-0 truncate block">{category === "all" ? "All categories" : category}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{obligationCategories.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}</SelectContent></Select><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={includeCompleted} onChange={(event) => setIncludeCompleted(event.target.checked)} />Show completed</label>{data && <span className="ml-auto text-xs text-muted-foreground">Timezone: {data.timeZone}</span>}</CardContent></Card>
    {loading ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div> : groups.length ? <div className="space-y-6">{groups.map(([month, items]) => <section key={month} className="space-y-3"><h2 className="text-lg font-semibold">{monthLabel(`${month}-01`)}</h2><div className="space-y-3">{items.map((item) => {
      const template = findTemplate(item);
      const underfunded = item.status === "expected" && item.remainingFundingMinor > 0;
      return <Card key={item.id} size="sm" className={underfunded ? "ring-amber-500/40" : undefined}><CardContent className="space-y-3 py-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate font-semibold">{item.obligationName}</p>{item.displayStatus === "overdue" && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">Overdue</span>}{item.displayStatus === "due" && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium">Due today</span>}{item.status === "paid" && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">Paid</span>}</div><p className="mt-1 text-sm text-muted-foreground">{formatDate(item.dueDate)} · <span className="capitalize">{item.category}</span>{item.fundingBucketName ? ` · ${item.fundingBucketName}` : " · No funding bucket"}</p></div><p className="shrink-0 text-lg font-semibold tabular-nums">{formatMinorCurrency(item.expectedAmountMinor)}</p></div><FundingBar item={item} />{underfunded && <div className="flex gap-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><p>Needs {formatMinorCurrency(item.remainingFundingMinor)} more before its deadline.</p></div>}<div className="flex flex-wrap gap-2">{item.status === "expected" ? <><Button size="xs" onClick={() => setModal({ kind: "payment", occurrence: item })}><Check />Record paid</Button><Button size="xs" variant="outline" onClick={() => setModal({ kind: "override", occurrence: item })}><CircleDollarSign />Override amount</Button><Button size="xs" variant="ghost" onClick={() => void perform(() => updateOccurrence(item.id, { action: "skip", expectedVersion: item.version, note: "Skipped manually" }), "Occurrence skipped.")}>Skip</Button></> : item.status === "paid" ? <Button size="xs" variant="outline" onClick={() => void perform(() => updateOccurrence(item.id, { action: "correct_payment", expectedVersion: item.version, note: "Payment record corrected" }), "Payment record corrected; occurrence is unpaid again.")}><RotateCcw />Correct payment</Button> : <Button size="xs" variant="outline" onClick={() => void perform(() => updateOccurrence(item.id, { action: "restore", expectedVersion: item.version, note: "Occurrence restored" }), "Occurrence restored.")}><RotateCcw />Restore</Button>}{template && <Button size="xs" variant="ghost" onClick={() => setModal({ kind: "obligation", obligation: template })}><Pencil />Edit series</Button>}{template?.isActive && <Button size="xs" variant="ghost" onClick={() => void perform(() => updateObligation(template.id, { name: template.name, category: template.category, expectedAmount: (template.expectedAmountMinor / 100).toFixed(2), amountCertainty: template.amountCertainty, recurrenceType: template.recurrence.type, dayOfMonth: template.recurrence.type === "monthly" ? template.recurrence.dayOfMonth : 1, oneTimeDate: template.recurrence.type === "one_time" ? template.recurrence.date : template.startDate, startDate: template.startDate, endDate: template.endDate ?? "", accountId: template.accountId ?? "", fundingBucketId: template.fundingBucketId ?? "", fundingPriority: template.fundingPriority, isAutopay: template.isAutopay, isSubscription: template.isSubscription, notificationsEnabled: template.notificationsEnabled, notes: template.notes ?? "", isActive: false, expectedVersion: template.version }), "Obligation deactivated.")}><Archive />Deactivate</Button>}</div></CardContent></Card>;
    })}</div></section>)}</div> : <Card size="sm"><CardContent className="py-12 text-center"><Clock className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">No obligations in this range</p><p className="mt-1 text-sm text-muted-foreground">Add one manually or preview migration from Monthly Bills.</p></CardContent></Card>}
    {modal?.kind === "obligation" && <FinanceModal title={modal.obligation ? "Edit obligation" : "Add obligation"} onClose={() => setModal(null)}><ObligationForm obligation={modal.obligation} accounts={overview?.accounts ?? []} busy={busy} onSubmit={(value) => modal.obligation ? perform(() => updateObligation(modal.obligation!.id, { ...value, isActive: modal.obligation!.isActive, expectedVersion: modal.obligation!.version }), "Obligation updated.") : perform(() => createObligation(value), "Obligation added.")} /></FinanceModal>}
    {modal?.kind === "payment" && <FinanceModal title={`Record ${modal.occurrence.obligationName} paid`} onClose={() => setModal(null)}><PaymentForm occurrence={modal.occurrence} busy={busy} onSubmit={(value) => perform(() => updateOccurrence(modal.occurrence.id, { action: "record_payment", expectedVersion: modal.occurrence.version, ...value }), "Payment recorded.")} /></FinanceModal>}
    {modal?.kind === "override" && <FinanceModal title={`Override ${modal.occurrence.obligationName}`} onClose={() => setModal(null)}><OverrideAmountForm occurrence={modal.occurrence} busy={busy} onSubmit={(overrideAmount) => perform(() => updateOccurrence(modal.occurrence.id, { action: "override_amount", expectedVersion: modal.occurrence.version, overrideAmount }), "Occurrence amount updated.")} /></FinanceModal>}
    {modal?.kind === "migration" && <FinanceModal title="Migrate Monthly Bills" onClose={() => setModal(null)}><div className="space-y-4"><p className="text-sm text-muted-foreground">Preview only copies eligible bills into Finance obligations. Legacy Bills remain unchanged and repeated migrations are safe.</p>{migration.length ? <div className="max-h-72 divide-y overflow-y-auto">{migration.map((item) => <div key={item.legacyBillId} className="py-3"><div className="flex justify-between gap-3"><p className="font-medium">{item.name}</p><span className="text-xs font-medium">{item.alreadyMigrated ? "Migrated" : item.eligible ? "Ready" : "Blocked"}</span></div><p className="text-xs text-muted-foreground">{item.amountMinor === null ? "Invalid amount" : formatMinorCurrency(item.amountMinor)} · day {item.dueDay}{item.errors.length ? ` · ${item.errors.join(" ")}` : ""}</p></div>)}</div> : <p className="py-6 text-center text-sm text-muted-foreground">No legacy bills found.</p>}{migrationResult.length > 0 && <div className="rounded-2xl bg-muted/40 p-3 text-sm"><p className="font-medium">Last migration result</p><ul className="mt-2 space-y-1">{migrationResult.map((item) => <li key={item.legacyBillId}><span className="capitalize">{item.status}</span>: {migration.find((source) => source.legacyBillId === item.legacyBillId)?.name ?? item.legacyBillId}{item.message ? ` — ${item.message}` : ""}</li>)}</ul></div>}<Button className="w-full" disabled={busy || !migration.some((item) => item.eligible)} onClick={() => void runMigration()}>{busy && <Loader2 className="animate-spin" />}Migrate eligible bills</Button></div></FinanceModal>}
  </div>;
}
