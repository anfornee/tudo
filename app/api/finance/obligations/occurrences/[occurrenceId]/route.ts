import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateObligationOccurrence } from "@/lib/finance/obligation-store";
import { parseObligationIdentifier, parseOccurrenceUpdate } from "@/lib/finance/obligation-validation";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ occurrenceId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { occurrenceId } = await params;
    return NextResponse.json(await updateObligationOccurrence(
      db,
      user.uid,
      parseObligationIdentifier(occurrenceId, "occurrenceId"),
      parseOccurrenceUpdate(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "obligation_occurrence_update");
  }
}
