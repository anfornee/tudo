import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { FinanceError, financeError } from "@/lib/finance/errors";

export async function requireFinanceUser() {
  const user = await getCurrentUser();
  if (!user) throw new FinanceError("Unauthorized.", 401, "unauthorized");
  return user;
}
export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    throw new FinanceError("Invalid request origin.", 403, "invalid_origin");
  }
}
export async function readFinanceJson(request: Request) {
  try {
    return await request.json() as unknown;
  } catch {
    throw new FinanceError("Invalid JSON request body.", 400, "invalid_json");
  }
}
export function financeJsonError(error: unknown, operation: string) {
  const result = financeError(error);
  if (result.status >= 500) {
    const providerCode = error && typeof error === "object" && "code" in error
      && (typeof error.code === "string" || typeof error.code === "number")
      ? String(error.code)
      : null;
    console.error("Finance operation failed", {
      operation,
      code: result.code,
      errorName: error instanceof Error ? error.name : "UnknownError",
      providerCode,
    });
  }
  return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
}
