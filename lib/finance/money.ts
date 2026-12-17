const decimalMoneyPattern = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export function parseMoneyToMinor(value: string) {
  const normalized = value.trim();
  const match = decimalMoneyPattern.exec(normalized);
  if (!match) throw new Error("Enter a monetary amount with no more than two decimal places.");

  const [, sign, whole, fraction = ""] = match;
  const minor = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  const signed = sign === "-" ? -minor : minor;

  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("This monetary amount is too large.");
  }

  return Number(signed);
}
export function assertMinorUnits(value: number, options: { positive?: boolean; nonNegative?: boolean } = {}) {
  if (!Number.isSafeInteger(value)) throw new Error("Money must use safe integer minor units.");
  if (options.positive && value <= 0) throw new Error("Amount must be greater than zero.");
  if (options.nonNegative && value < 0) throw new Error("Amount cannot be negative.");
  return value;
}
export function formatMinorCurrency(amountMinor: number, currency = "USD") {
  assertMinorUnits(amountMinor);
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amountMinor / 100);
}
