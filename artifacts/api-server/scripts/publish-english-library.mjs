/**
 * Trusted operator-only publisher. Default is read-only; never enumerate users.
 * New records, ten profile increments and the receipt commit atomically.
 * Content-addressed covers upload first; retries never overwrite existing art.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeApp, cert, deleteApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { loadEnglishBooks, EXPECTED_SOURCES } from "./english-seed-library.mjs";
import { assertReceipt } from "./extend-seeded-books.mjs";
import { RECEIPT as COVER_REFRESH_RECEIPT, decodeCover } from "./cover-refresh-core.mjs";

export const PROJECT = "spektrum-5c7cc";
export const BUCKET = `${PROJECT}.firebasestorage.app`;
export const SEED_ID = "spektrum-english-three-chapter-library";
const SOURCE_ID = "spektrum-launch-library";
const COVER_DIR = resolve("generated-artifacts/english-book-covers");
const GENRE_MAP = {
  Mystery: "Gizem", "Science Fiction": "Bilim Kurgu", Contemporary: "Dram",
  Fantasy: "Fantastik", Adventure: "Macera", Comedy: "Komedi",
  Romance: "Romantik", "Young Adult": "Gençlik", Drama: "Dram",
};
const PALETTES = [
  ["#102e3a", "#edc788"], ["#142d29", "#a9d2ac"], ["#283548", "#d8b6a3"],
  ["#223c31", "#f1c788"], ["#353d4b", "#d8d9d3"], ["#373d26", "#e8b855"],
  ["#4d303f", "#e9c9ae"], ["#203f4c", "#e9a77c"], ["#30334d", "#ddcbb2"],
  ["#583b2e", "#f0d6a6"],
];
const sha = value => createHash("sha256").update(value).digest("hex");
const xml = value => value.replace(/[&<>"']/gu, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
const requireCondition = (condition, message) => { if (!condition) throw new Error(message); };

export function checkArgs(args) {
  const modes = args.filter(arg => ["--check", "--verify", "--apply"].includes(arg));
  requireCondition(modes.length <= 1 && args.every(arg =>
    ["--check", "--verify", "--apply", "--embedded-covers", "--confirm-author-consent", `--confirm-project=${PROJECT}`].includes(arg)),
  "Invalid publication arguments.");
  if (modes[0] === "--apply") requireCondition(args.includes("--confirm-author-consent") &&
    args.includes(`--confirm-project=${PROJECT}`), "Explicit project and author consent are required.");
  if (modes[0] === "--verify") requireCondition(args.includes(`--confirm-project=${PROJECT}`),
    "Explicit project is required.");
  return modes[0]?.slice(2) ?? "dry-run";
}

export function coverSvg(book, index) {
  const [background, ink] = PALETTES[index];
  const words = book.title.split(" ");
  const lines = [];
  for (const word of words) {
    if (!lines.length || `${lines.at(-1)} ${word}`.length > 17) lines.push(word);
    else lines[lines.length - 1] += ` ${word}`;
  }
  const title = lines.map((line, i) =>
    `<text x="70" y="${190 + i * 70}" font-size="54">${xml(line)}</text>`).join("");
  const motif = Array.from({ length: 7 }, (_, i) =>
    `<ellipse cx="360" cy="650" rx="${45 + i * 36}" ry="${35 + i * (12 + index)}"
      fill="none" stroke-width="${i === 0 ? 4 : 1.5}" transform="rotate(${index * 11} 360 650)"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1080" viewBox="0 0 720 1080">
    <rect width="720" height="1080" fill="${background}"/>
    <g fill="${ink}" stroke="${ink}">
      <rect x="35" y="35" width="650" height="1010" fill="none" stroke-width="1"/>
      <g stroke="none" font-family="DejaVu Sans"><text x="70" y="98" font-size="16" letter-spacing="5">SPEKTRUM · ENGLISH</text></g>
      <g stroke="none" font-family="DejaVu Serif">${title}</g>
      ${motif}
      <path d="M70 920 H650" stroke-width="1"/>
      <g stroke="none" font-family="DejaVu Sans" font-size="17" letter-spacing="2">
        <text x="70" y="965">${xml(book.genre.toUpperCase())}</text>
        <text x="70" y="1000">THREE CHAPTERS</text>
      </g>
    </g></svg>`;
}

export async function prepareCovers(books) {
  await mkdir(COVER_DIR, { recursive: true });
  return Promise.all(books.map(async (book, index) => {
    const svg = coverSvg(book, index);
    const input = resolve(COVER_DIR, `${book.id}.svg`);
    const output = resolve(COVER_DIR, `${book.id}.webp`);
    await writeFile(input, svg);
    execFileSync("magick", ["-background", "none", input, "-quality", "88", output], { stdio: "pipe" });
    const bytes = await readFile(output);
    requireCondition(bytes.length > 1000 && bytes.length < 500000 &&
      bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
    "Invalid cover file.");
    const dimensions = execFileSync("magick", ["identify", "-format", "%wx%h", output], { encoding: "utf8" });
    requireCondition(dimensions === "720x1080", "Invalid cover dimensions.");
    return { bytes, hash: sha(bytes), output };
  }));
}

export function makeRecords(book, author, cover) {
  requireCondition(GENRE_MAP[book.genre], "Unknown genre mapping.");
  requireCondition(typeof author.displayName === "string" && author.displayName.trim(), "Missing author name.");
  return {
    story: {
      authorId: author.uid, authorName: author.displayName, authorAvatar: author.avatarUrl ?? "",
      title: book.title, summary: book.summary, genre: GENRE_MAP[book.genre],
      contentLanguage: "en", tags: ["english", book.genre.toLowerCase(), "short novel"],
      coverUrl: cover.url, ...(cover.path ? { coverStoragePath: cover.path } : {}), chapterCount: 3,
      readCount: 0, likeCount: 0, commentCount: 0, status: "published",
      seedCollection: SEED_ID,
    },
    chapters: book.chapters.map(chapter => ({
      ...chapter, storyId: book.id, readCount: 0, status: "published", isPaid: false, price: 0,
    })),
  };
}

const activeProfile = snapshot => {
  const profile = snapshot.data();
  requireCondition(snapshot.exists && !profile.banned && !profile.accountFrozen &&
    !profile.accountDeletionPending && typeof profile.displayName === "string" && profile.displayName.trim() &&
    (profile.storyCount === undefined || (Number.isSafeInteger(profile.storyCount) && profile.storyCount >= 0)),
  "An authorized author profile is inactive or invalid.");
  return profile;
};

async function readState(db, books, auth) {
  const sourceRef = db.doc(`privateSeedRuns/${SOURCE_ID}`);
  const source = await sourceRef.get();
  const receipt = assertReceipt(source, SOURCE_ID);
  const assignments = books.map(book => receipt.assignments.find(a => a.storyId === book.authorSourceStoryId));
  const authorRefs = assignments.map(a => db.doc(`users/${a.authorId}`));
  const sourceRefs = EXPECTED_SOURCES.map(id => db.doc(`stories/${id}`));
  const snapshots = await db.getAll(...sourceRefs, ...authorRefs);
  const sourceStories = snapshots.slice(0, 10), profiles = snapshots.slice(10);
  sourceStories.forEach((snapshot, i) => requireCondition(snapshot.exists &&
    snapshot.data().authorId === receipt.assignments[i].authorId && snapshot.data().seedCollection === SOURCE_ID &&
    ["published", "completed"].includes(snapshot.data().status), "Source ownership changed."));
  profiles.forEach(activeProfile);
  const users = await auth.getUsers(assignments.map(a => ({ uid: a.authorId })));
  requireCondition(users.notFound.length === 0 && users.users.length === 10 &&
    users.users.every(user => !user.disabled && user.providerData.length &&
      !user.customClaims?.accountDeletionPending), "Authorized Auth accounts are not eligible.");
  const targetRefs = books.flatMap(book => [
    db.doc(`stories/${book.id}`), ...book.chapters.map(ch => db.doc(`chapters/${book.id}_chapter_${ch.order}`)),
  ]);
  const targets = await db.getAll(...targetRefs);
  requireCondition(targets.every(snapshot => !snapshot.exists), "Target records already exist; stopped without overwriting.");
  // Only query intended titles; never enumerate independent users or their stories.
  for (const book of books) {
    const matches = await db.collection("stories").where("title", "==", book.title).get();
    requireCondition(matches.empty, "An intended book title is already published; inspect before continuing.");
  }
  return { sourceRef, source, sourceRefs, sourceStories, assignments, authorRefs, profiles, targetRefs };
}

async function moderate(books) {
  const results = [];
  for (const book of books) {
    for (const [index, text] of [book.title + "\n" + book.summary,
      ...book.chapters.map(ch => ch.title + "\n" + ch.content)].entries()) {
      const response = await fetch("http://127.0.0.1:8080/api/moderation/text", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: "en" }), signal: AbortSignal.timeout(15000),
      });
      requireCondition(response.ok, "English moderation endpoint failed.");
      const result = await response.json();
      requireCondition(result.safe === true && result.action === "approved" &&
        Array.isArray(result.categories) && result.categories.length === 0,
      `${book.title}, section ${index}: moderation requires review; no publication performed.`);
      results.push({ storyId: book.id, section: index, textSha256: sha(text), action: "approved" });
    }
  }
  return results;
}

async function ensureCover(bucket, book, authorId, cover) {
  const path = `story-covers/${authorId}/${book.id}-${cover.hash.slice(0, 20)}.webp`;
  const file = bucket.file(path);
  const [exists] = await file.exists();
  let token;
  if (exists) {
    const [metadata] = await file.getMetadata();
    token = metadata.metadata?.firebaseStorageDownloadTokens?.split(",")[0];
    requireCondition(token, "Existing cover has no download token.");
    const [download] = await file.download();
    requireCondition(download.equals(cover.bytes), "Existing cover differs.");
  } else {
    token = randomUUID();
    await file.save(cover.bytes, {
      resumable: false, validation: "crc32c", preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: "image/webp", cacheControl: "public,max-age=31536000,immutable",
        metadata: { firebaseStorageDownloadTokens: token } },
    });
  }
  const url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  await verifyCover(url, cover.bytes);
  return { path, url };
}

async function verifyCover(url, bytes) {
  if (url.startsWith("data:image/webp;base64,")) {
    requireCondition(Buffer.from(url.slice("data:image/webp;base64,".length), "base64").equals(bytes),
      "Embedded cover failed verification.");
    return;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  requireCondition(response.ok && response.headers.get("content-type")?.includes("image/webp") &&
    Buffer.from(await response.arrayBuffer()).equals(bytes), "Public cover failed verification.");
}

async function verifyWritten(db, books, covers, digest) {
  const receipt = await db.doc(`privateSeedRuns/${SEED_ID}`).get();
  const data = receipt.data();
  requireCondition(receipt.exists && data.status === "complete" && data.contentDigest === digest &&
    data.authorConsentConfirmed === true && data.assignments?.length === 10, "Publication receipt mismatch.");
  const source = assertReceipt(await db.doc(`privateSeedRuns/${SOURCE_ID}`).get(), SOURCE_ID);
  const refreshedCovers = (await db.doc(`privateSeedRuns/${COVER_REFRESH_RECEIPT}`).get()).data();
  for (const [index, book] of books.entries()) {
    const assignment = data.assignments[index];
    requireCondition(assignment.storyId === book.id && assignment.sourceStoryId === book.authorSourceStoryId &&
      assignment.authorId === source.assignments.find(a => a.storyId === book.authorSourceStoryId)?.authorId,
    "Publication author mismatch.");
    const refs = [db.doc(`stories/${book.id}`),
      ...book.chapters.map(ch => db.doc(`chapters/${book.id}_chapter_${ch.order}`))];
    const saved = await db.getAll(...refs);
    requireCondition(saved.every(s => s.exists), "Published book or chapter missing.");
    const stored = saved[0].data();
    const expected = makeRecords(book, { uid: assignment.authorId, displayName: assignment.authorName,
      avatarUrl: assignment.authorAvatar }, { path: assignment.coverPath, url: stored.coverUrl });
    for (const [key, value] of Object.entries(expected.story)) {
      if (["readCount", "likeCount", "commentCount"].includes(key)) continue;
      requireCondition(JSON.stringify(stored[key]) === JSON.stringify(value), `Published story field mismatch: ${key}`);
    }
    for (const [i, chapter] of expected.chapters.entries()) {
      const body = saved[i + 1].data();
      for (const [key, value] of Object.entries(chapter)) {
        if (key === "readCount") continue;
        requireCondition(body[key] === value, `Published chapter mismatch: ${key}`);
      }
    }
    const refreshed = refreshedCovers?.status === "complete"
      ? refreshedCovers.records?.find(record => record.storyId === book.id) : null;
    if (refreshed) {
      const currentBytes = decodeCover(stored.coverUrl);
      requireCondition(refreshed.originalArtworkSha256 === covers[index].hash &&
        sha(currentBytes) === refreshed.coverSha256, "Refreshed English cover receipt mismatch.");
      await verifyCover(stored.coverUrl, currentBytes);
    } else {
      await verifyCover(stored.coverUrl, covers[index].bytes);
    }
  }
  return { books: 10, chapters: 30, covers: 10, verified: true };
}

export async function main(args = process.argv.slice(2)) {
  const mode = checkArgs(args);
  const books = await loadEnglishBooks();
  const covers = await prepareCovers(books);
  const embeddedCovers = args.includes("--embedded-covers");
  const digest = sha(JSON.stringify({ books, coverHashes: covers.map(c => c.hash), genreMap: GENRE_MAP, embeddedCovers }));
  console.log("Local content verified: 10 English books, 30 free chapters, 10 covers.");
  if (mode === "check") return;
  let account;
  try { account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? ""); }
  catch { throw new Error("Firebase service account is missing or invalid; secret not displayed."); }
  requireCondition(account.project_id === PROJECT &&
    process.env.VITE_FIREBASE_PROJECT_ID === PROJECT && process.env.VITE_FIREBASE_STORAGE_BUCKET === BUCKET,
  "Firebase project or storage bucket mismatch.");
  const app = initializeApp({ credential: cert(account), projectId: PROJECT, storageBucket: BUCKET }, "english-library");
  try {
    const db = getFirestore(app);
    const receiptRef = db.doc(`privateSeedRuns/${SEED_ID}`);
    if ((await receiptRef.get()).exists) {
      console.log(await verifyWritten(db, books, covers, digest));
      console.log("Previously published; no writes or duplicate profile increments.");
      return;
    }
    requireCondition(mode !== "verify", "Collection has not been published.");
    const state = await readState(db, books, getAuth(app));
    const moderation = await moderate(books);
    console.log("Read-only preflight passed: 10 active authorized authors, 40 unused target IDs, 40 English moderation approvals.");
    if (mode !== "apply") { console.log("No live writes performed."); return; }
    const uploaded = [];
    for (const [i, book] of books.entries()) {
      uploaded.push(embeddedCovers
        ? { path: "", url: `data:image/webp;base64,${covers[i].bytes.toString("base64")}` }
        : await ensureCover(getStorage(app).bucket(), book, state.assignments[i].authorId, covers[i]));
    }
    await db.runTransaction(async tx => {
      const prior = await tx.get(receiptRef);
      if (prior.exists) {
        requireCondition(prior.data().contentDigest === digest && prior.data().status === "complete",
          "Conflicting publication receipt.");
        return;
      }
      const snapshots = await tx.getAll(state.sourceRef, ...state.sourceRefs, ...state.authorRefs, ...state.targetRefs);
      const source = snapshots[0];
      assertReceipt(source, SOURCE_ID);
      requireCondition(source.updateTime.isEqual(state.source.updateTime), "Author receipt changed during publication.");
      const sourceStories = snapshots.slice(1, 11), profiles = snapshots.slice(11, 21), targets = snapshots.slice(21);
      requireCondition(targets.every(s => !s.exists), "Target changed during publication.");
      sourceStories.forEach((s, i) => requireCondition(s.exists &&
        s.updateTime.isEqual(state.sourceStories[i].updateTime), "Source story changed during publication."));
      profiles.forEach((s, i) => {
        const profile = activeProfile(s);
        requireCondition(profile.displayName === state.profiles[i].data().displayName &&
          (profile.avatarUrl ?? "") === (state.profiles[i].data().avatarUrl ?? ""),
        "Author attribution changed during publication.");
      });
      for (const [index, book] of books.entries()) {
        const profile = profiles[index].data();
        const records = makeRecords(book, { ...profile, uid: state.assignments[index].authorId }, uploaded[index]);
        const stamps = () => ({ createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        tx.create(db.doc(`stories/${book.id}`), { ...records.story, ...stamps() });
        records.chapters.forEach(chapter => tx.create(db.doc(`chapters/${book.id}_chapter_${chapter.order}`),
          { ...chapter, ...stamps() }));
        tx.update(state.authorRefs[index], { storyCount: FieldValue.increment(1) });
      }
      tx.create(receiptRef, {
        status: "complete", contentDigest: digest, authorConsentConfirmed: true,
        contentOrigin: "ai-assisted-original", coverDelivery: embeddedCovers ? "embedded-webp" : "firebase-storage",
        createdAt: FieldValue.serverTimestamp(), moderation,
        assignments: books.map((book, i) => ({
          storyId: book.id, sourceStoryId: book.authorSourceStoryId,
          authorId: state.assignments[i].authorId, authorName: profiles[i].data().displayName,
          authorAvatar: profiles[i].data().avatarUrl ?? "", coverPath: uploaded[i].path,
        })),
      });
    });
    console.log(await verifyWritten(db, books, covers, digest));
    console.log("Published to the shared web/mobile Firestore collection. Existing books were not edited.");
  } finally { await deleteApp(app); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // SDK/network errors can contain credentials or download URLs; never print them.
    console.error(error?.code ? `Firebase operation failed (${String(error.code)}).` :
      (error?.cause || error instanceof TypeError ? "Network or image operation failed; inspect safely before retrying." : error.message));
    process.exitCode = 1;
  });
}
