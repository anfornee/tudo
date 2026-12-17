import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { FinanceError } from "@/lib/finance/errors";
import { financeJsonError, requireFinanceUser } from "@/lib/finance/http";
import { buildFinancialSnapshotForUser } from "@/lib/finance/snapshot-store";
import { parseFinancialSnapshotOptions } from "@/lib/finance/snapshot-validation";

export const runtime = "nodejs";

const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Pragma": "no-cache",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    const options = parseFinancialSnapshotOptions(request.url);
    const download = new URL(request.url).searchParams.get("download") === "true";
    if (request.headers.get("x-tudo-finance-export") !== "download") {
      if (download) throw new FinanceError("Explicit export action is required.", 403, "export_action_required");
    }
    const snapshot = await buildFinancialSnapshotForUser(db, user.uid, options);
    if (!download) return NextResponse.json(snapshot, { headers: privateHeaders });
    const filename = `tudo-finance-snapshot-${options.asOfDate}.json`;
    return new NextResponse(`${JSON.stringify(snapshot, null, 2)}\n`, {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    const response = financeJsonError(error, "financial_snapshot_read");
    Object.entries(privateHeaders).forEach(([name, value]) => response.headers.set(name, value));
    return response;
  }
}
