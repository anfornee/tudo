import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateFinanceObligation } from "@/lib/finance/obligation-store";
import { parseObligationIdentifier, parseUpdateObligation } from "@/lib/finance/obligation-validation";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ obligationId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { obligationId } = await params;
    return NextResponse.json(await updateFinanceObligation(
      db,
      user.uid,
      parseObligationIdentifier(obligationId, "obligationId"),
      parseUpdateObligation(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "obligation_update");
  }
}
