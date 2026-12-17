import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { FinanceError } from "@/lib/finance/errors";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { correctIncomeReceipt, recordIncomeReceipt } from "@/lib/finance/income-store";
import {
  parseCorrectIncomeReceipt,
  parsePlanningIdentifier,
  parseRecordIncomeReceipt,
} from "@/lib/finance/planning-validation";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ occurrenceId: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { occurrenceId } = await params;
    const id = parsePlanningIdentifier(occurrenceId, "occurrenceId");
    const body = await readFinanceJson(request);
    const action = body && typeof body === "object" && !Array.isArray(body) ? (body as { action?: unknown }).action : null;
    const result = action === "record"
      ? await recordIncomeReceipt(db, user.uid, id, parseRecordIncomeReceipt(body))
      : action === "correct"
        ? await correctIncomeReceipt(db, user.uid, id, parseCorrectIncomeReceipt(body))
        : (() => { throw new FinanceError("Income receipt action is invalid.", 400, "invalid_request"); })();
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "income_receipt_write");
  }
}
