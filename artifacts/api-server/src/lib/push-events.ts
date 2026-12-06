import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { deliver, fanout, type Source } from "@workspace/push-notifications/delivery";
import { hash, PushError } from "@workspace/push-notifications/server";
import { adminAuth } from "./firebase-admin";

/** All recipients and payloads are resolved from independently verified source records. */
export async function dispatchPushEvent(db: Firestore, source: Source, sourceId: string, actor: string) {
  if (process.env.SPEKTRUM_PUSH_DELIVERY_ENABLED !== "true") return;
  const row = (await db.doc(`${source}/${sourceId}`).get()).data();
  if (!row) throw new PushError(404, "Bildirim kaydı bulunamadı.");
  let owner = row.senderId;
  if (source === "inlineComments") owner = row.authorId;
  if (source === "chapters") {
    const story = typeof row.storyId === "string" ? (await db.doc(`stories/${row.storyId}`).get()).data() : null;
    const profile = (await db.doc(`users/${actor}`).get()).data();
    owner = ["admin", "moderator"].includes(profile?.role) ? actor : story?.authorId;
  }
  if (source === "anonymousQuestionsV2") {
    const identity = (await db.doc(`anonymousQuestionIdentities/${sourceId}`).get()).data();
    owner = row.isAnswered ? row.targetUid : identity?.senderUid;
  }
  if (owner !== actor) throw new PushError(403, "Bu bildirim için yetkin yok.");
  const time = row.answeredAt ?? (source === "chapters" ? row.updatedAt : row.createdAt);
  const eventTime = typeof time?.toMillis === "function" ? time.toMillis() : 0;
  if (!eventTime || Date.now() - eventTime > 86400_000 || eventTime > Date.now() + 60_000) return;
  await fanout(db, source, sourceId, eventTime, row.isAnswered === true, async (store, job, created) => {
    const id = hash(`${job.source}:${job.sourceId}:${job.kind}:${job.recipientId}`);
    await deliver(store, getMessaging(adminAuth().app), id, {
      ...job, createdAt: Timestamp.fromMillis(created), expiresAt: Timestamp.fromMillis(created + 86400_000),
    });
  });
}
