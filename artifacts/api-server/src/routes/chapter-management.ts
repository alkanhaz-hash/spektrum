import { Router } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { validAudioId } from "../lib/chapter-audio-core";

export function createChapterManagementRouter(services = { auth: adminAuth, db: adminDb }) {
  const router = Router();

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
