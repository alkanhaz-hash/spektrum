import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT, targets, checkArgs, coverDataUrl, decodeCover, sha256, MAX_COVER_BYTES,
  assertOwnership, assertOriginalCover, assertUnchangedCover, protectedStoryHash, chapterHash, escapeHtml,
} from "./cover-refresh-core.mjs";

function webp(size = 1200) {
  const bytes = Buffer.alloc(size, 1);
  bytes.write("RIFF", 0); bytes.write("WEBP", 8);
  return bytes;
}
const story = { title:"Test Book", authorId:"authorized", seedCollection:"seed", status:"published",
  coverUrl:"old", coverStoragePath:"old-path", summary:"Original summary", chapterCount:3, readCount:0 };
const book = { id:"test-book", title:"Test Book", seedId:"seed", language:"tr" };
const receipt = { status:"complete", authorConsentConfirmed:true,
  assignments:[{storyId:book.id,authorId:story.authorId}, ...Array.from({length:9},(_,i)=>({storyId:`other-${i}`,authorId:`author-${i}`}))] };

test("thirty exact targets preserve the three previously corrected Turkish cover sources", async () => {
  const rows = await targets();
  assert.equal(rows.length,30);
  assert.equal(new Set(rows.map(row=>row.id)).size,30);
  assert.equal(rows.filter(row=>row.language==="en").length,10);
  const corrections = rows.filter(row=>row.originalFile.includes("book-cover-repairs/"));
  assert.deepEqual(corrections.map(row=>row.id.slice(7,9)),["06","12","17"]);
});

test("writes require explicit consent and project; verification is read-only", () => {
  assert.equal(checkArgs([]).mode,"dry-run");
  assert.equal(checkArgs(["--verify"]).mode,"verify");
  assert.throws(()=>checkArgs(["--apply"]));
  assert.throws(()=>checkArgs(["--apply","--verify"]));
  assert.throws(()=>checkArgs(["--apply","--confirm-author-consent","--confirm-project=other"]));
  assert.equal(checkArgs(["--apply","--confirm-author-consent",`--confirm-project=${PROJECT}`]).mode,"apply");
  assert.throws(()=>checkArgs(["--report-base","https://user:password@example.test/"]));
});

test("embedded image delivery is bounded, canonical WebP and byte-for-byte reversible", () => {
  const bytes=webp(), url=coverDataUrl(bytes);
  assert.deepEqual(decodeCover(url),bytes);
  assert.throws(()=>coverDataUrl(webp(MAX_COVER_BYTES+1)));
  assert.throws(()=>decodeCover("https://example.test/cover.webp"));
  assert.throws(()=>decodeCover("data:image/svg+xml;base64,PHN2Zz4="));
  assert.throws(()=>coverDataUrl(Buffer.alloc(1500)));
});

test("only the author-consented source book and exact title can be changed", () => {
  assert.doesNotThrow(()=>assertOwnership(book,story,receipt));
  for(const altered of [{...story,authorId:"independent-user"},{...story,title:"A new author's title"},
    {...story,seedCollection:"other"}]) assert.throws(()=>assertOwnership(book,altered,receipt));
  assert.throws(()=>assertOwnership(book,story,{...receipt,authorConsentConfirmed:false}));
  const en={...book,language:"en",sourceStoryId:"original"};
  assert.throws(()=>assertOwnership(en,story,receipt,receipt));
});

test("recovering an old image requires the exact current artwork hash and correct bucket", () => {
  const bytes=webp();
  const url=`https://firebasestorage.googleapis.com/v0/b/${PROJECT}.firebasestorage.app/o/${
    encodeURIComponent(`story-covers/authorized/${book.id}-art-${sha256(bytes).slice(0,20)}.webp`)}?alt=media`;
  assert.doesNotThrow(()=>assertOriginalCover(book,{...story,coverUrl:url},bytes));
  assert.throws(()=>assertOriginalCover(book,{...story,coverUrl:url.replace("googleapis.com","example.test")},bytes));
  assert.throws(()=>assertOriginalCover(book,{...story,coverUrl:url},webp(1300)));
  assert.doesNotThrow(()=>assertOriginalCover({...book,language:"en"},{...story,coverUrl:coverDataUrl(bytes)},bytes));
});

test("concurrent edits fail safely; text and author hashes ignore ordinary reader counters", () => {
  assert.doesNotThrow(()=>assertUnchangedCover({...story,readCount:5},story));
  for(const key of ["title","authorId","seedCollection","coverUrl","coverStoragePath"]) {
    assert.throws(()=>assertUnchangedCover({...story,[key]:"changed"},story));
  }
  assert.equal(protectedStoryHash(story),protectedStoryHash({...story,readCount:7,coverUrl:"new"}));
  assert.notEqual(protectedStoryHash(story),protectedStoryHash({...story,summary:"Changed text"}));
  assert.equal(chapterHash({content:"original",readCount:0}),chapterHash({content:"original",readCount:5}));
  assert.notEqual(chapterHash({content:"original"}),chapterHash({content:"changed"}));
  assert.equal(escapeHtml('<script>"&'),"&lt;script&gt;&quot;&amp;");
});
