/**
 * Read-only inventory of the exact author-consented Turkish seed books.
 * Saves public chapter text for continuity review, never credentials/profiles.
 */
import { initializeApp, cert, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { EXPECTED_BOOKS, CONTENT_DIR, EXTENSION_ID, SEED_RECEIPTS, sha256 } from "./extension-library.mjs";
import { assertReceipt, assertBookIdentity, assertExistingChapters } from "./extend-seeded-books.mjs";

const PROJECT = "spektrum-5c7cc";
const root = "generated-artifacts/turkish-extensions";
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("Firebase hizmet hesabı eksik.");
let account;
try { account = JSON.parse(raw); }
catch { throw new Error("Firebase hizmet hesabı biçimi geçersiz; gizli değer gösterilmedi."); }
if (account.project_id !== PROJECT) throw new Error("Yanlış Firebase projesi.");
const app = initializeApp({ credential: cert(account), projectId: PROJECT }, "extension-readonly-audit");
try {
  const db = getFirestore(app);
  const prior = await db.doc(`privateSeedRuns/${EXTENSION_ID}`).get();
  if (prior.exists) throw new Error("Devam bölümü makbuzu zaten var; eski envanter yeniden oluşturulmadı.");
  const baselines = JSON.parse(await readFile(`${CONTENT_DIR}/baselines.json`, "utf8"));
  const receipts = new Map(await Promise.all(Object.keys(SEED_RECEIPTS).map(async id => [
    id, assertReceipt(await db.doc(`privateSeedRuns/${id}`).get(), id),
  ])));
  const books = await Promise.all(EXPECTED_BOOKS.map(async ({ storyId, seedId }) => {
    const assignment = receipts.get(seedId).assignments.find(item => item.storyId === storyId);
    const storySnapshot = await db.doc(`stories/${storyId}`).get();
    const story = storySnapshot.data();
    const book = { storyId, seedId, base: baselines[storyId] };
    assertBookIdentity(book, seedId, assignment, story);
    const inventory = await db.collection("chapters").where("storyId", "==", storyId).get();
    const snapshots = [...inventory.docs].sort((a, b) => a.data().order - b.data().order);
    assertExistingChapters(book, snapshots);
    return {
      ...book, summary: story.summary, genre: story.genre,
      coverSha256: sha256(story.coverUrl),
      chapters: snapshots.map(snapshot => ({
        id: snapshot.id, title: snapshot.data().title,
        order: snapshot.data().order, content: snapshot.data().content,
      })),
    };
  }));
  await mkdir(root, { recursive: true });
  await writeFile(`${root}/before.json`, JSON.stringify({ checkedAt: new Date().toISOString(), books }, null, 2));
  console.table(books.map(book => ({
    kitap: book.base.title, mevcutBölüm: book.chapters.length, yeniDevam: 0,
  })));
  console.log("20 izinli kitabın eski metinleri canlıdan doğrulandı; üretimde hiçbir kayıt değiştirilmedi.");
} finally {
  await deleteApp(app);
}
