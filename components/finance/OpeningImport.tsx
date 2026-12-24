"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMinorCurrency as money } from "@/lib/finance/money";
import type { parseOpening } from "@/lib/finance/opening-import";

async function submit(body: string, confirm = false) {
  const response = await fetch("/api/finance/opening", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Tudo-Opening": confirm ? "confirm" : "preview" },
    body,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Import failed.");
  return data as ReturnType<typeof parseOpening> & { accountName: string };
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
      if (file.size > 64000) throw new Error("Choose an opening file under 64 KB.");
      const body = await file.text();
      setPreview({ body, data: await submit(body) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to preview file.");
    } finally {
      setReading(false);
    }
  }

  return <div className="space-y-4 text-sm">
    <p>Choose a Tudo opening buckets v1 JSON file for an empty savings account. This assigns existing cash and links unpaid and future bills. Account balances stay the same.</p>
    <input aria-label="Opening JSON file" className="w-full" type="file" accept=".json" disabled={reading || busy}
      onChange={event => void read(event.target.files?.[0])} />
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <p>{preview.data.accountName} · {money(preview.data.total)} assigned · {money(preview.data.balanceMinor - preview.data.total)} free</p>
      <ul className="max-h-[40dvh] divide-y overflow-auto">
        {preview.data.buckets.map(row => <li className="py-2" key={row.name}>
          <div className="flex justify-between gap-2"><strong>{row.name}</strong>{money(row.amountMinor)}</div>
          <p className="text-muted-foreground">{row.obligations.map(link => link.name).join(", ")}</p>
        </li>)}
      </ul>
      <Button disabled={busy} onClick={() => void apply(() => submit(preview.body, true))}>Confirm opening allocations</Button>
    </>}
  </div>;
}
