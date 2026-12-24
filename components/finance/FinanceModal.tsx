"use client";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";

export function FinanceModal({ title, children, onClose }: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/60 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="finance-dialog-title"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg shrink-0 overflow-y-auto overscroll-contain rounded-4xl border bg-card p-5 shadow-xl">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 id="finance-dialog-title" className="text-lg font-semibold">{title}</h2>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        {children}
      </div>
    </div>
  );
}
