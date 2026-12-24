import test from "node:test";
import assert from "node:assert/strict";
import { allocationBrief, reviewLines, reviewPrompt } from "./allocation-review.ts";

test("review separates projected pay, savings transfers and checking allocations", () => {
  const account = { id: "checking-id", type: "checking", buckets: [{ id: "gas-id", name: "Gas" }] };
  const brief = allocationBrief({
    asOfDate: "2026-12-24",
    overview: { revision: 5, accounts: [account, { id: "saving-id", type: "savings", buckets: [{ id: "rent-id" }] }] },
    income: { receipts: [], occurrences: [
      { id: "current", status: "expected", expectedDate: "2026-12-24", expectedAmountMinor: 50000, destinationAccountId: account.id },
      { id: "next", status: "expected", expectedDate: "2026-12-31", expectedAmountMinor: 50000, destinationAccountId: account.id },
    ] },
    obligations: [], plans: [],
  }, "current", "");
  assert.equal(brief.upcoming.length, 1);
  assert.ok(!reviewPrompt(brief).includes(account.id));
  const proposal = (target, amount, revision = 5) => JSON.stringify({
    revision, date: "2026-12-24", amount: 50000, lines: [{ target, amount, reason: "Rent" }],
  });
  assert.equal(reviewLines(brief, proposal("A1", 40000)).remaining, 10000);
  assert.equal(reviewLines(brief, proposal("A0B0", 500)).lines[0].bucketId, "gas-id");
  assert.throws(() => reviewLines(brief, proposal("A1B0", 500)));
  assert.throws(() => reviewLines(brief, proposal("A1", 50001)));
  assert.throws(() => reviewLines(brief, proposal("A1", 1.5)));
  assert.throws(() => reviewLines(brief, proposal("A1", 500, 4)));
});
