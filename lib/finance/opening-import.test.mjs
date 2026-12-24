import { test } from "node:test";
import assert from "node:assert/strict";
import { Firestore } from "@google-cloud/firestore";
import { randomUUID } from "node:crypto";
import { importOpening, parseOpening } from "./opening-import.ts";
import { createFinanceAccount, getFinanceOverview } from "./store.ts";

test("opening import previews, checks revision, and applies once", async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const db = new Firestore({ projectId: "demo-tudo" });
  const uid = randomUUID();
  const user = db.collection("users").doc(uid);
  const file = { format: "tudo-opening-buckets-v1", revision: 1, accountId: "save", balanceMinor: 500,
    buckets: [{ name: "Rent", amountMinor: 400, obligations: [{ id: "rent", name: "Rent" }] }] };
  try {
    await createFinanceAccount(db, uid, { operationId: "save", name: "Savings", type: "savings", openingBalanceMinor: 500 });
    await user.collection("financeObligations").doc("rent").set({ name: "Rent", isActive: true, version: 1 });
    await user.collection("financeObligationOccurrences").doc("due").set({ obligationId: "rent", status: "expected", version: 1 });
    assert.throws(() => parseOpening({ ...file, balanceMinor: 399 }));
    await importOpening(db, uid, file, false);
    assert.equal((await getFinanceOverview(db, uid)).accounts[0].buckets.length, 0);
    await importOpening(db, uid, file, true);
    await assert.rejects(importOpening(db, uid, file, true));
    const account = (await getFinanceOverview(db, uid)).accounts[0];
    assert.equal(account.currentBalanceMinor, 500);
    assert.equal(account.buckets[0].currentAllocatedMinor, 400);
    assert.equal((await user.collection("financeObligationOccurrences").doc("due").get()).data().fundingBucketId, account.buckets[0].id);
    assert.equal((await user.collection("financeAllocationEvents").get()).size, 1);
  } finally {
    await db.recursiveDelete(user);
    await db.terminate();
  }
});
