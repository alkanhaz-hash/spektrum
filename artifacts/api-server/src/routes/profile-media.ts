import express, { Router } from "express";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { compactProfileImage, profileImageKind, PROFILE_IMAGE_INPUT_LIMIT, ProfileImageError } from "../lib/profile-media";

export function createProfileMediaRouter(dependencies: { auth?: typeof adminAuth; db?: typeof adminDb } = {}) {
const getAuth = dependencies.auth ?? adminAuth;
const getDb = dependencies.db ?? adminDb;
const router = Router();
const windows = new Map<string, { count: number; until: number }>();

router.put("/profile-media/:kind", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const now = Date.now();
  for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
  const key = req.ip ?? "unknown";
  const entry = windows.get(key) ?? { count: 0, until: now + 60_000 };
  if (windows.size >= 5000 && !windows.has(key) || ++entry.count > 12) {
    res.set("Retry-After", "60").status(429).json({ error: "Çok sık fotoğraf değiştirildi. Bir dakika bekleyip tekrar dene." });
    return;
  }
  windows.set(key, entry);
  next();
}, express.raw({ type: "image/jpeg", limit: PROFILE_IMAGE_INPUT_LIMIT }), async (req, res) => {
  try {
    const kind = profileImageKind(req.params.kind);
    if (!req.headers.authorization?.startsWith("Bearer ")) throw new ProfileImageError(401, "Fotoğraf değiştirmek için giriş yapmalısın.");
    let caller;
    try { caller = await getAuth().verifyIdToken(req.headers.authorization.slice(7), true); }
    catch { throw new ProfileImageError(401, "Oturumunu yenileyip tekrar giriş yapmalısın."); }
    if (caller.accountDeletionPending) throw new ProfileImageError(403, "Hesap silme işlemi sırasında fotoğraf değiştirilemez.");
    if (!Buffer.isBuffer(req.body) || !req.is("image/jpeg")) throw new ProfileImageError(415, "Yalnızca JPEG fotoğraf gönderilebilir.");
    const db = getDb();
    const userRef = db.doc(`users/${caller.uid}`);
    const mediaRef = userRef.collection("profileMedia").doc(kind);
    const assertActive = (profile: FirebaseFirestore.DocumentSnapshot) => {
      const data = profile.data();
      if (!data || data.accountDeletionPending || data.banned || data.isBanned || data.isFrozen) {
        throw new ProfileImageError(403, "Bu hesap şu anda fotoğraf değiştiremez.");
      }
    };
    assertActive(await userRef.get());
    const { bytes, revision } = compactProfileImage(req.body, kind);
    await db.runTransaction(async tx => {
      const [profile, previous] = await Promise.all([tx.get(userRef), tx.get(mediaRef)]);
      assertActive(profile);
      if (Date.now() - (previous.data()?.updatedAtMs ?? 0) < 5000) {
        throw new ProfileImageError(429, "Fotoğrafı yeniden değiştirmeden önce birkaç saniye bekle.");
      }
      tx.set(mediaRef, { bytes, contentType: "image/jpeg", revision, updatedAtMs: Date.now() });
    });
    res.json({ url: `/api/profile-media/${encodeURIComponent(caller.uid)}/${kind}?v=${revision}` });
  } catch (error) {
    if (error instanceof ProfileImageError) res.status(error.status).json({ error: error.message });
    else {
      req.log.error({ code: (error as { code?: string }).code }, "Profile photo save failed");
      res.status(503).json({ error: "Fotoğraf şu anda kaydedilemedi. Lütfen biraz sonra tekrar dene." });
    }
  }
});

router.get("/profile-media/:uid/:kind", async (req, res) => {
  try {
    const kind = profileImageKind(req.params.kind);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.uid)) throw new ProfileImageError(400, "Geçersiz profil.");
    const userRef = getDb().doc(`users/${req.params.uid}`);
    const [profile, photo] = await Promise.all([userRef.get(), userRef.collection("profileMedia").doc(kind).get()]);
    const bytes = photo.data()?.bytes;
    if (!profile.exists || profile.data()?.accountDeletionPending || !Buffer.isBuffer(bytes)) {
      res.set("Cache-Control", "no-store").status(404).end(); return;
    }
    const etag = `"${photo.data()!.revision}"`;
    res.set({
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=300",
      ETag: etag,
    });
    if (req.headers["if-none-match"] === etag) { res.status(304).end(); return; }
    res.send(bytes);
  } catch (error) {
    res.set("Cache-Control", "no-store").status(error instanceof ProfileImageError ? error.status : 503).end();
  }
});

return router;
}

export default createProfileMediaRouter();
