import { Router, type Request, type Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../lib/firebase-admin";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const windows = new Map<string, { count: number; until: number }>();

class LikeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function rateLimit(key: string) {
  const now = Date.now();
  if (windows.size > 5000) {
    for (const [id, value] of windows) if (value.until <= now) windows.delete(id);
  }
  const value = windows.get(key);
  if (!value || value.until <= now) {
    windows.set(key, { count: 1, until: now + 60_000 });
    return false;
  }
  value.count++;
  return value.count > 100;
}

async function identify(
  req: Request,
  required: boolean,
  getAuth: typeof adminAuth,
  db: ReturnType<typeof adminDb>,
) {
  const bearer = req.headers.authorization;
  if (!bearer) {
    if (required) throw new LikeError(401, "Beğenmek için giriş yapmalısın.");
    return null;
  }
  if (!bearer.startsWith("Bearer ")) throw new LikeError(401, "Oturumunu yenileyip tekrar dene.");
  try {
    const token = await getAuth().verifyIdToken(bearer.slice(7), true);
    if (token.firebase?.sign_in_provider === "anonymous" || token.accountDeletionPending) {
      throw new LikeError(403, "Bu hesapla bölüm beğenisi kullanılamaz.");
    }
    const user = await db.doc(`users/${token.uid}`).get();
    const profile = user.data();
    if (!profile || profile.accountDeletionPending || profile.banned || profile.isBanned || profile.isFrozen) {
      throw new LikeError(403, "Bu hesapla bölüm beğenisi kullanılamaz.");
    }
    return token.uid;
  } catch (error) {
    if (error instanceof LikeError) throw error;
    throw new LikeError(401, "Oturumunu yenileyip tekrar dene.");
  }
}

function sendError(req: Request, res: Response, error: unknown) {
  if (error instanceof LikeError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  req.log.error({ err: error }, "Chapter like request failed");
  res.status(503).json({ error: "Beğeni şu anda kaydedilemedi. Tekrar dene." });
}

export function createChapterLikesRouter(services: { auth?: typeof adminAuth; db?: typeof adminDb } = {}) {
const getAuth = services.auth ?? adminAuth;
const getDb = services.db ?? adminDb;
const router = Router();

router.get("/chapters/:chapterId/likes", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    if (!ID_RE.test(req.params.chapterId)) throw new LikeError(400, "Bölüm bulunamadı.");
    if (rateLimit(`ip:${req.ip ?? "unknown"}`)) throw new LikeError(429, "Çok sık denedin. Bir dakika bekle.");
    const db = getDb();
    const uid = await identify(req, false, getAuth, db);
    const chapter = await db.doc(`chapters/${req.params.chapterId}`).get();
    const value = chapter.data();
    if (!value || value.status !== "published" || !ID_RE.test(String(value.storyId ?? ""))) {
      throw new LikeError(404, "Yayımlanmış bölüm bulunamadı.");
    }
    const story = await db.doc(`stories/${value.storyId}`).get();
    if (!["published", "completed"].includes(String(story.data()?.status ?? ""))) {
      throw new LikeError(404, "Yayımlanmış bölüm bulunamadı.");
    }
    const like = uid ? await db.doc(`chapterLikes/${req.params.chapterId}_${uid}`).get() : null;
    res.json({
      chapterId: req.params.chapterId,
      likeCount: Number.isSafeInteger(value.likeCount) && value.likeCount >= 0 ? value.likeCount : 0,
      isLiked: !!like?.exists,
    });
  } catch (error) { sendError(req, res, error); }
});

router.post("/chapters/:chapterId/likes", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    if (!ID_RE.test(req.params.chapterId)) throw new LikeError(400, "Bölüm bulunamadı.");
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)
      || Object.keys(req.body).some(key => key !== "liked") || typeof req.body.liked !== "boolean") {
      throw new LikeError(400, "Beğeni isteği geçersiz.");
    }
    const db = getDb();
    const uid = await identify(req, true, getAuth, db);
    if (!uid) throw new LikeError(401, "Beğenmek için giriş yapmalısın.");
    if (rateLimit(`user:${uid}`)) throw new LikeError(429, "Çok sık denedin. Bir dakika bekle.");

    const chapterRef = db.doc(`chapters/${req.params.chapterId}`);
    const likeRef = db.doc(`chapterLikes/${req.params.chapterId}_${uid}`);
    const result = await db.runTransaction(async transaction => {
      const [chapter, like] = await transaction.getAll(chapterRef, likeRef);
      const value = chapter.data();
      if (!value || value.status !== "published" || !ID_RE.test(String(value.storyId ?? ""))) {
        throw new LikeError(404, "Yayımlanmış bölüm bulunamadı.");
      }
      if (like.exists && (like.data()?.userId !== uid || like.data()?.chapterId !== req.params.chapterId)) {
        throw new LikeError(409, "Beğeni kaydı doğrulanamadı.");
      }
      const story = await transaction.get(db.doc(`stories/${value.storyId}`));
      if (!["published", "completed"].includes(String(story.data()?.status ?? ""))) {
        throw new LikeError(404, "Yayımlanmış bölüm bulunamadı.");
      }
      const existing = like.exists && like.data()?.userId === uid && like.data()?.chapterId === req.params.chapterId;
      const desired = req.body.liked as boolean;
      const oldCount = Number.isSafeInteger(value.likeCount) && value.likeCount >= 0 ? value.likeCount : 0;
      if (desired === existing) return { chapterId: req.params.chapterId, likeCount: oldCount, isLiked: existing };
      const nextCount = Math.max(0, oldCount + (desired ? 1 : -1));
      if (desired) transaction.create(likeRef, {
        chapterId: req.params.chapterId, storyId: value.storyId, userId: uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      else transaction.delete(likeRef);
      transaction.update(chapterRef, { likeCount: nextCount });
      return { chapterId: req.params.chapterId, likeCount: nextCount, isLiked: desired };
    });
    res.json(result);
  } catch (error) { sendError(req, res, error); }
});

return router;
}

export default createChapterLikesRouter();
