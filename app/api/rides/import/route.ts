import { createHash, timingSafeEqual } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { adminAuth } from "@/lib/firebase-admin";
import { MAX_RIDE_FILE_SIZE, processRideFile } from "@/lib/rides/import";
import { hasImportedRide, saveImportedRide } from "@/lib/rides/wahoo-persistence";

export async function POST(request: Request) {
	const match = /^Bearer ([A-Za-z0-9_-]{1,128})[.]([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "");
	if (!match) return new Response(null, { status: 401 });
	const [, uid, secret] = match;
	const key = await getFirestore(adminAuth.app).doc(`users/${uid}/privateIntegrations/cybercycle`).get();
	const digest = createHash("sha256").update(secret).digest();
	const stored = key.get("digest");
	if (typeof stored !== "string" || stored.length !== 64 ||
		!timingSafeEqual(Buffer.from(stored, "ascii"), Buffer.from(digest.toString("hex")))) {
		return new Response(null, { status: 401 });
	}

	const size = Number(request.headers.get("content-length"));
	if (!(size > 0 && size <= MAX_RIDE_FILE_SIZE + 4096)) return new Response(null, { status: 413 });
	if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return new Response(null, { status: 415 });
	const form = await request.formData().catch(() => null);
	if (!form || Array.from(form.keys()).length !== 1) return new Response(null, { status: 400 });
	const file = form.get("file");
	if (!(file instanceof File) ||
		!/^[-a-zA-Z0-9_ .]{1,160}[.]fit$/i.test(file.name) || file.size > MAX_RIDE_FILE_SIZE) {
		return new Response(null, { status: 400 });
	}
	const id = "cybercycle-" + createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex");
	if (!(await hasImportedRide(uid, id))) {
		const ride = await processRideFile(file).catch(() => null);
		if (!ride?.ride.samples.length) return new Response(null, { status: 422 });
		await saveImportedRide(uid, id, ride);
	}
	return Response.json({ id, path: `/rides/${id}` });
}
