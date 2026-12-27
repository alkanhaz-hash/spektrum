import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import jpeg from "jpeg-js";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { createR2AudioStore } from "../lib/chapter-audio-storage";
import { chapterImagePrefix } from "../lib/chapter-images";
import { skinRatio, SKIN_RATIO_THRESHOLD } from "./moderation";

const router = Router();
const MAX_BYTES = 900 * 1024;
const windows = new Map<string, { count: number; until: number }>();

router.put("/chapter-images", express.raw({ type: "image/jpeg", limit: MAX_BYTES }), async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    let caller;
    try { caller = await adminAuth().verifyIdToken(String(req.headers.authorization ?? "").replace(/^Bearer /, ""), true); }
    catch { res.status(401).json({ error: "Görsel eklemek için giriş yapmalısın." }); return; }
    const profile = (await adminDb().doc(`users/${caller.uid}`).get()).data();
    if (!profile || profile.banned || profile.isBanned || profile.isFrozen || profile.accountDeletionPending
      || caller.accountDeletionPending || caller.firebase?.sign_in_provider === "anonymous") {
      res.status(403).json({ error: "Bu hesap şu anda görsel ekleyemez." }); return;
    }
    const now = Date.now();
    for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
    const entry = windows.get(caller.uid) ?? { count: 0, until: now + 10 * 60_000 };
    if (++entry.count > 30) { res.status(429).json({ error: "Çok fazla görsel yüklendi. Biraz sonra tekrar dene." }); return; }
    windows.set(caller.uid, entry);
    if (!Buffer.isBuffer(req.body) || !req.body.length) { res.status(415).json({ error: "Yalnızca JPEG görsel gönderilebilir." }); return; }
    let decoded: { width: number; height: number; data: Uint8Array };
    try { decoded = jpeg.decode(req.body, { useTArray: true, maxResolutionInMP: 5, maxMemoryUsageInMB: 80 }); }
    catch { res.status(400).json({ error: "Görsel okunamadı. Başka bir görsel seç." }); return; }
    if (skinRatio(decoded.data, decoded.width, decoded.height) >= SKIN_RATIO_THRESHOLD) {
      res.status(422).json({ error: "Görsel, uygunsuz içerik denetiminden geçemedi." }); return;
    }
    const store = createR2AudioStore();
    if (!store) { res.status(503).json({ error: "Görsel depolaması şu anda kullanılamıyor." }); return; }
    const id = randomUUID().replace(/-/g, "");
    await store.upload(`${chapterImagePrefix(caller.uid)}${id}`, Readable.from([req.body]), "image/jpeg");
    res.json({ marker: `[[gorsel:${caller.uid}/${id}]]` });
  } catch (error) {
    req.log.error({ message: error instanceof Error ? error.message : "Unknown image error" }, "Chapter image save failed");
    res.status(503).json({ error: "Görsel yüklenemedi. Biraz sonra tekrar dene." });
  }
});

router.get("/chapter-images/:uid/:id", (req, res) => {
  const { uid, id } = req.params;
  const store = /^[A-Za-z0-9_-]{1,128}$/.test(uid) && /^[a-f0-9]{32}$/.test(id) ? createR2AudioStore() : null;
  if (!store) { res.status(404).end(); return; }
  const stream = store.read(`${chapterImagePrefix(uid)}${id}`);
  stream.once("error", () => { if (!res.headersSent) res.status(404).set("Cache-Control", "no-store").end(); else res.destroy(); });
  stream.once("data", () => res.set({ "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400" }));
  res.on("close", () => stream.destroy());
  stream.pipe(res);
});

let audiobooks: { storyIds: string[]; until: number } | null = null;
router.get("/audiobooks", async (req, res) => {
  try {
    if (!audiobooks || audiobooks.until <= Date.now()) {
      const db = adminDb();
      const audio = await db.collection("chapterAudio").select().get();
      const chapters = audio.empty ? [] : await db.getAll(...audio.docs.map(doc => db.collection("chapters").doc(doc.id)));
      const ids = [...new Set(chapters.filter(c => c.data()?.status === "published").map(c => String(c.data()!.storyId)))];
      const stories = ids.length ? await db.getAll(...ids.map(id => db.collection("stories").doc(id))) : [];
      audiobooks = {
        storyIds: stories.filter(s => ["published", "completed"].includes(s.data()?.status)).map(s => s.id),
        until: Date.now() + 60_000,
      };
    }
    res.set("Cache-Control", "public, max-age=60").json({ storyIds: audiobooks.storyIds });
  } catch (error) {
    req.log.error({ message: error instanceof Error ? error.message : "Unknown audiobook error" }, "Audiobook list failed");
    res.status(503).json({ error: "Sesli kitaplar yüklenemedi." });
  }
});

export default router;
