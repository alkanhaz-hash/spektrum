import { createHash } from "node:crypto";
import { SEED_RECEIPTS } from "./extension-library.mjs";
import { loadEnglishBooks } from "./english-seed-library.mjs";

export const PROJECT = "spektrum-5c7cc";
export const RECEIPT = "spektrum-realistic-accessible-covers";
export const ENGLISH_SEED = "spektrum-english-three-chapter-library";
export const ROOT = "generated-artifacts/accessible-book-covers";
export const MAX_COVER_BYTES = 110_000;
export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export function check(condition, message) { if (!condition) throw new Error(message); }
export const escapeHtml = text => String(text).replace(/[&<>"']/gu, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const TITLES = [
  "Kayıp Renkler Atlası", "Saat Dokuzu Geçmeden", "Sardunya Apartmanı", "Bulut Postanesi",
  "Kod Adı Papatya", "Mavi Defterin Rotası", "Çatıdaki Küçük Orkestra", "Bir Fincanlık Gezegen",
  "Kumaşlara Çizilen Deniz", "Yarın Açılacak Bahçe", "İki Ayın Haritası", "Saat Kulesinin Sırrı",
  "Cam Kalenin Altı", "Yitik Yıldızın Peşinde", "Gölge Pazarı", "Son Kapının Anahtarı",
  "Fenerin Yanında Bir Yaz", "Geç Kalan Mektuplar", "Son Raundun Öncesi", "Minderdeki Söz",
];
export async function targets() {
  const english = await loadEnglishBooks();
  const turkish = Object.entries(SEED_RECEIPTS).flatMap(([seedId, ids]) =>
    ids.map(id => ({ id, seedId }))).map((book, index) => {
    const n = String(index + 1).padStart(2, "0");
    const folder = [6, 12, 17].includes(index + 1) ? "book-cover-repairs"
      : index < 10 ? "book-covers" : "book-covers-diverse";
    return { ...book, language: "tr", title: TITLES[index],
      originalFile: `generated-artifacts/${folder}/cover-${n}.webp` };
  });
  return [...turkish, ...english.map((book, index) => ({
    id: book.id, title: book.title, language: "en", seedId: ENGLISH_SEED,
    sourceStoryId: book.authorSourceStoryId,
    artFile: `generated-artifacts/realistic-cover-art/en-${String(index + 1).padStart(2, "0")}.png`,
    originalFile: `generated-artifacts/english-book-covers/${book.id}.webp`,
  }))];
}

export function checkArgs(args) {
  check(args.every(arg => ["--apply", "--verify", "--confirm-author-consent",
    `--confirm-project=${PROJECT}`, "--report-base"].includes(arg) || /^https:\/\/[^ ]+$/u.test(arg)),
  "Unknown cover refresh argument.");
  check(!(args.includes("--apply") && args.includes("--verify")), "Use one mode.");
  if (args.includes("--apply")) check(args.includes("--confirm-author-consent") &&
    args.includes(`--confirm-project=${PROJECT}`), "Explicit project and author consent required.");
  const baseIndex = args.indexOf("--report-base");
  check(baseIndex === -1 || args[baseIndex + 1]?.startsWith("https://"), "A verified HTTPS preview URL is required.");
  const base = baseIndex < 0 ? null : args[baseIndex + 1];
  if (base) {
    const url = new URL(base);
    check(!url.username && !url.password && !url.search && !url.hash && url.pathname === "/",
      "Use a plain preview origin without credentials or query parameters.");
  }
  return { mode: args.includes("--apply") ? "apply" : args.includes("--verify") ? "verify" : "dry-run",
    reportBase: base?.replace(/\/$/, "") ?? null };
}

export function coverDataUrl(bytes) {
  check(bytes.length >= 1000 && bytes.length <= MAX_COVER_BYTES &&
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
  "Cover must be a small, valid WebP file.");
  return `data:image/webp;base64,${bytes.toString("base64")}`;
}
export function decodeCover(url) {
  check(typeof url === "string" && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/u.test(url),
    "Expected embedded WebP delivery.");
  const bytes = Buffer.from(url.slice("data:image/webp;base64,".length), "base64");
  check(coverDataUrl(bytes) === url, "Noncanonical or invalid embedded image.");
  return bytes;
}

export function assertOwnership(book, story, receipt, firstReceipt) {
  check(receipt?.status === "complete" && receipt.authorConsentConfirmed === true &&
    Array.isArray(receipt.assignments) && receipt.assignments.length === 10,
  "The original author-consented receipt is missing.");
  const assignment = receipt.assignments.find(item => item.storyId === book.id);
  check(assignment && story?.seedCollection === book.seedId && story.authorId === assignment.authorId &&
    story.title === book.title && ["published", "completed"].includes(story.status),
  "Book identity, title or ownership changed; no cover overwritten.");
  if (book.language === "en") {
    check(assignment.sourceStoryId === book.sourceStoryId &&
      firstReceipt?.assignments?.some(item => item.storyId === book.sourceStoryId &&
        item.authorId === assignment.authorId), "English book attribution changed.");
  }
}

export function assertOriginalCover(book, story, originalBytes) {
  const hash = sha256(originalBytes);
  if (book.language === "en") {
    check(sha256(decodeCover(story.coverUrl)) === hash, "An English cover was edited after the original publication.");
  } else {
    let url;
    try { url = new URL(story.coverUrl); } catch { throw new Error("Original Turkish cover URL is invalid."); }
    const expected = `/v0/b/${PROJECT}.firebasestorage.app/o/story-covers/${story.authorId}/${book.id}-art-${hash.slice(0, 20)}.webp`;
    check(url.hostname === "firebasestorage.googleapis.com" &&
      decodeURIComponent(url.pathname) === expected,
    "The recovered cover does not match this book's latest published artwork.");
  }
}

export function assertUnchangedCover(current, prior) {
  for (const key of ["title", "authorId", "seedCollection", "coverUrl", "coverStoragePath"]) {
    check((current?.[key] ?? null) === (prior?.[key] ?? null),
      "A book or cover changed during refresh; stopped without overwriting it.");
  }
}

export function protectedStoryHash(story) {
  const excluded = new Set(["coverUrl", "coverStoragePath", "updatedAt", "chapterCount",
    "readCount", "likeCount", "commentCount"]);
  return sha256(JSON.stringify(Object.fromEntries(Object.keys(story).sort()
    .filter(key => !excluded.has(key)).map(key => [key, story[key]]))));
}
export function chapterHash(chapter) {
  return sha256(JSON.stringify(["storyId", "title", "content", "order", "status", "wordCount", "isPaid", "price"]
    .map(key => [key, chapter[key] ?? null])));
}
