import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { getAccountReconciliations, reconcileFinanceAccount } from "@/lib/finance/store";
import { parseHistoryLimit, parseIdentifier, parseReconciliation } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  try {
    const user = await requireFinanceUser();
    const { accountId } = await params;
    const id = parseIdentifier(accountId, "accountId");
    const limit = parseHistoryLimit(new URL(request.url).searchParams.get("limit"));
    return NextResponse.json({ items: await getAccountReconciliations(db, user.uid, id, limit) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "reconciliation_history");
  }
}
export async function POST(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { accountId } = await params;
    const result = await reconcileFinanceAccount(
      db,
      user.uid,
      parseIdentifier(accountId, "accountId"),
      parseReconciliation(await readFinanceJson(request)),
    );
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "account_reconcile");
  }
}
