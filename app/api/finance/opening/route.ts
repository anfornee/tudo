import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { importOpening } from "@/lib/finance/opening-import";
import { importAllocations } from "@/lib/finance/allocation-import";
import { validateFinancialSnapshot } from "@/lib/finance/snapshot-validation";
import { FinanceError } from "@/lib/finance/errors";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const file = await readFinanceJson(request);
    const apply = request.headers.get("X-Tudo-Opening") === "confirm";
    if (file && typeof file === "object" && "format" in file && file.format === "tudo-allocation-v1") {
      return Response.json(await importAllocations(db, user.uid, file, apply));
    }
    if (validateFinancialSnapshot(file)) {
      const accounts = file.accounts.filter(a => a.accountType === "savings" && a.status === "active");
      const buckets = file.savingsBuckets.filter(b => b.status === "active");
      if (!buckets.length) throw new FinanceError("This snapshot has no active buckets. Choose the opening buckets JSON.", 400, "empty_snapshot");
      if (accounts.length !== 1 || file.metadata.truncatedSections.length || buckets.some(b => b.associatedAccountId !== accounts[0].id)) {
        throw new FinanceError("Choose a complete snapshot with buckets in one Savings account.", 400, "unsupported_snapshot");
      }
      const account = accounts[0];
      const opening = {
        format: "tudo-opening-buckets-v1", accountId: account.id, revision: file.metadata.financialStateVersion,
        balanceMinor: account.currentReconciledBalanceMinor,
        buckets: buckets.map(bucket => ({
          name: bucket.name, amountMinor: bucket.currentAllocatedBalanceMinor,
          purpose: bucket.purpose, availabilityClass: bucket.availabilityClass,
          targetAmountMinor: bucket.targetAmountMinor, targetDate: bucket.targetDate,
          obligations: bucket.linkedObligationIds.map(id => ({ id, name: file.obligations.find(o => o.obligationId === id)?.name })),
        })),
      };
      return Response.json(await importOpening(db, user.uid, opening, apply));
    }
    return Response.json(await importOpening(db, user.uid, file, apply));
  } catch (error) {
    return financeJsonError(error, "opening_import");
  }
}
