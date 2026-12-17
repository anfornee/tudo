import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateIncomeSchedule } from "@/lib/finance/income-store";
import { parsePlanningIdentifier, parseUpdateIncomeSchedule } from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ scheduleId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { scheduleId } = await params;
    return NextResponse.json(await updateIncomeSchedule(
      db,
      user.uid,
      parsePlanningIdentifier(scheduleId, "scheduleId"),
      parseUpdateIncomeSchedule(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "income_schedule_update");
  }
}
