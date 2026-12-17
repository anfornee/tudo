import "server-only";

import { getFirestore } from "firebase-admin/firestore";

import { adminAuth } from "@/lib/firebase-admin";

// Reuse the initialized Admin app so Auth and Firestore resolve the same project,
// credentials, and emulator configuration in every environment.
const db = getFirestore(adminAuth.app);

export { db };
