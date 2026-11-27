import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SEED_RECEIPTS, sha256 } from "./extension-library.mjs";
import {
  assertBookIdentity,
  assertExistingChapters,
  assertReceipt,
  checkArgs,
} from "./extend-seeded-books.mjs";

const seedId = Object.keys(SEED_RECEIPTS)[0];
const storyId = SEED_RECEIPTS[seedId][0];
const snapshot = (id, data) => ({ id, exists: data !== undefined, data: () => data });

function existingFixture() {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    id: `${storyId}_chapter_${index + 1}`,
    title: `Eski bölüm ${index + 1}`,
    content: `Değiştirilmemesi gereken eski metin ${index + 1}.`,
    order: index + 1,
  }));
  const last = rows.at(-1);
  return {
    book: {
      storyId,
      base: {
        title: "İzinli eski kitap",
        chapterCount: rows.length,
        lastChapterId: last.id,
        lastChapterTitle: last.title,
        lastChapterSha256: sha256(last.content),
        existingChaptersSha256: sha256(JSON.stringify(rows)),
      },
    },
    snapshots: rows.map(({ id, ...data }) => snapshot(id, { ...data, storyId, status: "published" })),
  };
}

test("write mode requires both project and author-consent confirmation", () => {
  assert.equal(checkArgs([]).mode, "dry-run");
  assert.equal(checkArgs(["--check"]).mode, "--check");
  assert.throws(() => checkArgs(["--apply"]), /açıkça onaylanmalı/u);
  assert.throws(() => checkArgs(["--apply", "--confirm-project=spektrum-5c7cc"]), /açıkça onaylanmalı/u);
  assert.throws(() => checkArgs(["--apply", "--confirm-author-consent", "--confirm-project=another-project"]), /geçersiz/u);
  assert.equal(checkArgs(["--apply", "--confirm-author-consent", "--confirm-project=spektrum-5c7cc"]).mode, "--apply");
  assert.throws(() => checkArgs(["--apply", "--check"]), /geçersiz/u);
  assert.throws(() => checkArgs(["--verify"]), /açıkça belirtilmeli/u);
});

test("seed receipts must contain exactly the authorized books and ten distinct consented authors", () => {
  const data = {
    status: "complete",
    authorConsentConfirmed: true,
    assignments: SEED_RECEIPTS[seedId].map((id, index) => ({ storyId: id, authorId: `seed-author-${index}` })),
  };
  assert.equal(assertReceipt(snapshot(seedId, data), seedId), data);
  assert.throws(() => assertReceipt(snapshot(seedId, { ...data, authorConsentConfirmed: false }), seedId), /doğrulanamadı/u);
  const unrelated = structuredClone(data);
  unrelated.assignments[0].storyId = "unrelated-user-story";
  assert.throws(() => assertReceipt(snapshot(seedId, unrelated), seedId), /uyuşmuyor/u);
  const duplicate = structuredClone(data);
  duplicate.assignments[1].authorId = duplicate.assignments[0].authorId;
  assert.throws(() => assertReceipt(snapshot(seedId, duplicate), seedId), /uyuşmuyor/u);
});

test("a changed author, collection, title or chapter counter stops a write", () => {
  const { book } = existingFixture();
  const assignment = { authorId: "authorized-author" };
  const story = {
    authorId: assignment.authorId,
    seedCollection: seedId,
    status: "published",
    title: book.base.title,
    chapterCount: book.base.chapterCount,
  };
  assert.doesNotThrow(() => assertBookIdentity(book, seedId, assignment, story));
  for (const [key, value] of Object.entries({
    authorId: "different-author",
    seedCollection: "unrelated-library",
    status: "draft",
    title: "Değişen başlık",
    chapterCount: 7,
  })) {
    assert.throws(() => assertBookIdentity(book, seedId, assignment, { ...story, [key]: value }));
  }
});

test("all old chapter contents, not just the last chapter, are protected by the baseline", () => {
  const { book, snapshots } = existingFixture();
  assert.equal(assertExistingChapters(book, snapshots).length, 6);
  for (const change of [
    { content: "İlk eski bölüm sonradan değiştirildi." },
    { order: 9 },
    { storyId: "different-book" },
    { status: "draft" },
  ]) {
    const changed = [...snapshots];
    changed[0] = snapshot(snapshots[0].id, { ...snapshots[0].data(), ...change });
    assert.throws(() => assertExistingChapters(book, changed));
  }
  const missing = [...snapshots];
  missing[0] = snapshot(snapshots[0].id, undefined);
  assert.throws(() => assertExistingChapters(book, missing), /okunamadı/u);
  assert.throws(() => assertExistingChapters(book, snapshots.slice(1)), /okunamadı/u);
  assert.throws(() => assertExistingChapters(book, [
    ...snapshots,
    snapshot("new-user-created-chapter", { storyId, status: "published", title: "Ek bölüm", content: "Yeni.", order: 7 }),
  ]), /okunamadı/u);
});

test("the offline gate does not connect to Firebase when the twenty-book package is incomplete", () => {
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL("./extend-seeded-books.mjs", import.meta.url)), "--check",
  ], { encoding: "utf8", env: { ...process.env, FIREBASE_SERVICE_ACCOUNT_JSON: "invalid-value-for-offline-check" } });
  if (result.status === 0) {
    assert.match(result.stdout, /Firebase'e bağlanılmadı/u);
  } else {
    assert.match(result.stderr, /İçerik klasöründe tam 20 kitap paketi/u);
    assert.doesNotMatch(result.stderr, /hizmet hesabı/u);
  }
});
