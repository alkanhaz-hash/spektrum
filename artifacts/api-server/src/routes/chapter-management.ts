import { Router } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { validAudioId } from "../lib/chapter-audio-core";
import { AGREEMENT_VERSION } from "../lib/monetization-config";
import { assignPaidAuthorCohortPosition, isStaff } from "../lib/monetization";
import { dispatchPushEvent } from "../lib/push-events";

export function createChapterManagementRouter(services = { auth: adminAuth, db: adminDb }) {
  const router = Router();

  router.post("/chapters/:chapterId/moderate", async (req, res) => {
    try {
      const bearer = req.headers.authorization;
      if (!bearer?.startsWith("Bearer ")) {
        res.status(401).json({ error: "İşlem için giriş yapmalısın." });
        return;
      }
      let uid: string;
      try {
        const token = await services.auth().verifyIdToken(bearer.slice(7), true);
        if (token.accountDeletionPending || token.firebase?.sign_in_provider === "anonymous") throw new Error("inactive");
        uid = token.uid;
      } catch {
        res.status(401).json({ error: "Oturumunu yenileyip tekrar dene." });
        return;
      }

      const chapterId = String(req.params.chapterId);
      const decision = req.body?.decision;
      const categories = req.body?.categories;
      if (!validAudioId(chapterId) || !["published", "rejected"].includes(decision)
        || (categories !== undefined && (!Array.isArray(categories) || categories.length > 20
          || categories.some((category: unknown) => typeof category !== "string" || category.length > 80)))) {
        res.status(400).json({ error: "Geçersiz moderasyon isteği." });
        return;
      }

      const db = services.db();
      const chapterRef = db.collection("chapters").doc(chapterId);
      const result = await db.runTransaction(async tx => {
        const chapterSnap = await tx.get(chapterRef);
        if (!chapterSnap.exists) return "missing" as const;
        const chapter = chapterSnap.data()!;
        const storyId = String(chapter.storyId ?? "");
        if (!validAudioId(storyId)) return "not-pending" as const;
        const storyRef = db.collection("stories").doc(storyId);
        const [storySnap, moderatorSnap] = await Promise.all([
          tx.get(storyRef),
          tx.get(db.collection("users").doc(uid)),
        ]);
        const story = storySnap.data();
        const moderator = moderatorSnap.data();
        if (!story || typeof story.authorId !== "string" || !story.authorId) return "not-pending" as const;
        const authorAccountSnap = await tx.get(db.collection("authorAccounts").doc(story.authorId));
        const authorAccount = authorAccountSnap.data();
        if (chapter.status !== "pending_review") return "not-pending" as const;
        if (!isStaff(moderator)) return "forbidden" as const;

        let paidSnap;
        if (decision === "published" && chapter.isPaid === true) {
          paidSnap = await tx.get(db.collection("paidChapterContent").doc(chapterId));
          if (!paidSnap.exists || paidSnap.data()?.authorUid !== story.authorId) return "invalid-paid" as const;
          if (authorAccount?.status !== "approved" || authorAccount?.agreementVersion !== AGREEMENT_VERSION) {
            return "author-terms" as const;
          }
          if (!Number.isSafeInteger(authorAccount?.cohortPosition)) {
            await assignPaidAuthorCohortPosition(db, tx, String(story.authorId), authorAccount);
          }
        }

        tx.update(chapterRef, {
          status: decision,
          ...(categories ? { moderationCategories: categories } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (decision === "published") {
          tx.update(storyRef, {
            status: story.status === "completed" ? "completed" : "published",
            ...(!story.publishedAt ? { publishedAt: FieldValue.serverTimestamp() } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return "updated" as const;
      });

      if (result === "missing") {
        res.status(404).json({ error: "Bölüm bulunamadı." });
        return;
      }
      if (result === "forbidden") {
        res.status(403).json({ error: "Bu işlem yalnızca moderatörlere açıktır." });
        return;
      }
      if (result === "not-pending") {
        res.status(409).json({ error: "Bu bölüm artık inceleme beklemiyor." });
        return;
      }
      if (result === "invalid-paid") {
        res.status(409).json({ error: "Ücretli bölüm içeriği doğrulanamadı; yayımlanmadı." });
        return;
      }
      if (result === "author-terms") {
        res.status(409).json({ error: "Yazarın güncel gelir paylaşımı sözleşmesini kabul etmesi gerekiyor." });
        return;
      }
      if (decision === "published") {
        void dispatchPushEvent(db, "chapters", chapterId, uid)
          .catch(() => req.log.warn("Moderated chapter push delivery failed"));
      }
      res.json({ ok: true });
    } catch (error) {
      req.log.error({ message: error instanceof Error ? error.message : "Unknown chapter moderation failure" }, "Chapter moderation failed");
      res.status(503).json({ error: "Bölüm moderasyon işlemi tamamlanamadı." });
    }
  });

  router.delete("/chapters/:chapterId", async (req, res) => {
    try {
      const bearer = req.headers.authorization;
      if (!bearer?.startsWith("Bearer ")) {
        res.status(401).json({ error: "Bölüm silmek için giriş yapmalısın." });
        return;
      }

      let uid: string;
      try {
        const token = await services.auth().verifyIdToken(bearer.slice(7), true);
        if (token.accountDeletionPending || token.firebase?.sign_in_provider === "anonymous") throw new Error("inactive");
        uid = token.uid;
      } catch {
        res.status(401).json({ error: "Oturumunu yenileyip tekrar dene." });
        return;
      }

      const chapterId = String(req.params.chapterId);
      if (!validAudioId(chapterId)) {
        res.status(404).json({ error: "Bölüm bulunamadı." });
        return;
      }

      const db = services.db();
      const chapterRef = db.collection("chapters").doc(chapterId);
      const result = await db.runTransaction(async (tx) => {
        const chapterSnap = await tx.get(chapterRef);
        if (!chapterSnap.exists) return "missing" as const;
        const chapter = chapterSnap.data()!;
        const storyRef = db.collection("stories").doc(String(chapter.storyId ?? ""));
        const [storySnap, profileSnap] = await Promise.all([
          tx.get(storyRef),
          tx.get(db.collection("users").doc(uid)),
        ]);
        const story = storySnap.data();
        const profile = profileSnap.data();
        if (!profile || profile.banned || profile.isBanned || profile.isFrozen || profile.accountDeletionPending) {
          return "inactive" as const;
        }
        if (!story || story.authorId !== uid) return "forbidden" as const;
        if (chapter.status === "deleted") return "deleted" as const;

        const currentCount = Number(story.chapterCount ?? 0);
        tx.update(chapterRef, {
          status: "deleted",
          content: "",
          authorNote: "",
          isPaid: false,
          price: 0,
          deletedAt: FieldValue.serverTimestamp(),
          deletedBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.delete(db.collection("paidChapterContent").doc(chapterId));
        tx.update(storyRef, {
          chapterCount: Math.max(0, Number.isFinite(currentCount) ? currentCount - 1 : 0),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return "deleted" as const;
      });

      if (result === "missing") {
        res.status(404).json({ error: "Bölüm bulunamadı." });
        return;
      }
      if (result === "inactive") {
        res.status(403).json({ error: "Hesabın bu işlem için etkin değil." });
        return;
      }
      if (result === "forbidden") {
        res.status(403).json({ error: "Yalnızca kendi hikayendeki bölümleri silebilirsin." });
        return;
      }
      res.sendStatus(204);
    } catch (error) {
      req.log.error({ message: error instanceof Error ? error.message : "Unknown chapter deletion failure" }, "Chapter deletion failed");
      res.status(503).json({ error: "Bölüm silinemedi. Lütfen tekrar dene." });
    }
  });

  return router;
}

export default createChapterManagementRouter();
