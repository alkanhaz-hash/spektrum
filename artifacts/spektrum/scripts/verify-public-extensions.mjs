/**
 * Independently verify all twenty books and ALL 200 continuation chapters via
 * the same unauthenticated Firebase client and published-status query as readers.
 */
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, doc, getDoc, getDocs, collection, query, where } from "firebase/firestore";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadExtensions, buildNewChapters, sha256, wordCount } from "../../api-server/scripts/extension-library.mjs";
import { writeExtensionReport } from "../../api-server/scripts/extension-verification-report.mjs";

const directory = fileURLToPath(new URL("../../../generated-artifacts/turkish-extensions/", import.meta.url));
const books = await loadExtensions();
const before = JSON.parse(await readFile(`${directory}/before.json`, "utf8"));
const originalById = new Map(before.books.map(book => [book.storyId, book]));
if (process.env.VITE_FIREBASE_PROJECT_ID !== "spektrum-5c7cc") throw new Error("Yanlış okur Firebase projesi.");
const app = initializeApp({
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  appId: process.env.VITE_FIREBASE_APP_ID,
}, "public-turkish-continuations");
const report = { checkedAt: new Date().toISOString(), totalWords: 0, books: [] };
function check(condition, message) { if (!condition) throw new Error(message); }
try {
  const db = getFirestore(app);
  for (const book of books) {
    const original = originalById.get(book.storyId);
    check(original, `${book.storyId}: önceki canlı envanter eksik.`);
    const storySnapshot = await getDoc(doc(db, "stories", book.storyId));
    const story = storySnapshot.data();
    check(storySnapshot.exists() && story.status === "published" && story.title === book.base.title,
      `${book.storyId}: kitap misafire açık değil veya kimliği değişti.`);
    check(sha256(story.coverUrl) === original.coverSha256, `${book.storyId}: kapak korunmadı.`);
    const result = await getDocs(query(collection(db, "chapters"),
      where("storyId", "==", book.storyId), where("status", "==", "published")));
    const saved = new Map(result.docs.map(snapshot => [snapshot.id, snapshot.data()]));
    check(story.chapterCount === result.size && result.size === book.base.chapterCount + 10,
      `${book.storyId}: okur listesindeki bölüm sayısı gerçek kitap sayacıyla uyuşmuyor.`);
    for (const old of original.chapters) {
      const current = saved.get(old.id);
      check(current?.content === old.content && current.title === old.title && current.order === old.order,
        `${book.storyId}: eski bölüm korunmadı.`);
    }
    const newChapters = [];
    for (const expected of buildNewChapters(book, book.base.chapterCount + 1)) {
      const chapter = saved.get(expected.id);
      const count = wordCount(chapter?.content ?? "");
      check(chapter && chapter.title === expected.title && chapter.order === expected.order &&
        chapter.content === expected.content && chapter.wordCount === count &&
        count >= 500 && count <= 600 && chapter.status === "published" &&
        chapter.isPaid === false && chapter.price === 0,
      `${expected.id}: yeni bölüm tam metin, sıra, uzunluk veya ücretsiz erişim kontrolünden geçmedi.`);
      newChapters.push({
        id: expected.id, title: chapter.title, order: chapter.order,
        wordCount: count, contentSha256: sha256(chapter.content),
        published: true, free: true, guestRead: true,
      });
      report.totalWords += count;
    }
    report.books.push({
      storyId: book.storyId, title: story.title, before: original.chapters.length,
      after: result.size, firstNewOrder: newChapters[0].order,
      lastNewOrder: newChapters.at(-1).order,
      minWords: Math.min(...newChapters.map(chapter => chapter.wordCount)),
      maxWords: Math.max(...newChapters.map(chapter => chapter.wordCount)),
      oldChaptersUnchanged: true, coverUnchanged: true, newChapters,
    });
  }
  check(report.books.length === 20 && report.books.every(book => book.newChapters.length === 10),
    "Tam 20 kitap ve 200 yeni bölüm doğrulanamadı.");
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/public-verification.json`, JSON.stringify(report, null, 2));
  const previewBase = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}/` : undefined;
  if (previewBase) await writeExtensionReport(report, directory, previewBase);
  console.table(report.books.map(book => ({
    kitap: book.title, önce: book.before, sonra: book.after, eklenen: book.newChapters.length,
    kelime: `${book.minWords}–${book.maxWords}`, misafir: "tamamı açık",
  })));
  console.log(`20 kitap, 200 yeni bölüm, ${report.totalWords} kelime; eski metinler ve kapaklar korunmuş. Salt okunur kontrol tamamlandı.`);
} catch (error) {
  console.error(error?.code ? `Misafir denetimi başarısız (${String(error.code)}).` : error.message);
  process.exitCode = 1;
} finally {
  await deleteApp(app);
}
