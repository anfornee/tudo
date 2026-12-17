import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateFinanceAccount } from "@/lib/finance/store";
import { parseIdentifier, parseUpdateAccount } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { accountId } = await params;
    const result = await updateFinanceAccount(
      db,
      user.uid,
      parseIdentifier(accountId, "accountId"),
      parseUpdateAccount(await readFinanceJson(request)),
    );
    return NextResponse.json(result);
  } catch (error) {
    return financeJsonError(error, "account_update");
  }
}
