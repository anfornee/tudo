"use client";
import { AllocationReview } from "./AllocationReview";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, CircleDollarSign, Loader2, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  loadPaycheckPlanningContext,
  savePaycheckPlan,
  transitionPaycheckPlan,
  type PaycheckPlanLineDraft,
} from "@/lib/finance/client";
import { formatMinorCurrency, parseMoneyToMinor } from "@/lib/finance/money";
import {
  buildPaycheckFundingPreview,
  calculatePaycheckPlanTotals,
  executionForAllocationType,
  suggestUpcomingFunding,
} from "@/lib/finance/paycheck-calculations";
import type {
  FinanceIncomeOccurrence,
  PaycheckAllocationType,
  PaycheckPlan,
  PaycheckPlanLine,
  PaycheckPlanningContext,
} from "@/lib/finance/types";

const allocationLabels: Record<PaycheckAllocationType, string> = {
  bucket_allocation: "Allocate to bucket",
  bucket_release: "Release existing bucket funds",
  account_transfer: "Transfer to another account",
  everyday_spending: "Everyday spending",
  external_commitment: "External spending commitment",
  unallocated_buffer: "Unallocated checking buffer",
};

function minorDraft(value: number) { return (value / 100).toFixed(2); }
function formatDate(value: string) { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`)); }
function newLine(type: PaycheckAllocationType = "bucket_allocation"): PaycheckPlanLineDraft {
  return { id: crypto.randomUUID(), type, amount: "", label: "", bucketId: null, destinationAccountId: null, obligationOccurrenceId: null };
}

function incomeOptionLabel(item: FinanceIncomeOccurrence, receiptAmount?: number) {
  return `${item.status === "received" ? "Received" : "Expected"} · ${item.sourceName} · ${formatDate(item.expectedDate)} · ${formatMinorCurrency(receiptAmount ?? item.expectedAmountMinor)}`;
}

export function PaycheckPlannerContent() {
  const [context, setContext] = useState<PaycheckPlanningContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<PaycheckPlan | null>(null);
  const [incomeOccurrenceId, setIncomeOccurrenceId] = useState("");
  const [lines, setLines] = useState<PaycheckPlanLineDraft[]>([]);
  const [notes, setNotes] = useState("");

  async function load() {
    const result = await loadPaycheckPlanningContext();
    setContext(result);
    setIncomeOccurrenceId((current) => current || result.income.occurrences.find((item) => item.status === "received")?.id || result.income.occurrences.find((item) => item.status === "expected")?.id || "");
    setError(null);
  }
  useEffect(() => { let active = true; loadPaycheckPlanningContext().then((result) => { if (active) { setContext(result); setIncomeOccurrenceId(result.income.occurrences.find((item) => item.status === "received")?.id || result.income.occurrences.find((item) => item.status === "expected")?.id || ""); } }).catch((error) => { if (active) setError(error instanceof Error ? error.message : "Unable to load paycheck planning."); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);

  const activeReceiptByOccurrence = useMemo(() => new Map(context?.income.receipts.filter((receipt) => receipt.status === "active").map((receipt) => [receipt.occurrenceId, receipt]) ?? []), [context]);
  const selectedIncome = context?.income.occurrences.find((item) => item.id === incomeOccurrenceId) ?? null;
  const selectedReceipt = selectedIncome ? activeReceiptByOccurrence.get(selectedIncome.id) : undefined;
  const sourceAmountMinor = selectedReceipt?.actualAmountMinor ?? selectedIncome?.expectedAmountMinor ?? 0;
  const sourceDate = selectedReceipt?.actualDate ?? selectedIncome?.expectedDate ?? context?.asOfDate ?? "";
  const depositAccountId = selectedReceipt?.destinationAccountId ?? selectedIncome?.destinationAccountId ?? "";
  const depositAccount = context?.overview.accounts.find((account) => account.id === depositAccountId);
  const activeBuckets = depositAccount?.buckets.filter((bucket) => !bucket.isArchived) ?? [];

  const parsedLines = useMemo(() => {
    const result: PaycheckPlanLine[] = [];
    try {
      for (const line of lines) {
        if (!line.amount.trim()) continue;
        const amountMinor = parseMoneyToMinor(line.amount);
        if (amountMinor <= 0) continue;
        result.push({ ...line, amountMinor, label: line.label.trim() || allocationLabels[line.type], execution: executionForAllocationType(line.type) });
      }
      return result;
    } catch { return []; }
  }, [lines]);
  const totals = useMemo(() => {
    try { return sourceAmountMinor > 0 ? calculatePaycheckPlanTotals(sourceAmountMinor, parsedLines) : null; }
    catch { return null; }
  }, [parsedLines, sourceAmountMinor]);
  const preview = useMemo(() => {
    if (!context || !selectedIncome) return [];
    try {
      return buildPaycheckFundingPreview({
        obligations: context.obligations,
        buckets: context.overview.accounts.flatMap((account) => account.buckets),
        accounts: [...context.overview.accounts, ...context.overview.archivedAccounts],
        lines: parsedLines,
        futureIncome: context.income.occurrences,
        selectedIncomeDate: sourceDate,
        asOfDate: context.asOfDate,
      });
    } catch { return context.obligations; }
  }, [context, parsedLines, selectedIncome, sourceDate]);
  const virtualDelta = parsedLines.reduce((sum, line) => line.type === "bucket_allocation" ? sum + line.amountMinor : line.type === "bucket_release" ? sum - line.amountMinor : sum, 0);
  const projectedCheckingBuffer = (depositAccount?.unallocatedMinor ?? 0) - virtualDelta;

  function changeLine(id: string, update: Partial<PaycheckPlanLineDraft>) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, ...update } : line));
  }
  function changeLineType(id: string, type: PaycheckAllocationType) {
    changeLine(id, { type, bucketId: null, destinationAccountId: null, obligationOccurrenceId: null, label: "" });
  }
  function resetEditor() { setEditingPlan(null); setLines([]); setNotes(""); }
  function editPlan(plan: PaycheckPlan) {
    setEditingPlan(plan); setIncomeOccurrenceId(plan.incomeOccurrenceId); setNotes(plan.notes ?? "");
    setLines(plan.lines.map((line) => ({ ...line, amount: minorDraft(line.amountMinor) })));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function fundUpcoming() {
    const suggestion = suggestUpcomingFunding(sourceAmountMinor, context?.obligations ?? []);
    const suggested = [...suggestion.totals.entries()].map(([bucketId, value]) => ({
      ...newLine("bucket_allocation"),
      amount: minorDraft(value.amountMinor),
      label: `Fund ${context?.obligations.find((item) => item.id === value.obligationOccurrenceId)?.obligationName ?? "upcoming obligation"}`,
      bucketId,
      obligationOccurrenceId: value.obligationOccurrenceId,
    }));
    setLines(suggested);
  }
  async function perform(action: () => Promise<unknown>, success: string, reset = false) {
    setBusy(true); setError(null); setMessage(null);
    try { await action(); await load(); if (reset) resetEditor(); setMessage(success); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save paycheck plan."); }
    finally { setBusy(false); }
  }
  async function save(status: "draft" | "planned") {
    if (!selectedIncome) return;
    await perform(() => savePaycheckPlan({
      planId: editingPlan?.id,
      sourceType: editingPlan?.sourceType ?? (selectedIncome.status === "received" ? "received_income" : "expected_income"),
      incomeOccurrenceId: selectedIncome.id,
      incomeReceiptId: editingPlan?.incomeReceiptId ?? selectedReceipt?.id ?? null,
      status,
      lines,
      notes,
      expectedVersion: editingPlan?.version ?? null,
    }), status === "draft" ? "Draft plan saved. No balances or buckets changed." : "Plan marked ready. No balances or buckets changed.", true);
  }

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Paycheck planner</h1><p className="mt-1 text-sm text-muted-foreground">Plan incoming money, preview readiness, then explicitly confirm completed virtual allocations.</p></div><div className="flex flex-wrap gap-2"><Link href="/finance" className={buttonVariants({ variant: "outline" })}>Finance overview</Link><Link href="/finance/income" className={buttonVariants({ variant: "outline" })}>Income</Link></div></div>
    {message && <p role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {!context?.income.occurrences.length ? <Card><CardContent className="py-12 text-center"><CircleDollarSign className="mx-auto size-9 text-muted-foreground" /><p className="mt-3 font-medium">Add an income schedule first</p><p className="mt-1 text-sm text-muted-foreground">The planner starts from an expected or received income occurrence.</p><Link href="/finance/income" className={`${buttonVariants({ variant: "default" })} mt-4`}><Plus />Add income</Link></CardContent></Card> : <>
      <Card><CardHeader><CardTitle>{editingPlan ? "Edit paycheck plan" : "Create a paycheck plan"}</CardTitle><CardDescription>Draft and planned changes are projections only.</CardDescription></CardHeader><CardContent className="space-y-5">
        <div className="space-y-2"><Label>Selected paycheck</Label><Select disabled={Boolean(editingPlan)} value={incomeOccurrenceId} onValueChange={(value) => value && setIncomeOccurrenceId(value)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{selectedIncome ? incomeOptionLabel(selectedIncome, sourceAmountMinor) : "Choose income"}</SelectValue></SelectTrigger><SelectContent>{context.income.occurrences.filter((item) => item.status === "expected" || item.status === "received").map((item) => <SelectItem key={item.id} value={item.id}>{incomeOptionLabel(item, activeReceiptByOccurrence.get(item.id)?.actualAmountMinor)}</SelectItem>)}</SelectContent></Select></div>
        {selectedIncome && <div className="grid gap-3 rounded-2xl bg-muted/45 p-4 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Planning amount</p><p className="text-xl font-semibold tabular-nums">{formatMinorCurrency(sourceAmountMinor)}</p><p className="text-xs text-muted-foreground">{selectedReceipt ? selectedReceipt.balanceEffect === "deposit" ? "Received and deposited" : "Received / record only" : "Expected projection"}</p></div><div><p className="text-xs text-muted-foreground">Deposit account</p><p className="font-semibold">{depositAccount?.name ?? "Unavailable"}</p><p className="text-xs text-muted-foreground">{depositAccount ? `${formatMinorCurrency(depositAccount.currentBalanceMinor)} current balance` : ""}</p></div><div><p className="text-xs text-muted-foreground">Income date</p><p className="font-semibold">{formatDate(sourceDate)}</p><p className="text-xs text-muted-foreground">{selectedReceipt ? "Actual" : "Expected"}</p></div></div>}
        {!selectedReceipt && <div className="flex gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><p>This is a hypothetical plan. It cannot be confirmed and does not make projected income available.</p></div>}
        {selectedIncome && depositAccount && !lines.length && !busy && (selectedReceipt || selectedIncome.status === "expected") &&
          <AllocationReview key={incomeOccurrenceId + context.overview.revision} context={context} occurrenceId={incomeOccurrenceId} replace={setLines} />}
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Proposed allocations</h3><p className="text-sm text-muted-foreground">Virtual allocations, external actions, and retained cash are labeled separately.</p></div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={fundUpcoming}><Sparkles />Fund upcoming</Button><Button size="sm" onClick={() => setLines((current) => [...current, newLine()])}><Plus />Add line</Button></div></div>
        <div className="space-y-3">{lines.map((line) => <div key={line.id} className="grid gap-3 rounded-2xl border p-3 sm:grid-cols-[1.25fr_1fr_0.7fr_auto] sm:items-end"><div className="space-y-2"><Label>Allocation type</Label><Select value={line.type} onValueChange={(value) => value && changeLineType(line.id, value as PaycheckAllocationType)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{allocationLabels[line.type]}</SelectValue></SelectTrigger><SelectContent>{Object.entries(allocationLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>{line.type === "bucket_release" ? "Source bucket" : line.type === "bucket_allocation" ? "Destination bucket" : line.type === "account_transfer" ? "Destination account" : "Purpose"}</Label>{line.type === "bucket_allocation" || line.type === "bucket_release" ? <Select value={line.bucketId ?? ""} onValueChange={(value) => value && changeLine(line.id, { bucketId: value, label: line.label || activeBuckets.find((bucket) => bucket.id === value)?.name || "" })}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{activeBuckets.find(bucket => bucket.id === line.bucketId)?.name ?? "Choose bucket"}</SelectValue></SelectTrigger><SelectContent>{activeBuckets.map((bucket) => <SelectItem key={bucket.id} value={bucket.id}>{bucket.name} · {formatMinorCurrency(bucket.currentAllocatedMinor)}</SelectItem>)}</SelectContent></Select> : line.type === "account_transfer" ? <Select value={line.destinationAccountId ?? ""} onValueChange={(value) => value && changeLine(line.id, { destinationAccountId: value, label: line.label || context.overview.accounts.find((account) => account.id === value)?.name || "" })}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{context.overview.accounts.find(account => account.id === line.destinationAccountId)?.name ?? "Choose account"}</SelectValue></SelectTrigger><SelectContent>{context.overview.accounts.filter((account) => account.id !== depositAccountId && account.type !== "credit_card" && !account.isArchived).map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select> : <Input maxLength={100} placeholder={allocationLabels[line.type]} value={line.label} onChange={(event) => changeLine(line.id, { label: event.target.value })} />}</div><div className="space-y-2"><Label>Amount</Label><Input inputMode="decimal" placeholder="0.00" value={line.amount} onChange={(event) => changeLine(line.id, { amount: event.target.value })} /></div><Button size="icon-sm" variant="ghost" aria-label="Remove allocation" onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}><Trash2 /></Button></div>)}</div>
        <div className="space-y-2"><Label htmlFor="plan-notes">Plan notes</Label><Input id="plan-notes" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
        <div className="grid gap-3 rounded-2xl border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4"><div><p className="text-xs text-muted-foreground">Planning amount</p><p className="text-lg font-semibold tabular-nums">{formatMinorCurrency(sourceAmountMinor)}</p></div><div><p className="text-xs text-muted-foreground">From existing buckets</p><p className="text-lg font-semibold tabular-nums">{formatMinorCurrency(totals?.releasedExistingMinor ?? 0)}</p></div><div><p className="text-xs text-muted-foreground">Paycheck allocated</p><p className="text-lg font-semibold tabular-nums">{formatMinorCurrency(totals?.paycheckAllocatedMinor ?? 0)}</p></div><div><p className="text-xs text-muted-foreground">Paycheck unallocated</p><p className={`text-lg font-semibold tabular-nums ${(totals?.unallocatedMinor ?? 0) < 0 ? "text-destructive" : ""}`}>{formatMinorCurrency(totals?.unallocatedMinor ?? sourceAmountMinor)}</p></div><div><p className="text-xs text-muted-foreground">Projected account buffer</p><p className={`text-lg font-semibold tabular-nums ${projectedCheckingBuffer < 0 ? "text-destructive" : ""}`}>{formatMinorCurrency(projectedCheckingBuffer)}</p></div></div>
        <div className="flex flex-wrap justify-end gap-2">{editingPlan && <Button variant="ghost" onClick={resetEditor}><X />Stop editing</Button>}{editingPlan?.status !== "planned" && <Button variant="outline" disabled={busy || !selectedIncome || !totals || totals.resourcesRemainingMinor < 0} onClick={() => void save("draft")}>Save draft</Button>}<Button disabled={busy || !selectedIncome || !totals || totals.resourcesRemainingMinor < 0} onClick={() => void save("planned")}>{busy && <Loader2 className="animate-spin" />}{editingPlan?.status === "planned" ? "Save planned changes" : "Mark ready"}</Button></div>
      </CardContent></Card>

      <section className="space-y-3"><div><h2 className="text-lg font-semibold">Funding readiness preview</h2><p className="text-sm text-muted-foreground">Before and after proposed virtual allocations; future paychecks stay projections.</p></div>{preview.filter((item) => item.status === "expected").length ? <div className="space-y-3">{preview.filter((item) => item.status === "expected").map((item) => <Card key={item.id} size="sm" className={item.projectedRemainingFundingMinor > 0 ? "ring-amber-500/30" : undefined}><CardContent className="grid gap-3 py-4 sm:grid-cols-[1.4fr_repeat(3,0.8fr)] sm:items-center"><div><p className="font-semibold">{item.obligationName}</p><p className="text-sm text-muted-foreground">Due {formatDate(item.dueDate)} · {item.expectedPaychecksRemaining} expected paycheck{item.expectedPaychecksRemaining === 1 ? "" : "s"} remaining</p><p className="text-xs capitalize text-muted-foreground">{item.timingIndicator.replaceAll("_", " ")}</p></div><div><p className="text-xs text-muted-foreground">Required</p><p className="font-semibold tabular-nums">{formatMinorCurrency(item.expectedAmountMinor)}</p></div><div><p className="text-xs text-muted-foreground">Currently funded</p><p className="font-semibold tabular-nums">{formatMinorCurrency(item.fundedAmountMinor)}</p><p className="text-xs text-muted-foreground">Short {formatMinorCurrency(item.remainingFundingMinor)}</p></div><div><p className="text-xs text-muted-foreground">Projected funded</p><p className="font-semibold tabular-nums">{formatMinorCurrency(item.projectedFundedAmountMinor)}</p><p className={item.projectedRemainingFundingMinor > 0 ? "text-xs text-amber-700 dark:text-amber-300" : "text-xs text-emerald-700 dark:text-emerald-300"}>{item.projectedRemainingFundingMinor > 0 ? `Short ${formatMinorCurrency(item.projectedRemainingFundingMinor)}` : "Fully funded"}</p></div></CardContent></Card>)}</div> : <p className="text-sm text-muted-foreground">No upcoming obligations in this planning range.</p>}</section>

      <section className="space-y-3"><div><h2 className="text-lg font-semibold">Plan history</h2><p className="text-sm text-muted-foreground">Confirmed plans preserve the original proposal and completed virtual allocations.</p></div>{context.plans.length ? <div className="space-y-3">{context.plans.map((plan) => <Card key={plan.id} size="sm"><CardContent className="space-y-3 py-4"><div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{plan.sourceName}</p><span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium capitalize">{plan.status}</span>{plan.sourceType === "expected_income" && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium">Hypothetical</span>}</div><p className="text-sm text-muted-foreground">{formatDate(plan.incomeDate)} · {plan.lines.length} allocation line{plan.lines.length === 1 ? "" : "s"}</p></div><div className="text-right"><p className="font-semibold tabular-nums">{formatMinorCurrency(plan.amountMinor)}</p><p className="text-xs text-muted-foreground">{formatMinorCurrency(plan.unallocatedMinor)} unallocated</p></div></div><div className="flex flex-wrap gap-2">{(plan.status === "draft" || plan.status === "planned") && <Button size="xs" variant="outline" onClick={() => editPlan(plan)}><Pencil />Edit</Button>}{plan.status === "draft" && <Button size="xs" onClick={() => void perform(() => transitionPaycheckPlan(plan, "mark_planned"), "Plan marked ready. No balances or buckets changed.")}><Check />Mark ready</Button>}{plan.status === "planned" && plan.sourceType === "received_income" && <Button size="xs" onClick={() => void perform(() => transitionPaycheckPlan(plan, "confirm"), "Plan confirmed. Virtual bucket changes were recorded; external actions were only acknowledged.")}><Check />Confirm completed</Button>}{(plan.status === "draft" || plan.status === "planned") && <Button size="xs" variant="ghost" onClick={() => void perform(() => transitionPaycheckPlan(plan, "cancel"), "Plan cancelled.")}><X />Cancel</Button>}</div></CardContent></Card>)}</div> : <Card size="sm"><CardContent className="py-10 text-center text-sm text-muted-foreground">No paycheck plans saved yet.</CardContent></Card>}</section>
    </>}
  </div>;
}
