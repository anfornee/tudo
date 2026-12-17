import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { updateFinanceBucket } from "@/lib/finance/store";
import { parseIdentifier, parseUpdateBucket } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ bucketId: string }> },
) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const { bucketId } = await params;
    const result = await updateFinanceBucket(
      db,
      user.uid,
      parseIdentifier(bucketId, "bucketId"),
      parseUpdateBucket(await readFinanceJson(request)),
    );
    return NextResponse.json(result);
  } catch (error) {
    return financeJsonError(error, "bucket_update");
  }
}
