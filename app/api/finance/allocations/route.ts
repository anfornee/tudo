import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { FinanceError } from "@/lib/finance/errors";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { adjustFinanceBucket, moveFinanceBucketAllocation } from "@/lib/finance/store";
import { parseAdjustBucket, parseMoveBucket } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const body = await readFinanceJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new FinanceError("Invalid request body.", 400, "invalid_request");
    }
    const action = (body as Record<string, unknown>).action;
    if (action === "adjust") {
      return NextResponse.json(await adjustFinanceBucket(db, user.uid, parseAdjustBucket(body)), { status: 201 });
    }
    if (action === "move") {
      return NextResponse.json(await moveFinanceBucketAllocation(db, user.uid, parseMoveBucket(body)), { status: 201 });
    }
    throw new FinanceError("Allocation action is invalid.", 400, "invalid_request");
  } catch (error) {
    return financeJsonError(error, "allocation_change");
  }
}
