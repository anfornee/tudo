import { NextResponse } from "next/server";
import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { mutateSpending, readSpending } from "@/lib/finance/spending-store";
import { getFinanceOverview } from "@/lib/finance/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    const query = new URL(request.url).searchParams;
    const [data, overview] = await Promise.all([
      readSpending(db, user.uid, query.get("from") ?? "", query.get("to") ?? "", 5000),
      getFinanceOverview(db, user.uid),
    ]);
    const accounts = overview.accounts.map(({ id, name }) => ({ id, name }));
    return NextResponse.json({ ...data, accounts }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return financeJsonError(error, "spending_read");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    await mutateSpending(db, user.uid, await readFinanceJson(request));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return financeJsonError(error, "spending_write");
  }
}
