"use client";

import type {
  AccountReconciliation,
  BucketAllocationEvent,
  FinanceAccount,
  FinanceBucket,
  FinanceObligation,
  FinanceAccountType,
  FinanceOverview,
  IncomeReadModel,
  ObligationFundingView,
  ObligationMetrics,
  PaycheckAllocationType,
  PaycheckPlan,
  PaycheckPlanningContext,
} from "@/lib/finance/types";
import type { FinancialSnapshot } from "@/lib/finance/snapshot-types";

async function request<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
  });
  const body = await response.json().catch(() => null) as { error?: string } | T | null;
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : "The finance request failed.";
    throw new Error(message);
  }
  return body as T;
}
function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function financeDateContext(horizonDays = 30) {
  const asOf = localDate();
  return {
    asOf,
    from: asOf,
    to: addDays(asOf, horizonDays),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  };
}

function rangeQuery(context: ReturnType<typeof financeDateContext>, extra: Record<string, string> = {}) {
  return new URLSearchParams({ ...context, ...extra }).toString();
}

export function loadFinanceOverview() {
  const context = financeDateContext(30);
  return request<FinanceOverview>(`/api/finance/overview?${rangeQuery(context)}`);
}

export interface FinancialSnapshotRequest {
  asOf: string;
  from: string;
  to: string;
  historyFrom: string;
  timeZone: string;
  includeArchived: boolean;
}

function snapshotQuery(input: FinancialSnapshotRequest, download = false) {
  return new URLSearchParams({
    asOf: input.asOf,
    from: input.from,
    to: input.to,
    historyFrom: input.historyFrom,
    timeZone: input.timeZone,
    archived: String(input.includeArchived),
    ...(download ? { download: "true" } : {}),
  }).toString();
}

export function loadFinancialSnapshot(input: FinancialSnapshotRequest) {
  return request<FinancialSnapshot>(`/api/finance/snapshot?${snapshotQuery(input)}`);
}

export async function downloadFinancialSnapshot(input: FinancialSnapshotRequest) {
  const response = await fetch(`/api/finance/snapshot?${snapshotQuery(input, true)}`, {
    cache: "no-store",
    headers: { "X-Tudo-Finance-Export": "download" },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Unable to download the financial snapshot.");
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `tudo-finance-snapshot-${input.asOf}.json`;
  return { blob: await response.blob(), filename };
}

export function createAccount(input: { name: string; type: FinanceAccountType; openingBalance: string }) {
  return request("/api/finance/accounts", {
    method: "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...input }),
  });
}

export function updateAccount(accountId: string, input: {
  name: string;
  type: FinanceAccountType;
  isArchived: boolean;
  expectedVersion: number;
}) {
  return request(`/api/finance/accounts/${accountId}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function reconcileAccount(accountId: string, input: { balance: string; note: string; expectedVersion: number }) {
  return request(`/api/finance/accounts/${accountId}/reconciliations`, {
    method: "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...input }),
  });
}

export function loadReconciliations(accountId: string) {
  return request<{ items: AccountReconciliation[] }>(`/api/finance/accounts/${accountId}/reconciliations?limit=100`);
}

export function createBucket(input: {
  accountId: string;
  name: string;
  purpose: string;
  availabilityClass: string;
  targetAmount: string;
  targetDate: string;
}) {
  return request("/api/finance/buckets", {
    method: "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...input }),
  });
}

export function updateBucket(bucketId: string, input: {
  name: string;
  purpose: string;
  availabilityClass: string;
  targetAmount: string;
  targetDate: string;
  isArchived: boolean;
  expectedVersion: number;
}) {
  return request(`/api/finance/buckets/${bucketId}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function adjustBucket(input: {
  bucketId: string;
  direction: "allocate" | "release";
  amount: string;
  note: string;
  expectedBucketVersion: number;
  expectedAccountVersion: number;
}) {
  return request("/api/finance/allocations", {
    method: "POST",
    body: JSON.stringify({ action: "adjust", operationId: crypto.randomUUID(), ...input }),
  });
}

export function moveBucketAllocation(input: {
  sourceBucketId: string;
  destinationBucketId: string;
  amount: string;
  note: string;
  expectedSourceVersion: number;
  expectedDestinationVersion: number;
  expectedAccountVersion: number;
}) {
  return request("/api/finance/allocations", {
    method: "POST",
    body: JSON.stringify({ action: "move", operationId: crypto.randomUUID(), ...input }),
  });
}

export function loadAllocationEvents(bucketId: string) {
  return request<{ items: BucketAllocationEvent[] }>(`/api/finance/buckets/${bucketId}/allocations?limit=100`);
}

export interface ObligationReadModel {
  schemaVersion: 1;
  currency: "USD";
  timeZone: string;
  asOfDate: string;
  dateFrom: string;
  dateTo: string;
  obligations: FinanceObligation[];
  items: ObligationFundingView[];
  metrics: ObligationMetrics;
}

export function loadObligations(options: { horizonDays: number; category?: string; includeCompleted?: boolean }) {
  const context = financeDateContext(options.horizonDays);
  return request<ObligationReadModel>(`/api/finance/obligations?${rangeQuery(context, {
    ...(options.category ? { category: options.category } : {}),
    ...(options.includeCompleted ? { completed: "true" } : {}),
  })}`);
}

export interface ObligationFormValue {
  name: string;
  category: string;
  expectedAmount: string;
  amountCertainty: "fixed" | "estimate";
  recurrenceType: "monthly" | "one_time";
  dayOfMonth: number;
  oneTimeDate: string;
  startDate: string;
  endDate: string;
  accountId: string;
  fundingBucketId: string;
  fundingPriority: number;
  isAutopay: boolean;
  isSubscription: boolean;
  notificationsEnabled: boolean;
  notes: string;
}

export function createObligation(value: ObligationFormValue) {
  return request("/api/finance/obligations", {
    method: "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...value, timeZone: financeDateContext().timeZone }),
  });
}

export function updateObligation(obligationId: string, value: ObligationFormValue & { isActive: boolean; expectedVersion: number }) {
  return request(`/api/finance/obligations/${obligationId}`, {
    method: "PATCH",
    body: JSON.stringify({ ...value, effectiveDate: financeDateContext().asOf, timeZone: financeDateContext().timeZone }),
  });
}

export function updateOccurrence(occurrenceId: string, value: {
  action: "record_payment" | "correct_payment" | "skip" | "cancel" | "restore" | "override_amount";
  expectedVersion: number;
  actualPayment?: string;
  paidDate?: string;
  note?: string;
  overrideAmount?: string;
}) {
  return request(`/api/finance/obligations/occurrences/${occurrenceId}`, {
    method: "PATCH",
    body: JSON.stringify({ operationId: crypto.randomUUID(), actualPayment: null, paidDate: null, note: null, overrideAmount: null, ...value }),
  });
}

export interface LegacyMigrationPreview {
  legacyBillId: string;
  name: string;
  amountMinor: number | null;
  dueDay: number;
  isActive: boolean;
  alreadyMigrated: boolean;
  eligible: boolean;
  errors: string[];
}

export function loadMigrationPreview() {
  return request<{ items: LegacyMigrationPreview[] }>("/api/finance/obligations/migration");
}

export function migrateBills() {
  const context = financeDateContext();
  return request<{ results: Array<{ legacyBillId: string; status: "migrated" | "skipped" | "failed"; message?: string }> }>("/api/finance/obligations/migration", {
    method: "POST",
    body: JSON.stringify({ asOfDate: context.asOf, timeZone: context.timeZone }),
  });
}

export type ObligationRelationshipData = { accounts: FinanceAccount[]; buckets: FinanceBucket[] };

export interface IncomeScheduleFormValue {
  name: string;
  expectedAmount: string;
  destinationAccountId: string;
  recurrenceType: "weekly" | "biweekly" | "semimonthly" | "monthly" | "one_time";
  weekday: number;
  firstDay: number;
  secondDay: number;
  dayOfMonth: number;
  oneTimeDate: string;
  startDate: string;
  endDate: string;
  notes: string;
}

export function loadIncome(horizonDays = 366) {
  const context = financeDateContext(horizonDays);
  return request<IncomeReadModel>(`/api/finance/income?${rangeQuery({
    ...context,
    from: addDays(context.asOf, -90),
  })}`);
}

export function createIncomeSchedule(value: IncomeScheduleFormValue) {
  return request("/api/finance/income", {
    method: "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...value, timeZone: financeDateContext().timeZone }),
  });
}

export function updateIncomeSchedule(
  scheduleId: string,
  value: IncomeScheduleFormValue & { isActive: boolean; expectedVersion: number },
) {
  const context = financeDateContext();
  return request(`/api/finance/income/${scheduleId}`, {
    method: "PATCH",
    body: JSON.stringify({ ...value, effectiveDate: context.asOf, timeZone: context.timeZone }),
  });
}

export function updateIncomeOccurrence(occurrenceId: string, value: {
  action: "override" | "cancel" | "restore";
  expectedVersion: number;
  expectedDate?: string;
  expectedAmount?: string;
  destinationAccountId?: string;
  note?: string;
}) {
  return request(`/api/finance/income/occurrences/${occurrenceId}`, {
    method: "PATCH",
    body: JSON.stringify({
      operationId: crypto.randomUUID(),
      expectedDate: null,
      expectedAmount: null,
      destinationAccountId: null,
      note: null,
      ...value,
    }),
  });
}

export function recordIncomeReceipt(occurrenceId: string, value: {
  operationId: string;
  postToAccount: boolean;
  expectedOccurrenceVersion: number;
  actualAmount: string;
  actualDate: string;
  destinationAccountId: string;
  notes: string;
}) {
  return request(`/api/finance/income/occurrences/${occurrenceId}/receipts`, {
    method: "POST",
    body: JSON.stringify({ action: "record", ...value }),
  });
}

export function correctIncomeReceipt(occurrenceId: string, value: {
  operationId: string;
  postToAccount: boolean;
  expectedOccurrenceVersion: number;
  previousReceiptId: string;
  actualAmount: string;
  actualDate: string;
  destinationAccountId: string;
  notes: string;
}) {
  return request(`/api/finance/income/occurrences/${occurrenceId}/receipts`, {
    method: "POST",
    body: JSON.stringify({ action: "correct", ...value }),
  });
}

export interface PaycheckPlanLineDraft {
  id: string;
  type: PaycheckAllocationType;
  amount: string;
  label: string;
  bucketId: string | null;
  destinationAccountId: string | null;
  obligationOccurrenceId: string | null;
}

export function loadPaycheckPlanningContext(horizonDays = 366) {
  const context = financeDateContext(horizonDays);
  return request<PaycheckPlanningContext>(`/api/finance/paycheck-plans?${rangeQuery({
    ...context,
    from: addDays(context.asOf, -90),
  })}`);
}

export function savePaycheckPlan(value: {
  planId?: string;
  sourceType: "expected_income" | "received_income";
  incomeOccurrenceId: string;
  incomeReceiptId: string | null;
  status: "draft" | "planned";
  lines: PaycheckPlanLineDraft[];
  notes: string;
  expectedVersion: number | null;
}) {
  const { planId, ...body } = value;
  return request(planId ? `/api/finance/paycheck-plans/${planId}` : "/api/finance/paycheck-plans", {
    method: planId ? "PUT" : "POST",
    body: JSON.stringify({ operationId: crypto.randomUUID(), ...body }),
  });
}

export function transitionPaycheckPlan(plan: Pick<PaycheckPlan, "id" | "version">, action: "mark_planned" | "confirm" | "cancel") {
  return request(`/api/finance/paycheck-plans/${plan.id}`, {
    method: "PATCH",
    body: JSON.stringify({ operationId: crypto.randomUUID(), action, expectedVersion: plan.version }),
  });
}

export function loadSpending(from: string, to: string, signal: AbortSignal, accountId = "") {
  const query = new URLSearchParams({ from, to, accountId });
  return request<import("./spending").SpendingData & { truncated: boolean }>(
    "/api/finance/spending?" + query, { signal });
}

export function writeSpending(command: import("./spending").SpendingCommand) {
  return request<{ ok: true }>("/api/finance/spending", { method: "POST", body: JSON.stringify(command) });
}
