export const financeAccountTypes = [
  "checking",
  "savings",
  "cash",
  "wallet",
  "credit_card",
] as const;

export type FinanceAccountType = (typeof financeAccountTypes)[number];

export const assetAccountTypes = ["checking", "savings", "cash", "wallet"] as const;

export type AssetAccountType = (typeof assetAccountTypes)[number];

export const bucketPurposes = [
  "obligation",
  "goal",
  "spending",
  "reserve",
  "other",
] as const;

export type BucketPurpose = (typeof bucketPurposes)[number];

export const bucketAvailabilityClasses = ["committed", "discretionary"] as const;

export type BucketAvailabilityClass = (typeof bucketAvailabilityClasses)[number];

export interface FinanceAccount {
  id: string;
  name: string;
  type: FinanceAccountType;
  currency: "USD";
  currentBalanceMinor: number;
  balanceAsOf: string;
  lastReconciledAt: string;
  isArchived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface FinanceBucket {
  id: string;
  accountId: string;
  name: string;
  purpose: BucketPurpose;
  availabilityClass: BucketAvailabilityClass;
  currentAllocatedMinor: number;
  targetAmountMinor: number | null;
  targetDate: string | null;
  isArchived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface AccountReconciliation {
  id: string;
  accountId: string;
  previousBalanceMinor: number;
  reconciledBalanceMinor: number;
  differenceMinor: number;
  note: string | null;
  reconciledAt: string;
  createdAt: string;
}
export type AllocationReason =
  | "manual_allocation"
  | "manual_release"
  | "reallocation"
  | "paycheck_plan";

export interface BucketAllocationEvent {
  id: string;
  operationId: string;
  bucketId: string;
  accountId: string;
  deltaMinor: number;
  reason: AllocationReason;
  relatedBucketId: string | null;
  sourcePlanId?: string | null;
  note: string | null;
  effectiveAt: string;
  createdAt: string;
}

export type IncomeRecurrence =
  | { type: "weekly"; intervalWeeks: 1 | 2; weekday: number }
  | { type: "semimonthly"; firstDay: number; secondDay: number }
  | { type: "monthly"; dayOfMonth: number }
  | { type: "one_time"; date: string };

export type IncomeOccurrenceStatus = "expected" | "received" | "cancelled";

export interface FinanceIncomeSchedule {
  id: string;
  name: string;
  expectedAmountMinor: number;
  currency: "USD";
  destinationAccountId: string;
  recurrence: IncomeRecurrence;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceIncomeOccurrence {
  id: string;
  scheduleId: string;
  sourceName: string;
  scheduledDate: string;
  expectedDate: string;
  expectedAmountMinor: number;
  templateExpectedAmountMinor: number;
  amountOverrideMinor: number | null;
  currency: "USD";
  destinationAccountId: string;
  status: IncomeOccurrenceStatus;
  receiptId: string | null;
  adjustmentNote: string | null;
  templateVersion: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceIncomeReceipt {
  id: string;
  occurrenceId: string;
  scheduleId: string;
  sourceName: string;
  actualAmountMinor: number;
  actualDate: string;
  destinationAccountId: string;
  notes: string | null;
  status: "active" | "corrected";
  correctionOfReceiptId: string | null;
  correctedByReceiptId: string | null;
  balanceEffect: "record_only" | "deposit";
  createdAt: string;
}

export interface IncomeReadModel {
  schemaVersion: 1;
  currency: "USD";
  timeZone: string;
  asOfDate: string;
  dateFrom: string;
  dateTo: string;
  schedules: FinanceIncomeSchedule[];
  occurrences: FinanceIncomeOccurrence[];
  receipts: FinanceIncomeReceipt[];
}

export type PaycheckPlanStatus = "draft" | "planned" | "confirmed" | "cancelled";
export type PaycheckAllocationType =
  | "bucket_allocation"
  | "bucket_release"
  | "account_transfer"
  | "everyday_spending"
  | "external_commitment"
  | "unallocated_buffer";

export interface PaycheckPlanLine {
  id: string;
  type: PaycheckAllocationType;
  amountMinor: number;
  label: string;
  bucketId: string | null;
  destinationAccountId: string | null;
  obligationOccurrenceId: string | null;
  execution: "virtual_allocation" | "external_action" | "retained_cash";
}

export interface PaycheckPlan {
  id: string;
  sourceType: "expected_income" | "received_income";
  incomeOccurrenceId: string;
  incomeReceiptId: string | null;
  sourceName: string;
  incomeDate: string;
  depositAccountId: string;
  amountMinor: number;
  currency: "USD";
  status: PaycheckPlanStatus;
  lines: PaycheckPlanLine[];
  paycheckAllocatedMinor: number;
  releasedExistingMinor: number;
  unallocatedMinor: number;
  sourceAccountVersion: number;
  sourceBucketVersions: Record<string, number>;
  sourceOccurrenceVersions: Record<string, number>;
  notes: string | null;
  version: number;
  plannedAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaycheckObligationPreview extends ObligationFundingView {
  projectedFundedAmountMinor: number;
  projectedRemainingFundingMinor: number;
  projectedFundingStatus: ObligationFundingStatus;
  expectedPaychecksRemaining: number;
  timingIndicator: "overdue" | "due_before_next_paycheck" | "due_after_next_paycheck" | "no_future_paycheck";
}

export interface PaycheckPlanningContext {
  schemaVersion: 1;
  currency: "USD";
  asOfDate: string;
  timeZone: string;
  overview: FinanceOverview;
  income: IncomeReadModel;
  obligations: PaycheckObligationPreview[];
  plans: PaycheckPlan[];
}

export const obligationCategories = [
  "housing",
  "utilities",
  "transportation",
  "insurance",
  "debt",
  "entertainment",
  "fitness",
  "health",
  "education",
  "other",
] as const;

export type ObligationCategory = (typeof obligationCategories)[number];
export type ObligationAmountCertainty = "fixed" | "estimate";
export type ObligationStatus = "expected" | "paid" | "skipped" | "cancelled";
export type ObligationDisplayStatus = "upcoming" | "due" | "overdue" | "paid" | "skipped" | "cancelled";
export type ObligationFundingStatus = "funded" | "partially_funded" | "unfunded" | "not_applicable" | "unlinked";

export type ObligationRecurrence =
  | { type: "monthly"; dayOfMonth: number }
  | { type: "one_time"; date: string };

export interface FinanceObligation {
  id: string;
  name: string;
  category: ObligationCategory;
  expectedAmountMinor: number;
  currency: "USD";
  amountCertainty: ObligationAmountCertainty;
  recurrence: ObligationRecurrence;
  startDate: string;
  endDate: string | null;
  accountId: string | null;
  fundingBucketId: string | null;
  fundingPriority: number;
  isAutopay: boolean;
  isSubscription: boolean;
  notificationsEnabled: boolean;
  isActive: boolean;
  notes: string | null;
  legacyBillId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ObligationOccurrence {
  id: string;
  obligationId: string;
  obligationName: string;
  category: ObligationCategory;
  dueDate: string;
  expectedAmountMinor: number;
  templateExpectedAmountMinor: number;
  amountOverrideMinor: number | null;
  currency: "USD";
  accountId: string | null;
  fundingBucketId: string | null;
  fundingPriority: number;
  status: ObligationStatus;
  actualPaymentMinor: number | null;
  paidDate: string | null;
  paymentNote: string | null;
  paymentSource: "external_fact" | null;
  templateVersion: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ObligationFundingView extends ObligationOccurrence {
  displayStatus: ObligationDisplayStatus;
  fundedAmountMinor: number;
  remainingFundingMinor: number;
  fundingPercent: number;
  fundingStatus: ObligationFundingStatus;
  fundingBucketName: string | null;
  fundingAccountName: string | null;
}

export interface ObligationMetrics {
  upcomingTotalMinor: number;
  fundedAmountMinor: number;
  remainingFundingMinor: number;
  unpaidCount: number;
  overdueCount: number;
  dueWithin7DaysCount: number;
  dueWithin14DaysCount: number;
  dueWithin30DaysCount: number;
  nextDueDate: string | null;
}

export interface AccountOverview extends FinanceAccount {
  allocatedMinor: number;
  unallocatedMinor: number;
  isOverallocated: boolean;
  buckets: FinanceBucket[];
}

export interface FinanceWarning {
  code: "account_overallocated";
  accountId: string;
  message: string;
  amountMinor: number;
}

export interface FinanceOverview {
  schemaVersion: 1;
  currency: "USD";
  revision: number;
  updatedAt: string | null;
  timeZone: string | null;
  totals: {
    cashBalanceMinor: number;
    liabilityBalanceMinor: number;
    allocatedMinor: number;
    unallocatedMinor: number;
  };
  accounts: AccountOverview[];
  archivedAccounts: AccountOverview[];
  warnings: FinanceWarning[];
  obligationMetrics: ObligationMetrics;
  upcomingObligations: ObligationFundingView[];
}

export interface CreateAccountInput {
  operationId: string;
  name: string;
  type: FinanceAccountType;
  openingBalanceMinor: number;
}

export interface UpdateAccountInput {
  name: string;
  type: FinanceAccountType;
  isArchived: boolean;
  expectedVersion: number;
}

export interface ReconcileAccountInput {
  operationId: string;
  reconciledBalanceMinor: number;
  note: string | null;
  expectedVersion: number;
}

export interface CreateBucketInput {
  operationId: string;
  accountId: string;
  name: string;
  purpose: BucketPurpose;
  availabilityClass: BucketAvailabilityClass;
  targetAmountMinor: number | null;
  targetDate: string | null;
}

export interface UpdateBucketInput {
  name: string;
  purpose: BucketPurpose;
  availabilityClass: BucketAvailabilityClass;
  targetAmountMinor: number | null;
  targetDate: string | null;
  isArchived: boolean;
  expectedVersion: number;
}

export interface AdjustBucketInput {
  operationId: string;
  bucketId: string;
  direction: "allocate" | "release";
  amountMinor: number;
  note: string | null;
  expectedBucketVersion: number;
  expectedAccountVersion: number;
}

export interface MoveBucketAllocationInput {
  operationId: string;
  sourceBucketId: string;
  destinationBucketId: string;
  amountMinor: number;
  note: string | null;
  expectedSourceVersion: number;
  expectedDestinationVersion: number;
  expectedAccountVersion: number;
}

export interface CreateObligationInput {
  operationId: string;
  name: string;
  category: ObligationCategory;
  expectedAmountMinor: number;
  amountCertainty: ObligationAmountCertainty;
  recurrence: ObligationRecurrence;
  startDate: string;
  endDate: string | null;
  accountId: string | null;
  fundingBucketId: string | null;
  fundingPriority: number;
  isAutopay: boolean;
  isSubscription: boolean;
  notificationsEnabled: boolean;
  notes: string | null;
  timeZone: string;
}

export interface UpdateObligationInput extends Omit<CreateObligationInput, "operationId"> {
  isActive: boolean;
  expectedVersion: number;
  effectiveDate: string;
}

export interface UpdateOccurrenceInput {
  operationId: string;
  action: "record_payment" | "correct_payment" | "skip" | "cancel" | "restore" | "override_amount";
  expectedVersion: number;
  actualPaymentMinor: number | null;
  paidDate: string | null;
  note: string | null;
  overrideAmountMinor: number | null;
}

export interface CreateIncomeScheduleInput {
  operationId: string;
  name: string;
  expectedAmountMinor: number;
  destinationAccountId: string;
  recurrence: IncomeRecurrence;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  timeZone: string;
}

export interface UpdateIncomeScheduleInput extends Omit<CreateIncomeScheduleInput, "operationId"> {
  isActive: boolean;
  expectedVersion: number;
  effectiveDate: string;
}

export interface UpdateIncomeOccurrenceInput {
  operationId: string;
  action: "override" | "cancel" | "restore";
  expectedVersion: number;
  expectedDate: string | null;
  expectedAmountMinor: number | null;
  destinationAccountId: string | null;
  note: string | null;
}

export interface RecordIncomeReceiptInput {
  postToAccount?: boolean;
  operationId: string;
  expectedOccurrenceVersion: number;
  actualAmountMinor: number;
  actualDate: string;
  destinationAccountId: string;
  notes: string | null;
}

export interface CorrectIncomeReceiptInput {
  postToAccount?: boolean;
  operationId: string;
  expectedOccurrenceVersion: number;
  previousReceiptId: string;
  actualAmountMinor: number;
  actualDate: string;
  destinationAccountId: string;
  notes: string | null;
}

export interface SavePaycheckPlanInput {
  operationId: string;
  sourceType: "expected_income" | "received_income";
  incomeOccurrenceId: string;
  incomeReceiptId: string | null;
  status: "draft" | "planned";
  lines: PaycheckPlanLine[];
  notes: string | null;
  expectedVersion: number | null;
}

export interface TransitionPaycheckPlanInput {
  operationId: string;
  action: "mark_planned" | "confirm" | "cancel";
  expectedVersion: number;
}
