import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, requireFinanceUser } from "@/lib/finance/http";
import { getObligationReadModel } from "@/lib/finance/obligation-store";
import { parseObligationRange } from "@/lib/finance/obligation-validation";
import { getFinanceOverview } from "@/lib/finance/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    const range = parseObligationRange(request.url);
    const obligations = await getObligationReadModel(db, user.uid, range);
    const overview = await getFinanceOverview(db, user.uid);
    return NextResponse.json({
      ...overview,
      timeZone: obligations.timeZone,
      obligationMetrics: obligations.metrics,
      upcomingObligations: obligations.items.filter((item) => item.status === "expected").slice(0, 5),
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return financeJsonError(error, "overview_read");
  }
}
