"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  bucketAvailabilityClasses,
  bucketPurposes,
  financeAccountTypes,
  type AccountOverview,
  type FinanceAccountType,
  type FinanceBucket,
} from "@/lib/finance/types";

export const accountTypeLabels: Record<FinanceAccountType, string> = {
  checking: "Checking",
  savings: "Savings",
  cash: "Cash",
  wallet: "Digital wallet",
  credit_card: "Credit card",
};

const purposeLabels = {
  obligation: "Obligation",
  goal: "Goal",
  spending: "Spending",
  reserve: "Reserve",
  other: "Other",
} as const;

function FormError({ message }: { message: string | null }) {
  return message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null;
}

export function AccountForm({ account, busy, onSubmit }: {
  account?: AccountOverview;
  busy: boolean;
  onSubmit: (value: { name: string; type: FinanceAccountType; openingBalance: string }) => Promise<void>;
}) {
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<FinanceAccountType>(account?.type ?? "checking");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [error, setError] = useState<string | null>(null);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    if (!name.trim()) return setError("Enter an account name.");
    setError(null);
    await onSubmit({ name: name.trim(), type, openingBalance });
  }}>
    <div className="space-y-1.5"><Label htmlFor="finance-account-name">Name</Label><Input id="finance-account-name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} /></div>
    <div className="space-y-1.5"><Label>Account type</Label><Select value={type} onValueChange={(value) => value && setType(value)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{accountTypeLabels[type]}</SelectValue></SelectTrigger><SelectContent>{financeAccountTypes.map((value) => <SelectItem key={value} value={value}>{accountTypeLabels[value]}</SelectItem>)}</SelectContent></Select></div>
    {!account && <div className="space-y-1.5"><Label htmlFor="finance-opening-balance">Opening balance</Label><Input id="finance-opening-balance" inputMode="decimal" value={openingBalance} onChange={(event) => setOpeningBalance(event.target.value)} /><p className="text-xs text-muted-foreground">Use a positive amount owed for credit cards.</p></div>}
    <FormError message={error} />
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{account ? "Save account" : "Add account"}</Button>
  </form>;
}

export function ReconciliationForm({ account, busy, onSubmit }: {
  account: AccountOverview;
  busy: boolean;
  onSubmit: (value: { balance: string; note: string }) => Promise<void>;
}) {
  const [balance, setBalance] = useState((account.currentBalanceMinor / 100).toFixed(2));
  const [note, setNote] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ balance, note }); }}>
    <p className="text-sm text-muted-foreground">Enter the balance currently shown by the account. This records a reconciliation, not income or spending.</p>
    <div className="space-y-1.5"><Label htmlFor="finance-observed-balance">Observed balance</Label><Input id="finance-observed-balance" inputMode="decimal" value={balance} onChange={(event) => setBalance(event.target.value)} /></div>
    <div className="space-y-1.5"><Label htmlFor="finance-reconciliation-note">Note (optional)</Label><Input id="finance-reconciliation-note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Reconcile balance</Button>
  </form>;
}

export function BucketForm({ bucket, busy, onSubmit }: {
  bucket?: FinanceBucket;
  busy: boolean;
  onSubmit: (value: { name: string; purpose: string; availabilityClass: string; targetAmount: string; targetDate: string }) => Promise<void>;
}) {
  const [name, setName] = useState(bucket?.name ?? "");
  const [purpose, setPurpose] = useState(bucket?.purpose ?? "reserve");
  const [availabilityClass, setAvailabilityClass] = useState(bucket?.availabilityClass ?? "committed");
  const [targetAmount, setTargetAmount] = useState(bucket?.targetAmountMinor === null || bucket?.targetAmountMinor === undefined ? "" : (bucket.targetAmountMinor / 100).toFixed(2));
  const [targetDate, setTargetDate] = useState(bucket?.targetDate ?? "");
  const [error, setError] = useState<string | null>(null);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    if (!name.trim()) return setError("Enter a bucket name.");
    setError(null);
    await onSubmit({ name: name.trim(), purpose, availabilityClass, targetAmount, targetDate });
  }}>
    <div className="space-y-1.5"><Label htmlFor="finance-bucket-name">Name</Label><Input id="finance-bucket-name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} /></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5"><Label>Purpose</Label><Select value={purpose} onValueChange={(value) => value && setPurpose(value)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{purposeLabels[purpose]}</SelectValue></SelectTrigger><SelectContent>{bucketPurposes.map((value) => <SelectItem key={value} value={value}>{purposeLabels[value]}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1.5"><Label>Availability</Label><Select value={availabilityClass} onValueChange={(value) => value && setAvailabilityClass(value)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{availabilityClass === "committed" ? "Committed" : "Discretionary"}</SelectValue></SelectTrigger><SelectContent>{bucketAvailabilityClasses.map((value) => <SelectItem key={value} value={value}>{value === "committed" ? "Committed" : "Discretionary"}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5"><Label htmlFor="finance-bucket-target">Target amount (optional)</Label><Input id="finance-bucket-target" inputMode="decimal" value={targetAmount} onChange={(event) => setTargetAmount(event.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="finance-bucket-date">Target date (optional)</Label><Input id="finance-bucket-date" type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></div>
    </div>
    <FormError message={error} />
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{bucket ? "Save bucket" : "Add bucket"}</Button>
  </form>;
}

export function AllocationForm({ bucket, direction, busy, onSubmit }: {
  bucket: FinanceBucket;
  direction: "allocate" | "release";
  busy: boolean;
  onSubmit: (value: { amount: string; note: string }) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ amount, note }); }}>
    <p className="text-sm text-muted-foreground">{direction === "allocate" ? "Reserve part of this account balance without changing the physical balance." : `Return part of ${bucket.name}'s current allocation to the account's unallocated balance.`}</p>
    <div className="space-y-1.5"><Label htmlFor="finance-allocation-amount">Amount</Label><Input id="finance-allocation-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} autoFocus /></div>
    <div className="space-y-1.5"><Label htmlFor="finance-allocation-note">Note (optional)</Label><Input id="finance-allocation-note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{direction === "allocate" ? "Allocate money" : "Release money"}</Button>
  </form>;
}

export function MoveAllocationForm({ source, destinations, busy, onSubmit }: {
  source: FinanceBucket;
  destinations: FinanceBucket[];
  busy: boolean;
  onSubmit: (value: { destinationId: string; amount: string; note: string }) => Promise<void>;
}) {
  const [destinationId, setDestinationId] = useState(destinations[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ destinationId, amount, note }); }}>
    <p className="text-sm text-muted-foreground">Move part of {`${source.name}'s allocation`} to another bucket. The physical account balance stays unchanged.</p>
    <div className="space-y-1.5"><Label>Destination bucket</Label><Select value={destinationId} onValueChange={(value) => value && setDestinationId(value)}><SelectTrigger className="w-full"><SelectValue className="min-w-0 truncate block">{destinations.find(bucket => bucket.id === destinationId)?.name ?? "Choose bucket"}</SelectValue></SelectTrigger><SelectContent>{destinations.map((bucket) => <SelectItem key={bucket.id} value={bucket.id}>{bucket.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1.5"><Label htmlFor="finance-move-amount">Amount</Label><Input id="finance-move-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
    <div className="space-y-1.5"><Label htmlFor="finance-move-note">Note (optional)</Label><Input id="finance-move-note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy || !destinationId}>{busy && <Loader2 className="animate-spin" />}Move allocation</Button>
  </form>;
}
