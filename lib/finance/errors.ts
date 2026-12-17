export class FinanceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    message: string,
    status: number,
    code: string,
  ) {
    super(message);
    this.name = "FinanceError";
    this.status = status;
    this.code = code;
  }
}

export function financeError(error: unknown, fallback = "Unable to complete this finance request.") {
  return error instanceof FinanceError
    ? error
    : new FinanceError(fallback, 500, "finance_internal_error");
}
