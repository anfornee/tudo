type MoneyScenario = {
  id: string;
  title: string;
  input: string;
  expected: { minor: number } | { error: string };
  referenceDate?: string;
  timeZone?: string;
};

export const moneySuite = {
  domain: "finance.money",
  description: "Convert signed decimal strings to safe integer cents.",
  rules: ["100 cents per dollar", "Reject fractional cents", "Require safe integers"],
  scenarios: [
    { id: "standard", title: "Whole dollars", input: "42", expected: { minor: 4200 } },
    { id: "precision", title: "Exact cents", input: "0.29", expected: { minor: 29 } },
    { id: "zero", title: "Zero balance", input: "0", expected: { minor: 0 } },
    { id: "negative", title: "Negative balance", input: "-2.5", expected: { minor: -250 } },
    { id: "fraction", title: "Half cent", input: "0.005", expected: { error: "Enter a monetary amount with no more than two decimal places." } },
    { id: "limit", title: "Largest safe amount", input: "90071992547409.91", expected: { minor: Number.MAX_SAFE_INTEGER } },
    { id: "overflow", title: "One cent over limit", input: "90071992547409.92", expected: { error: "This monetary amount is too large." } },
  ] satisfies MoneyScenario[],
};
