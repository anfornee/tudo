import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { randomBytes, createHash } from "node:crypto";

const [, , action, uid] = process.argv;
if (!["pair", "revoke"].includes(action) || !uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !process.env.FIREBASE_PROJECT_ID) {
	throw new Error("Set FIREBASE_PROJECT_ID and supply pair|revoke UID");
}
const app = initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
await getAuth(app).getUser(uid);
const key = getFirestore(app).doc(`users/${uid}/privateIntegrations/cybercycle`);
if (action === "revoke") {
	await key.delete();
} else {
	if (!process.stdout.isTTY) throw new Error("Pair from a private terminal");
	const secret = randomBytes(32).toString("hex");
	await key.set({ digest: createHash("sha256").update(secret).digest("hex") });
	process.stdout.write(uid + "." + secret + "\n");
}
