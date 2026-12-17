import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { createFinanceAccount } from "@/lib/finance/store";
import { parseCreateAccount } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const input = parseCreateAccount(await readFinanceJson(request));
    const result = await createFinanceAccount(db, user.uid, input);
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "account_create");
  }
}
