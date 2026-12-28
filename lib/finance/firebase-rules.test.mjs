import assert from "node:assert/strict";
import test from "node:test";
import { Firestore } from "@google-cloud/firestore";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";

const projectId = "demo-tudo";
const admin = new Firestore({ projectId });

async function client(name) {
  const app = initializeApp({ apiKey: "demo-key", authDomain: "localhost", projectId }, name);
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(firestore, "127.0.0.1", 8080);
  const credential = await signInAnonymously(auth);
  return { app, firestore, uid: credential.user.uid };
}

test("finance records are owner-readable, cross-user denied, and server-write-only", async () => {
  const owner = await client(`finance-owner-${Date.now()}`);
  const stranger = await client(`finance-stranger-${Date.now()}`);
  const collections = [
    ["financeState", "current"],
    ["financeSpendingDeletions", "deleted"],
    ["financeSpending", "entry"],
    ["financeSpendingSettings", "categories"],
    ["financeAccounts", "account"],
    ["financeAccountReconciliations", "reconciliation"],
    ["financeBuckets", "bucket"],
    ["financeAllocationEvents", "event"],
    ["financeObligations", "obligation"],
    ["financeObligationOccurrences", "occurrence"],
    ["financeObligationPaymentEvents", "payment-event"],
    ["financeIncomeSchedules", "income-schedule"],
    ["financeIncomeOccurrences", "income-occurrence"],
    ["financeIncomeReceipts", "income-receipt"],
    ["financeIncomeEvents", "income-event"],
    ["financePaycheckPlans", "paycheck-plan"],
    ["financePaycheckPlanEvents", "paycheck-plan-event"],
  ];
  try {
    for (const [collectionName, documentId] of collections) {
      const adminRef = admin.collection("users").doc(owner.uid).collection(collectionName).doc(documentId);
      await adminRef.set({ seeded: true });
      const ownerRef = doc(owner.firestore, "users", owner.uid, collectionName, documentId);
      const strangerRef = doc(stranger.firestore, "users", owner.uid, collectionName, documentId);
      assert.equal((await getDoc(ownerRef)).exists(), true);
      await assert.rejects(() => getDoc(strangerRef), /permission|insufficient/i);
      await assert.rejects(() => setDoc(ownerRef, { seeded: false }), /permission|insufficient/i);
    }
  } finally {
    await admin.recursiveDelete(admin.collection("users").doc(owner.uid));
    await Promise.all([deleteApp(owner.app), deleteApp(stranger.app)]);
    await admin.terminate();
  }
});
