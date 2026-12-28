"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMinorCurrency as money } from "@/lib/finance/money";
import { spendingAnalytics, spendingReport, type SpendingCategory, type SpendingEntry, type SpendingRange } from "@/lib/finance/spending";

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

export function SpendingDashboard({ entries, categories, initialRange, onSave, onDelete, accounts = [], today = initialRange.to, pending, onDatesChange }: {
  entries: readonly SpendingEntry[];
  categories: readonly SpendingCategory[];
  initialRange: SpendingRange;
  accounts?: { id: string; name: string }[];
  today?: string;
  pending?: boolean;
  onDatesChange?: (from: string, to: string) => void;
  onSave: (draft: Omit<SpendingEntry, "minor" | "id">, amount: string, id?: string) => void | Promise<void>;
  onDelete: (id: string, version: number) => void | Promise<void>;
}) {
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

  return <div className="space-y-4">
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
    {visible && !editing && <>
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
      if (busy) return;
      setBusy(true);
      const data = new FormData(event.currentTarget);
      const postingDate = String(data.get("date"));
      const description = String(data.get("description")).trim();
      try {
        await onSave({ kind: editing.kind, version: editing.version,
          description, notes: String(data.get("notes")).trim(),
          tags: String(data.get("tags")).split(",").map(tag => tag.trim()).filter(Boolean),
          accountId: String(data.get("accountId") ?? ""), category: editing.category, date: postingDate },
          String(data.get("amount")), editing.id || undefined);
        const hidden = postingDate < range.from || postingDate > range.to ||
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
      <Label htmlFor="amount">Amount ($)</Label>
      <Input id="amount" name="amount" inputMode="decimal" autoFocus required defaultValue={editing.minor ? decimalAmount(editing.minor) : ""} />
      <Label htmlFor="posting">Posting date</Label>
      <Input id="posting" name="date" type="date" required defaultValue={editing.date} />
      <Label htmlFor="merchant">Merchant or description</Label>
      <Input id="merchant" name="description" maxLength={120} defaultValue={editing.description} />
      <SpendingSelect label="Category" options={available.map(item => item.name)} value={lookup.get(editing.category)?.name ?? ""}
        onChange={category => setEditing({ ...editing, category: available.find(item => item.name === category)?.id ?? category })} />
      <details className="space-y-2">
        <summary className="cursor-pointer py-2 text-sm font-medium">Account, notes & tags</summary>
        <Label htmlFor="payment">Payment account</Label>
        <select id="payment" name="accountId" className="h-10 w-full rounded-xl border bg-card px-2" defaultValue={editing.accountId}>
          <option value="">None</option>
          {editing.accountId && !accounts.some(item => item.id === editing.accountId) && <option value={editing.accountId}>Previous account</option>}
          {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
        <Label htmlFor="notes">Notes</Label>
        <Input id="notes" name="notes" maxLength={500} defaultValue={editing.notes} />
        <Label htmlFor="tags">Tags, separated by commas</Label>
        <Input id="tags" name="tags" defaultValue={editing.tags?.join(", ")} />
      </details>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>Save {editing.kind}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditing(null); setError(""); }}>Cancel</Button>
      </div>
    </form> : visible && available.length > 0 && <div className="flex flex-wrap gap-2">
      {(["expense", "refund"] as const).map(kind => <Button key={kind} type="button" variant={kind === "expense" ? "default" : "outline"}
        onClick={() => { setDeleting(""); setNotice(""); setError(""); setEditing({ id: "", kind, date: today >= range.from && today <= range.to ? today : range.to, minor: 0,
          category: available.some(item => categoryKey(item) === range.category) ? range.category : categoryKey(available[0]) }); }}>
        {kind === "expense" ? <><Plus />Add expense</> : <><Undo2 />Record refund</>}
      </Button>)}
    </div>}
    {!editing && notice && <p role="status" className="text-muted-foreground">{notice}</p>}
    {!editing && error && <p role="alert" className="text-destructive">{error}</p>}
    {visible && !editing && typeof report !== "string" && <div className="divide-y border-t">
      <h2 className="py-3 text-lg font-semibold">Transaction history</h2>
      {!report.rows.length && <p className="py-4 text-sm text-muted-foreground">No activity in this range.</p>}
      {report.rows.slice(0, limit).map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
        <div className="mr-auto min-w-0 max-w-full break-words"><p className="font-medium">{item.description || lookup.get(item.category)?.name}</p>
          {item.description && <p className="text-xs text-muted-foreground">{lookup.get(item.category)?.name}</p>}
          <p className="text-xs text-muted-foreground">{item.date} · {item.kind}</p></div>
        <span className={item.kind === "refund" ? "text-emerald-500" : ""}>{money(item.kind === "refund" ? -item.minor : item.minor)}</span>
        <Button type="button" size="icon" variant="ghost" aria-label="Edit" disabled={!!editing} onClick={() => { setDeleting(""); setNotice(""); setError(""); setEditing(item); }}><Pencil /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Delete" disabled={!!editing} onClick={() => setDeleting(item.id)}><Trash2 /></Button>
        {deleting === item.id && <div className="flex w-full flex-wrap gap-2">
          <Button type="button" variant="destructive" onClick={async () => {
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
      {report.rows.length > limit && <Button type="button" variant="outline" onClick={() => setLimit(limit + 25)}>Show more</Button>}
    </div>}
  </div>;
}
