import { readAccountDeposits } from "@/lib/finance/income-store";
import { NextResponse } from "next/server";
import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { mutateSpending, readSpending } from "@/lib/finance/spending-store";
import { getAccountReconciliations, getFinanceOverview } from "@/lib/finance/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireFinanceUser();
    const query = new URL(request.url).searchParams;
    const accountId = query.get("accountId") ?? "";
    const from = query.get("from") ?? "";
    const to = query.get("to") ?? "";
    const scoped = accountId && /^[\w-]{1,128}$/.test(accountId);
    const [data, overview, adjustments, deposits] = await Promise.all([
      readSpending(db, user.uid, from, to, 5000, accountId),
      getFinanceOverview(db, user.uid),
      scoped ? getAccountReconciliations(db, user.uid, accountId, 50) : [],
      scoped ? readAccountDeposits(db, user.uid, accountId, from, to) : [],
    ]);
    const accounts = [...overview.accounts, ...overview.archivedAccounts].map(({ id, name, type, currentBalanceMinor, isArchived }) =>
      ({ id, name, type, currentBalanceMinor, isArchived }));
    const reconciliations = adjustments.map(({ id, reconciledAt, differenceMinor, reconciledBalanceMinor }) =>
      ({ id, reconciledAt, differenceMinor, reconciledBalanceMinor }));
    return NextResponse.json({ ...data, accounts, reconciliations, deposits }, { headers: { "Cache-Control": "private, no-store" } });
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
