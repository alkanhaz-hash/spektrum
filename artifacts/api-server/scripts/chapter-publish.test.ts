import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createChapterPublishRouter } from "../src/routes/chapter-publish";
import { AGREEMENT_VERSION, CHAPTER_PRICES, MIN_PAID_WORDS } from "../src/lib/monetization-config";

test("publication checks ownership and moderation on the server and commits free chapters atomically", async () => {
  const documents = new Map<string, any>([
    ["users/author", { role: "user" }],
    ["authorAccounts/author", { status: "approved", agreementVersion: AGREEMENT_VERSION }],
    ["stories/book", { authorId: "author", contentLanguage: "tr", chapterCount: 0, status: "draft" }],
    ["stories/pending-book", { authorId: "author", contentLanguage: "tr", chapterCount: 0, status: "draft" }],
  ]);
  let serial = 0;
  const ref = (name: string, id = `new-${++serial}`) => ({ path: `${name}/${id}`, id });
  const db = {
    collection: (name: string) => ({ doc: (id?: string) => ref(name, id) }),
    runTransaction: async (work: any) => {
      const writes: any[] = [];
      const outcome = await work({
        get: async (r: any) => ({ exists: documents.has(r.path), data: () => documents.get(r.path) }),
        set: (r: any, value: any) => writes.push([r.path, value]),
        update: (r: any, value: any) => writes.push([r.path, value]),
      });
      for (const [path, value] of writes) {
        assert(!Object.values(value).includes(undefined), "never write undefined to Firestore");
        documents.set(path, { ...documents.get(path), ...value });
      }
      return outcome;
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as any).log = { error() {} }; next(); });
  app.use("/api", createChapterPublishRouter({
    auth: () => ({ verifyIdToken: async (token: string) => {
      if (token !== "author") throw new Error("invalid");
      return { uid: "author", firebase: { sign_in_provider: "password" } };
    } }) as any,
    db: () => db as any,
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/chapters/publish`;
  const text = "Bu bölümde bir gezgin güneşli bir sabah yeni bir şehre doğru yola çıktı.";
  const publish = (extra: any = {}, authenticated = true) => fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authenticated ? { Authorization: "Bearer author" } : {}) },
    body: JSON.stringify({ storyId: "book", title: "Bölüm", content: text, order: 1, ...extra }),
  });
  try {
    assert.equal((await publish({}, false)).status, 401);
    assert.equal((await publish({ storyId: "../book" })).status, 400);
    assert.equal((await publish({ content: "kısa" })).status, 400);
    assert.equal((await publish({ isPaid: true, price: 500 })).status, 400, "only listed prices may be charged");
    const created = await publish({ price: 500, status: "rejected", authorNote: "Bu bölümle ilgili kısa bir yazar notu." });
    assert.equal(created.status, 200);
    const first = await created.json() as any;
    assert.equal(first.action, "approved");
    const saved = documents.get(`chapters/${first.chapterId}`);
    assert.equal(saved.status, "published");
    assert.equal(saved.price, 0);
    assert.equal(saved.isPaid, false);
    assert.equal(saved.authorNote, "Bu bölümle ilgili kısa bir yazar notu.");
    const countBefore = documents.get("stories/book").chapterCount;
    const edited = await publish({ chapterId: first.chapterId, content: text + " Sonra eve döndü." });
    assert.equal(edited.status, 200);
    assert.equal(documents.get("stories/book").chapterCount, countBefore, "editing must not increment chapter count");
    assert.equal(documents.get(`chapters/${first.chapterId}`).authorNote, "Bu bölümle ilgili kısa bir yazar notu.",
      "older clients that omit the optional note must not erase it");
    assert.equal((await publish({ chapterId: first.chapterId, authorNote: "x".repeat(2001) })).status, 400);
    const paidText = Array.from({ length: MIN_PAID_WORDS + 10 }, () => "masal").join(" ");
    const paidResult = await publish({
      title: "Ücretli bölüm",
      content: paidText,
      isPaid: true,
      price: CHAPTER_PRICES[0],
      authorNote: "Yalnızca satın alanların göreceği not.",
    });
    assert.equal(paidResult.status, 200);
    const paidChapterId = (await paidResult.json() as any).chapterId;
    assert.equal(documents.get(`chapters/${paidChapterId}`).authorNote, "",
      "paid notes must not be exposed on the public chapter document");
    assert.equal(documents.get(`paidChapterContent/${paidChapterId}`).authorNote, "Yalnızca satın alanların göreceği not.");
    const pending = await (await publish({ content: text + " Hikayede bir cinayet var." })).json() as any;
    assert.equal(pending.action, "pending_review");
    assert.equal(documents.get(`chapters/${pending.chapterId}`).status, "pending_review");
    const pendingBook = await (await publish({
      storyId: "pending-book",
      content: text + " Hikayede bir cinayet var.",
    })).json() as any;
    assert.equal(pendingBook.action, "pending_review");
    assert.equal(documents.get(`chapters/${pendingBook.chapterId}`).status, "pending_review");
    assert.equal(documents.get("stories/pending-book").status, "draft",
      "a new story stays unpublished while its first chapter awaits moderation");
    const sizeBefore = documents.size;
    const rejected = await (await publish({ content: text + " intihar et", status: "published" })).json() as any;
    assert.equal(rejected.action, "rejected");
    assert.equal(documents.size, sizeBefore, "rejection must leave all existing text unchanged");
    documents.set("stories/other", { authorId: "other" });
    assert.equal((await publish({ storyId: "other" })).status, 403);
    assert.equal((await publish({ storyId: "other", chapterId: first.chapterId })).status, 403);
    documents.set("users/author", { banned: true });
    assert.equal((await publish()).status, 403);
    documents.set("users/author", { accountDeletionPending: true });
    assert.equal((await publish()).status, 403);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
