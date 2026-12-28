import type { Firestore } from "@google-cloud/firestore";
import { FinanceError } from "./errors.ts";
import { nextState, nowTimestamp } from "./store.ts";
import { assetAccountTypes } from "./types.ts";

function check(ok: unknown): asserts ok {
  if (!ok) throw new FinanceError("Invalid allocation file, insufficient funds or changed balances. Refresh the snapshot.", 409, "allocation_conflict");
}

function cents(value: unknown) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}

export function parseAllocationFile(file: unknown) {
  check(file && typeof file === "object" && "format" in file && file.format === "tudo-allocation-v1");
  check("revision" in file && "accounts" in file && Array.isArray(file.accounts) && file.accounts.length > 0 && file.accounts.length <= 10);
  const ids = new Set<string>();
  let beforeTotal = 0;
  let afterTotal = 0;
  const accounts = file.accounts.map((a: unknown) => {
    check(a && typeof a === "object" && "id" in a && typeof a.id === "string" && /^[\w-]{1,110}$/.test(a.id) && !ids.has(a.id));
    ids.add(a.id);
    check("before" in a && "after" in a && "additions" in a && Array.isArray(a.additions) && a.additions.length <= 20);
    const before = cents(a.before);
    const after = cents(a.after);
    beforeTotal = cents(beforeTotal + before);
    afterTotal = cents(afterTotal + after);
    const names = new Set<string>();
    const additions = a.additions.map((line: unknown) => {
      check(line && typeof line === "object" && "name" in line && typeof line.name === "string" && "amountMinor" in line);
      const name = line.name.trim();
      check(name && name.length <= 100 && !names.has(name.toLowerCase()));
      names.add(name.toLowerCase());
      const amountMinor = line.amountMinor;
      check(typeof amountMinor === "number" && Number.isSafeInteger(amountMinor) && amountMinor !== 0);
      return { name, amountMinor };
    });
    return { id: a.id, before, after, additions };
  });
  check(beforeTotal === afterTotal);
  return { revision: cents(file.revision), accounts };
}

export async function importAllocations(db: Firestore, uid: string, file: unknown, apply: boolean) {
  const input = parseAllocationFile(file);
  const user = db.collection("users").doc(uid);
  return db.runTransaction(async tx => {
    const state = await tx.get(user.collection("financeState").doc("current"));
    check(state.data()?.revision === input.revision);
    const accounts = await tx.getAll(...input.accounts.map(a => user.collection("financeAccounts").doc(a.id)));
    const buckets = await tx.get(user.collection("financeBuckets"));
    const now = nowTimestamp();
    const changes = input.accounts.map(row => {
      const doc = accounts.find(item => item.id === row.id);
      const data = doc?.data();
      check(doc && data && !data.isArchived && assetAccountTypes.includes(data.type) && data.currentBalanceMinor === row.before);
      const existing = buckets.docs.filter(b => b.data().accountId === row.id);
      let assigned = existing.reduce((sum,b) => cents(sum + cents(b.data().currentAllocatedMinor)), 0);
      const additions = row.additions.map(line => {
        const matches = existing.filter(b => b.data().name.trim().toLowerCase() === line.name.toLowerCase());
        check(matches.length <= 1 && !matches[0]?.data().isArchived);
        const bucket = matches[0];
        const ref = bucket?.ref ?? user.collection("financeBuckets").doc();
        const previous = bucket?.data().currentAllocatedMinor ?? 0;
        const amount = cents(previous + line.amountMinor);
        assigned = cents(assigned + line.amountMinor);
        if (apply) {
          if (bucket) tx.update(ref, { currentAllocatedMinor: amount, version: bucket.data().version + 1, updatedAt: now });
          else tx.create(ref, {
            accountId: row.id, name: line.name, purpose: "other", availabilityClass: "committed",
            currentAllocatedMinor: amount, targetAmountMinor: null, targetDate: null,
            isArchived: false, version: 1, createdAt: now, updatedAt: now,
          });
          const event = user.collection("financeAllocationEvents").doc();
          tx.create(event, {
            operationId: event.id, accountId: row.id, bucketId: ref.id, deltaMinor: line.amountMinor,
            reason: line.amountMinor < 0 ? "manual_release" : "manual_allocation",
            relatedBucketId: null, note: "Allocation import", effectiveAt: now, createdAt: now,
          });
        }
        return { ...line, previous, amount, create: !bucket };
      });
      check(assigned <= row.after);
      if (apply && row.before !== row.after) {
        tx.create(user.collection("financeAccountReconciliations").doc(), {
          accountId: row.id, previousBalanceMinor: row.before, reconciledBalanceMinor: row.after,
          differenceMinor: row.after - row.before, note: "Transfer reconciliation", reconciledAt: now, createdAt: now,
        });
        tx.update(doc.ref, { currentBalanceMinor: row.after, balanceAsOf: now, lastReconciledAt: now, version: data.version + 1, updatedAt: now });
      }
      return { name: String(data.name), before: row.before, after: row.after, free: row.after - assigned, additions };
    });
    if (apply) nextState(tx, state);
    return { changes };
  });
}
