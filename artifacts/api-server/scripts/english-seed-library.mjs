import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { SEED_RECEIPTS } from "./extension-library.mjs";

export const CONTENT_DIR = fileURLToPath(new URL("../english-seed-content/", import.meta.url));
export const EXPECTED_SOURCES = SEED_RECEIPTS["spektrum-launch-library"];
export const GENRES = new Set([
  "Mystery", "Science Fiction", "Contemporary", "Fantasy", "Adventure",
  "Comedy", "Romance", "Young Adult", "Drama",
]);
export const wordCount = text => text.trim().split(/\s+/u).filter(Boolean).length;
const normalized = text => text.normalize("NFKC").toLocaleLowerCase("en")
  .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/gu, " ").trim();
const digest = text => createHash("sha256").update(normalized(text)).digest("hex");
const escapeHtml = text => text.replace(/[&<>"']/gu, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

export function parseEnglishBook(source, filename) {
  if (!/^\d{2}-[a-z0-9-]+\.md$/u.test(filename)) throw new Error("Invalid English book filename.");
  const sections = source.replace(/\r\n?/gu, "\n").trim().split(/^## /mu);
  const header = sections.shift().split("\n").filter(Boolean);
  if (header.length !== 5 || !header[0].startsWith("# ") ||
      !header[1].startsWith("Genre: ") || !header[2].startsWith("Author source: ") ||
      header[3] !== "Language: en" || !header[4].startsWith("Summary: ")) {
    throw new Error(`${filename}: invalid English metadata.`);
  }
  const book = {
    id: `english_seed_${filename.slice(0, -3)}`,
    title: header[0].slice(2).trim(),
    genre: header[1].slice(7).trim(),
    authorSourceStoryId: header[2].slice(15).trim(),
    language: "en",
    summary: header[4].slice(9).trim(),
    publicationStatus: "local-draft",
    isPaid: false,
    price: 0,
    chapters: [],
  };
  if (book.title.length < 3 || book.title.length > 150 || !GENRES.has(book.genre) ||
      book.summary.length < 60 || book.summary.length > 1000 ||
      book.authorSourceStoryId !== EXPECTED_SOURCES[Number(filename.slice(0, 2)) - 1]) {
    throw new Error(`${filename}: invalid title, genre, summary or authorized author source.`);
  }
  if (sections.length !== 3) throw new Error(`${filename}: exactly three chapters are required.`);
  for (const [index, section] of sections.entries()) {
    const newline = section.indexOf("\n");
    const heading = section.slice(0, newline).match(/^([1-3])\. (.{3,120})$/u);
    const content = section.slice(newline + 1).trim();
    const count = wordCount(content);
    if (!heading || Number(heading[1]) !== index + 1) {
      throw new Error(`${filename}: chapter order/title is invalid.`);
    }
    if (count < 500 || count > 600) {
      throw new Error(`${filename} chapter ${index + 1}: ${count} words, expected 500–600.`);
    }
    if (content.split(/\n\s*\n/u).length < 5 || Buffer.byteLength(content) > 100_000) {
      throw new Error(`${filename}: chapter paragraphs/size is invalid.`);
    }
    book.chapters.push({
      title: heading[2].trim(), order: index + 1, content, wordCount: count,
      isPaid: false, price: 0,
    });
  }
  return book;
}

export function validateEnglishCollection(books) {
  if (!Array.isArray(books) || books.length !== 10) throw new Error("Exactly ten English books are required.");
  const titles = new Set(), sources = new Set(), ids = new Set(), bodies = new Set(), paragraphs = new Set();
  for (const book of books) {
    if (!EXPECTED_SOURCES.includes(book.authorSourceStoryId) || sources.has(book.authorSourceStoryId) ||
        titles.has(normalized(book.title)) || ids.has(book.id) || book.language !== "en" ||
        book.publicationStatus !== "local-draft" || book.isPaid !== false || book.price !== 0 ||
        book.chapters.length !== 3) {
      throw new Error("Book assignment, identity, language, draft status or free access is invalid.");
    }
    sources.add(book.authorSourceStoryId); titles.add(normalized(book.title)); ids.add(book.id);
    const chapterTitles = new Set();
    for (const [index, chapter] of book.chapters.entries()) {
      const count = wordCount(chapter.content);
      if (chapter.order !== index + 1 || count < 500 || count > 600 || chapter.wordCount !== count ||
          chapter.isPaid !== false || chapter.price !== 0 ||
          chapterTitles.has(normalized(chapter.title)) ||
          chapter.content.split(/\n\s*\n/u).length < 5) {
        throw new Error("Invalid chapter length, sequence, title, paragraph count or free access.");
      }
      chapterTitles.add(normalized(chapter.title));
      const hash = digest(chapter.content);
      if (bodies.has(hash)) throw new Error("Repeated English chapter.");
      bodies.add(hash);
      for (const paragraph of chapter.content.split(/\n\s*\n/u)) {
        const text = normalized(paragraph);
        if (wordCount(text) < 12) continue;
        if (paragraphs.has(text)) throw new Error("Repeated English paragraph.");
        paragraphs.add(text);
      }
    }
  }
  return books;
}

export async function loadEnglishBooks(directory = CONTENT_DIR) {
  const names = (await readdir(directory)).filter(name => name !== "README.md" && name.endsWith(".md")).sort();
  const books = await Promise.all(names.map(async filename =>
    parseEnglishBook(await readFile(resolve(directory, filename), "utf8"), filename)));
  return validateEnglishCollection(books);
}

export function renderReadingCopy(books) {
  validateEnglishCollection(books);
  const navigation = books.map((book, index) =>
    `<li><a href="#book-${index + 1}">${escapeHtml(book.title)}</a> · ${escapeHtml(book.genre)}</li>`).join("");
  const body = books.map((book, index) => `<article id="book-${index + 1}">
    <p class="eyebrow">Book ${index + 1} · ${escapeHtml(book.genre)}</p>
    <h2>${escapeHtml(book.title)}</h2><p class="summary">${escapeHtml(book.summary)}</p>
    ${book.chapters.map(chapter => `<section><h3>${chapter.order}. ${escapeHtml(chapter.title)}</h3>
    <p class="count">${chapter.wordCount} words</p>
    ${chapter.content.split(/\n\s*\n/u).map(p => `<p>${escapeHtml(p)}</p>`).join("")}</section>`).join("")}
    <a class="back" href="#contents">Back to contents</a></article>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SPEKTRUM — Ten English Books</title><style>
    :root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f8f5ef;color:#252525;
    font:18px/1.85 Georgia,serif}main{max-width:780px;margin:auto;padding:56px 24px 100px}
    h1,h2,h3{line-height:1.2;font-weight:normal;letter-spacing:-.02em}h1{font-size:3rem}h2{font-size:2.45rem}
    h3{font-size:1.65rem;margin-top:60px}p{margin:0 0 1.25em}.eyebrow,.count,.back,nav,.notice{
    font-family:system-ui,sans-serif}.eyebrow,.count{font-size:.8rem;color:#6a6259}
    .notice{border-left:4px solid #9a6535;background:#eee5d8;padding:16px 20px;font-size:.9rem}
    nav{font-size:1rem;margin:40px 0}nav li{margin:12px 0}a{color:#6a4528;text-underline-offset:4px}
    article{border-top:1px solid #d4c8b7;margin-top:80px;padding-top:36px;scroll-margin-top:24px}
    .summary{color:#62594e;font-style:italic}.back{font-size:.9rem}
    @media(max-width:500px){main{padding:30px 20px}h1{font-size:2.3rem}h2{font-size:2rem}}
    @media print{body{background:#fff}main{max-width:none;padding:0}.back{display:none}article{break-before:page}
    h2,h3{break-after:avoid}p{orphans:3;widows:3}}</style></head><body><main>
    <p class="eyebrow">SPEKTRUM · English reading collection</p><h1>Ten Books.<br>Thirty Chapters.</h1>
    <p class="notice">Editorial reading copy. These books have been written locally, not published to the app.
    Each book contains three chapters of 500–600 words. Prepared for the previously authorized seed accounts only.</p>
    <nav id="contents" aria-label="Contents"><h2>Contents</h2><ol>${navigation}</ol></nav>${body}
    </main></body></html>`;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--export") || args.length > 1) {
    throw new Error("Only --export is supported. This tool cannot publish content.");
  }
  const books = await loadEnglishBooks();
  const counts = books.flatMap(book => book.chapters.map(chapter => chapter.wordCount));
  console.log(JSON.stringify({
    books: books.length, chapters: counts.length, words: counts.reduce((a, b) => a + b, 0),
    min: Math.min(...counts), max: Math.max(...counts),
    authorSources: new Set(books.map(book => book.authorSourceStoryId)).size,
    publicationStatus: "local-draft", allFree: true,
  }, null, 2));
  if (args.includes("--export")) {
    const directory = resolve("generated-artifacts");
    await mkdir(directory, { recursive: true });
    const output = resolve(directory, "spektrum-ten-english-books.html");
    await writeFile(output, renderReadingCopy(books), "utf8");
    console.log(`Reading copy: ${output}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
