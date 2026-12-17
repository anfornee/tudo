import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { savePaycheckPlan, transitionPaycheckPlan } from "@/lib/finance/paycheck-store";
import {
  parsePaycheckPlanTransition,
  parsePlanningIdentifier,
  parseSavePaycheckPlan,
} from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function PUT(request: Request, { params }: { params: Promise<{ planId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { planId } = await params;
    return NextResponse.json(await savePaycheckPlan(
      db,
      user.uid,
      parsePlanningIdentifier(planId, "planId"),
      parseSavePaycheckPlan(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "paycheck_plan_update");
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ planId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { planId } = await params;
    return NextResponse.json(await transitionPaycheckPlan(
      db,
      user.uid,
      parsePlanningIdentifier(planId, "planId"),
      parsePaycheckPlanTransition(await readFinanceJson(request)),
    ));
  } catch (error) {
    return financeJsonError(error, "paycheck_plan_transition");
  }
}
