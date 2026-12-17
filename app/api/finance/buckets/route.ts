import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { createFinanceBucket } from "@/lib/finance/store";
import { parseCreateBucket } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const input = parseCreateBucket(await readFinanceJson(request));
    const result = await createFinanceBucket(db, user.uid, input);
    return NextResponse.json(result, { status: result.alreadyApplied ? 200 : 201 });
  } catch (error) {
    return financeJsonError(error, "bucket_create");
  }
}
