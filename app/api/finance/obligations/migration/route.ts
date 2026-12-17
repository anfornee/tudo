import { NextResponse } from "next/server";

import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { migrateLegacyBills, previewLegacyBillMigration } from "@/lib/finance/obligation-store";
import { parseMigrationRequest } from "@/lib/finance/obligation-validation";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await requireFinanceUser();
    return NextResponse.json({ items: await previewLegacyBillMigration(db, user.uid) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return financeJsonError(error, "bill_migration_preview");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    return NextResponse.json(await migrateLegacyBills(db, user.uid, parseMigrationRequest(await readFinanceJson(request))));
  } catch (error) {
    return financeJsonError(error, "bill_migration");
  }
}
