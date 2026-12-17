import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateIncomeOccurrence } from "@/lib/finance/income-store";
import { parseIncomeOccurrenceUpdate, parsePlanningIdentifier } from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ occurrenceId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { occurrenceId } = await params;
    return NextResponse.json(await updateIncomeOccurrence(
      db,
      user.uid,
      parsePlanningIdentifier(occurrenceId, "occurrenceId"),
      parseIncomeOccurrenceUpdate(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "income_occurrence_update");
  }
}
