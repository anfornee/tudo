import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, requireFinanceUser } from "@/lib/finance/http";
import { getBucketAllocationEvents } from "@/lib/finance/store";
import { parseHistoryLimit, parseIdentifier } from "@/lib/finance/validation";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ bucketId: string }> },
) {
  try {
    const user = await requireFinanceUser();
    const { bucketId } = await params;
    const id = parseIdentifier(bucketId, "bucketId");
    const limit = parseHistoryLimit(new URL(request.url).searchParams.get("limit"));
    return NextResponse.json({ items: await getBucketAllocationEvents(db, user.uid, id, limit) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "allocation_history");
  }
}
