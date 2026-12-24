import { db } from "@/lib/firestore";
import { financeJsonError, readFinanceJson, requireFinanceUser, requireSameOrigin } from "@/lib/finance/http";
import { importOpening } from "@/lib/finance/opening-import";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await requireFinanceUser();
    const file = await readFinanceJson(request);
    const apply = request.headers.get("X-Tudo-Opening") === "confirm";
    return Response.json(await importOpening(db, user.uid, file, apply));
  } catch (error) {
    return financeJsonError(error, "opening_import");
  }
}
