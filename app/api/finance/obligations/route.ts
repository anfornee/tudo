import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { createFinanceObligation, getObligationReadModel } from "@/lib/finance/obligation-store";
import { parseCreateObligation, parseObligationRange } from "@/lib/finance/obligation-validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    return NextResponse.json(await getObligationReadModel(db, user.uid, parseObligationRange(request.url)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "obligations_read");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const result = await createFinanceObligation(db, user.uid, parseCreateObligation(await readFinanceJson(request)));
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "obligation_create");
  }
}
