"use client";

import dynamic from "next/dynamic";

import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  ChevronRight,
  Banknote,
  CalendarClock,
  CreditCard,
  Download,
  History,
  Landmark,
  Loader2,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  RotateCcw,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { BillsPageContent } from "@/components/bills/BillsPageContent";
import {
  AccountForm,
  accountTypeLabels,
  AllocationForm,
  BucketForm,
  MoveAllocationForm,
  ReconciliationForm,
} from "@/components/finance/FinanceForms";
import { SpendingPageContent } from "./SpendingPageContent";
import { FinanceModal } from "@/components/finance/FinanceModal";
import { FinanceSnapshotExport } from "@/components/finance/FinanceSnapshotExport";
import { OpeningImport } from "./OpeningImport";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  adjustBucket,
  createAccount,
  createBucket,
  loadAllocationEvents,
  loadFinanceOverview,
  loadReconciliations,
  moveBucketAllocation,
  reconcileAccount,
  updateAccount,
  updateBucket,
} from "@/lib/finance/client";
import { formatMinorCurrency } from "@/lib/finance/money";
import type {
  AccountOverview,
  AccountReconciliation,
  BucketAllocationEvent,
  FinanceBucket,
  FinanceOverview,
} from "@/lib/finance/types";

type ModalState =
  | { kind: "account"; account?: AccountOverview }
  | { kind: "reconcile"; account: AccountOverview }
  | { kind: "bucket"; account: AccountOverview; bucket?: FinanceBucket }
  | { kind: "adjust"; account: AccountOverview; bucket: FinanceBucket; direction: "allocate" | "release" }
  | { kind: "move"; account: AccountOverview; bucket: FinanceBucket }
  | { kind: "accountHistory"; account: AccountOverview }
  | { kind: "bucketHistory"; bucket: FinanceBucket }
  | { kind: "opening" }
  | { kind: "snapshotExport" };

type HistoryState =
  | { type: "account"; loading: boolean; items: AccountReconciliation[] }
  | { type: "bucket"; loading: boolean; items: BucketAllocationEvent[] }
  | null;

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

function formattedDate(value: string) {
  return dateTime.format(new Date(value));
}

function SummaryCard({ title, amount, description, icon: Icon, warning = false }: {
  title: string;
  amount: number;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  warning?: boolean;
}) {
  return <Card size="sm" className={warning ? "ring-destructive/30" : undefined}>
    <CardHeader className="grid-cols-[1fr_auto]">
      <div><CardDescription>{title}</CardDescription><CardTitle className={`mt-1 text-2xl tabular-nums ${warning ? "text-destructive" : ""}`}>{formatMinorCurrency(amount)}</CardTitle></div>
      <Icon className={`size-5 ${warning ? "text-destructive" : "text-muted-foreground"}`} />
    </CardHeader>
    <CardContent><p className="text-xs text-muted-foreground">{description}</p></CardContent>
  </Card>;
}

function BucketRow({ account, bucket, accountBuckets, onModal, onArchive, busy }: {
  account: AccountOverview;
  bucket: FinanceBucket;
  accountBuckets: FinanceBucket[];
  onModal: (modal: ModalState) => void;
  onArchive: (bucket: FinanceBucket, archived: boolean) => Promise<void>;
  busy: boolean;
}) {
  const activeDestinations = accountBuckets.filter((item) => !item.isArchived && item.id !== bucket.id);
  const progress = bucket.targetAmountMinor && bucket.targetAmountMinor > 0
    ? Math.min(100, Math.round(bucket.currentAllocatedMinor / bucket.targetAmountMinor * 100))
    : null;
  return <div className={`space-y-3 py-4 ${bucket.isArchived ? "opacity-65" : ""}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="truncate font-medium">{bucket.name}</p><p className="mt-0.5 text-xs capitalize text-muted-foreground">{bucket.purpose} · {bucket.availabilityClass}</p></div>
      <p className="shrink-0 font-semibold tabular-nums">{formatMinorCurrency(bucket.currentAllocatedMinor)}</p>
    </div>
    {progress !== null && <div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div><p className="mt-1 text-xs text-muted-foreground">{progress}% of {formatMinorCurrency(bucket.targetAmountMinor ?? 0)}{bucket.targetDate ? ` by ${bucket.targetDate}` : ""}</p></div>}
    <div className="flex flex-wrap gap-2">
      {!bucket.isArchived && <>
        <Button size="xs" onClick={() => onModal({ kind: "adjust", account, bucket, direction: "allocate" })}>Allocate</Button>
        <Button size="xs" variant="outline" disabled={bucket.currentAllocatedMinor === 0} onClick={() => onModal({ kind: "adjust", account, bucket, direction: "release" })}>Release</Button>
        <Button size="xs" variant="outline" disabled={bucket.currentAllocatedMinor === 0 || activeDestinations.length === 0} onClick={() => onModal({ kind: "move", account, bucket })}><ArrowRightLeft />Move</Button>
      </>}
      <Button size="xs" variant="ghost" onClick={() => onModal({ kind: "bucketHistory", bucket })}><History />History</Button>
      <Button size="xs" variant="ghost" onClick={() => onModal({ kind: "bucket", account, bucket })}><Pencil />Edit</Button>
      <Button size="xs" variant="ghost" disabled={busy || (!bucket.isArchived && bucket.currentAllocatedMinor !== 0)} onClick={() => void onArchive(bucket, !bucket.isArchived)}>{bucket.isArchived ? <RotateCcw /> : <Archive />}{bucket.isArchived ? "Restore" : "Archive"}</Button>
    </div>
  </div>;
}

function AccountCard({ account, onModal, onArchiveAccount, onArchiveBucket, busy }: {
  account: AccountOverview;
  onModal: (modal: ModalState) => void;
  onArchiveAccount: (account: AccountOverview, archived: boolean) => Promise<void>;
  onArchiveBucket: (bucket: FinanceBucket, archived: boolean) => Promise<void>;
  busy: boolean;
}) {
  const isLiability = account.type === "credit_card";
  const activeBuckets = account.buckets.filter((bucket) => !bucket.isArchived);
  const archivedBuckets = account.buckets.filter((bucket) => bucket.isArchived);
  return <Card size="sm" className={account.isOverallocated ? "ring-destructive/30" : undefined}>
    <CardHeader className="border-b">
      <div className="flex min-w-0 items-center gap-3"><div className="rounded-2xl bg-muted p-2">{isLiability ? <CreditCard className="size-5" /> : <Landmark className="size-5" />}</div><div className="min-w-0"><CardTitle className="truncate">{account.name}</CardTitle><CardDescription>{accountTypeLabels[account.type]}{account.isArchived ? " · Archived" : ""}</CardDescription></div></div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs text-muted-foreground">{isLiability ? "Amount owed" : "Physical balance"}</p><p className="text-2xl font-semibold tabular-nums">{formatMinorCurrency(account.currentBalanceMinor)}</p><p className="mt-1 text-xs text-muted-foreground">Reconciled {formattedDate(account.lastReconciledAt)}</p></div>{!isLiability && <div className="text-right"><p className="text-xs text-muted-foreground">Unallocated</p><p className={`text-xl font-semibold tabular-nums ${account.isOverallocated ? "text-destructive" : ""}`}>{formatMinorCurrency(account.unallocatedMinor)}</p><p className="text-xs text-muted-foreground">{formatMinorCurrency(account.allocatedMinor)} allocated</p></div>}</div>
    </CardHeader>
    <CardContent>
      {account.isOverallocated && <div className="mb-3 flex gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><p>Allocations exceed the physical balance by {formatMinorCurrency(Math.abs(account.unallocatedMinor))}. Release allocation or reconcile the discrepancy.</p></div>}
      <div className="flex flex-wrap gap-2 pb-3">
        {!account.isArchived && <Button size="sm" onClick={() => onModal({ kind: "reconcile", account })}><RefreshCw />Reconcile</Button>}
        <Button size="sm" variant="outline" onClick={() => onModal({ kind: "accountHistory", account })}><History />Reconciliations</Button>
        <Button size="sm" variant="ghost" onClick={() => onModal({ kind: "account", account })}><Pencil />Edit</Button>
        <Button size="sm" variant="ghost" disabled={busy || (!account.isArchived && account.buckets.some((bucket) => !bucket.isArchived || bucket.currentAllocatedMinor !== 0))} onClick={() => void onArchiveAccount(account, !account.isArchived)}>{account.isArchived ? <RotateCcw /> : <Archive />}{account.isArchived ? "Restore" : "Archive"}</Button>
      </div>
      {!isLiability && !account.isArchived && <div className="mt-2 border-t pt-1"><div className="flex items-center justify-between py-3"><div><p className="font-medium">Savings buckets</p><p className="text-xs text-muted-foreground">Virtual allocations inside this account</p></div><Button size="sm" variant="outline" onClick={() => onModal({ kind: "bucket", account })}><Plus />Add bucket</Button></div>{activeBuckets.length ? <div className="divide-y">{activeBuckets.map((bucket) => <BucketRow key={bucket.id} account={account} bucket={bucket} accountBuckets={account.buckets} onModal={onModal} onArchive={onArchiveBucket} busy={busy} />)}</div> : <p className="rounded-2xl bg-muted/40 px-4 py-5 text-center text-sm text-muted-foreground">No money has been allocated into buckets yet.</p>}{archivedBuckets.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm text-muted-foreground">Archived buckets ({archivedBuckets.length})</summary><div className="divide-y">{archivedBuckets.map((bucket) => <BucketRow key={bucket.id} account={account} bucket={bucket} accountBuckets={account.buckets} onModal={onModal} onArchive={onArchiveBucket} busy={busy} />)}</div></details>}</div>}
    </CardContent>
  </Card>;
}

function AccountSnapshot({ account }: { account: AccountOverview }) {
  const liability = account.type === "credit_card";
  const Icon = liability ? CreditCard : Landmark;
  const count = account.buckets.filter(bucket => !bucket.isArchived).length;
  return (
    <Link href={`/finance/accounts/${encodeURIComponent(account.id)}`}
      className="group min-w-0 rounded-2xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
      <div className="flex items-center gap-3">
        <Icon className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{account.name}</h3>
          <p className="text-xs text-muted-foreground">{accountTypeLabels[account.type]}{!liability && ` · ${count} ${count === 1 ? "bucket" : "buckets"}`}</p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-2 tabular-nums">
        <div>
          <p className="text-xs text-muted-foreground">{liability ? "Amount owed" : "Balance"}</p>
          <p className="text-xl font-semibold">{formatMinorCurrency(account.currentBalanceMinor)}</p>
        </div>
        {!liability && <div className={account.isOverallocated ? "text-destructive" : "text-right"}>
          <p className="text-xs">{account.isOverallocated ? "Overallocated" : "Unallocated"}</p>
          <p className="font-semibold">{formatMinorCurrency(Math.abs(account.unallocatedMinor))}</p>
        </div>}
      </div>
    </Link>
  );
}

const ScenarioPreview = process.env.NODE_ENV === "development"
  ? dynamic(() => import("./ScenarioPreview").then(module => module.ScenarioPreview))
  : null;

export function FinancePageContent({ userId, accountId }: { userId: string; accountId?: string }) {
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [history, setHistory] = useState<HistoryState>(null);

  const load = useCallback(async () => {
    try { setOverview(await loadFinanceOverview()); setError(null); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to load your finances."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    loadFinanceOverview()
      .then((result) => { if (active) { setOverview(result); setError(null); } })
      .catch((error) => { if (active) setError(error instanceof Error ? error.message : "Unable to load your finances."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function perform(action: () => Promise<unknown>, success: string, close = true) {
    setBusy(true); setError(null); setMessage(null);
    try { await action(); await load(); if (close) setModal(null); setMessage(success); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to save this change."); }
    finally { setBusy(false); }
  }

  async function openModal(next: ModalState) {
    setModal(next); setHistory(null); setError(null); setMessage(null);
    if (next.kind === "accountHistory") {
      setHistory({ type: "account", loading: true, items: [] });
      try { const result = await loadReconciliations(next.account.id); setHistory({ type: "account", loading: false, items: result.items }); }
      catch (error) { setHistory({ type: "account", loading: false, items: [] }); setError(error instanceof Error ? error.message : "Unable to load history."); }
    }
    if (next.kind === "bucketHistory") {
      setHistory({ type: "bucket", loading: true, items: [] });
      try { const result = await loadAllocationEvents(next.bucket.id); setHistory({ type: "bucket", loading: false, items: result.items }); }
      catch (error) { setHistory({ type: "bucket", loading: false, items: [] }); setError(error instanceof Error ? error.message : "Unable to load history."); }
    }
  }

  async function archiveAccount(account: AccountOverview, isArchived: boolean) {
    await perform(() => updateAccount(account.id, { name: account.name, type: account.type, isArchived, expectedVersion: account.version }), isArchived ? "Account archived." : "Account restored.", false);
  }
  async function archiveBucket(bucket: FinanceBucket, isArchived: boolean) {
    await perform(() => updateBucket(bucket.id, { name: bucket.name, purpose: bucket.purpose, availabilityClass: bucket.availabilityClass, targetAmount: bucket.targetAmountMinor === null ? "" : (bucket.targetAmountMinor / 100).toFixed(2), targetDate: bucket.targetDate ?? "", isArchived, expectedVersion: bucket.version }), isArchived ? "Bucket archived." : "Bucket restored.", false);
  }

  const account = overview?.accounts.find(item => item.id === accountId)
    ?? overview?.archivedAccounts.find(item => item.id === accountId);

  return <>
    {ScenarioPreview && !accountId && <ScenarioPreview />}
    {accountId ? <Link href="/finance#accounts" className={buttonVariants({ variant: "outline" })}><ArrowLeft />All accounts</Link> : <div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold tracking-tight">Finance</h1><p className="mt-1 text-sm text-muted-foreground">Physical balances, virtual allocations, and upcoming funding readiness.</p></div><div className="flex flex-wrap gap-2"><Link href="/finance/spending" className={buttonVariants({ variant: "outline" })}>Spending</Link><Link href="/finance/income" className={buttonVariants({ variant: "outline" })}>Income</Link><Link href="/finance/paychecks" className={buttonVariants({ variant: "outline" })}>Paycheck planner</Link><Link href="/finance/obligations" className={buttonVariants({ variant: "outline" })}><CalendarClock />Obligations</Link><Link href="/finance#bills" className={buttonVariants({ variant: "outline" })}>Monthly bills</Link><Button variant="outline" onClick={() => void openModal({ kind: "opening" })}>Import snapshot</Button><Button variant="outline" onClick={() => void openModal({ kind: "snapshotExport" })}><Download />Export snapshot</Button><Button onClick={() => void openModal({ kind: "account" })}><Plus />Add account</Button></div></div>}
    {message && <p role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
    {loading ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-32 animate-pulse rounded-4xl bg-muted" />)}</div> : overview && <>
      {accountId ? (
        account ? <section className="space-y-3">
          <h1 className="sr-only">{account.name} account details</h1>
          <AccountCard account={account} onModal={(next) => void openModal(next)} onArchiveAccount={archiveAccount} onArchiveBucket={archiveBucket} busy={busy} />
          <SpendingPageContent key={account.id} accountId={account.id} onChanged={load} />
        </section> : <p role="alert">Account unavailable.</p>
      ) : <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><SummaryCard title="Cash balances" amount={overview.totals.cashBalanceMinor} description="Physical checking, savings, cash, and wallet balances" icon={Banknote} /><SummaryCard title="Allocated" amount={overview.totals.allocatedMinor} description="Virtual bucket money already assigned a purpose" icon={PiggyBank} /><SummaryCard title="Unallocated" amount={overview.totals.unallocatedMinor} description="Physical cash not currently assigned to a bucket" icon={WalletCards} warning={overview.totals.unallocatedMinor < 0} /><SummaryCard title="Credit cards" amount={overview.totals.liabilityBalanceMinor} description="Liabilities shown separately from cash assets" icon={CreditCard} /></div>
      <Card size="sm"><CardHeader className="grid-cols-[1fr_auto]"><div><CardTitle>Upcoming obligations</CardTitle><CardDescription>{overview.obligationMetrics.unpaidCount} unpaid · {overview.obligationMetrics.overdueCount} overdue · {overview.obligationMetrics.dueWithin7DaysCount} due within 7 days</CardDescription></div><Link href="/finance/obligations" className={buttonVariants({ variant: "outline", size: "sm" })}>View all</Link></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Expected</p><p className="text-xl font-semibold tabular-nums">{formatMinorCurrency(overview.obligationMetrics.upcomingTotalMinor)}</p></div><div><p className="text-xs text-muted-foreground">Funded once</p><p className="text-xl font-semibold tabular-nums">{formatMinorCurrency(overview.obligationMetrics.fundedAmountMinor)}</p></div><div><p className="text-xs text-muted-foreground">Still required</p><p className={`text-xl font-semibold tabular-nums ${overview.obligationMetrics.remainingFundingMinor > 0 ? "text-amber-700 dark:text-amber-300" : ""}`}>{formatMinorCurrency(overview.obligationMetrics.remainingFundingMinor)}</p></div></div>{overview.upcomingObligations.length > 0 && <div className="mt-4 divide-y border-t">{overview.upcomingObligations.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="truncate font-medium">{item.obligationName}</p><p className="text-xs text-muted-foreground">Due {item.dueDate} · {item.fundingStatus.replaceAll("_", " ")}</p></div><p className="shrink-0 font-semibold tabular-nums">{formatMinorCurrency(item.expectedAmountMinor)}</p></div>)}</div>}</CardContent></Card>
      {overview.warnings.length > 0 && <div className="space-y-2">{overview.warnings.map((warning) => <div key={`${warning.code}-${warning.accountId}`} className="flex gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><p>{warning.message} Difference: {formatMinorCurrency(warning.amountMinor)}.</p></div>)}</div>}
      <section id="accounts" className="scroll-mt-20 space-y-3"><div><h2 className="text-lg font-semibold">Accounts and buckets</h2><p className="text-sm text-muted-foreground">Allocations divide an account balance; they never add to it.</p></div>{overview.accounts.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{overview.accounts.map((account) => <AccountSnapshot key={account.id} account={account} />)}</div> : <Card size="sm"><CardContent className="py-10 text-center"><Landmark className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">Add your first financial account</p><p className="mt-1 text-sm text-muted-foreground">Start with the balance currently shown by your bank or wallet.</p><Button className="mt-4" onClick={() => void openModal({ kind: "account" })}><Plus />Add account</Button></CardContent></Card>}</section>
      {overview.archivedAccounts.length > 0 && <details><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Archived accounts ({overview.archivedAccounts.length})</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{overview.archivedAccounts.map((account) => <AccountSnapshot key={account.id} account={account} />)}</div></details>}
      <p className="text-right text-xs text-muted-foreground">Finance revision {overview.revision}{overview.updatedAt ? ` · Updated ${formattedDate(overview.updatedAt)}` : ""}</p>
      </>}
    </>}

    {!accountId && <section id="bills" className="scroll-mt-20 space-y-4 border-t pt-6">
      <div><h2 className="text-xl font-semibold tracking-tight">Bills</h2><p className="mt-1 text-sm text-muted-foreground">Recurring monthly expenses, totals, and reminders.</p></div>
      <BillsPageContent userId={userId} />
    </section>}

    {modal?.kind === "opening" && <FinanceModal title="Import snapshot" onClose={() => setModal(null)}><OpeningImport busy={busy} apply={action => perform(action, "Opening buckets imported.")} /></FinanceModal>}
    {modal?.kind === "snapshotExport" && <FinanceModal title="Export financial snapshot" onClose={() => setModal(null)}><FinanceSnapshotExport /></FinanceModal>}
    {modal?.kind === "account" && <FinanceModal title={modal.account ? "Edit account" : "Add account"} onClose={() => setModal(null)}><AccountForm account={modal.account} busy={busy} onSubmit={async (value) => { if (modal.account) await perform(() => updateAccount(modal.account!.id, { name: value.name, type: value.type, isArchived: modal.account!.isArchived, expectedVersion: modal.account!.version }), "Account updated."); else await perform(() => createAccount(value), "Account added."); }} /></FinanceModal>}
    {modal?.kind === "reconcile" && <FinanceModal title={`Reconcile ${modal.account.name}`} onClose={() => setModal(null)}><ReconciliationForm account={modal.account} busy={busy} onSubmit={(value) => perform(() => reconcileAccount(modal.account.id, { ...value, expectedVersion: modal.account.version }), "Balance reconciled.")} /></FinanceModal>}
    {modal?.kind === "bucket" && <FinanceModal title={modal.bucket ? "Edit bucket" : `Add bucket to ${modal.account.name}`} onClose={() => setModal(null)}><BucketForm bucket={modal.bucket} busy={busy} onSubmit={(value) => modal.bucket ? perform(() => updateBucket(modal.bucket!.id, { ...value, isArchived: modal.bucket!.isArchived, expectedVersion: modal.bucket!.version }), "Bucket updated.") : perform(() => createBucket({ accountId: modal.account.id, ...value }), "Bucket added.")} /></FinanceModal>}
    {modal?.kind === "adjust" && <FinanceModal title={`${modal.direction === "allocate" ? "Allocate to" : "Release from"} ${modal.bucket.name}`} onClose={() => setModal(null)}><AllocationForm bucket={modal.bucket} direction={modal.direction} busy={busy} onSubmit={(value) => perform(() => adjustBucket({ bucketId: modal.bucket.id, direction: modal.direction, ...value, expectedBucketVersion: modal.bucket.version, expectedAccountVersion: modal.account.version }), modal.direction === "allocate" ? "Money allocated." : "Money released.")} /></FinanceModal>}
    {modal?.kind === "move" && <FinanceModal title={`Move money from ${modal.bucket.name}`} onClose={() => setModal(null)}><MoveAllocationForm source={modal.bucket} destinations={modal.account.buckets.filter((bucket) => !bucket.isArchived && bucket.id !== modal.bucket.id)} busy={busy} onSubmit={(value) => { const destination = modal.account.buckets.find((bucket) => bucket.id === value.destinationId); if (!destination) return Promise.reject(new Error("Choose a destination bucket.")); return perform(() => moveBucketAllocation({ sourceBucketId: modal.bucket.id, destinationBucketId: destination.id, amount: value.amount, note: value.note, expectedSourceVersion: modal.bucket.version, expectedDestinationVersion: destination.version, expectedAccountVersion: modal.account.version }), "Allocation moved."); }} /></FinanceModal>}
    {modal?.kind === "accountHistory" && <FinanceModal title={`${modal.account.name} reconciliation history`} onClose={() => setModal(null)}>{history?.loading ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div> : history?.type === "account" && history.items.length ? <div className="divide-y">{history.items.map((item) => <div key={item.id} className="py-3"><div className="flex justify-between gap-3"><div><p className="font-medium">{formattedDate(item.reconciledAt)}</p><p className="text-xs text-muted-foreground">{item.note ?? "Manual reconciliation"}</p></div><div className="text-right"><p className="font-semibold tabular-nums">{formatMinorCurrency(item.reconciledBalanceMinor)}</p><p className={`text-xs tabular-nums ${item.differenceMinor < 0 ? "text-destructive" : "text-muted-foreground"}`}>{item.differenceMinor >= 0 ? "+" : ""}{formatMinorCurrency(item.differenceMinor)}</p></div></div><p className="mt-1 text-xs text-muted-foreground">Previous balance {formatMinorCurrency(item.previousBalanceMinor)}</p></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">No reconciliation history.</p>}</FinanceModal>}
    {modal?.kind === "bucketHistory" && <FinanceModal title={`${modal.bucket.name} allocation history`} onClose={() => setModal(null)}>{history?.loading ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div> : history?.type === "bucket" && history.items.length ? <div className="divide-y">{history.items.map((item) => <div key={item.id} className="flex justify-between gap-3 py-3"><div><p className="font-medium capitalize">{item.reason.replaceAll("_", " ")}</p><p className="text-xs text-muted-foreground">{formattedDate(item.effectiveAt)}{item.note ? ` · ${item.note}` : ""}</p></div><p className={`font-semibold tabular-nums ${item.deltaMinor < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}`}>{item.deltaMinor >= 0 ? "+" : ""}{formatMinorCurrency(item.deltaMinor)}</p></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">No allocation history.</p>}</FinanceModal>}
  </>;
}
