import type { Firestore } from "@google-cloud/firestore";
import { FinanceError } from "./errors.ts";
import { nextState, nowTimestamp } from "./store.ts";
import { bucketPurposes, bucketAvailabilityClasses } from "./types.ts";
import { assertCalendarDate } from "./obligation-dates.ts";

function check(condition: unknown): asserts condition {
  if (!condition) throw new FinanceError("Invalid opening file or changed financial data. Check the latest snapshot.", 409, "opening_conflict");
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,110}$/.test(value);
}

export function parseOpening(value: unknown) {
  check(value && typeof value === "object" && "format" in value && value.format === "tudo-opening-buckets-v1");
  check("accountId" in value && validId(value.accountId));
  check("revision" in value && typeof value.revision === "number" && Number.isSafeInteger(value.revision));
  check("balanceMinor" in value && typeof value.balanceMinor === "number" && Number.isSafeInteger(value.balanceMinor));
  check("buckets" in value && Array.isArray(value.buckets) && value.buckets.length > 0 && value.buckets.length <= 40);
  const names = new Set<string>();
  const ids = new Set<string>();
  let total = 0;
  const buckets = value.buckets.map((row: unknown) => {
    check(row && typeof row === "object" && "name" in row && typeof row.name === "string");
    const name = row.name.trim();
    check(name && name.length <= 100 && !names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    check("amountMinor" in row && typeof row.amountMinor === "number" && Number.isSafeInteger(row.amountMinor) && row.amountMinor >= 0);
    total += row.amountMinor;
    check(Number.isSafeInteger(total));
    check("obligations" in row && Array.isArray(row.obligations));
    const obligations = row.obligations.map((link: unknown) => {
      check(link && typeof link === "object" && "id" in link && validId(link.id) && !ids.has(link.id));
      check("name" in link && typeof link.name === "string");
      ids.add(link.id);
      return { id: link.id, name: link.name };
    });
    const purpose = "purpose" in row ? row.purpose : row.obligations.length ? "obligation" : "other";
    const availabilityClass = "availabilityClass" in row ? row.availabilityClass : row.obligations.length ? "committed" : "discretionary";
    check(bucketPurposes.some(item => item === purpose) && bucketAvailabilityClasses.some(item => item === availabilityClass));
    const targetAmountMinor = "targetAmountMinor" in row ? row.targetAmountMinor : null;
    check(targetAmountMinor === null || (typeof targetAmountMinor === "number" && Number.isSafeInteger(targetAmountMinor) && targetAmountMinor >= 0));
    const targetDate = "targetDate" in row ? row.targetDate : null;
    check(targetDate === null || typeof targetDate === "string");
    if (targetDate !== null) assertCalendarDate(targetDate);
    return { name, amountMinor: row.amountMinor, obligations, purpose, availabilityClass, targetAmountMinor, targetDate };
  });
  check(ids.size <= 60 && total <= value.balanceMinor);
  return { accountId: value.accountId, revision: value.revision, balanceMinor: value.balanceMinor, total, buckets };
}

export async function importOpening(db: Firestore, uid: string, file: unknown, apply: boolean) {
  const input = parseOpening(file);
  const user = db.collection("users").doc(uid);
  const account = user.collection("financeAccounts").doc(input.accountId);
  return db.runTransaction(async tx => {
    const [state, savings, existing, templates, occurrences] = await Promise.all([
      tx.get(user.collection("financeState").doc("current")),
      tx.get(account),
      tx.get(user.collection("financeBuckets").where("accountId", "==", account.id)),
      tx.get(user.collection("financeObligations")),
      tx.get(user.collection("financeObligationOccurrences").where("status", "==", "expected").limit(401)),
    ]);
    check(state.data()?.revision === input.revision && existing.empty && occurrences.size <= 400);
    const asset = savings.data();
    check(asset && asset.type === "savings" && !asset.isArchived && asset.currentBalanceMinor === input.balanceMinor);
    const now = nowTimestamp();
    const links = new Map<string,string>();
    for (const row of input.buckets) {
      const ref = user.collection("financeBuckets").doc();
      for (const link of row.obligations) {
        const template = templates.docs.find(item => item.id === link.id);
        check(template && template.data().name === link.name && template.data().isActive);
        links.set(link.id, ref.id);
      }
      if (!apply) continue;

        tx.create(ref, {
          accountId: account.id, name: row.name, purpose: row.purpose,
          availabilityClass: row.availabilityClass,
          currentAllocatedMinor: row.amountMinor, targetAmountMinor: row.targetAmountMinor, targetDate: row.targetDate,
          isArchived: false, version: 1, createdAt: now, updatedAt: now,
        });
        if (row.amountMinor) tx.create(user.collection("financeAllocationEvents").doc(ref.id), {
          operationId: ref.id, bucketId: ref.id, accountId: account.id, deltaMinor: row.amountMinor,
          reason: "manual_allocation", relatedBucketId: null, note: "Opening balance import", effectiveAt: now, createdAt: now,
        });
    }
    for (const doc of [...templates.docs, ...occurrences.docs]) {
      const data = doc.data();
      const fundingBucketId = links.get(data.obligationId ?? doc.id);
      if (!fundingBucketId) continue;
      check(!data.fundingBucketId && (!data.accountId || data.accountId === account.id));
      if (apply) tx.update(doc.ref, { fundingBucketId, version: data.version + 1, updatedAt: now });
    }
    if (apply) nextState(tx, state);
    return { ...input, accountName: asset.name };
  });
}
