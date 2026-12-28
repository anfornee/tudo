import assert from "node:assert/strict";
import test from "node:test";

import { assertMinorUnits, parseMoneyToMinor } from "./money.ts";
import { moneySuite } from "./fixtures/money.ts";

for (const { id, input, expected } of moneySuite.scenarios) {
  test(`money scenario ${id}`, () => {
    if ("error" in expected) {
      assert.throws(() => parseMoneyToMinor(input), { message: expected.error });
    } else {
      assert.equal(parseMoneyToMinor(input), expected.minor);
    }
  });
}

test("parses decimal strings into exact integer minor units", () => {
  assert.equal(parseMoneyToMinor("1000"), 100000);
  assert.equal(parseMoneyToMinor("1000.5"), 100050);
  assert.equal(parseMoneyToMinor("0.01"), 1);
  assert.equal(parseMoneyToMinor("-12.34"), -1234);
  assert.equal(parseMoneyToMinor("001.20"), 120);
});
test("rejects invalid precision and unsafe monetary values", () => {
  for (const value of ["1.001", "1.", ".50", "1,000", "NaN", "Infinity", ""]) {
    assert.throws(() => parseMoneyToMinor(value));
  }
  assert.throws(() => parseMoneyToMinor("90071992547410.00"), /too large/i);
  assert.throws(() => assertMinorUnits(1.5), /integer/i);
});
