"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMinorCurrency as money } from "@/lib/finance/money";
import type { parseOpening } from "@/lib/finance/opening-import";
import type { importAllocations } from "@/lib/finance/allocation-import";

async function submit(body: string, confirm = false) {
  const response = await fetch("/api/finance/opening", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Tudo-Opening": confirm ? "confirm" : "preview" },
    body,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Import failed.");
  return data as (ReturnType<typeof parseOpening> & { accountName: string }) | Awaited<ReturnType<typeof importAllocations>>;
}

export function OpeningImport({ busy, apply }: { busy: boolean; apply: (action: () => Promise<unknown>) => Promise<void> }) {
  const [preview, setPreview] = useState<{ body: string; data: Awaited<ReturnType<typeof submit>> }>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  async function read(file?: File) {
    setPreview(undefined);
    setError("");
    if (!file) return;
    setReading(true);
    try {
      if (file.size > 2000000) throw new Error("Choose a file under 2 MB.");
      const body = await file.text();
      setPreview({ body, data: await submit(body) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to preview file.");
    } finally {
      setReading(false);
    }
  }

  return <div className="space-y-4 text-sm">
    <p>Choose an allocation update for existing buckets, or a snapshot or opening file for an empty Savings account.</p>
    <input aria-label="Opening JSON file" className="w-full min-w-0 truncate rounded-lg text-muted-foreground file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border-0 file:bg-primary file:px-4 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/80 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" type="file" accept=".json" disabled={reading || busy}
      onChange={event => void read(event.target.files?.[0])} />
    {error && <p role="alert">{error}</p>}
    {preview && "changes" in preview.data && <>
      <p>Confirm only after your bank balances match the amounts on the right. Tudo records balances and bucket increases. Make transfers separately.</p>
      <div className="max-h-[45dvh] space-y-4 overflow-auto">
        {preview.data.changes.map(account => <section key={account.name}>
          <strong>{account.name} · {money(account.before)} → {money(account.after)}</strong>
          {account.additions.map(row => <p key={row.name}>{row.name} {row.create && "(new)"} {row.amountMinor < 0 ? "Release" : "Add"} {money(Math.abs(row.amountMinor))} → {money(row.amount)}</p>)}
          <p>Free after allocation · {money(account.free)}</p>
        </section>)}
      </div>
      <Button disabled={busy} onClick={() => void apply(() => submit(preview.body, true))}>Confirm reconciled balances and allocations</Button>
    </>}
    {preview && "buckets" in preview.data && <>
      <p>{preview.data.accountName} · {money(preview.data.total)} assigned · {money(preview.data.balanceMinor - preview.data.total)} free</p>
      <ul className="max-h-[40dvh] divide-y overflow-auto">
        {preview.data.buckets.map(row => <li className="py-2" key={row.name}>
          <div className="flex justify-between gap-2"><strong>{row.name}</strong>{money(row.amountMinor)}</div>
          <p>{String(row.purpose)} · {String(row.availabilityClass)} {row.targetAmountMinor !== null && money(row.targetAmountMinor)} {row.targetDate}</p>
          <p className="text-muted-foreground">{row.obligations.map(link => link.name).join(", ")}</p>
        </li>)}
      </ul>
      <Button disabled={busy} onClick={() => void apply(() => submit(preview.body, true))}>Confirm opening allocations</Button>
    </>}
  </div>;
}
