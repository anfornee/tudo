import { readSpending } from "./spending-store.ts";
import type { Firestore } from "@google-cloud/firestore";

import { FinanceError } from "./errors.ts";
import { getStoredIncomeSnapshotData } from "./income-store.ts";
import { getStoredObligationSnapshotData } from "./obligation-store.ts";
import { getStoredPaycheckPlansForSnapshot } from "./paycheck-store.ts";
import { buildFinancialSnapshot, type FinancialSnapshotSource } from "./snapshot.ts";
import type { FinancialSnapshot, FinancialSnapshotOptions, SnapshotSection } from "./snapshot-types.ts";
import { getFinanceOverview, getFinanceRevision } from "./store.ts";

const maximumConsistencyAttempts = 3;

export async function readWithConsistentFinanceRevision<T>(
  readRevision: () => Promise<number>,
  readData: () => Promise<{ revision: number; value: T }>,
  maximumAttempts = maximumConsistencyAttempts,
) {
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const startingRevision = await readRevision();
    const result = await readData();
    const endingRevision = await readRevision();
    if (startingRevision === endingRevision && result.revision === endingRevision) {
      return { value: result.value, attempts: attempt };
    }
  }
  throw new FinanceError(
    "Financial data changed while the snapshot was generated. Try again.",
    409,
    "snapshot_changed_during_generation",
  );
}

export async function buildFinancialSnapshotForUser(
  database: Firestore,
  userId: string,
  options: FinancialSnapshotOptions,
): Promise<FinancialSnapshot> {
  const consistent = await readWithConsistentFinanceRevision(
    async () => (await getFinanceRevision(database, userId)).revision,
    async () => {
    const [overview, obligationData, incomeData, spending, planData] = await Promise.all([
      getFinanceOverview(database, userId),
      getStoredObligationSnapshotData(database, userId, {
        dateTo: options.dateTo,
        limit: options.maxItemsPerSection,
      }),
      getStoredIncomeSnapshotData(database, userId, {
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        recentHistoryFrom: options.recentHistoryFrom,
        asOfDate: options.asOfDate,
        limit: options.maxItemsPerSection,
      }),
      readSpending(database, userId, options.dateFrom, options.dateTo, options.maxItemsPerSection),
      getStoredPaycheckPlansForSnapshot(database, userId, options.maxItemsPerSection),
    ]);
    const truncatedSections: SnapshotSection[] = [];
    if (obligationData.obligationsTruncated || obligationData.occurrencesTruncated) truncatedSections.push("obligations");
    if (incomeData.schedulesTruncated) truncatedSections.push("incomeSchedules");
    if (incomeData.occurrencesTruncated) truncatedSections.push("expectedIncome");
    if (incomeData.receiptsTruncated) truncatedSections.push("receivedIncome");
    if (planData.truncated) truncatedSections.push("paycheckPlans");
    return { revision: overview.revision, value: {
      spending,
      overview,
      obligations: obligationData.obligations,
      obligationOccurrences: obligationData.occurrences,
      incomeSchedules: incomeData.schedules,
      incomeOccurrences: incomeData.occurrences,
      incomeReceipts: incomeData.receipts,
      paycheckPlans: planData.plans,
      truncatedSections,
    } satisfies FinancialSnapshotSource };
    },
    maximumConsistencyAttempts,
  );
  return buildFinancialSnapshot(consistent.value, options, { consistencyAttempts: consistent.attempts });
}
