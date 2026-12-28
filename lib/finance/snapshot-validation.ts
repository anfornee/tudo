import { financeAccountTypes } from "./types.ts";
import { validateSpendingSnapshot } from "./spending-snapshot.ts";
import { FinanceError } from "./errors.ts";
import { assertCalendarDate, calendarDayDifference, isValidTimeZone } from "./obligation-dates.ts";
import {
  financialSnapshotSchemaVersion,
  type FinancialSnapshot,
  type FinancialSnapshotOptions,
} from "./snapshot-types.ts";

export const snapshotDefaults = {
  upcomingDays: 30,
  recentDays: 30,
  maxItemsPerSection: 250,
} as const;

export const snapshotLimits = {
  maximumRangeDays: 366,
  maximumHistoryDays: 366,
  maximumItemsPerSection: 500,
} as const;

export function parseFinancialSnapshotOptions(url: string): FinancialSnapshotOptions {
  const parameters = new URL(url).searchParams;
  const asOfDate = parameters.get("asOf") ?? new Date().toISOString().slice(0, 10);
  assertCalendarDate(asOfDate);
  const addDays = (value: string, amount: number) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  };
  const dateFrom = parameters.get("from") ?? asOfDate;
  const dateTo = parameters.get("to") ?? addDays(asOfDate, snapshotDefaults.upcomingDays);
  const recentHistoryFrom = parameters.get("historyFrom") ?? addDays(asOfDate, -snapshotDefaults.recentDays);
  [dateFrom, dateTo, recentHistoryFrom].forEach(assertCalendarDate);
  if (dateFrom > dateTo || calendarDayDifference(dateFrom, dateTo) > snapshotLimits.maximumRangeDays) {
    throw new FinanceError("Snapshot reporting range must be between 0 and 366 days.", 400, "invalid_date_range");
  }
  const historyDays = calendarDayDifference(recentHistoryFrom, asOfDate);
  if (historyDays < 0 || historyDays > snapshotLimits.maximumHistoryDays) {
    throw new FinanceError("Snapshot history range must be between 0 and 366 days.", 400, "invalid_date_range");
  }
  const timeZone = parameters.get("timeZone") ?? "UTC";
  if (!isValidTimeZone(timeZone)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  const maximumText = parameters.get("limit");
  const maxItemsPerSection = maximumText === null ? snapshotDefaults.maxItemsPerSection : Number(maximumText);
  if (!Number.isInteger(maxItemsPerSection) || maxItemsPerSection < 1 || maxItemsPerSection > snapshotLimits.maximumItemsPerSection) {
    throw new FinanceError("Snapshot section limit must be between 1 and 500.", 400, "invalid_limit");
  }
  const archived = parameters.get("archived");
  if (archived !== null && archived !== "true" && archived !== "false") {
    throw new FinanceError("Archived must be true or false.", 400, "invalid_request");
  }
  return {
    asOfDate,
    dateFrom,
    dateTo,
    recentHistoryFrom,
    timeZone,
    includeArchived: archived === "true",
    maxItemsPerSection,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSafeInteger(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function validateObjectArray(
  value: unknown,
  path: string,
  keys: readonly string[],
  errors: string[],
) {
  if (!Array.isArray(value)) return;
  value.forEach((item, index) => {
    if (!isRecord(item) || !hasExactKeys(item, keys)) errors.push(`${path}[${index}]`);
  });
}

export function financialSnapshotValidationErrors(value: unknown) {
  const errors: string[] = [];
  if (!isRecord(value)) return ["root"];
  if (!hasExactKeys(value, [
    "schemaVersion", "metadata", "summary", "accounts", "savingsBuckets", "obligations",
    "income", "paycheckPlans", "spending", "warnings", "limitations",
  ])) errors.push("root.keys");
  if (value.schemaVersion !== financialSnapshotSchemaVersion) errors.push("schemaVersion");
  if (!isRecord(value.metadata)) errors.push("metadata");
  if (!isRecord(value.summary)) errors.push("summary");
  if (!isRecord(value.income)) errors.push("income");
  for (const key of ["accounts", "savingsBuckets", "obligations", "paycheckPlans", "warnings", "limitations"]) {
    if (!Array.isArray(value[key])) errors.push(key);
  }
  if (errors.length || !isRecord(value.metadata) || !isRecord(value.income)) return errors;
  const metadata = value.metadata;
  if (!hasExactKeys(metadata, [
    "snapshotId", "generatedAt", "financialAsOfDate", "userTimeZone", "currency",
    "monetaryRepresentation", "requestedRange", "financialStateVersion", "financialStateUpdatedAt",
    "consistency", "coverage", "truncatedSections", "omittedSections",
  ])) errors.push("metadata.keys");
  if (typeof metadata.snapshotId !== "string" || typeof metadata.generatedAt !== "string"
    || typeof metadata.financialAsOfDate !== "string" || typeof metadata.userTimeZone !== "string"
    || metadata.currency !== "USD" || !isSafeInteger(metadata.financialStateVersion)) errors.push("metadata.fields");
  const spendingAccounts = Array.isArray(value.accounts) ? value.accounts.map(item => {
    const accountType = financeAccountTypes.find(type => type === item?.accountType);
    if (!accountType || typeof item?.id !== "string") errors.push("account.reference");
    return { id: item?.id, accountType: accountType ?? "checking" };
  }) : [];
  if (new Set(spendingAccounts.map(account => account.id)).size !== spendingAccounts.length) errors.push("accounts.duplicate");
  const range = metadata.requestedRange;
  if (!isRecord(range) || typeof range.dateFrom !== "string" || typeof range.dateTo !== "string" ||
      typeof metadata.financialAsOfDate !== "string" || !Number.isInteger(range.maxItemsPerSection) ||
      Number(range.maxItemsPerSection) < 1 || Number(range.maxItemsPerSection) > snapshotLimits.maximumItemsPerSection ||
      !validateSpendingSnapshot(value.spending, {
        allowOmittedAccount: range.includeArchived === false || (Array.isArray(metadata.truncatedSections) && metadata.truncatedSections.includes("accounts")),
        accounts: spendingAccounts, dateFrom: range.dateFrom, dateTo: range.dateTo,
        asOfDate: metadata.financialAsOfDate, maxItemsPerSection: Number(range.maxItemsPerSection) })) errors.push("spending");
  if (!isRecord(metadata.coverage) || metadata.coverage.spendingAnalytics !== "supported" ||
      !Array.isArray(metadata.truncatedSections) || !isRecord(value.spending) ||
      metadata.truncatedSections.includes("spendingAnalytics") !== value.spending.truncated ||
      !Array.isArray(metadata.omittedSections) || metadata.omittedSections.includes("spendingAnalytics")) errors.push("metadata.spending");
  const income = value.income;
  if (!hasExactKeys(income, ["schedules", "expected", "received"])) errors.push("income.keys");
  if (!Array.isArray(income.schedules) || !Array.isArray(income.expected) || !Array.isArray(income.received)) errors.push("income.fields");
  validateObjectArray(value.accounts, "accounts", [
    "id", "name", "accountType", "currentBalanceMinor", "balanceAsOf",
    "lastReconciliationAt", "allocatedBalanceMinor", "unallocatedBalanceMinor",
    "allocationDiscrepancyMinor", "warnings", "status",
  ], errors);
  validateObjectArray(value.savingsBuckets, "savingsBuckets", [
    "id", "name", "associatedAccountId", "purpose", "availabilityClass",
    "currentAllocatedBalanceMinor", "linkedObligationIds", "targetAmountMinor", "targetDate", "status",
  ], errors);
  validateObjectArray(value.obligations, "obligations", [
    "occurrenceId", "obligationId", "name", "category", "expectedAmountMinor",
    "actualPaymentAmountMinor", "dueDate", "associatedFundingBucketId", "fundedAmountMinor",
    "fundingShortfallMinor", "fundingPercent", "paymentStatus", "displayStatus", "fundingStatus",
    "expectedPaychecksRemainingBeforeDeadline", "source", "paymentFactEffect",
  ], errors);
  validateObjectArray(income.schedules, "income.schedules", [
    "id", "name", "expectedAmountMinor", "destinationAccountId", "recurrence",
    "startDate", "endDate", "status",
  ], errors);
  validateObjectArray(income.expected, "income.expected", [
    "occurrenceId", "scheduleId", "name", "scheduledDate", "expectedDate", "expectedAmountMinor",
    "destinationAccountId", "occurrenceStatus", "manualDateOverride", "manualAmountOverrideMinor",
    "manualDestinationAccountOverride", "source",
  ], errors);
  validateObjectArray(income.received, "income.received", [
    "receiptId", "occurrenceId", "scheduleId", "name", "actualReceivedAmountMinor",
    "actualReceiptDate", "destinationAccountId", "receiptStatus", "correctionOfReceiptId", "balanceEffect",
  ], errors);
  if (Array.isArray(income.received)) income.received.forEach((row, index) => {
    if (!isRecord(row) || (row.balanceEffect !== "deposit" && row.balanceEffect !== "record_only") ||
        !isSafeInteger(row.actualReceivedAmountMinor) || Number(row.actualReceivedAmountMinor) <= 0 ||
        typeof row.destinationAccountId !== "string" || !row.destinationAccountId ||
        (row.balanceEffect === "deposit" && spendingAccounts.some(item => item.id === row.destinationAccountId && item.accountType === "credit_card"))) {
      errors.push("income.received[" + index + "].balanceEffect");
    }
  });
  validateObjectArray(value.paycheckPlans, "paycheckPlans", [
    "id", "associatedIncomeOccurrenceId", "planStatus", "sourceType", "incomeAmountMinor", "incomeDate",
    "depositAccountId", "proposedAllocations", "confirmedVirtualAllocationsMinor",
    "confirmedVirtualReleasesMinor", "externalTransferIntentionsMinor", "externalSpendingCommitmentsMinor",
    "remainingUnallocatedIncomeMinor", "projectedDepositAccountUnallocatedMinor", "fundingPreview",
    "createdAt", "updatedAt", "plannedAt", "confirmedAt",
  ], errors);
  if (Array.isArray(value.paycheckPlans)) value.paycheckPlans.forEach((plan, planIndex) => {
    if (!isRecord(plan)) return;
    validateObjectArray(plan.proposedAllocations, `paycheckPlans[${planIndex}].proposedAllocations`, [
      "lineId", "type", "amountMinor", "label", "bucketId", "destinationAccountId",
      "obligationOccurrenceId", "execution", "effectStatus",
    ], errors);
    if (plan.fundingPreview !== null && (!isRecord(plan.fundingPreview) || !hasExactKeys(plan.fundingPreview, [
      "basis", "obligationCountImproved", "projectedRemainingRequirementMinor",
    ]))) errors.push(`paycheckPlans[${planIndex}].fundingPreview`);
  });
  validateObjectArray(value.warnings, "warnings", ["code", "severity", "section", "entityId", "message"], errors);
  validateObjectArray(value.limitations, "limitations", ["code", "section", "description"], errors);
  if (!isRecord(value.summary) || !hasExactKeys(value.summary, ["actual", "projected", "interpretation"])) errors.push("summary.keys");
  else {
    if (!isRecord(value.summary.actual) || !hasExactKeys(value.summary.actual, [
      "totalCashAccountBalancesMinor", "totalLiabilityBalancesMinor", "totalAllocatedFundsMinor",
      "totalCommittedAllocationsMinor", "totalDiscretionaryAllocationsMinor", "totalUnallocatedCashMinor",
      "totalOverallocationDiscrepancyMinor", "recentReceivedIncomeMinor",
    ])) errors.push("summary.actual");
    if (!isRecord(value.summary.projected) || !hasExactKeys(value.summary.projected, [
      "upcomingObligationTotalMinor", "fundedObligationTotalMinor",
      "remainingObligationFundingRequirementMinor", "overdueObligationCount",
      "overdueObligationTotalMinor", "expectedUpcomingIncomeMinor",
    ])) errors.push("summary.projected");
  }
  const integerKeys = /(?:Minor|minorUnitsPerMajorUnit|Count)$/;
  const walk = (item: unknown, path: string): void => {
    if (Array.isArray(item)) return item.forEach((nested, index) => walk(nested, `${path}[${index}]`));
    if (!isRecord(item)) return;
    Object.entries(item).forEach(([key, nested]) => {
      const nestedPath = path ? `${path}.${key}` : key;
      if (nested !== null && integerKeys.test(key) && !isSafeInteger(nested)) errors.push(nestedPath);
      walk(nested, nestedPath);
    });
  };
  walk(value, "");
  return errors;
}

export function validateFinancialSnapshot(value: unknown): value is FinancialSnapshot {
  return financialSnapshotValidationErrors(value).length === 0;
}

export function assertValidFinancialSnapshot(value: unknown): asserts value is FinancialSnapshot {
  const errors = financialSnapshotValidationErrors(value);
  if (errors.length) {
    throw new FinanceError(`Generated financial snapshot failed schema validation at ${errors.join(", ")}.`, 500, "invalid_snapshot_schema");
  }
}
