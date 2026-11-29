/**
 * Adds ten free continuation chapters to the twenty books in the two
 * author-consented SPEKTRUM seed receipts. Read-only unless --apply is explicit.
 * Existing chapters, covers, book titles, and author assignments are never
 * rewritten; only the displayed chapterCount, new chapter documents, and one
 * private idempotency receipt are written atomically.
 */
import { initializeApp, cert, deleteApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import {
  EXPECTED_BOOKS,
  EXTENSION_ID,
  SEED_RECEIPTS,
  buildNewChapters,
  loadExtensions,
  sha256,
} from "./extension-library.mjs";

const PROJECT = "spektrum-5c7cc";
const REVISION_ID = "spektrum-genre-separated-library";
const RECEIPT_PATH = `privateSeedRuns/${EXTENSION_ID}`;
const MODERATION_FILE = fileURLToPath(new URL("../../../generated-artifacts/turkish-extensions/moderation.json", import.meta.url));

export function protectedStoryHash(story) {
  const mutable = new Set(["chapterCount", "updatedAt", "readCount", "likeCount", "commentCount"]);
  return sha256(JSON.stringify(Object.fromEntries(
    Object.entries(story).filter(([key]) => !mutable.has(key)).sort(([a], [b]) => a.localeCompare(b)),
  )));
}

export function assertModeration(review, digest) {
  if (!review || review.contentDigest !== digest || review.status !== "approved" ||
      review.results?.length !== 200 || new Set(review.results.map(item => item.id)).size !== 200 ||
      review.results.some(item => item.flagged !== false || item.categories?.length !== 0)) {
    throw new Error("200 güncel bölümün içerik denetimi eksik veya onaysız; yayın durduruldu.");
  }
}

export function checkArgs(args) {
  const modes = args.filter(arg => ["--check", "--verify", "--apply"].includes(arg));
  if (modes.length > 1 || args.some(arg =>
    !["--check", "--verify", "--apply", "--confirm-author-consent", `--confirm-project=${PROJECT}`].includes(arg))) {
    throw new Error("Komut seçenekleri geçersiz.");
  }
  if (args.includes("--apply") &&
      (!args.includes("--confirm-author-consent") || !args.includes(`--confirm-project=${PROJECT}`))) {
    throw new Error("--apply için yazar izni ve doğru Firebase projesi açıkça onaylanmalı.");
  }
  if (args.includes("--verify") && !args.includes(`--confirm-project=${PROJECT}`)) {
    throw new Error("--verify için okunacak Firebase projesi açıkça belirtilmeli.");
  }
  return { mode: modes[0] ?? "dry-run" };
}

function sameArray(a, b) {
  return Array.isArray(a) && a.length === b.length && a.every((value, index) => value === b[index]);
}

export function assertReceipt(receipt, seedId) {
  const data = receipt?.data?.();
  if (!receipt?.exists || data.status !== "complete" || data.authorConsentConfirmed !== true ||
      !Array.isArray(data.assignments) || data.assignments.length !== 10) {
    throw new Error(`${seedId}: izinli ve tamamlanmış seed makbuzu doğrulanamadı.`);
  }
  const expected = SEED_RECEIPTS[seedId];
  const ids = data.assignments.map(item => item.storyId);
  if (!sameArray(ids, expected) || new Set(data.assignments.map(item => item.authorId)).size !== 10) {
    throw new Error(`${seedId}: kitap/yazar eşlemesi izinli seed listesiyle uyuşmuyor.`);
  }
  return data;
}

export function assertBookIdentity(book, seedId, assignment, story) {
  if (!story || story.authorId !== assignment.authorId || story.seedCollection !== seedId ||
      story.status !== "published" || !Number.isSafeInteger(story.chapterCount)) {
    throw new Error(`${book.storyId}: seed makbuzundaki kitap/yazar kimliği doğrulanamadı.`);
  }
  // Seed receipts preserve the original title, while the approved genre revision
  // intentionally changed four titles. Bind by immutable story ID, author ID,
  // and seedCollection; preserve the current title without rewriting it.
  if (story.title !== book.base.title || story.chapterCount !== book.base.chapterCount) {
    throw new Error(`${book.storyId}: kitap adı veya bölüm sayısı içerik yazıldıktan sonra değişmiş; güvenle durduruldu.`);
  }
}

export function assertExistingChapters(book, snapshots) {
  if (snapshots.length !== book.base.chapterCount ||
      snapshots.some((snapshot, index) => !snapshot?.exists)) {
    throw new Error(`${book.storyId}: mevcut bölümlerin tamamı okunamadı.`);
  }
  const chapters = snapshots.map(snapshot => snapshot.data());
  if (chapters.some((chapter, index) => {
    return chapter.storyId !== book.storyId || chapter.order !== index + 1 ||
      chapter.status !== "published";
  })) {
    throw new Error(`${book.storyId}: eski bölüm sırası veya yayın durumu değişmiş.`);
  }
  const existingDigest = sha256(JSON.stringify(snapshots.map((snapshot, index) => ({
    id: snapshot.id,
    title: chapters[index].title,
    content: chapters[index].content,
    order: chapters[index].order,
  }))));
  if (existingDigest !== book.base.existingChaptersSha256) {
    throw new Error(`${book.storyId}: önceki bölümler içerik paketi hazırlanırken değişmiş.`);
  }
  const last = chapters.at(-1);
  const lastSnapshot = snapshots.at(-1);
  if (lastSnapshot.id !== book.base.lastChapterId || last.title !== book.base.lastChapterTitle ||
      sha256(last.content) !== book.base.lastChapterSha256) {
    throw new Error(`${book.storyId}: son eski bölüm değişmiş; devam metni güvenle eşleştirilemedi.`);
  }
  return chapters;
}

async function readSeedState(db, books, auth) {
  const seedIds = Object.keys(SEED_RECEIPTS);
  const receipts = await db.getAll(...seedIds.map(id => db.doc(`privateSeedRuns/${id}`)));
  const receiptData = new Map(seedIds.map((id, index) => [id, assertReceipt(receipts[index], id)]));

  const firstAuthors = new Set(receiptData.get(seedIds[0]).assignments.map(item => item.authorId));
  const secondAuthors = new Set(receiptData.get(seedIds[1]).assignments.map(item => item.authorId));
  if (firstAuthors.size !== 10 || secondAuthors.size !== 10 ||
      [...firstAuthors].some(authorId => !secondAuthors.has(authorId))) {
    throw new Error("İki seed koleksiyonu aynı on izinli yazara ait değil.");
  }

  const revision = await db.doc(`privateSeedRuns/${REVISION_ID}`).get();
  const secondReceipt = receiptData.get(seedIds[1]);
  if (!revision.exists || revision.data().status !== "complete" ||
      revision.data().sourceDigest !== secondReceipt.contentDigest ||
      !Array.isArray(revision.data().backup) || revision.data().backup.length !== 70) {
    throw new Error("İkinci koleksiyonun onaylı tür güncellemesi makbuzu doğrulanamadı.");
  }

  const assignments = new Map();
  for (const seedId of seedIds) {
    for (const assignment of receiptData.get(seedId).assignments) {
      if (assignments.has(assignment.storyId)) throw new Error("Aynı kitap iki izinli makbuzda bulundu.");
      assignments.set(assignment.storyId, { ...assignment, seedId });
    }
  }
  if (assignments.size !== EXPECTED_BOOKS.length ||
      books.some(book => assignments.get(book.storyId)?.seedId !== book.seedId)) {
    throw new Error("İçerik paketleri iki eski izinli seed koleksiyonuyla uyuşmuyor.");
  }

  const storyRefs = books.map(book => db.doc(`stories/${book.storyId}`));
  const stories = await db.getAll(...storyRefs);
  const authorIds = [...firstAuthors];
  const authorRefs = authorIds.map(id => db.doc(`users/${id}`));
  const profiles = await db.getAll(...authorRefs);
  const byAuthor = new Map(authorIds.map((id, index) => [id, profiles[index]]));
  if (profiles.some(profile => !profile.exists || profile.data().banned ||
      profile.data().accountFrozen || profile.data().accountDeletionPending)) {
    throw new Error("İzinli yazarlardan biri devre dışı veya silinme sürecinde.");
  }

  const authResults = await auth.getUsers(authorIds.map(uid => ({ uid })));
  if (authResults.users.length !== 10 || authResults.notFound.length ||
      authResults.users.some(user => user.disabled || !user.providerData.length ||
        user.customClaims?.accountDeletionPending === true)) {
    throw new Error("On etkin ve kayıtlı yazar hesabı doğrulanamadı.");
  }

  const chaptersByBook = new Map();
  for (const [index, book] of books.entries()) {
    const assignment = assignments.get(book.storyId);
    const storySnapshot = stories[index];
    if (!storySnapshot.exists) throw new Error(`${book.storyId}: izinli kitap kaydı bulunamadı.`);
    assertBookIdentity(book, book.seedId, assignment, storySnapshot.data());
    if (!byAuthor.get(assignment.authorId)?.exists) {
      throw new Error(`${book.storyId}: atanan yazar hesabı bulunamadı.`);
    }
    // Query the full story inventory, not only deterministic seed IDs: a user
    // may have added an extra chapter with an auto-generated document ID.
    const oldInventory = await db.collection("chapters").where("storyId", "==", book.storyId).get();
    const oldSnapshots = [...oldInventory.docs].sort((a, b) => a.data().order - b.data().order);
    const chapters = assertExistingChapters(book, oldSnapshots);
    chaptersByBook.set(book.storyId, chapters);
  }
  const newRefs = books.flatMap(book => buildNewChapters(book, book.base.chapterCount + 1)
    .map(chapter => db.doc(`chapters/${chapter.id}`)));
  const newSnapshots = await db.getAll(...newRefs);
  if (newSnapshots.some(snapshot => snapshot.exists)) {
    throw new Error("Yeni bölüm kimliklerinden biri zaten kullanımda; hiçbir kayıt değişmedi.");
  }
  return { assignments, receiptData, stories, chaptersByBook };
}

export async function verifyWritten(db, books, digest) {
  const receipt = await db.doc(RECEIPT_PATH).get();
  if (!receipt.exists || receipt.data().status !== "complete" || receipt.data().contentDigest !== digest ||
      receipt.data().assignments?.length !== books.length) {
    throw new Error("Yeni bölümlerin yazım makbuzu eksik veya içerik paketiyle uyuşmuyor.");
  }
  const savedAssignments = new Map(receipt.data().assignments.map(item => [item.storyId, item]));
  if (savedAssignments.size !== books.length) throw new Error("Yazım makbuzunda yinelenen kitap kaydı var.");
  const sourceIds = Object.keys(SEED_RECEIPTS);
  const sourceReceipts = await db.getAll(...sourceIds.map(id => db.doc(`privateSeedRuns/${id}`)));
  const sourceData = new Map(sourceIds.map((id, index) => [id, assertReceipt(sourceReceipts[index], id)]));
  const refs = books.flatMap(book => [
    db.doc(`stories/${book.storyId}`),
    ...Array.from({ length: book.base.chapterCount }, (_, index) =>
      db.doc(`chapters/${book.storyId}_chapter_${index + 1}`)),
    ...buildNewChapters(book, book.base.chapterCount + 1)
      .map(chapter => db.doc(`chapters/${chapter.id}`)),
  ]);
  const saved = await db.getAll(...refs);
  let cursor = 0;
  for (const book of books) {
    const storySnapshot = saved[cursor++];
    const story = storySnapshot.data();
    const assignment = sourceData.get(book.seedId).assignments.find(item => item.storyId === book.storyId);
    const writtenAssignment = savedAssignments.get(book.storyId);
    if (!storySnapshot.exists || !assignment || !writtenAssignment ||
        story.authorId !== assignment.authorId || story.seedCollection !== book.seedId ||
        story.title !== book.base.title || story.status !== "published" ||
        writtenAssignment.authorId !== assignment.authorId ||
        writtenAssignment.seedId !== book.seedId ||
        writtenAssignment.titleAtWrite !== book.base.title ||
        writtenAssignment.chapterCountBefore !== book.base.chapterCount ||
        writtenAssignment.firstNewOrder !== book.base.chapterCount + 1 ||
        writtenAssignment.lastNewOrder !== book.base.chapterCount + 10 ||
        !Number.isSafeInteger(story.chapterCount) || story.chapterCount < book.base.chapterCount + 10) {
      throw new Error(`${book.storyId}: kitap/yazar makbuzu veya bölüm sayacı yazım sonrası uyuşmuyor.`);
    }
    if (!writtenAssignment.protectedStorySha256 ||
        protectedStoryHash(story) !== writtenAssignment.protectedStorySha256) {
      throw new Error(`${book.storyId}: korunması gereken kitap bilgileri veya kapak değişti.`);
    }
    const oldSnapshots = saved.slice(cursor, cursor += book.base.chapterCount);
    assertExistingChapters(book, oldSnapshots);
    const newChapters = buildNewChapters(book, book.base.chapterCount + 1);
    for (const expected of newChapters) {
      const snapshot = saved[cursor++];
      const actual = snapshot.data();
      if (!snapshot.exists || snapshot.id !== expected.id || actual.storyId !== book.storyId ||
          actual.order !== expected.order || actual.title !== expected.title ||
          actual.content !== expected.content || actual.wordCount !== expected.wordCount ||
          actual.status !== "published" || actual.isPaid !== false || actual.price !== 0) {
        throw new Error(`${book.storyId}: yeni bölüm canlı okumada beklenen içerikle uyuşmuyor.`);
      }
    }
  }
  return { books: books.length, chapters: books.length * 10 };
}

async function applyExtension(db, books, digest) {
  const receiptRef = db.doc(RECEIPT_PATH);
  const seedIds = Object.keys(SEED_RECEIPTS);
  const seedRefs = seedIds.map(id => db.doc(`privateSeedRuns/${id}`));
  const assignmentMap = new Map();
  const allAuthors = new Set();
  for (const seedId of seedIds) {
    const receipt = await db.doc(`privateSeedRuns/${seedId}`).get();
    const data = assertReceipt(receipt, seedId);
    for (const item of data.assignments) {
      assignmentMap.set(item.storyId, { ...item, seedId });
      allAuthors.add(item.authorId);
    }
  }
  const storyRefs = books.map(book => db.doc(`stories/${book.storyId}`));
  const userRefs = [...allAuthors].map(id => db.doc(`users/${id}`));
  const newChapterRefs = books.flatMap(book =>
    buildNewChapters(book, book.base.chapterCount + 1).map(chapter => db.doc(`chapters/${chapter.id}`)));
  const revisionRef = db.doc(`privateSeedRuns/${REVISION_ID}`);

  await db.runTransaction(async transaction => {
    const existingReceipt = await transaction.get(receiptRef);
    if (existingReceipt.exists) {
      const data = existingReceipt.data();
      if (data.status !== "complete" || data.contentDigest !== digest) {
        throw new Error("Farklı veya yarım kalmış bölüm genişletme makbuzu var; üzerine yazılmadı.");
      }
      return;
    }
    const snapshots = await transaction.getAll(
      ...seedRefs, revisionRef, ...storyRefs, ...newChapterRefs, ...userRefs,
    );
    const oldInventories = await Promise.all(books.map(book =>
      transaction.get(db.collection("chapters").where("storyId", "==", book.storyId))));
    let offset = 0;
    const seedSnapshots = snapshots.slice(offset, offset += seedRefs.length);
    const seedData = new Map(seedIds.map((id, index) => [id, assertReceipt(seedSnapshots[index], id)]));
    const revision = snapshots[offset++];
    if (!revision.exists || revision.data().status !== "complete" ||
        revision.data().sourceDigest !== seedData.get(seedIds[1]).contentDigest ||
        !Array.isArray(revision.data().backup) || revision.data().backup.length !== 70) {
      throw new Error("Tür güncelleme makbuzu işlem sırasında değişti.");
    }
    const currentStories = snapshots.slice(offset, offset += storyRefs.length);
    const currentNewChapters = snapshots.slice(offset, offset += newChapterRefs.length);
    const currentUsers = snapshots.slice(offset, offset + userRefs.length);
    if (currentNewChapters.some(snapshot => snapshot.exists)) {
      throw new Error("Yeni bölüm kimliklerinden biri zaten kullanılıyor; kayıt yapılmadı.");
    }
    if (currentUsers.some(snapshot => !snapshot.exists || snapshot.data().banned ||
        snapshot.data().accountFrozen || snapshot.data().accountDeletionPending)) {
      throw new Error("İzinli yazar hesabı işlem sırasında değişti.");
    }

    for (const [index, book] of books.entries()) {
      const assignment = assignmentMap.get(book.storyId);
      const currentAssignment = seedData.get(book.seedId)?.assignments
        .find(item => item.storyId === book.storyId);
      if (!assignment || !currentAssignment || assignment.authorId !== currentAssignment.authorId ||
          assignment.seedId !== book.seedId) {
        throw new Error(`${book.storyId}: seed yazarı işlem sırasında değişti.`);
      }
      const storySnapshot = currentStories[index];
      if (!storySnapshot.exists) throw new Error(`${book.storyId}: kitap işlem sırasında silindi.`);
      assertBookIdentity(book, book.seedId, assignment, storySnapshot.data());
      const oldSnapshots = [...oldInventories[index].docs].sort((a, b) => a.data().order - b.data().order);
      assertExistingChapters(book, oldSnapshots);
    }

    let newOffset = 0;
    for (const [index, book] of books.entries()) {
      const firstOrder = book.base.chapterCount + 1;
      const newChapters = buildNewChapters(book, firstOrder);
      for (const chapter of newChapters) {
        const reference = currentNewChapters[newOffset++];
        transaction.create(reference.ref, {
          storyId: chapter.storyId,
          title: chapter.title,
          content: chapter.content,
          order: chapter.order,
          wordCount: chapter.wordCount,
          status: "published",
          readCount: 0,
          isPaid: false,
          price: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      transaction.update(storyRefs[index], {
        chapterCount: book.base.chapterCount + 10,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.create(receiptRef, {
      status: "complete",
      contentDigest: digest,
      assignments: books.map((book, index) => {
        const assignment = assignmentMap.get(book.storyId);
        return {
          storyId: book.storyId,
          seedId: book.seedId,
          authorId: assignment.authorId,
          titleAtWrite: book.base.title,
          chapterCountBefore: book.base.chapterCount,
          firstNewOrder: book.base.chapterCount + 1,
          lastNewOrder: book.base.chapterCount + 10,
          protectedStorySha256: protectedStoryHash(currentStories[index].data()),
        };
      }),
      createdAt: FieldValue.serverTimestamp(),
      moderation: { status: "approved", chapters: 200, contentDigest: digest },
    });
  });
}

async function main() {
  const { mode } = checkArgs(process.argv.slice(2));
  const books = await loadExtensions();
  const digest = sha256(JSON.stringify(books));
  const totalWords = books.reduce((total, book) => total +
    book.chapters.reduce((count, chapter) => count + chapter.content.trim().split(/\s+/u).filter(Boolean).length, 0), 0);
  console.log(`Yerel kontrol: ${books.length} kitap, ${books.length * 10} yeni bölüm, ${totalWords.toLocaleString("tr")} kelime.`);
  if (mode === "--check") {
    console.log("Çevrimdışı içerik ve tekrar kontrolü geçti; Firebase'e bağlanılmadı.");
    return;
  }

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("Firebase hizmet hesabı güvenli Secrets alanında eksik.");
  let account;
  try { account = JSON.parse(raw); }
  catch { throw new Error("Firebase hizmet hesabı biçimi geçersiz; gizli değer gösterilmedi."); }
  const configuredProject = process.env.VITE_FIREBASE_PROJECT_ID;
  if (account.project_id !== PROJECT || (configuredProject && configuredProject !== PROJECT)) {
    throw new Error("Firebase hesabı ve uygulama projesi SPEKTRUM projesiyle eşleşmiyor.");
  }
  const app = initializeApp({ credential: cert(account), projectId: PROJECT }, "extend-seeded-books");
  try {
    const db = getFirestore(app);
    const priorExtension = await db.doc(RECEIPT_PATH).get();
    if (priorExtension.exists) {
      if (priorExtension.data().status !== "complete" || priorExtension.data().contentDigest !== digest) {
        throw new Error("Önceden farklı veya eksik bir bölüm ekleme kaydı var; üzerine yazılmadı.");
      }
      const verified = await verifyWritten(db, books, digest);
      console.log("İçerik daha önce eklenmiş ve canlı kayıtlar doğrulandı:", verified);
      return;
    }
    if (mode === "--verify") throw new Error("Yeni bölümlerin üretim makbuzu henüz bulunmuyor.");
    await readSeedState(db, books, getAuth(app));
    console.log("Salt-okunur makbuz kontrolü geçti: 20 eski kitap, 10 izinli yazar, mevcut bölümler ve yeni kimlikler uygun.");
    console.table(books.map(book => ({
      kitap: book.base.title,
      mevcutBölüm: book.base.chapterCount,
      yeniBölüm: `${book.base.chapterCount + 1}–${book.base.chapterCount + 10}`,
    })));
    if (mode !== "--apply") {
      console.log("Ön kontrol tamamlandı; hiçbir üretim kaydı değiştirilmedi.");
      return;
    }
    const moderation = JSON.parse(await readFile(MODERATION_FILE, "utf8"));
    assertModeration(moderation, digest);
    await applyExtension(db, books, digest);
    const verified = await verifyWritten(db, books, digest);
    console.log("Canlı doğrulama başarılı:", verified);
  } finally {
    await deleteApp(app);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.code
      ? `Firebase işlemi başarısız (${String(error.code)}); gizli ayrıntılar gösterilmedi.`
      : error.message);
    process.exitCode = 1;
  });
}
