import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { createIncomeSchedule, getIncomeReadModel } from "@/lib/finance/income-store";
import { parseCreateIncomeSchedule, parsePlanningRange } from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    return NextResponse.json(await getIncomeReadModel(db, user.uid, parsePlanningRange(request.url)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "income_read");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const result = await createIncomeSchedule(db, user.uid, parseCreateIncomeSchedule(await readFinanceJson(request)));
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "income_schedule_create");
  }
}
