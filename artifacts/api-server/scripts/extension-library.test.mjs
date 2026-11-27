import test from "node:test";
import assert from "node:assert/strict";
import {
  EXPECTED_BOOKS,
  buildNewChapters,
  loadExtensions,
  sha256,
  validateBookExtension,
  validateExtensionCollection,
  wordCount,
} from "./extension-library.mjs";

function sampleBook({ storyId = EXPECTED_BOOKS[0].storyId, seedId = EXPECTED_BOOKS[0].seedId } = {}) {
  const oldChapters = Array.from({ length: 6 }, (_, index) => ({
    id: `${storyId}_chapter_${index + 1}`,
    order: index + 1,
    title: index === 5 ? "Son eski bölüm" : `Eski bölüm ${index + 1}`,
    content: `Örnek eski bölüm ${index + 1}.`,
  }));
  const chapters = Array.from({ length: 10 }, (_, chapterIndex) => ({
    title: `Örnek bölüm ${chapterIndex + 1}`,
    summary: `Bu bölümde karakterler yeni bir ipucunu araştırır ve sonraki aşama için ortak karar alır.`,
    content: Array.from({ length: 5 }, (_, paragraphIndex) =>
      Array.from({ length: 100 }, (_, wordIndex) =>
        `${storyId.replace(/[^a-z0-9]/giu, "")}kitap${chapterIndex}paragraf${paragraphIndex}kelime${wordIndex}`).join(" ")).join("\n\n"),
  }));
  return {
    storyId,
    seedId,
    base: {
      title: "Örnek kitap",
      chapterCount: 6,
      lastChapterId: `${storyId}_chapter_6`,
      lastChapterOrder: 6,
      lastChapterTitle: "Son eski bölüm",
      lastChapterSha256: "a".repeat(64),
      existingChaptersSha256: sha256(JSON.stringify(oldChapters)),
    },
    storyArc: "Bu kitap için devam planı, karakterlerin eski bölümde verdikleri kararları koruyarak yeni bir çatışma ve çözüm geliştirir.",
    chapters,
  };
}

test("validates exactly twenty authorized story identities and ten long chapters apiece", async () => {
  const books = await loadExtensions();
  assert.equal(books.length, 20);
  assert.equal(new Set(books.map(book => book.storyId)).size, 20);
  assert.equal(books.reduce((total, book) => total + book.chapters.length, 0), 200);
  for (const book of books) {
    assert.equal(book.chapters.length, 10);
    for (const chapter of book.chapters) {
      assert.ok(wordCount(chapter.content) >= 500 && wordCount(chapter.content) <= 600);
    }
  }
});

test("chapter records start at the verified current end and remain free", () => {
  const book = sampleBook();
  const records = buildNewChapters(book, 9);
  assert.equal(records.length, 10);
  assert.equal(records[0].order, 9);
  assert.equal(records[9].order, 18);
  assert.equal(records[0].id, `${book.storyId}_chapter_9`);
  assert.ok(records.every(record => record.status === "published" && record.isPaid === false && record.price === 0));
});

test("rejects short chapters, duplicate chapter text, and books outside the authorized seed set", () => {
  const short = sampleBook();
  short.chapters[0].content = "Bu bölüm çok kısa.";
  assert.throws(() => validateBookExtension(short), /500–600/u);

  const duplicate = sampleBook();
  duplicate.chapters[1].content = duplicate.chapters[0].content;
  assert.throws(() => validateBookExtension(duplicate), /yinelenen bölüm metni/u);

  const unapproved = sampleBook({ storyId: "later-user-book", seedId: "spektrum-launch-library" });
  assert.throws(() => validateBookExtension(unapproved), /izinli seed/u);
});

test("collection refuses missing books and duplicate assignments", () => {
  const books = EXPECTED_BOOKS.map(({ storyId, seedId }) => sampleBook({ storyId, seedId }));
  assert.equal(validateExtensionCollection(books).length, 20);
  assert.throws(() => validateExtensionCollection(books.slice(1)), /Tam 20/u);
  books[1].storyId = books[0].storyId;
  assert.throws(() => validateExtensionCollection(books), /izinli seed|Tekrarlanan kitap/u);
});
