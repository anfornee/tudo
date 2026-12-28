"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Category } from "@/lib/finance/spending";
import { FinanceModal } from "./FinanceModal";

export function SpendingCategories({ categories, onSave }: {
  categories: readonly Category[];
  onSave: (items: Category[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Category[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  function close() {
    if (!saving) {
      setDraft(null);
      setError("");
    }
  }

  return <>
    <Button variant="outline" type="button" onClick={() => setDraft([...categories])}><Settings2 />Categories</Button>
    {draft && <FinanceModal title="Spending categories" onClose={close}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        try {
          await onSave(draft);
          setDraft(null);
          setError("");
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not save categories.");
        } finally {
          setSaving(false);
        }
      }}>
        <fieldset disabled={saving} className="divide-y">
          {draft.map((item, index) => {
            function change(patch: Partial<Category>) {
              setDraft(current => current?.map(row => row.id === item.id ? { ...row, ...patch } : row) ?? null);
            }
            function move(offset: number) {
              const next = [...(draft ?? [])];
              next.splice(index, 1);
              next.splice(index + offset, 0, item);
              setDraft(next);
            }
            return <div key={item.id} className="space-y-1 py-3">
              <div className="flex items-center gap-2">
                <Input className="w-14 text-center" aria-label="Icon" maxLength={12} required
                  value={item.icon} onChange={event => change({ icon: event.target.value })} />
                <Input aria-label="Category name" className="min-w-0 flex-1" required maxLength={48}
                  value={item.name} onChange={event => change({ name: event.target.value })} />
                <Input type="color" aria-label="Color" className="w-12 p-1" value={item.color}
                  onChange={event => change({ color: event.target.value })} />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button type="button" variant="ghost" size="icon" aria-label="Move up" disabled={!index} onClick={() => move(-1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label="Move down" disabled={index === draft.length - 1} onClick={() => move(1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" onClick={() => change({ archived: !item.archived })}>
                  {item.archived ? <><ArchiveRestore />Restore</> : <><Archive />Archive</>}
                </Button>
              </div>
            </div>;
          })}
          <Button type="button" variant="outline" disabled={draft.length >= 100} onClick={() => setDraft([...draft,
            { id: crypto.randomUUID(), name: "", archived: false, color: "#2563eb", icon: "⭐" }])}><Plus />Add category</Button>
        </fieldset>
        <div className="sticky bottom-0 space-y-2 bg-card py-3">
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>Save categories</Button>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>Cancel</Button>
          </div>
        </div>
      </form>
    </FinanceModal>}
  </>;
}
