import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CONTENT_DIR, loadEnglishBooks, parseEnglishBook, renderReadingCopy,
  validateEnglishCollection,
} from "./english-seed-library.mjs";

test("ten English books target ten distinct original seed sources with thirty long free chapters", async () => {
  const books = await loadEnglishBooks();
  assert.equal(books.length, 10);
  assert.equal(new Set(books.map(book => book.authorSourceStoryId)).size, 10);
  assert.equal(books.flatMap(book => book.chapters).length, 30);
  for (const book of books) {
    assert.equal(book.language, "en");
    assert.equal(book.publicationStatus, "local-draft");
    assert.deepEqual(book.chapters.map(chapter => chapter.order), [1, 2, 3]);
    assert.ok(book.chapters.every(chapter =>
      chapter.wordCount >= 500 && chapter.wordCount <= 600 && !chapter.isPaid && chapter.price === 0));
  }
});

test("the parser rejects the former ten-chapter scope and unauthorized source assignment", async () => {
  const filename = "01-the-bell-beneath-the-tide.md";
  const source = await readFile(`${CONTENT_DIR}/${filename}`, "utf8");
  assert.throws(() => parseEnglishBook(`${source}\n\n## 4. Extra\n\nNot allowed.`, filename), /exactly three/);
  assert.throws(() => parseEnglishBook(source.replace("launch_01-kayip-renkler-atlasi", "independent-user"), filename),
    /authorized author/);
  assert.throws(() => parseEnglishBook(source.replace("Language: en", "Language: tr"), filename), /metadata/);
  assert.throws(() => parseEnglishBook(source.replace("## 2.", "## 3."), filename), /order/);
});

test("collection refuses duplicate assignments, chapter text, paragraphs and paid access", async () => {
  const original = await loadEnglishBooks();
  let books = structuredClone(original);
  books[1].authorSourceStoryId = books[0].authorSourceStoryId;
  assert.throws(() => validateEnglishCollection(books), /assignment/);
  books = structuredClone(original);
  books[1].chapters[0].content = books[0].chapters[0].content;
  books[1].chapters[0].wordCount = books[0].chapters[0].wordCount;
  assert.throws(() => validateEnglishCollection(books), /Repeated English chapter/);
  books = structuredClone(original);
  books[0].chapters[0].isPaid = true;
  assert.throws(() => validateEnglishCollection(books), /free access/);
  books = structuredClone(original);
  const p = books[0].chapters[0].content.split(/\n\s*\n/u)[0];
  const rest = books[1].chapters[0].content.split(/\n\s*\n/u);
  // Replace, rather than append, so length remains inside the chapter bounds.
  rest[0] = p;
  books[1].chapters[0].content = rest.join("\n\n");
  books[1].chapters[0].wordCount = books[1].chapters[0].content.trim().split(/\s+/u).length;
  assert.throws(() => validateEnglishCollection(books), /Repeated English paragraph/);
});

test("reading copy is standalone, marks unpublished status and escapes text", async () => {
  const books = await loadEnglishBooks();
  books[0].title = '<script>alert("not markup")</script>';
  const html = renderReadingCopy(books);
  assert.ok(html.includes("not published to the app"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
  assert.equal((html.match(/<article /gu) ?? []).length, 10);
  assert.equal((html.match(/<section>/gu) ?? []).length, 30);
  assert.ok(!html.includes("Author source:"));
  assert.ok(!html.includes("https://"));
});
