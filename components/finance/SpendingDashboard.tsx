"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseMoneyToMinor, formatMinorCurrency as money } from "@/lib/finance/money";
import { calendarDateInTimeZone } from "@/lib/finance/obligation-dates";
import { planPosting, type BalanceActivity, type DepositActivity, type PaymentAccount, spendingAnalytics, spendingReport, type SpendingCategory, type SpendingEntry, type SpendingRange } from "@/lib/finance/spending";

function decimalAmount(minor: number) {
  const digits = String(minor).padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

export function SpendingSelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return <div className="min-w-0 space-y-1.5">
    <Label>{label}</Label>
    <Select value={value} onValueChange={next => next && onChange(next)}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue className="block min-w-0 truncate">{value}</SelectValue></SelectTrigger>
      <SelectContent>{options.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

export function SpendingDashboard({ entries, categories, initialRange, onSave, onDelete, accounts = [], accountId = "", reconciliations = [], deposits = [], today = initialRange.to, pending, onDatesChange }: {
  entries: readonly SpendingEntry[];
  categories: readonly SpendingCategory[];
  initialRange: SpendingRange;
  accounts?: readonly PaymentAccount[];
  reconciliations?: readonly BalanceActivity[];
  deposits?: readonly DepositActivity[];
  accountId?: string;
  today?: string;
  pending?: boolean;
  onDatesChange?: (from: string, to: string) => void;
  onSave: (draft: Omit<SpendingEntry, "minor" | "id">, amount: string, id: string | undefined, operationId: string) => void | Promise<void>;
  onDelete: (id: string, version: number) => void | Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [operationId, setOperationId] = useState("");
  const [range, setRange] = useState(initialRange);
  const [editing, setEditing] = useState<SpendingEntry | null>(null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(25);
  const all = "All categories";
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState("");
  const [dates, setDates] = useState(initialRange);
  const categoryKey = (item: SpendingCategory) => item.id ?? item.name;
  const lookup = new Map(categories.map(item => [categoryKey(item), item]));
  const names = categories.map(item => item.name);
  const available = categories.filter(item => !item.archived || categoryKey(item) === editing?.category);
  const prior = editing?.id ? entries.find(item => item.id === editing.id) : undefined;
  const account = accounts.find(item => item.id === accountId);
  const legacy = prior?.accountId && !prior.postedAccountId ? prior.accountId : "";
  const selectedId = editing?.postedAccountId ?? "";
  const selected = accounts.find(row => row.id === selectedId);
  const removing = deleting ? entries.find(item => item.id === deleting) : undefined;
  let reversal: ReturnType<typeof planPosting>[number] | string | undefined;
  if (removing) {
    try {
      reversal = planPosting(accounts, removing)[0];
    } catch (cause) {
      reversal = cause instanceof Error ? cause.message : "Invalid reversal";
    }
  }
  let projection: ReturnType<typeof planPosting> | string | undefined;
  try {
    if (editing && amount) {
      projection = planPosting(accounts, prior, { ...editing, minor: parseMoneyToMinor(amount) });
    }
  } catch (cause) {
    projection = cause instanceof Error ? cause.message : "Invalid balance change";
  }
  function openEntry(entry: SpendingEntry) {
    setError("");
    setDeleting("");
    setNotice("");
    setOperationId(entry.id || crypto.randomUUID());
    setAmount(entry.minor ? decimalAmount(entry.minor) : "");
    setEditing(entry);
  }
  const visible = !pending && !busy && dates.from === range.from && dates.to === range.to;
  function applyDates() {
    setNotice("");
    setRange({ ...range, from: dates.from, to: dates.to });
    onDatesChange?.(dates.from, dates.to);
    setLimit(25);
  }
  let analysis;
  let report;
  try {
    report = spendingReport(entries, range);
    analysis = spendingAnalytics(report.rows, range, today);
  } catch (cause) {
    report = cause instanceof Error ? cause.message : "Invalid range";
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const checks = accountId && !range.category && !range.search?.trim()
    ? reconciliations.map(check => ({ ...check, date: calendarDateInTimeZone(new Date(check.reconciledAt), timeZone) }))
      .filter(check => check.date >= range.from && check.date <= range.to)
    : [];
  const income = accountId && !range.category && !range.search?.trim()
    ? deposits.filter(item => item.actualDate >= range.from && item.actualDate <= range.to)
      .map(item => ({ ...item, date: item.actualDate }))
    : [];
  const activity = report && typeof report !== "string" ? [...report.rows, ...checks, ...income]
    .sort((a, b) => b.date.localeCompare(a.date)) : [];

  return <div className="space-y-4">
    {account && <p className="font-semibold">{account.name} {account.type === "credit_card" ? "owed" : "balance"} {money(account.currentBalanceMinor)}</p>}
    <div className="grid grid-cols-2 gap-3 [&_input]:min-w-0">
      {(["from", "to"] as const).map(key => <div key={key} className="min-w-0 space-y-1.5">
        <Label htmlFor={key}>{key === "from" ? "From" : "Through"}</Label>
        <Input id={key} type="date" value={dates[key]} disabled={!!editing || busy} onChange={event => {
          const next = { ...dates, [key]: event.target.value };
          setDates(next);
          if (!onDatesChange) setRange({ ...range, [key]: next[key] });
        }} />
      </div>)}
    </div>
    {onDatesChange && (dates.from !== range.from || dates.to !== range.to) &&
      <Button type="button" disabled={!dates.from || !dates.to || dates.from > dates.to} onClick={applyDates}>Apply dates</Button>}
    {dates.from > dates.to && <p role="alert" className="text-destructive">Choose an end date on or after the start.</p>}
    <Input type="search" aria-label="Search spending" placeholder="Search merchant or description" value={range.search ?? ""}
      onChange={event => setRange({ ...range, search: event.target.value })} />
    <SpendingSelect label="Filter by category" options={[all, ...names]} value={lookup.get(range.category)?.name ?? all}
      onChange={value => setRange({ ...range, category: value === all ? "" : categories.find(item => item.name === value)?.id ?? value })} />
    {visible && !editing && !accountId && <>
    {typeof report === "string" ? <p role="alert" className="text-destructive">{report}</p> :
      <Card size="sm" aria-live="polite">
        <CardHeader>
          <CardDescription>Net spending · {report.rows.length} records</CardDescription>
          <CardTitle className="text-2xl tabular-nums">{money(report.net)}</CardTitle>
          <p className="text-xs text-muted-foreground">Expenses {money(report.expenses)} · Refunds {money(report.refunds)}</p>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {analysis && <>
            <p className="text-xs text-muted-foreground">Share of gross expenses / Net by category</p>
            <p className="text-xs text-muted-foreground">{analysis.completeMonths
              ? "Monthly averages include " + analysis.completeMonths + " complete months, including months without activity."
              : "Select a full past month to see category averages."}</p>
            {analysis.categories.map(item => {
              const category = lookup.get(item.id);
              return <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
                <div className="min-w-0 break-words"><span style={{ color: category?.color }}>{String.fromCodePoint(9679)}</span> {category?.icon} {category?.name} {category?.archived && "(archived)"}
                  <p className="text-xs text-muted-foreground">{item.percent === null ? "No expenses" : item.percent.toFixed(1) + "%"}
                    {item.averageMinor !== null && " / Avg " + money(item.averageMinor)}</p></div>
                <span className="font-semibold tabular-nums">{money(item.netMinor)}</span>
              </div>;
            })}
            <details><summary className="cursor-pointer py-2 font-medium">Monthly & weekly totals</summary>
              <p className="text-xs text-muted-foreground">Changes compare consecutive complete months. Weeks start Monday and show activity only.</p>
              {[analysis.monthly, analysis.weekly].map((periods, group) => <div key={group} className="max-h-64 overflow-auto">
                <h3 className="py-2 font-semibold">{group ? "Weeks" : "Months"}</h3>
                {periods.map((period, i) => {
                  const previous = periods[i - 1];
                  return <div key={period.start} className="flex flex-wrap justify-between gap-2 py-1 tabular-nums">
                    <span>{group ? period.start : period.start.slice(0, 7)} {period.partial && "(partial)"}</span>
                    <span>{money(period.netMinor)}
                      {!group && previous && !previous.partial && !period.partial &&
                        <small> (change {money(period.netMinor - previous.netMinor)})</small>}</span>
                  </div>;
                })}
              </div>)}
            </details>
          </>}
        </CardContent>
      </Card>}
    </>}
    {editing ? <form key={editing.id} className="space-y-3 rounded-2xl border p-3" onSubmit={async event => {
      event.preventDefault();
      if (busy || typeof projection === "string") return;
      setBusy(true);
      const data = new FormData(event.currentTarget);
      const postingDate = String(data.get("date"));
      const description = String(data.get("description")).trim();
      try {
        await onSave({ kind: editing.kind, version: editing.version,
          description, notes: String(data.get("notes")).trim(),
          tags: String(data.get("tags")).split(",").map(tag => tag.trim()).filter(Boolean),
          accountId: editing.accountId ?? "", postedAccountId: selectedId, category: editing.category, date: postingDate },
          amount, editing.id || undefined, operationId);
        const hidden = (accountId && editing.accountId !== accountId) || postingDate < range.from || postingDate > range.to ||
          (range.category && range.category !== editing.category) ||
          !description.toLowerCase().includes(range.search?.trim().toLowerCase() ?? "");
        setNotice(hidden ? "Saved. Change the dates or filters to see this record." : "");
        setEditing(null);
        setError("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Invalid entry");
      } finally {
        setBusy(false);
      }
    }}>
      <h3 className="font-semibold capitalize">{editing.id ? "Edit" : "New"} {editing.kind}</h3>
      <SpendingSelect label="Type" options={["expense", "refund"]} value={editing.kind}
        onChange={kind => { if (kind === "expense" || kind === "refund") setEditing({ ...editing, kind }); }} />
      <Label htmlFor="amount">Amount ($)</Label>
      <Input id="amount" name="amount" inputMode="decimal" autoFocus required value={amount} onChange={event => setAmount(event.target.value)} />
      <Label htmlFor="posting">Posting date</Label>
      <Input id="posting" name="date" type="date" required defaultValue={editing.date} />
      <Label htmlFor="merchant">Merchant or description</Label>
      <Input id="merchant" name="description" maxLength={120} defaultValue={editing.description} />
      <SpendingSelect label="Category" options={available.map(item => item.name)} value={lookup.get(editing.category)?.name ?? ""}
        onChange={category => setEditing({ ...editing, category: available.find(item => item.name === category)?.id ?? category })} />
      <Label htmlFor="payment">Payment account</Label>
      <select id="payment" className="min-h-11 w-full min-w-0 max-w-full truncate rounded-xl border bg-card px-2 text-base"
        disabled={busy} value={selectedId || (editing.accountId ? ":legacy" : "")}
        onChange={event => {
          const id = event.target.value;
          setEditing({ ...editing, accountId: id === ":legacy" ? legacy : id, postedAccountId: id === ":legacy" ? "" : id });
        }}>
        <option value="">No account &mdash; Track spending only</option>
        {legacy && <option value=":legacy">Reference only: {accounts.find(row => row.id === legacy)?.name ?? "Previous account"}</option>}
        {accounts.filter(row => !row.isArchived || row.id === prior?.postedAccountId).map(row =>
          <option key={row.id} value={row.id}>{row.name} {row.type === "credit_card" ? "owed" : "balance"} {money(row.currentBalanceMinor)}{row.isArchived ? " (archived)" : ""}</option>)}
      </select>
      {(selectedId || prior?.postedAccountId) && <p className="text-xs text-muted-foreground">Saving updates balances now, even for an earlier date. Buckets stay as allocated.</p>}
      {legacy && editing.accountId === legacy && !selectedId &&
        <p className="text-sm text-muted-foreground">Historical reference only. Select an active account to post this amount now.</p>}
      {selected && !amount && <p>{selected.name}: {money(selected.currentBalanceMinor)}</p>}
      {typeof projection === "string" ? <p role="alert" className="text-destructive">{projection}</p> :
        projection?.map(({ account, balance }) => <p key={account.id} aria-live="polite" className="rounded-xl bg-muted p-3 text-sm tabular-nums">
          {account.name} {account.type === "credit_card" ? "owed" : "balance"}: {money(account.currentBalanceMinor)} to <strong>{money(balance)}</strong> after saving
        </p>)}
      <details className="space-y-2">
        <summary className="cursor-pointer py-2 text-sm font-medium">Notes & tags</summary>
        <Label htmlFor="notes">Notes</Label>
        <Input id="notes" name="notes" maxLength={500} defaultValue={editing.notes} />
        <Label htmlFor="tags">Tags, separated by commas</Label>
        <Input id="tags" name="tags" defaultValue={editing.tags?.join(", ")} />
      </details>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || typeof projection === "string"}>Save {editing.kind}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditing(null); setError(""); }}>Cancel</Button>
      </div>
    </form> : visible && (!accountId || (account && !account.isArchived)) && available.length > 0 && <div className="flex flex-wrap gap-2">
      {(["expense", "refund"] as const).map(kind => <Button key={kind} type="button" variant={kind === "expense" ? "default" : "outline"}
        onClick={() => openEntry({
          id: "", accountId, postedAccountId: accountId, kind, minor: 0,
          date: today >= range.from && today <= range.to ? today : range.to,
          category: available.some(item => categoryKey(item) === range.category) ? range.category : categoryKey(available[0]),
        })}>
        {kind === "expense" ? <><Plus />Add expense</> : <><Undo2 />Record refund</>}
      </Button>)}
    </div>}
    {!editing && notice && <p role="status" className="text-muted-foreground">{notice}</p>}
    {!editing && error && <p role="alert" className="text-destructive">{error}</p>}
    {visible && !editing && typeof report !== "string" && <div className="divide-y border-t">
      <h2 className="py-3 text-lg font-semibold">{accountId ? "History by date" : "Transaction history"}</h2>
      {accountId && (deposits.length > 0 || reconciliations.length > 0) && <p className="py-2 text-xs text-muted-foreground">Includes up to 50 deposits and 50 recent balance checks. Category and search filters show spending only.</p>}
      {!activity.length && <p className="py-4 text-sm text-muted-foreground">No activity in this range.</p>}
      {activity.slice(0, limit).map(item => "actualDate" in item ?
        <div key={"income:" + item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div className="min-w-0 break-words"><a href="/finance/income" className="font-medium hover:underline">{item.sourceName}</a>
            <p className="text-xs text-muted-foreground">{item.date} / Income deposit</p>
          </div>
          <span className="tabular-nums text-emerald-500">+{money(item.actualAmountMinor)}</span>
        </div> : "reconciledAt" in item ?
        <div key={"check:" + item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div><p className="font-medium">Balance check</p>
            <p className="text-xs text-muted-foreground">{item.date} / Recorded {money(item.reconciledBalanceMinor)}</p>
          </div>
          <span className="tabular-nums">{item.differenceMinor > 0 && "+"}{money(item.differenceMinor)}</span>
        </div> : <div key={item.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
        <div className="mr-auto min-w-0 max-w-full break-words">
          <button type="button" className="max-w-full break-words text-left font-medium hover:underline" onClick={() => openEntry(item)}>
            {item.description || lookup.get(item.category)?.name}
          </button>
          {item.description && <p className="text-xs text-muted-foreground">{lookup.get(item.category)?.name}</p>}
          <p className="text-xs text-muted-foreground">{item.date} · {item.kind}</p>
          <p className="text-xs text-muted-foreground">{item.postedAccountId
            ? (accounts.find(row => row.id === item.postedAccountId)?.name ?? "Posted") + (accountId ? " / Posted" : " / Balance change " + money(item.effectMinor ?? 0))
            : item.accountId ? (accounts.find(row => row.id === item.accountId)?.name ?? "Previous account") + " / Reference only" : "Tracking only"}</p>
          {accountId && <details><summary className="cursor-pointer py-1">Details</summary>
            <p className="whitespace-pre-wrap">{item.notes || "No notes"}</p><p>{item.tags?.join(", ")}</p></details>}</div>
        <span className="tabular-nums">{accountId && item.postedAccountId
          ? (item.effectMinor && item.effectMinor > 0 ? "+" : "") + money(item.effectMinor ?? 0)
          : money(item.kind === "refund" ? -item.minor : item.minor)}</span>
        <Button type="button" size="icon" variant="ghost" aria-label="Edit" disabled={!!editing} onClick={() => openEntry(item)}><Pencil /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Delete" disabled={!!editing} onClick={() => setDeleting(item.id)}><Trash2 /></Button>
        {deleting === item.id && <div className="flex w-full flex-wrap gap-2">
          {typeof reversal === "string" ? <p role="alert" className="w-full text-destructive">{reversal}</p> :
            reversal && <p className="w-full">{reversal.account.name} {reversal.account.type === "credit_card" ? "owed" : "balance"} after deletion: {money(reversal.balance)}</p>}
          <Button type="button" variant="destructive" disabled={busy || typeof reversal === "string"} onClick={async () => {
            setBusy(true);
            try {
              await onDelete(item.id, item.version ?? 0);
              setError("");
              setDeleting("");
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Delete failed.");
            } finally {
              setBusy(false);
            }
          }}>Delete {item.kind}</Button>
          <Button type="button" variant="outline" onClick={() => setDeleting("")}>Cancel</Button>
        </div>}
      </div>)}
      {activity.length > limit && <Button type="button" variant="outline" onClick={() => setLimit(limit + 25)}>Show more</Button>}
    </div>}
  </div>;
}
