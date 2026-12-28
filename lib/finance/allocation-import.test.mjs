import { test } from "node:test";
import assert from "node:assert/strict";
import { Firestore } from "@google-cloud/firestore";
import { randomUUID } from "node:crypto";
import { importAllocations } from "./allocation-import.ts";
import { createFinanceAccount, getFinanceOverview } from "./store.ts";

test("allocation updates preserve existing buckets and reconcile once", async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  const db = new Firestore({ projectId: "demo-tudo" });
  const uid = randomUUID();
  const user = db.collection("users").doc(uid);
  try {
    for (const type of ["checking","savings"]) {
      await createFinanceAccount(db, uid, { operationId: type, name: type, type, openingBalanceMinor: 500 });
    }
    const file = { format: "tudo-allocation-v1", revision: 2, accounts: [
      { id: "checking", before: 500, after: 300, additions: [] },
      { id: "savings", before: 500, after: 700, additions: [{ name: "Rent", amountMinor: 701 }] },
    ] };
    await assert.rejects(importAllocations(db, uid, file, true));
    file.accounts[1].additions[0].amountMinor = 300;
    await importAllocations(db, uid, file, false);
    assert.equal((await getFinanceOverview(db, uid)).revision, 2);
    await importAllocations(db, uid, file, true);
    await assert.rejects(importAllocations(db, uid, file, true));
    const second = { ...file, revision: 3, accounts: [{ id: "savings", before: 700, after: 700, additions: [{ name: "Rent", amountMinor: 100 }] }] };
    second.accounts[0].additions[0].amountMinor = -301;
    await assert.rejects(importAllocations(db, uid, second, true));
    second.accounts[0].additions[0].amountMinor = -100;
    second.accounts[0].additions.push({ name: "Travel", amountMinor: 200 });
    await importAllocations(db, uid, second, true);
    const savings = (await getFinanceOverview(db, uid)).accounts.find(a => a.id === "savings");
    assert.equal(savings.buckets.length, 2);
    assert.equal(savings.buckets.find(b => b.name === "Rent").currentAllocatedMinor, 200);
    assert.equal(savings.allocatedMinor, 400);
    assert.equal(savings.currentBalanceMinor, 700);
  } finally {
    await db.recursiveDelete(user);
    await db.terminate();
  }
});
