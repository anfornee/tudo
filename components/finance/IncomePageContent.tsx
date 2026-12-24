"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, CalendarClock, Check, Loader2, Pencil, Plus, RotateCcw } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { FinanceModal } from "@/components/finance/FinanceModal";
import {
  correctIncomeReceipt,
  createIncomeSchedule,
  financeDateContext,
  loadFinanceOverview,
  loadIncome,
  recordIncomeReceipt,
  updateIncomeOccurrence,
  updateIncomeSchedule,
  type IncomeScheduleFormValue,
} from "@/lib/finance/client";
import { formatMinorCurrency } from "@/lib/finance/money";
import type {
  FinanceIncomeOccurrence,
  FinanceIncomeReceipt,
  FinanceIncomeSchedule,
  FinanceOverview,
  IncomeReadModel,
} from "@/lib/finance/types";

type Modal =
  | { kind: "schedule"; schedule?: FinanceIncomeSchedule }
  | { kind: "override"; occurrence: FinanceIncomeOccurrence }
  | { kind: "receipt"; occurrence: FinanceIncomeOccurrence; receipt?: FinanceIncomeReceipt };

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
function formatDate(value: string) { return dateFormatter.format(new Date(`${value}T00:00:00Z`)); }
function dollars(value: number) { return (value / 100).toFixed(2); }

function recurrenceLabel(schedule: FinanceIncomeSchedule) {
  const recurrence = schedule.recurrence;
  if (recurrence.type === "weekly") return recurrence.intervalWeeks === 2 ? "Every two weeks" : "Weekly";
  if (recurrence.type === "semimonthly") return `Twice monthly · days ${recurrence.firstDay} and ${recurrence.secondDay}`;
  if (recurrence.type === "monthly") return `Monthly · day ${recurrence.dayOfMonth}`;
  return `One time · ${formatDate(recurrence.date)}`;
}

function ScheduleForm({ schedule, accounts, busy, onSubmit }: {
  schedule?: FinanceIncomeSchedule;
  accounts: FinanceOverview["accounts"];
  busy: boolean;
  onSubmit: (value: IncomeScheduleFormValue) => Promise<void>;
}) {
  const recurrence = schedule?.recurrence;
  const [value, setValue] = useState<IncomeScheduleFormValue>({
    name: schedule?.name ?? "",
    expectedAmount: schedule ? dollars(schedule.expectedAmountMinor) : "",
    destinationAccountId: schedule?.destinationAccountId ?? accounts.find((account) => account.type !== "credit_card")?.id ?? "",
    recurrenceType: recurrence?.type === "weekly" ? recurrence.intervalWeeks === 2 ? "biweekly" : "weekly" : recurrence?.type ?? "biweekly",
    weekday: recurrence?.type === "weekly" ? recurrence.weekday : new Date().getDay(),
    firstDay: recurrence?.type === "semimonthly" ? recurrence.firstDay : 1,
    secondDay: recurrence?.type === "semimonthly" ? recurrence.secondDay : 15,
    dayOfMonth: recurrence?.type === "monthly" ? recurrence.dayOfMonth : 1,
    oneTimeDate: recurrence?.type === "one_time" ? recurrence.date : financeDateContext().asOf,
    startDate: schedule?.startDate ?? financeDateContext().asOf,
    endDate: schedule?.endDate ?? "",
    notes: schedule?.notes ?? "",
  });
  const set = <K extends keyof IncomeScheduleFormValue>(key: K, next: IncomeScheduleFormValue[K]) => setValue((current) => ({ ...current, [key]: next }));
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit(value); }}>
    <div className="space-y-2"><Label htmlFor="income-name">Income source</Label><Input id="income-name" required maxLength={100} value={value.name} onChange={(event) => set("name", event.target.value)} /></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="income-amount">Expected amount</Label><Input id="income-amount" required inputMode="decimal" placeholder="0.00" value={value.expectedAmount} onChange={(event) => set("expectedAmount", event.target.value)} /></div>
      <div className="space-y-2"><Label>Destination account</Label><Select value={value.destinationAccountId} onValueChange={(next) => next && set("destinationAccountId", next)}><SelectTrigger className="w-full"><span className="line-clamp-1 text-left">{accounts.find((account) => account.id === value.destinationAccountId)?.name ?? "Choose account"}</span></SelectTrigger><SelectContent>{accounts.filter((account) => account.type !== "credit_card" && !account.isArchived).map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <div className="space-y-2"><Label>Recurrence</Label><Select value={value.recurrenceType} onValueChange={(next) => next && set("recurrenceType", next as IncomeScheduleFormValue["recurrenceType"])}><SelectTrigger className="w-full"><span className="line-clamp-1 text-left">{value.recurrenceType === "weekly" ? "Weekly" : value.recurrenceType === "biweekly" ? "Biweekly" : value.recurrenceType === "semimonthly" ? "Semimonthly" : value.recurrenceType === "monthly" ? "Monthly" : "One time / irregular"}</span></SelectTrigger><SelectContent><SelectItem value="weekly">Weekly</SelectItem><SelectItem value="biweekly">Biweekly</SelectItem><SelectItem value="semimonthly">Semimonthly</SelectItem><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="one_time">One time / irregular</SelectItem></SelectContent></Select></div>
    {(value.recurrenceType === "weekly" || value.recurrenceType === "biweekly") && <div className="space-y-2"><Label>Payday</Label><Select value={String(value.weekday)} onValueChange={(next) => next && set("weekday", Number(next))}><SelectTrigger className="w-full"><span className="line-clamp-1 text-left">{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][value.weekday] ?? "Choose day"}</span></SelectTrigger><SelectContent>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, index) => <SelectItem key={day} value={String(index)}>{day}</SelectItem>)}</SelectContent></Select></div>}
    {value.recurrenceType === "semimonthly" && <div className="grid grid-cols-2 gap-4"><div className="space-y-2"><Label htmlFor="income-first-day">First day</Label><Input id="income-first-day" type="number" min={1} max={30} value={value.firstDay} onChange={(event) => set("firstDay", Number(event.target.value))} /></div><div className="space-y-2"><Label htmlFor="income-second-day">Second day</Label><Input id="income-second-day" type="number" min={2} max={31} value={value.secondDay} onChange={(event) => set("secondDay", Number(event.target.value))} /></div></div>}
    {value.recurrenceType === "monthly" && <div className="space-y-2"><Label htmlFor="income-month-day">Day of month</Label><Input id="income-month-day" type="number" min={1} max={31} value={value.dayOfMonth} onChange={(event) => set("dayOfMonth", Number(event.target.value))} /></div>}
    {value.recurrenceType === "one_time" && <div className="space-y-2"><Label htmlFor="income-one-time">Expected date</Label><Input id="income-one-time" type="date" value={value.oneTimeDate} onChange={(event) => set("oneTimeDate", event.target.value)} /></div>}
    <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="income-start">Start date</Label><Input id="income-start" type="date" value={value.startDate} onChange={(event) => set("startDate", event.target.value)} /></div><div className="space-y-2"><Label htmlFor="income-end">End date (optional)</Label><Input id="income-end" type="date" value={value.endDate} onChange={(event) => set("endDate", event.target.value)} /></div></div>
    <div className="space-y-2"><Label htmlFor="income-notes">Notes</Label><Input id="income-notes" maxLength={500} value={value.notes} onChange={(event) => set("notes", event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy || !value.destinationAccountId}>{busy && <Loader2 className="animate-spin" />}{schedule ? "Save schedule" : "Add income"}</Button>
  </form>;
}

function OverrideForm({ occurrence, accounts, busy, onSubmit }: {
  occurrence: FinanceIncomeOccurrence;
  accounts: FinanceOverview["accounts"];
  busy: boolean;
  onSubmit: (value: { expectedDate: string; expectedAmount: string; destinationAccountId: string; note: string }) => Promise<void>;
}) {
  const [expectedDate, setExpectedDate] = useState(occurrence.expectedDate);
  const [expectedAmount, setExpectedAmount] = useState(dollars(occurrence.expectedAmountMinor));
  const [destinationAccountId, setDestinationAccountId] = useState(occurrence.destinationAccountId);
  const [note, setNote] = useState(occurrence.adjustmentNote ?? "");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ expectedDate, expectedAmount, destinationAccountId, note }); }}>
    <p className="text-sm text-muted-foreground">Adjust only this payday. The recurring schedule is unchanged.</p>
    <div className="space-y-2"><Label htmlFor="override-date">Expected receipt date</Label><Input id="override-date" type="date" value={expectedDate} onChange={(event) => setExpectedDate(event.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="override-amount">Expected amount</Label><Input id="override-amount" inputMode="decimal" value={expectedAmount} onChange={(event) => setExpectedAmount(event.target.value)} /></div>
    <div className="space-y-2"><Label>Destination account</Label><Select value={destinationAccountId} onValueChange={(next) => next && setDestinationAccountId(next)}><SelectTrigger className="w-full"><span className="line-clamp-1 text-left">{accounts.find((account) => account.id === destinationAccountId)?.name ?? "Choose account"}</span></SelectTrigger><SelectContent>{accounts.filter((account) => account.type !== "credit_card" && !account.isArchived).map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-2"><Label htmlFor="override-note">Reason / note</Label><Input id="override-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save occurrence override</Button>
  </form>;
}

function ReceiptForm({ occurrence, receipt, accounts, busy, onSubmit }: {
  occurrence: FinanceIncomeOccurrence;
  receipt?: FinanceIncomeReceipt;
  accounts: FinanceOverview["accounts"];
  busy: boolean;
  onSubmit: (value: { actualAmount: string; actualDate: string; destinationAccountId: string; notes: string }) => Promise<void>;
}) {
  const [actualAmount, setActualAmount] = useState(dollars(receipt?.actualAmountMinor ?? occurrence.expectedAmountMinor));
  const [actualDate, setActualDate] = useState(receipt?.actualDate ?? occurrence.expectedDate);
  const [destinationAccountId, setDestinationAccountId] = useState(receipt?.destinationAccountId ?? occurrence.destinationAccountId);
  const [notes, setNotes] = useState(receipt?.notes ?? "");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ actualAmount, actualDate, destinationAccountId, notes }); }}>
    <div className="rounded-2xl bg-muted/50 p-3 text-sm"><p className="font-medium">Records an income fact only</p><p className="mt-1 text-muted-foreground">This will not change the account balance. Reconcile the account separately if its reported balance does not already include this deposit.</p></div>
    <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="receipt-amount">Actual amount</Label><Input id="receipt-amount" required inputMode="decimal" value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} /></div><div className="space-y-2"><Label htmlFor="receipt-date">Actual date</Label><Input id="receipt-date" required type="date" value={actualDate} onChange={(event) => setActualDate(event.target.value)} /></div></div>
    <div className="space-y-2"><Label>Destination account</Label><Select value={destinationAccountId} onValueChange={(next) => next && setDestinationAccountId(next)}><SelectTrigger className="w-full"><span className="line-clamp-1 text-left">{accounts.find((account) => account.id === destinationAccountId)?.name ?? "Choose account"}</span></SelectTrigger><SelectContent>{accounts.filter((account) => account.type !== "credit_card" && !account.isArchived).map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-2"><Label htmlFor="receipt-notes">Notes</Label><Input id="receipt-notes" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{receipt ? "Save correction" : "Record received income"}</Button>
  </form>;
}

export function IncomePageContent() {
  const [data, setData] = useState<IncomeReadModel | null>(null);
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const load = useCallback(async () => {
    const [income, financial] = await Promise.all([loadIncome(), loadFinanceOverview()]);
    setData(income); setOverview(financial); setError(null);
  }, []);
  useEffect(() => { let active = true; Promise.all([loadIncome(), loadFinanceOverview()]).then(([income, financial]) => { if (active) { setData(income); setOverview(financial); } }).catch((error) => { if (active) setError(error instanceof Error ? error.message : "Unable to load income."); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  async function perform(action: () => Promise<unknown>, success: string) { setBusy(true); setError(null); setMessage(null); try { await action(); await load(); setModal(null); setMessage(success); } catch (error) { setError(error instanceof Error ? error.message : "Unable to save income."); } finally { setBusy(false); } }
  const accountName = useMemo(() => new Map(overview?.accounts.map((account) => [account.id, account.name]) ?? []), [overview]);
  const activeReceipts = useMemo(() => new Map(data?.receipts.filter((receipt) => receipt.status === "active").map((receipt) => [receipt.occurrenceId, receipt]) ?? []), [data]);
  const expected = data?.occurrences.filter((item) => item.status === "expected") ?? [];
  const received = data?.occurrences.filter((item) => item.status === "received") ?? [];
  const cancelled = data?.occurrences.filter((item) => item.status === "cancelled") ?? [];
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Income</h1><p className="mt-1 text-sm text-muted-foreground">Expected paydays and received-income facts, kept separate from reconciled balances.</p></div><div className="flex flex-wrap gap-2"><Link href="/finance" className={buttonVariants({ variant: "outline" })}>Finance overview</Link><Link href="/finance/paychecks" className={buttonVariants({ variant: "outline" })}><CalendarClock />Paycheck planner</Link><Button type="button" onClick={() => setModal({ kind: "schedule" })}><Plus />Add income</Button></div></div>
    {message && <p role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
    {error && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {loading ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-muted-foreground" /></div> : <>
      <section className="space-y-3"><div><h2 className="text-lg font-semibold">Upcoming expected income</h2><p className="text-sm text-muted-foreground">Projections never increase account balances.</p></div>{expected.length ? <div className="grid gap-3 lg:grid-cols-2">{expected.map((item) => <Card key={item.id} size="sm"><CardContent className="space-y-3 py-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{item.sourceName}</p><p className="text-sm text-muted-foreground">Expected {formatDate(item.expectedDate)} · {accountName.get(item.destinationAccountId) ?? "Unknown account"}</p>{item.expectedDate !== item.scheduledDate && <p className="text-xs text-amber-700 dark:text-amber-300">Adjusted from {formatDate(item.scheduledDate)}</p>}</div><p className="font-semibold tabular-nums">{formatMinorCurrency(item.expectedAmountMinor)}</p></div><div className="flex flex-wrap gap-2"><Button size="xs" onClick={() => setModal({ kind: "receipt", occurrence: item })}><Check />Record received</Button><Button size="xs" variant="outline" onClick={() => setModal({ kind: "override", occurrence: item })}><Pencil />Adjust payday</Button><Button size="xs" variant="ghost" onClick={() => void perform(() => updateIncomeOccurrence(item.id, { action: "cancel", expectedVersion: item.version, note: "Skipped manually" }), "Expected income cancelled.")}><Archive />Skip</Button></div></CardContent></Card>)}</div> : <Card size="sm"><CardContent className="py-10 text-center text-sm text-muted-foreground">No expected income in this range.</CardContent></Card>}</section>
      {received.length > 0 && <section className="space-y-3"><div><h2 className="text-lg font-semibold">Received income</h2><p className="text-sm text-muted-foreground">Recorded facts; balance effect is always “record only.”</p></div><div className="grid gap-3 lg:grid-cols-2">{received.map((item) => { const receipt = activeReceipts.get(item.id); return <Card key={item.id} size="sm"><CardContent className="flex items-start justify-between gap-3 py-4"><div><p className="font-semibold">{item.sourceName}</p><p className="text-sm text-muted-foreground">{receipt ? `${formatDate(receipt.actualDate)} · ${accountName.get(receipt.destinationAccountId) ?? "Unknown account"}` : "Receipt unavailable"}</p><p className="mt-1 text-xs text-muted-foreground">Account balance unchanged by this record</p></div><div className="text-right"><p className="font-semibold tabular-nums">{receipt ? formatMinorCurrency(receipt.actualAmountMinor) : "—"}</p>{receipt && <Button className="mt-2" size="xs" variant="outline" onClick={() => setModal({ kind: "receipt", occurrence: item, receipt })}><RotateCcw />Correct</Button>}</div></CardContent></Card>; })}</div></section>}
      {cancelled.length > 0 && <details><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Skipped or cancelled income ({cancelled.length})</summary><div className="mt-3 grid gap-3 lg:grid-cols-2">{cancelled.map((item) => <Card key={item.id} size="sm"><CardContent className="flex items-center justify-between gap-3 py-4"><div><p className="font-semibold">{item.sourceName}</p><p className="text-sm text-muted-foreground">Originally expected {formatDate(item.expectedDate)}</p></div><Button size="xs" variant="outline" onClick={() => void perform(() => updateIncomeOccurrence(item.id, { action: "restore", expectedVersion: item.version, note: "Expected income restored" }), "Expected income restored.")}><RotateCcw />Restore</Button></CardContent></Card>)}</div></details>}
      <section className="space-y-3"><h2 className="text-lg font-semibold">Income schedules</h2>{data?.schedules.length ? <div className="grid gap-3 lg:grid-cols-2">{data.schedules.map((schedule) => <Card key={schedule.id} size="sm" className={!schedule.isActive ? "opacity-65" : undefined}><CardHeader className="grid-cols-[1fr_auto]"><div><CardTitle>{schedule.name}</CardTitle><CardDescription>{recurrenceLabel(schedule)} · {accountName.get(schedule.destinationAccountId) ?? "Unknown account"}</CardDescription></div><p className="font-semibold tabular-nums">{formatMinorCurrency(schedule.expectedAmountMinor)}</p></CardHeader><CardContent className="flex flex-wrap gap-2"><Button size="xs" variant="outline" onClick={() => setModal({ kind: "schedule", schedule })}><Pencil />Edit</Button><Button size="xs" variant="ghost" onClick={() => void perform(() => updateIncomeSchedule(schedule.id, { name: schedule.name, expectedAmount: dollars(schedule.expectedAmountMinor), destinationAccountId: schedule.destinationAccountId, recurrenceType: schedule.recurrence.type === "weekly" ? schedule.recurrence.intervalWeeks === 2 ? "biweekly" : "weekly" : schedule.recurrence.type, weekday: schedule.recurrence.type === "weekly" ? schedule.recurrence.weekday : 1, firstDay: schedule.recurrence.type === "semimonthly" ? schedule.recurrence.firstDay : 1, secondDay: schedule.recurrence.type === "semimonthly" ? schedule.recurrence.secondDay : 15, dayOfMonth: schedule.recurrence.type === "monthly" ? schedule.recurrence.dayOfMonth : 1, oneTimeDate: schedule.recurrence.type === "one_time" ? schedule.recurrence.date : schedule.startDate, startDate: schedule.startDate, endDate: schedule.endDate ?? "", notes: schedule.notes ?? "", isActive: !schedule.isActive, expectedVersion: schedule.version }), schedule.isActive ? "Income schedule deactivated." : "Income schedule restored.")}><RotateCcw />{schedule.isActive ? "Deactivate" : "Restore"}</Button></CardContent></Card>)}</div> : <p className="text-sm text-muted-foreground">No income schedules yet.</p>}</section>
    </>}
    {modal?.kind === "schedule" && <FinanceModal title={modal.schedule ? "Edit income schedule" : "Add income schedule"} onClose={() => setModal(null)}><ScheduleForm schedule={modal.schedule} accounts={overview?.accounts ?? []} busy={busy} onSubmit={(value) => modal.schedule ? perform(() => updateIncomeSchedule(modal.schedule!.id, { ...value, isActive: modal.schedule!.isActive, expectedVersion: modal.schedule!.version }), "Income schedule updated.") : perform(() => createIncomeSchedule(value), "Income schedule added.")} /></FinanceModal>}
    {modal?.kind === "override" && <FinanceModal title={`Adjust ${modal.occurrence.sourceName}`} onClose={() => setModal(null)}><OverrideForm occurrence={modal.occurrence} accounts={overview?.accounts ?? []} busy={busy} onSubmit={(value) => perform(() => updateIncomeOccurrence(modal.occurrence.id, { action: "override", expectedVersion: modal.occurrence.version, ...value }), "Expected income adjusted.")} /></FinanceModal>}
    {modal?.kind === "receipt" && <FinanceModal title={modal.receipt ? "Correct received income" : "Record received income"} onClose={() => setModal(null)}><ReceiptForm occurrence={modal.occurrence} receipt={modal.receipt} accounts={overview?.accounts ?? []} busy={busy} onSubmit={(value) => perform(() => modal.receipt ? correctIncomeReceipt(modal.occurrence.id, { ...value, expectedOccurrenceVersion: modal.occurrence.version, previousReceiptId: modal.receipt!.id }) : recordIncomeReceipt(modal.occurrence.id, { ...value, expectedOccurrenceVersion: modal.occurrence.version }), modal.receipt ? "Income receipt corrected. Account balance was not changed." : "Income recorded. Account balance was not changed.")} /></FinanceModal>}
  </div>;
}
