import { Router } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { validAudioId } from "../lib/chapter-audio-core";
import { moderateTextContent } from "./moderation";
import { dispatchPushEvent } from "../lib/push-events";
import { AGREEMENT_VERSION, CHAPTER_PRICES, MIN_PAID_WORDS } from "../lib/monetization-config";
import { assignPaidAuthorCohortPosition, teaserOf } from "../lib/monetization";
import { stripImageMarkers } from "../lib/chapter-images";

export function createChapterPublishRouter(services = { auth: adminAuth, db: adminDb }) {
  const router = Router();
  router.post("/chapters/publish", async (req, res) => {
    try {
      const bearer = req.headers.authorization;
      if (!bearer?.startsWith("Bearer ")) { res.status(401).json({ error: "Yayınlamak için giriş yapmalısın." }); return; }
      let uid: string;
      try {
        const token = await services.auth().verifyIdToken(bearer.slice(7), true);
        if (token.accountDeletionPending || token.firebase?.sign_in_provider === "anonymous") throw new Error("inactive");
        uid = token.uid;
      } catch { res.status(401).json({ error: "Oturumunu yenileyip tekrar dene." }); return; }
      const { storyId, chapterId, title, content, order, isPaid, price } = req.body ?? {};
      const hasAuthorNote = Object.prototype.hasOwnProperty.call(req.body ?? {}, "authorNote");
      const authorNote = hasAuthorNote ? req.body.authorNote : undefined;
      if (!validAudioId(storyId) || (chapterId != null && !validAudioId(chapterId))
        || typeof title !== "string" || !title.trim() || title.length > 200
        || typeof content !== "string" || stripImageMarkers(content).trim().length < 50 || content.length > 500_000
        || (hasAuthorNote && (typeof authorNote !== "string" || authorNote.length > 2000))) {
        res.status(400).json({ error: "Geçerli bir başlık ve en az 50 karakterlik bölüm metni gerekli." }); return;
      }
      const wordCount = stripImageMarkers(content).trim().split(/\s+/).length;
      if (isPaid === true && (!CHAPTER_PRICES.includes(price) || wordCount < MIN_PAID_WORDS)) {
        res.status(400).json({ error: `Ücretli bölüm en az ${MIN_PAID_WORDS} kelime olmalı ve listedeki fiyatlardan biri seçilmeli.` }); return;
      }
      const db = services.db();
      const storyRef = db.collection("stories").doc(storyId);
      const chapterRef = chapterId ? db.collection("chapters").doc(chapterId) : db.collection("chapters").doc();
      const paidRef = db.collection("paidChapterContent").doc(chapterRef.id);
      const authorAccountRef = db.collection("authorAccounts").doc(uid);
      const outcome = await db.runTransaction(async tx => {
        const [profileSnap, storySnap, chapterSnap, paidSnap, authorSnap] = await Promise.all([
          tx.get(db.collection("users").doc(uid)), tx.get(storyRef), tx.get(chapterRef),
          tx.get(paidRef), tx.get(authorAccountRef),
        ]);
        const profile = profileSnap.data(), story = storySnap.data(), chapter = chapterSnap.data();
        if (!profile || profile.banned || profile.isBanned || profile.isFrozen || profile.accountDeletionPending
          || !story || story.authorId !== uid || (chapterId && (!chapter || chapter.storyId !== storyId))) {
          return { denied: true as const };
        }
        // Old apps only hold the preview of a paid chapter; never let them overwrite the full text.
        if (paidSnap.exists && typeof isPaid !== "boolean") return { denied: false as const, blocked: "Bu ücretli bölümü düzenlemek için uygulamayı güncelle." };
        if (isPaid === true && authorSnap.data()?.status !== "approved") return { denied: false as const, blocked: "Ücretli bölüm için yazarlık onayı gerekli." };
        if (isPaid === true && authorSnap.data()?.agreementVersion !== AGREEMENT_VERSION) {
          return { denied: false as const, blocked: "Ücretli bölüm yayımlamak için güncel gelir paylaşımı sözleşmesini kabul et." };
        }
        // The server, never the client, decides publication status.
        const storedAuthorNote = hasAuthorNote
          ? authorNote.trim()
          : String(paidSnap.data()?.authorNote ?? chapter?.authorNote ?? "");
        const moderationText = [stripImageMarkers(content), storedAuthorNote].filter(Boolean).join("\n\n");
        const moderation = moderateTextContent(moderationText, story.contentLanguage ?? "tr");
        if (moderation.action === "rejected") return { denied: false as const, ...moderation };
        const status = moderation.action === "approved" ? "published" : "pending_review";
        if (status === "published" && isPaid === true && !Number.isSafeInteger(authorSnap.data()?.cohortPosition)) {
          await assignPaidAuthorCohortPosition(db, tx, uid, authorSnap.data());
        }
        if (isPaid === true) tx.set(paidRef, { storyId, authorUid: uid, content, authorNote: storedAuthorNote, price });
        else if (paidSnap.exists) tx.delete(paidRef);
        tx.set(chapterRef, {
          title: title.trim(), content: isPaid === true ? teaserOf(content) : content, storyId, status,
          authorNote: isPaid === true ? "" : storedAuthorNote,
          wordCount,
          isPaid: isPaid === true, price: isPaid === true ? price : 0, moderationCategories: moderation.categories,
          updatedAt: FieldValue.serverTimestamp(),
          ...(!chapterSnap.exists ? {
            order: Number.isSafeInteger(order) && order > 0 ? order : 1,
            readCount: 0, createdAt: FieldValue.serverTimestamp(),
          } : {}),
        }, { merge: true });
        tx.update(storyRef, {
          ...(status === "published" ? { status: "published" } : {}),
          updatedAt: FieldValue.serverTimestamp(),
          ...(status === "published" && story.status !== "published" && story.status !== "completed" && !story.publishedAt
            ? { publishedAt: FieldValue.serverTimestamp() }
            : {}),
          ...(!chapterSnap.exists ? { chapterCount: FieldValue.increment(1) } : {}),
        });
        return { denied: false as const, ...moderation };
      });
      if (outcome.denied) { res.status(403).json({ error: "Yalnızca kendi kitabındaki bölümleri yayınlayabilirsin." }); return; }
      if ("blocked" in outcome) { res.status(409).json({ error: outcome.blocked }); return; }
      const { denied: _, ...result } = outcome;
      if (result.action === "approved") {
        void dispatchPushEvent(db, "chapters", chapterRef.id, uid)
          .catch(() => req.log.warn("New chapter push delivery failed"));
      }
      res.json({ ...result, chapterId: chapterRef.id });
    } catch (error) {
      req.log.error({ message: error instanceof Error ? error.message : "Unknown publish failure" }, "Chapter publication failed");
      res.status(503).json({ error: "Bölüm kaydedilemedi. Metnin bu ekranda korunuyor; tekrar dene." });
    }
  });
  return router;
}

export default createChapterPublishRouter();
