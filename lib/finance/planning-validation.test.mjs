import assert from "node:assert/strict";
import test from "node:test";

import { parsePlanningRange, parseRecordIncomeReceipt, parseCorrectIncomeReceipt } from "./planning-validation.ts";

test("planning range allows 90-day history with a 1-year forward horizon", () => {
  const parsed = parsePlanningRange(
    "https://example.test/api/finance/income?asOf=2026-12-23&from=2026-09-24&to=2027-12-24&timeZone=America%2FNew_York",
  );
  assert.equal(parsed.asOfDate, "2026-12-23");
  assert.equal(parsed.dateFrom, "2026-09-24");
  assert.equal(parsed.dateTo, "2027-12-24");
});

test("planning range rejects invalid or oversized windows", () => {
  assert.throws(
    () => parsePlanningRange("https://example.test/api/finance/income?asOf=2026-12-23&from=2026-12-24&to=2026-12-23&timeZone=UTC"),
    /Date range is invalid/,
  );
  assert.throws(
    () => parsePlanningRange("https://example.test/api/finance/income?asOf=2026-12-23&from=2026-01-01&to=2028-01-04&timeZone=UTC"),
    /732 days/,
  );
});

test("income posting requires an explicit boolean and preserves dollar precision", () => {
  const body = { operationId: "deposit", expectedOccurrenceVersion: 1, actualAmount: "15.01",
    actualDate: "2024-02-29", destinationAccountId: "checking", notes: "Test" };
  assert.equal(parseRecordIncomeReceipt(body).postToAccount, undefined);
  assert.equal(parseRecordIncomeReceipt({ ...body, postToAccount: true }).actualAmountMinor, 1501);
  assert.equal(parseRecordIncomeReceipt({ ...body, postToAccount: true }).postToAccount, true);
  assert.equal(parseCorrectIncomeReceipt({ ...body, previousReceiptId: "prior", postToAccount: false }).postToAccount, false);
  for (const postToAccount of ["true", 1, null, {}, []]) {
    assert.throws(() => parseRecordIncomeReceipt({ ...body, postToAccount }));
  }
  assert.throws(() => parseRecordIncomeReceipt({ ...body, actualAmount: "15.001", postToAccount: true }));
});
