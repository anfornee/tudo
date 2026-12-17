import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { getPaycheckPlanningContext, savePaycheckPlan } from "@/lib/finance/paycheck-store";
import { parsePlanningRange, parseSavePaycheckPlan } from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    return NextResponse.json(await getPaycheckPlanningContext(db, user.uid, parsePlanningRange(request.url)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "paycheck_planning_read");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const result = await savePaycheckPlan(db, user.uid, null, parseSavePaycheckPlan(await readFinanceJson(request)));
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "paycheck_plan_create");
  }
}
