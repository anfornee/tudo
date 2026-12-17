import assert from "node:assert/strict";
import test from "node:test";

import { generateIncomeOccurrenceDates, incomeOccurrenceDocumentId } from "./income-dates.ts";

test("income recurrence generation is deterministic across supported patterns", () => {
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "weekly", intervalWeeks: 1, weekday: 4 }, "2026-12-01", null, "2026-12-01", "2026-12-31"),
    ["2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31"],
  );
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "weekly", intervalWeeks: 2, weekday: 4 }, "2026-12-01", null, "2026-12-01", "2026-12-31"),
    ["2026-12-03", "2026-12-17", "2026-12-31"],
  );
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "semimonthly", firstDay: 15, secondDay: 31 }, "2026-01-01", null, "2026-02-01", "2026-03-31"),
    ["2026-02-15", "2026-02-28", "2026-03-15", "2026-03-31"],
  );
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "monthly", dayOfMonth: 31 }, "2026-01-01", null, "2026-02-01", "2026-04-30"),
    ["2026-02-28", "2026-03-31", "2026-04-30"],
  );
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "one_time", date: "2026-12-23" }, "2026-12-01", null, "2026-12-01", "2026-12-31"),
    ["2026-12-23"],
  );
});

test("income occurrence IDs use the immutable scheduled date", () => {
  assert.equal(incomeOccurrenceDocumentId("paycheck", "2026-12-24"), "paycheck_2026-12-24");
});

test("income generation honors inclusive start and end dates", () => {
  assert.deepEqual(
    generateIncomeOccurrenceDates({ type: "weekly", intervalWeeks: 1, weekday: 3 }, "2026-12-02", "2026-12-16", "2026-12-01", "2026-12-31"),
    ["2026-12-02", "2026-12-09", "2026-12-16"],
  );
});
