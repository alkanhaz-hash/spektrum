/**
 * Explicit, cover-only repair for the 30 author-consented seed books.
 * Never queries users, writes chapters, uploads to disabled Storage or changes billing.
 */
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, deleteApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { writeReport } from "./cover-refresh-report.mjs";
import { PROJECT, RECEIPT, ENGLISH_SEED, ROOT, targets, checkArgs, coverDataUrl, decodeCover,
  sha256, check, assertOwnership, assertOriginalCover, assertUnchangedCover, protectedStoryHash,
  chapterHash } from "./cover-refresh-core.mjs";

async function localCovers(books) {
  const manifest = JSON.parse(await readFile(`${ROOT}/manifest.json`, "utf8"));
  check(manifest.length === 30 && new Set(manifest.map(row => row.id)).size === 30, "Thirty unique covers are required.");
  return Promise.all(books.map(async book => {
    const row = manifest.find(item => item.id === book.id);
    check(row?.title === book.title && row.output === `${ROOT}/${book.id}.webp`, "Cover manifest identity mismatch.");
    const bytes = await readFile(row.output);
    check(sha256(bytes) === row.sha256, "Cover changed after visual review.");
    const url = coverDataUrl(bytes);
    const dimensions = execFileSync("magick", ["identify", "-format", "%wx%h", row.output], { encoding: "utf8" });
    check(dimensions === "600x900", "Unexpected image dimensions.");
    const originalBytes = await readFile(book.originalFile);
    check(sha256(originalBytes) === row.originalSha256, "Recovered source artwork changed.");
    return { book, bytes, url, originalBytes, hash: row.sha256 };
  }));
}

async function readSources(db, books) {
  const seedIds = [...new Set(books.map(book => book.seedId))];
  const refs = seedIds.map(seedId => db.doc(`privateSeedRuns/${seedId}`));
  const snapshots = await db.getAll(...refs);
  const bySeed = Object.fromEntries(seedIds.map((seedId, i) => [seedId, snapshots[i].data()]));
  const first = bySeed["spektrum-launch-library"];
  const storyRefs = books.map(book => db.doc(`stories/${book.id}`));
  const stories = await db.getAll(...storyRefs);
  books.forEach((book, i) => assertOwnership(book, stories[i].data(), bySeed[book.seedId], first));
  check(bySeed[ENGLISH_SEED].assignments.length === 10, "English publication receipt is incomplete.");
  return { refs, snapshots, bySeed, storyRefs, stories };
}

async function originalChapters(db, book) {
  const chapters = await db.collection("chapters").where("storyId", "==", book.id).get();
  check(!chapters.empty, "A source book has no chapters.");
  return chapters.docs.map(chapter => ({ id: chapter.id, sha256: chapterHash(chapter.data()) }));
}

async function verify(db, books, receipt, base) {
  check(receipt?.status === "complete" && receipt.records?.length === 30, "Cover refresh is not published.");
  check(new Set(receipt.records.map(row => row.storyId)).size === 30, "Duplicate cover receipt records.");
  const state = await readSources(db, books);
  const rows = [];
  for (const [i, book] of books.entries()) {
    const record = receipt.records.find(row => row.storyId === book.id);
    check(record, "A book is missing from the cover refresh receipt.");
    const story = state.stories[i].data();
    const bytes = decodeCover(story.coverUrl);
    check(sha256(bytes) === record.coverSha256 && !story.coverStoragePath, "Stored cover failed verification.");
    const dimensions = execFileSync("magick", ["identify", "-format", "%wx%h", "-"], {
      input: bytes, encoding: "utf8",
    });
    check(dimensions === "600x900", "Stored image dimensions differ.");
    check(protectedStoryHash(story) === record.protectedStoryHash, "Non-cover book fields changed.");
    const chapters = await db.getAll(...record.chapters.map(row => db.doc(`chapters/${row.id}`)));
    chapters.forEach((chapter, n) => check(chapter.exists && chapterHash(chapter.data()) === record.chapters[n].sha256,
      "An existing chapter differs from its pre-refresh content."));
    rows.push({ book, story, bytes, hash: record.coverSha256 });
  }
  await writeReport(rows, base);
  console.table(rows.map(({book, bytes}) => ({ kitap:book.title, dil:book.language, kapak:"doğrulandı", KB:Math.round(bytes.length/1024) })));
  console.log("Verified 30 live cover records and preserved book metadata/chapter content.");
}

export async function main(args = process.argv.slice(2)) {
  const { mode, reportBase } = checkArgs(args);
  const books = await targets();
  let account;
  try { account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? ""); }
  catch { throw new Error("Firebase service account is missing or invalid; secret not displayed."); }
  check(account.project_id === PROJECT && process.env.VITE_FIREBASE_PROJECT_ID === PROJECT, "Firebase project mismatch.");
  const app = initializeApp({ credential: cert(account), projectId: PROJECT }, "refresh-seed-covers");
  try {
    const db = getFirestore(app);
    const ref = db.doc(`privateSeedRuns/${RECEIPT}`);
    const prior = await ref.get();
    if (prior.exists) {
      await verify(db, books, prior.data(), reportBase);
      console.log("Already applied; no writes repeated.");
      return;
    }
    check(mode !== "verify", "Cover refresh has not been applied.");
    const covers = await localCovers(books);
    const state = await readSources(db, books);
    const chapterRecords = [];
    for (const [i, book] of books.entries()) {
      assertOriginalCover(book, state.stories[i].data(), covers[i].originalBytes);
      chapterRecords.push(await originalChapters(db, book));
    }
    console.log("Read-only preflight passed: 30 authorized books, exact previous artwork, 30 small reviewed covers.");
    if (mode !== "apply") { console.log("No live writes performed."); return; }
    const digest = sha256(JSON.stringify(covers.map(row => [row.book.id, row.hash])));
    await db.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.exists) {
        check(existing.data().digest === digest && existing.data().status === "complete", "A different refresh already exists.");
        return;
      }
      const current = await tx.getAll(...state.storyRefs, ...state.refs);
      state.refs.forEach((_, i) => check(current[30+i].updateTime.isEqual(state.snapshots[i].updateTime),
        "A source publication receipt changed."));
      books.forEach((book, i) => {
        const story = current[i].data();
        assertOwnership(book, story, state.bySeed[book.seedId], state.bySeed["spektrum-launch-library"]);
        assertUnchangedCover(story, state.stories[i].data());
        check(protectedStoryHash(story) === protectedStoryHash(state.stories[i].data()), "Book metadata changed during refresh.");
      });
      // Only these two cover fields are touched. No timestamps, counters, profiles or chapters.
      covers.forEach((cover, i) => tx.update(state.storyRefs[i], {
        coverUrl: cover.url, coverStoragePath: FieldValue.delete(),
      }));
      tx.create(ref, {
        status:"complete", digest, createdAt:FieldValue.serverTimestamp(),
        delivery:"embedded-webp", authorConsentConfirmed:true,
        records:covers.map((cover, i) => ({
          storyId:cover.book.id, coverSha256:cover.hash, originalCoverUrlSha256:sha256(state.stories[i].data().coverUrl),
          originalArtworkSha256:sha256(cover.originalBytes),
          protectedStoryHash:protectedStoryHash(current[i].data()),
          chapters:chapterRecords[i],
        })),
      });
    });
    await verify(db, books, (await ref.get()).data(), reportBase);
    console.log("Published 10 realistic English covers and restored 20 Turkish covers. No Storage upload or billing change.");
  } finally { await deleteApp(app); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error?.code ? `Cover refresh failed (${String(error.code)}); sensitive details omitted.` :
      (error?.cause || error instanceof TypeError ? "Image or network operation failed; sensitive details omitted." : error.message));
    process.exitCode = 1;
  });
}
