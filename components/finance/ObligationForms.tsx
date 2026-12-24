"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { financeDateContext, type ObligationFormValue } from "@/lib/finance/client";
import {
  obligationCategories,
  type AccountOverview,
  type FinanceBucket,
  type FinanceObligation,
  type ObligationFundingView,
} from "@/lib/finance/types";

function moneyText(value: number) {
  return (value / 100).toFixed(2);
}

export function ObligationForm({ obligation, accounts, busy, onSubmit }: {
  obligation?: FinanceObligation;
  accounts: AccountOverview[];
  busy: boolean;
  onSubmit: (value: ObligationFormValue) => Promise<void>;
}) {
  const today = financeDateContext().asOf;
  const recurrence = obligation?.recurrence;
  const [value, setValue] = useState<ObligationFormValue>({
    name: obligation?.name ?? "",
    category: obligation?.category ?? "other",
    expectedAmount: obligation ? moneyText(obligation.expectedAmountMinor) : "",
    amountCertainty: obligation?.amountCertainty ?? "fixed",
    recurrenceType: recurrence?.type ?? "monthly",
    dayOfMonth: recurrence?.type === "monthly" ? recurrence.dayOfMonth : 1,
    oneTimeDate: recurrence?.type === "one_time" ? recurrence.date : today,
    startDate: obligation?.startDate ?? today,
    endDate: obligation?.endDate ?? "",
    accountId: obligation?.accountId ?? "",
    fundingBucketId: obligation?.fundingBucketId ?? "",
    fundingPriority: obligation?.fundingPriority ?? 100,
    isAutopay: obligation?.isAutopay ?? false,
    isSubscription: obligation?.isSubscription ?? false,
    notificationsEnabled: obligation?.notificationsEnabled ?? true,
    notes: obligation?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const buckets = accounts.flatMap((account) => account.buckets.filter((bucket) => !bucket.isArchived));
  const set = <K extends keyof ObligationFormValue>(key: K, next: ObligationFormValue[K]) => setValue((current) => ({ ...current, [key]: next }));
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    if (!value.name.trim()) return setError("Enter an obligation name.");
    setError(null);
    await onSubmit({ ...value, name: value.name.trim() });
  }}>
    <div className="space-y-1.5"><Label htmlFor="obligation-name">Name</Label><Input id="obligation-name" value={value.name} maxLength={100} onChange={(event) => set("name", event.target.value)} /></div>
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-1.5"><Label htmlFor="obligation-amount">Expected amount</Label><Input id="obligation-amount" inputMode="decimal" value={value.expectedAmount} onChange={(event) => set("expectedAmount", event.target.value)} /></div>
      <div className="space-y-1.5"><Label>Amount type</Label><Select value={value.amountCertainty} onValueChange={(next) => next && set("amountCertainty", next)}><SelectTrigger className="w-full"><SelectValue className="capitalize" /></SelectTrigger><SelectContent><SelectItem value="fixed">Fixed</SelectItem><SelectItem value="estimate">Estimate</SelectItem></SelectContent></Select></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5"><Label>Category</Label><Select value={value.category} onValueChange={(next) => next && set("category", next)}><SelectTrigger className="w-full"><SelectValue className="capitalize" /></SelectTrigger><SelectContent>{obligationCategories.map((category) => <SelectItem key={category} value={category} className="capitalize">{category}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1.5"><Label>Recurrence</Label><Select value={value.recurrenceType} onValueChange={(next) => next && set("recurrenceType", next)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{value.recurrenceType === "monthly" ? "Monthly" : "One time"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="one_time">One time</SelectItem></SelectContent></Select></div>
    </div>
    {value.recurrenceType === "monthly" ? <div className="space-y-1.5"><Label htmlFor="obligation-day">Due day</Label><Input id="obligation-day" type="number" min={1} max={31} inputMode="numeric" value={value.dayOfMonth} onChange={(event) => set("dayOfMonth", Number(event.target.value))} /><p className="text-xs text-muted-foreground">Days 29–31 use the final day in shorter months.</p></div> : <div className="space-y-1.5"><Label htmlFor="obligation-one-date">Due date</Label><Input id="obligation-one-date" type="date" value={value.oneTimeDate} onChange={(event) => set("oneTimeDate", event.target.value)} /></div>}
    <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor="obligation-start">Start date</Label><Input id="obligation-start" type="date" value={value.startDate} onChange={(event) => set("startDate", event.target.value)} /></div><div className="space-y-1.5"><Label htmlFor="obligation-end">End date (optional)</Label><Input id="obligation-end" type="date" value={value.endDate} onChange={(event) => set("endDate", event.target.value)} /></div></div>
    <div className="space-y-1.5"><Label>Associated account (optional)</Label><Select value={value.accountId || "none"} onValueChange={(next) => set("accountId", next === "none" || !next ? "" : next)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{accounts.find(account => account.id === value.accountId)?.name ?? "No account"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">No account</SelectItem>{accounts.filter((account) => !account.isArchived).map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1.5"><Label>Funding bucket (optional)</Label><Select value={value.fundingBucketId || "none"} onValueChange={(next) => set("fundingBucketId", next === "none" || !next ? "" : next)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{buckets.map(bucket => bucket.id === value.fundingBucketId ? [accounts.find(account => account.id === bucket.accountId)?.name, bucket.name].filter(Boolean).join(": ") : null).find(Boolean) ?? "No funding bucket"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">No funding bucket</SelectItem>{buckets.map((bucket: FinanceBucket) => <SelectItem key={bucket.id} value={bucket.id}>{accounts.find((account) => account.id === bucket.accountId)?.name}: {bucket.name}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">Shared buckets are assigned by priority, due date, then stable ID.</p></div>
    <div className="space-y-1.5"><Label htmlFor="obligation-priority">Funding priority</Label><Input id="obligation-priority" type="number" min={1} max={1000} value={value.fundingPriority} onChange={(event) => set("fundingPriority", Number(event.target.value))} /></div>
    <div className="space-y-2 rounded-2xl bg-muted/40 p-3">{([ ["isAutopay", "Autopay"], ["isSubscription", "Subscription"], ["notificationsEnabled", "Reminders"] ] as const).map(([key, label]) => <label key={key} className="flex min-h-9 items-center justify-between gap-3 text-sm"><span>{label}</span><input type="checkbox" className="size-5 accent-primary" checked={value[key]} onChange={(event) => set(key, event.target.checked)} /></label>)}</div>
    <div className="space-y-1.5"><Label htmlFor="obligation-notes">Notes (optional)</Label><Input id="obligation-notes" value={value.notes} maxLength={1000} onChange={(event) => set("notes", event.target.value)} /></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{obligation ? "Save obligation" : "Add obligation"}</Button>
  </form>;
}

export function PaymentForm({ occurrence, busy, onSubmit }: { occurrence: ObligationFundingView; busy: boolean; onSubmit: (value: { actualPayment: string; paidDate: string; note: string }) => Promise<void> }) {
  const [actualPayment, setActualPayment] = useState(moneyText(occurrence.expectedAmountMinor));
  const [paidDate, setPaidDate] = useState(financeDateContext().asOf);
  const [note, setNote] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ actualPayment, paidDate, note }); }}>
    <p className="rounded-2xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">This records an external payment fact. It does not initiate payment or change account and bucket balances; reconcile those separately.</p>
    <div className="space-y-1.5"><Label htmlFor="payment-amount">Actual amount</Label><Input id="payment-amount" inputMode="decimal" value={actualPayment} onChange={(event) => setActualPayment(event.target.value)} /></div>
    <div className="space-y-1.5"><Label htmlFor="payment-date">Payment date</Label><Input id="payment-date" type="date" value={paidDate} onChange={(event) => setPaidDate(event.target.value)} /></div>
    <div className="space-y-1.5"><Label htmlFor="payment-note">Note (optional)</Label><Input id="payment-note" maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Record paid</Button>
  </form>;
}

export function OverrideAmountForm({ occurrence, busy, onSubmit }: { occurrence: ObligationFundingView; busy: boolean; onSubmit: (amount: string) => Promise<void> }) {
  const [amount, setAmount] = useState(moneyText(occurrence.expectedAmountMinor));
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit(amount); }}><p className="text-sm text-muted-foreground">Override only this dated occurrence. The recurring template and other occurrences remain unchanged.</p><div className="space-y-1.5"><Label htmlFor="override-amount">Expected amount</Label><Input id="override-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div><Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save override</Button></form>;
}
