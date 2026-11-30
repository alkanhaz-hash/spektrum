// A disposable account is the only data this check creates or changes.
// Do not print tokens, credentials, photos, or existing user documents.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { adminAuth, adminDb } from "../src/lib/firebase-admin";

const uid = `photo_check_${randomUUID().replaceAll("-", "")}`;
const db = adminDb(), auth = adminAuth();
const base = process.env.PROFILE_PHOTO_CHECK_BASE;
if (!base) throw new Error("PROFILE_PHOTO_CHECK_BASE is required.");
const config = readFileSync(new URL("../../spektrum-mobile/lib/firebase.ts", import.meta.url), "utf8");
const apiKey = config.match(/apiKey: "(AIza[^"]+)"/)?.[1];
if (!apiKey) throw new Error("Public Firebase web configuration not found.");
try {
  await auth.createUser({ uid, displayName: "Disposable photo check" });
  await db.doc(`users/${uid}`).set({ displayName: "Disposable photo check", role: "user", bio: "Keep this unchanged" });
  const customToken = await auth.createCustomToken(uid);
  const login = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const session = await login.json();
  if (!login.ok || !session.idToken) throw new Error("Disposable account sign-in failed.");
  const image = jpeg.encode({ width: 32, height: 32, data: Buffer.alloc(32 * 32 * 4, 190) }, 75).data;
  for (const kind of ["avatar", "cover"]) {
    const response = await fetch(`${base}/api/profile-media/${kind}`, {
      method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${session.idToken}` }, body: image,
    });
    const body = await response.json();
    assert.equal(response.status, 200, `Upload failed (${kind}, status ${response.status})`);
    const photoUrl = new URL(body.url, base);
    const imageResponse = await fetch(photoUrl);
    assert.equal(imageResponse.status, 200);
    assert.equal(jpeg.decode(Buffer.from(await imageResponse.arrayBuffer())).width, 32);
    // Verify the same ordinary client profile update used by the UI accepts the URL.
    const field = kind === "avatar" ? "avatarUrl" : "coverUrl";
    const patch = await fetch(`https://firestore.googleapis.com/v1/projects/spektrum-5c7cc/databases/(default)/documents/users/${uid}?updateMask.fieldPaths=${field}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.idToken}` },
      body: JSON.stringify({ fields: { [field]: { stringValue: photoUrl.href } } }),
    });
    assert.equal(patch.status, 200, "Ordinary profile update rejected");
    console.log(`PASS: ${kind} uploaded, persisted, downloaded and saved to disposable profile without Cloud Storage.`);
  }
  assert.equal((await db.doc(`users/${uid}`).get()).data()?.bio, "Keep this unchanged");
} finally {
  await db.doc(`users/${uid}/profileMedia/avatar`).delete();
  await db.doc(`users/${uid}/profileMedia/cover`).delete();
  await db.doc(`users/${uid}`).delete();
  await auth.deleteUser(uid).catch(error => { if (error.code !== "auth/user-not-found") throw error; });
  console.log("Disposable photo check account and images removed.");
}
