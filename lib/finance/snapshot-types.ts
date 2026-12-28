import type { SpendingSnapshot } from "./spending-snapshot.ts";
import type {
  BucketAvailabilityClass,
  BucketPurpose,
  FinanceAccountType,
  IncomeOccurrenceStatus,
  IncomeRecurrence,
  ObligationCategory,
  ObligationDisplayStatus,
  ObligationFundingStatus,
  PaycheckAllocationType,
  PaycheckPlanStatus,
} from "./types.ts";

export const financialSnapshotSchemaVersion = "3.0.0" as const;

export type SnapshotSection =
  | "accounts"
  | "savingsBuckets"
  | "obligations"
  | "incomeSchedules"
  | "expectedIncome"
  | "receivedIncome"
  | "paycheckPlans"
  | "transactions"
  | "spendingAnalytics"
  | "budgets"
  | "debtDetails";

export interface FinancialSnapshotOptions {
  asOfDate: string;
  dateFrom: string;
  dateTo: string;
  recentHistoryFrom: string;
  timeZone: string;
  includeArchived: boolean;
  maxItemsPerSection: number;
}

export interface SnapshotNotice {
  code: string;
  severity: "info" | "warning" | "critical";
  section: SnapshotSection;
  entityId: string | null;
  message: string;
}

export interface SnapshotLimitation {
  code: string;
  section: SnapshotSection;
  description: string;
}

export interface FinancialSnapshot {
  spending: SpendingSnapshot;
  schemaVersion: typeof financialSnapshotSchemaVersion;
  metadata: {
    snapshotId: string;
    generatedAt: string;
    financialAsOfDate: string;
    userTimeZone: string;
    currency: "USD";
    monetaryRepresentation: {
      type: "integer_minor_units";
      minorUnitName: "cent";
      minorUnitsPerMajorUnit: 100;
    };
    requestedRange: {
      dateFrom: string;
      dateTo: string;
      recentHistoryFrom: string;
      includeArchived: boolean;
      maxItemsPerSection: number;
    };
    financialStateVersion: number;
    financialStateUpdatedAt: string | null;
    consistency: {
      strategy: "finance_revision_retry";
      attempts: number;
      internallyConsistent: true;
    };
    coverage: Record<SnapshotSection, "supported" | "unsupported">;
    truncatedSections: SnapshotSection[];
    omittedSections: SnapshotSection[];
  };
  summary: {
    actual: {
      totalCashAccountBalancesMinor: number;
      totalLiabilityBalancesMinor: number;
      totalAllocatedFundsMinor: number;
      totalCommittedAllocationsMinor: number;
      totalDiscretionaryAllocationsMinor: number;
      totalUnallocatedCashMinor: number;
      totalOverallocationDiscrepancyMinor: number;
      recentReceivedIncomeMinor: number;
    };
    projected: {
      upcomingObligationTotalMinor: number;
      fundedObligationTotalMinor: number;
      remainingObligationFundingRequirementMinor: number;
      overdueObligationCount: number;
      overdueObligationTotalMinor: number;
      expectedUpcomingIncomeMinor: number;
    };
    interpretation: string;
  };
  accounts: Array<{
    id: string;
    name: string;
    accountType: FinanceAccountType;
    currentBalanceMinor: number;
    balanceAsOf: string;
    lastReconciliationAt: string;
    allocatedBalanceMinor: number;
    unallocatedBalanceMinor: number;
    allocationDiscrepancyMinor: number;
    warnings: string[];
    status: "active" | "archived";
  }>;
  savingsBuckets: Array<{
    id: string;
    name: string;
    associatedAccountId: string;
    purpose: BucketPurpose;
    availabilityClass: BucketAvailabilityClass;
    currentAllocatedBalanceMinor: number;
    linkedObligationIds: string[];
    targetAmountMinor: number | null;
    targetDate: string | null;
    status: "active" | "archived";
  }>;
  obligations: Array<{
    occurrenceId: string;
    obligationId: string;
    name: string;
    category: ObligationCategory;
    expectedAmountMinor: number;
    actualPaymentAmountMinor: number | null;
    dueDate: string;
    associatedFundingBucketId: string | null;
    fundedAmountMinor: number;
    fundingShortfallMinor: number;
    fundingPercent: number;
    paymentStatus: "expected" | "paid" | "skipped" | "cancelled";
    displayStatus: ObligationDisplayStatus;
    fundingStatus: ObligationFundingStatus;
    expectedPaychecksRemainingBeforeDeadline: number;
    source: "stored_occurrence" | "projected_from_schedule";
    paymentFactEffect: "none" | "external_fact_only";
  }>;
  income: {
    schedules: Array<{
      id: string;
      name: string;
      expectedAmountMinor: number;
      destinationAccountId: string;
      recurrence: IncomeRecurrence;
      startDate: string;
      endDate: string | null;
      status: "active";
    }>;
    expected: Array<{
      occurrenceId: string;
      scheduleId: string;
      name: string;
      scheduledDate: string;
      expectedDate: string;
      expectedAmountMinor: number;
      destinationAccountId: string;
      occurrenceStatus: IncomeOccurrenceStatus;
      manualDateOverride: boolean;
      manualAmountOverrideMinor: number | null;
      manualDestinationAccountOverride: boolean;
      source: "stored_occurrence" | "projected_from_schedule";
    }>;
    received: Array<{
      receiptId: string;
      occurrenceId: string;
      scheduleId: string;
      name: string;
      actualReceivedAmountMinor: number;
      actualReceiptDate: string;
      destinationAccountId: string;
      receiptStatus: "active" | "corrected";
      correctionOfReceiptId: string | null;
      balanceEffect: "record_only" | "deposit";
    }>;
  };
  paycheckPlans: Array<{
    id: string;
    associatedIncomeOccurrenceId: string;
    planStatus: PaycheckPlanStatus;
    sourceType: "expected_income" | "received_income";
    incomeAmountMinor: number;
    incomeDate: string;
    depositAccountId: string;
    proposedAllocations: Array<{
      lineId: string;
      type: PaycheckAllocationType;
      amountMinor: number;
      label: string;
      bucketId: string | null;
      destinationAccountId: string | null;
      obligationOccurrenceId: string | null;
      execution: "virtual_allocation" | "external_action" | "retained_cash";
      effectStatus: "proposed" | "applied_virtual_allocation" | "recorded_intention_only";
    }>;
    confirmedVirtualAllocationsMinor: number;
    confirmedVirtualReleasesMinor: number;
    externalTransferIntentionsMinor: number;
    externalSpendingCommitmentsMinor: number;
    remainingUnallocatedIncomeMinor: number;
    projectedDepositAccountUnallocatedMinor: number | null;
    fundingPreview: {
      basis: "current_financial_state";
      obligationCountImproved: number;
      projectedRemainingRequirementMinor: number;
    } | null;
    createdAt: string;
    updatedAt: string;
    plannedAt: string | null;
    confirmedAt: string | null;
  }>;
  warnings: SnapshotNotice[];
  limitations: SnapshotLimitation[];
}

export const financialSnapshotJsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://tudo.local/schemas/finance-snapshot-3.0.0.json",
  title: "Tudo Financial Snapshot",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion", "metadata", "summary", "accounts", "savingsBuckets",
    "obligations", "income", "paycheckPlans", "spending", "warnings", "limitations",
  ],
  properties: {
    schemaVersion: { const: financialSnapshotSchemaVersion },
    metadata: { type: "object" },
    summary: { type: "object" },
    accounts: { type: "array" },
    savingsBuckets: { type: "array" },
    obligations: { type: "array" },
    income: { type: "object" },
    spending: { type: "object" },
    paycheckPlans: { type: "array" },
    warnings: { type: "array" },
    limitations: { type: "array" },
  },
} as const;
