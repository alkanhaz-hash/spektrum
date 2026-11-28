import test from "node:test";
import assert from "node:assert/strict";
import { checkArgs, makeRecords, coverSvg, PROJECT } from "./publish-english-library.mjs";
import { loadEnglishBooks } from "./english-seed-library.mjs";

test("publication is read-only unless project and author consent are explicit", () => {
  assert.equal(checkArgs([]), "dry-run");
  assert.throws(() => checkArgs(["--apply"]));
  assert.throws(() => checkArgs(["--apply", "--confirm-author-consent"]));
  assert.throws(() => checkArgs(["--apply", "--verify"]));
  assert.equal(checkArgs(["--apply", "--embedded-covers", "--confirm-author-consent",
    `--confirm-project=${PROJECT}`]), "apply");
});

test("all book records have three published, free chapters and an English language marker", async () => {
  for (const book of await loadEnglishBooks()) {
    const { story, chapters } = makeRecords(book, { uid: "authorized-test", displayName: "Test Author" },
      { path: "", url: "data:image/webp;base64,disposable-test" });
    assert.equal(story.contentLanguage, "en");
    assert.equal(story.status, "published");
    assert.equal(story.chapterCount, 3);
    assert.equal("coverStoragePath" in story, false);
    assert.equal(chapters.length, 3);
    for (const chapter of chapters) {
      assert.equal(chapter.storyId, book.id);
      assert.equal(chapter.status, "published");
      assert.equal(chapter.isPaid, false);
      assert.equal(chapter.price, 0);
      assert.ok(chapter.wordCount >= 500 && chapter.wordCount <= 600);
    }
    if (book.genre === "Young Adult") assert.equal(story.genre, "Gençlik");
  }
});

test("covers escape title markup rather than inserting it into SVG", async () => {
  const [book] = await loadEnglishBooks();
  const svg = coverSvg({ ...book, title: "<tag>&", genre: "A&B" }, 0);
  assert.ok(svg.includes("&lt;tag&gt;&amp;"));
  assert.ok(svg.includes("A&amp;B"));
  assert.ok(!svg.includes("<tag>"));
});
