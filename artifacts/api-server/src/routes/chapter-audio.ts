import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { PassThrough, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { adminAuth, adminBucket, adminDb } from "../lib/firebase-admin";
import { createFirebaseAudioStore, createR2AudioStore, type AudioObjectStore } from "../lib/chapter-audio-storage";
import { AudioError, MAX_AUDIO_BYTES, audioMime, audioRange, audioServiceFailureMessage, canReadAudio, readAudioTicket, signAudioTicket, validAudioHeader, validAudioId } from "../lib/chapter-audio-core";
import { createAudioPlaybackService, validPlaybackCopy, type StoredAudio } from "../lib/chapter-audio-playback";

type AudioServices = {
  auth: typeof adminAuth;
  db: typeof adminDb;
  bucket: typeof adminBucket;
  legacyStorage?: AudioObjectStore;
  uploadStorage?: AudioObjectStore | null;
  signingSecret?: string;
};
export function createChapterAudioRouter(services: AudioServices = {
  auth: adminAuth, db: adminDb, bucket: adminBucket,
}) {
const { auth: adminAuth, db: adminDb } = services;
const legacyStorage = services.legacyStorage ?? createFirebaseAudioStore(services.bucket);
let attemptedR2Initialization = false;
let cachedR2Storage: AudioObjectStore | null = null;
const getUploadStorage = () => {
  if (services.uploadStorage !== undefined) return services.uploadStorage;
  if (services.bucket !== adminBucket) return legacyStorage;
  if (!attemptedR2Initialization) {
    attemptedR2Initialization = true;
    try { cachedR2Storage = createR2AudioStore(); } catch { cachedR2Storage = null; }
  }
  return cachedR2Storage;
};
const router = Router();
const uploads = new Set<string>();
function storeFor(audio: StoredAudio): AudioObjectStore {
  if (audio.storageProvider === "r2") {
    const store = getUploadStorage();
    if (store?.provider === "r2") return store;
    throw new AudioError(503, "R2 ses depolaması kullanılamıyor.");
  }
  if (audio.storageProvider !== undefined && audio.storageProvider !== "firebase") {
    throw new AudioError(403, "Bu ses dosyasına erişim iznin yok.");
  }
  return legacyStorage;
}
const playbackService = createAudioPlaybackService({ db: adminDb, storeFor, uploadStore: getUploadStorage });
async function deleteAudioObjects(audio: StoredAudio) {
  const copy = validPlaybackCopy(audio);
  if (copy) {
    const store = getUploadStorage();
    if (!store) throw new AudioError(503, "Ses depolaması kullanılamıyor.");
    await store.delete(copy.objectPath);
  }
  await storeFor(audio).delete(audio.objectPath);
}
function secret() {
  const value = services.signingSecret ?? process.env.SESSION_SECRET;
  if (!value) throw new AudioError(503, "Ses hizmeti yapılandırılmamış.");
  return value;
}
async function profile(uid: string) {
  if (!uid) return {};
  const value = (await adminDb().collection("users").doc(uid).get()).data();
  if (!value || value.isBanned || value.isFrozen || value.accountDeletionPending) throw new AudioError(403, "Hesabın bu işleme kapalı.");
  return value;
}
async function caller(req: Request, required = false) {
  if (!req.headers.authorization) {
    if (required) throw new AudioError(401, "Ses eklemek için giriş yapmalısın.");
    return "";
  }
  try {
    const token = await adminAuth().verifyIdToken(req.headers.authorization.replace(/^Bearer /, ""), true);
    if (token.accountDeletionPending) throw new AudioError(403, "Hesabın bu işleme kapalı.");
    if (required && (!token.email_verified || token.firebase?.sign_in_provider === "anonymous")) throw new AudioError(403, "Bu işlem için hesabını doğrulamalısın.");
    if (!required && token.firebase?.sign_in_provider === "anonymous") return "";
    return token.uid;
  } catch (e) {
    if (e instanceof AudioError) throw e;
    throw new AudioError(401, "Ses eklemek için giriş yapmalısın.");
  }
}
async function access(chapterId: string, uid: string, manage = false) {
  if (!validAudioId(chapterId)) throw new AudioError(404, "Bölüm bulunamadı.");
  const db = adminDb();
  const chapter = (await db.collection("chapters").doc(chapterId).get()).data();
  if (!chapter || !validAudioId(chapter.storyId)) throw new AudioError(404, "Bölüm bulunamadı.");
  const story = (await db.collection("stories").doc(chapter.storyId).get()).data();
  const account = await profile(uid);
  const unlocked = chapter.isPaid === true && !!uid
    && (await db.collection("chapterUnlocks").doc(`${uid}_${chapterId}`).get()).exists;
  if (!story || (manage ? !uid || story.authorId !== uid : !canReadAudio(chapter, story, uid, account.role, unlocked)))
    throw new AudioError(403, "Bu bölüme erişim iznin yok.");
  return { chapter, story, account };
}
function info(chapterId: string, audio: StoredAudio, uid: string) {
  const ticket = signAudioTicket({ chapterId, audioId: audio.id, uid, expires: Date.now() + 90 * 60_000 }, secret());
  return { id: audio.id, fileName: audio.fileName, sizeBytes: audio.sizeBytes, playbackUrl: `/api/chapter-audio-stream?ticket=${ticket}` };
}
function fail(req: Request, res: Response, error: unknown) {
  if (res.headersSent || res.destroyed) { res.destroy(); return; }
  if (error instanceof AudioError) { res.status(error.status).json({ error: error.message }); return; }
  req.log.error({ message: error instanceof Error ? error.message : "Unknown audio error" }, "Chapter audio operation failed");
  res.status(503).json({ error: audioServiceFailureMessage(error) });
}
router.use(["/chapter-audio/:chapterId", "/chapter-audio-stream"], (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});
router.get("/chapter-audio/:chapterId", async (req, res) => {
  try {
    const id = String(req.params.chapterId);
    const uid = await caller(req);
    await access(id, uid);
    const audio = (await adminDb().collection("chapterAudio").doc(id).get()).data() as StoredAudio | undefined;
    const playable = audio ? await playbackService.ensure(id, audio) : null;
    res.json({ audio: playable ? info(id, playable, uid) : null, canUpload: getUploadStorage()?.provider === "r2" });
  } catch (e) { fail(req, res, e); }
});
router.put("/chapter-audio/:chapterId", async (req, res) => {
  let path: string | undefined;
  let playbackPath: string | undefined;
  let uploadChapterId: string | undefined;
  let uid = "";
  let locked = false;
  let uploadStorage: AudioObjectStore | null = null;
  try {
    secret(); // Refuse an upload before accepting bytes if playback cannot be issued.
    uid = await caller(req, true);
    const id = String(req.params.chapterId);
    uploadChapterId = id;
    const { chapter } = await access(id, uid, true);
    uploadStorage = getUploadStorage();
    const expected = req.headers["if-match"];
    if (typeof expected !== "string") throw new AudioError(428, "Ses bilgisini yenileyip tekrar dene.");
    if (!uploadStorage || uploadStorage.provider !== "r2") throw new AudioError(503, "Ses yüklemek için R2 depolaması henüz etkin değil.");
    if (uploads.has(uid) || uploads.size >= 100) throw new AudioError(429, "Bir ses yüklemesi zaten sürüyor. Biraz bekle.");
    uploads.add(uid); locked = true;
    const ref = adminDb().collection("chapterAudio").doc(id);
    const before = (await ref.get()).data() as StoredAudio | undefined;
    if ((before?.id ?? "none") !== expected) throw new AudioError(409, "Bu ses dosyası başka bir oturumda değiştirildi. Yenileyip tekrar dene.");
    let name: string;
    try { name = decodeURIComponent(String(req.headers["x-audio-name"] ?? "")); }
    catch { throw new AudioError(400, "Ses dosyasının adı geçersiz."); }
    if (!name || name.length > 180 || /[/\\\x00-\x1f]/.test(name)) throw new AudioError(400, "Ses dosyasının adı geçersiz.");
    const mime = audioMime(name, String(req.headers["content-type"] ?? "").split(";")[0]!);
    const length = Number(req.headers["content-length"]);
    if (Number.isFinite(length) && length > MAX_AUDIO_BYTES) throw new AudioError(413, "Ses dosyası en fazla 100 MB olabilir.");
    const version = randomUUID();
    path = `chapter-audio/${uid}/${id}/${version}`;
    let total = 0;
    let prefix = Buffer.alloc(0);
    let checked = false;
    const guard = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        total += chunk.length;
        if (total > MAX_AUDIO_BYTES) return done(new AudioError(413, "Ses dosyası en fazla 100 MB olabilir."));
        if (!checked) {
          prefix = Buffer.concat([prefix, chunk]);
          if (prefix.length < 12) return done();
          if (!validAudioHeader(prefix, mime)) return done(new AudioError(415, "Yalnızca MP3, M4A veya WebM ses dosyası yükleyebilirsin."));
          checked = true;
          done(null, prefix); prefix = Buffer.alloc(0);
        } else done(null, chunk);
      },
      flush(done) {
        if (!checked || total < 128) return done(new AudioError(415, "Ses dosyası geçersiz veya boş."));
        done();
      },
    });
    // Streaming bounds memory; objects stay private and are served only through this API.
    const timeout = setTimeout(() => req.destroy(new Error("Audio upload timeout")), 15 * 60_000);
    try {
      const source = new PassThrough();
      await Promise.all([
        pipeline(req, guard, source),
        uploadStorage.upload(path, source, mime),
      ]);
    } finally { clearTimeout(timeout); }
    let audio: StoredAudio = { id: version, fileName: name, sizeBytes: total, mime, ownerUid: uid, objectPath: path, storageProvider: uploadStorage.provider };
    if (mime === "audio/webm") {
      audio = await playbackService.prepareUpload(audio);
      playbackPath = audio.playback?.objectPath;
    }
    if (res.destroyed) throw new AudioError(499, "Ses yüklemesi iptal edildi.");
    await adminDb().runTransaction(async tx => {
      const [current, chapterNow, storyNow, userNow] = await Promise.all([
        tx.get(ref), tx.get(adminDb().collection("chapters").doc(id)),
        tx.get(adminDb().collection("stories").doc(chapter.storyId)),
        tx.get(adminDb().collection("users").doc(uid)),
      ]);
      if (!chapterNow.exists || chapterNow.data()?.storyId !== chapter.storyId || storyNow.data()?.authorId !== uid
          || !userNow.exists || userNow.data()?.accountDeletionPending || userNow.data()?.isBanned || userNow.data()?.isFrozen)
        throw new AudioError(403, "Bu bölüme erişim iznin yok.");
      if ((current.data()?.id ?? "none") !== expected) throw new AudioError(409, "Bu ses dosyası başka bir oturumda değiştirildi. Yenileyip tekrar dene.");
      tx.set(ref, { ...audio, updatedAt: new Date() });
    });
    path = undefined; // Attached: never delete committed audio in the error cleanup.
    playbackPath = undefined;
    if (before?.objectPath?.startsWith(`chapter-audio/${uid}/${id}/`)) {
      await deleteAudioObjects(before).catch(e => req.log.warn({ message: String(e) }, "Old chapter audio cleanup pending"));
    }
    res.json({ audio: info(id, audio, uid) });
  } catch (e) {
    if (path && uploadStorage && uploadChapterId) {
      const current = await adminDb().collection("chapterAudio").doc(uploadChapterId).get()
        .then(snap => ({ known: true, path: snap.data()?.objectPath as string | undefined }))
        .catch(() => ({ known: false, path: undefined }));
      if (current.known && current.path !== path) {
        if (playbackPath) await uploadStorage.delete(playbackPath).catch(() => {});
        await uploadStorage.delete(path).catch(() => {});
      }
    }
    fail(req, res, e);
  } finally { if (locked) uploads.delete(uid); }
});
router.delete("/chapter-audio/:chapterId", async (req, res) => {
  try {
    const uid = await caller(req, true);
    await profile(uid);
    const id = String(req.params.chapterId);
    if (!validAudioId(id)) throw new AudioError(404, "Bölüm bulunamadı.");
    const ref = adminDb().collection("chapterAudio").doc(id);
    const audio = (await ref.get()).data() as StoredAudio | undefined;
    if (!audio) { res.sendStatus(204); return; }
    if (audio.ownerUid !== uid) throw new AudioError(403, "Bu bölüme erişim iznin yok.");
    if (audio.id !== req.headers["if-match"]) throw new AudioError(409, "Bu ses dosyası başka bir oturumda değiştirildi. Yenileyip tekrar dene.");
    if (!audio.objectPath.startsWith(`chapter-audio/${uid}/${id}/`)) throw new AudioError(403, "Bu bölüme erişim iznin yok.");
    // Delete this immutable version first. A storage failure leaves retryable metadata;
    // a concurrent replacement cannot have its new object or metadata deleted.
    await deleteAudioObjects(audio);
    await adminDb().runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.id !== audio.id) throw new AudioError(409, "Bu ses dosyası başka bir oturumda değiştirildi. Yenileyip tekrar dene.");
      tx.delete(ref);
    });
    res.sendStatus(204);
  } catch (e) { fail(req, res, e); }
});
router.get("/chapter-audio-stream", async (req, res) => {
  try {
    const ticket = readAudioTicket(String(req.query.ticket ?? ""), secret());
    await access(ticket.chapterId, ticket.uid);
    const audio = (await adminDb().collection("chapterAudio").doc(ticket.chapterId).get()).data() as StoredAudio | undefined;
    if (!audio || audio.id !== ticket.audioId || !audio.objectPath.startsWith(`chapter-audio/${audio.ownerUid}/${ticket.chapterId}/`))
      throw new AudioError(404, "Ses dosyası bulunamadı.");
    const playable = await playbackService.ensure(ticket.chapterId, audio);
    const copy = validPlaybackCopy(playable);
    const sizeBytes = copy?.sizeBytes ?? playable.sizeBytes;
    const objectPath = copy?.objectPath ?? playable.objectPath;
    const mime = copy?.mime ?? playable.mime;
    // Recheck after potentially slow conversion: a chapter can be hidden while it runs.
    await access(ticket.chapterId, ticket.uid);
    let range;
    try { range = audioRange(req.headers.range, sizeBytes); }
    catch (e) { res.setHeader("Content-Range", `bytes */${sizeBytes}`); throw e; }
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Length", range ? range.end - range.start + 1 : sizeBytes);
    if (range) { res.status(206); res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${sizeBytes}`); }
    if (req.method === "HEAD") { res.end(); return; }
    const stream = copy ? getUploadStorage()!.read(objectPath, range) : storeFor(playable).read(objectPath, range);
    res.on("close", () => stream.destroy());
    stream.on("error", e => fail(req, res, e));
    stream.pipe(res);
  } catch (e) { fail(req, res, e); }
});
return router;
}
export default createChapterAudioRouter();
