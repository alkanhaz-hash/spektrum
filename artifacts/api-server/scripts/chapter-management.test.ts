import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createChapterManagementRouter } from "../src/routes/chapter-management";

test("chapter deletion is owner-only and preserves wallet transaction records", async () => {
  const documents = new Map<string, any>([
    ["users/author", { role: "author" }],
    ["users/reader", { role: "user" }],
    ["stories/book", { authorId: "author", chapterCount: 3 }],
    ["chapters/chapter-1", { storyId: "book", status: "published", content: "Full chapter", authorNote: "note", isPaid: true, price: 5 }],
    ["paidChapterContent/chapter-1", { content: "Full paid chapter", authorUid: "author", price: 5 }],
    ["chapterUnlocks/reader_chapter-1", { uid: "reader", chapterId: "chapter-1", price: 5 }],
    ["walletTransactions/reader_tx", { uid: "reader", type: "unlock", amount: -5, chapterId: "chapter-1" }],
  ]);
  const ref = (name: string, id: string) => ({ path: `${name}/${id}`, id });
  const db = {
    collection: (name: string) => ({ doc: (id: string) => ref(name, id) }),
    runTransaction: async (work: any) => {
      const writes: any[] = [];
      const result = await work({
        get: async (r: any) => ({ exists: documents.has(r.path), data: () => documents.get(r.path) }),
        update: (r: any, value: any) => writes.push(["update", r.path, value]),
        delete: (r: any) => writes.push(["delete", r.path]),
      });
      for (const [kind, path, value] of writes) {
        if (kind === "delete") documents.delete(path);
        else documents.set(path, { ...documents.get(path), ...value });
      }
      return result;
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as any).log = { error() {} }; next(); });
  app.use("/api", createChapterManagementRouter({
    auth: () => ({ verifyIdToken: async (token: string) => {
      if (token !== "author" && token !== "reader") throw new Error("invalid");
      return { uid: token, firebase: { sign_in_provider: "password" } };
    } }) as any,
    db: () => db as any,
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/chapters/chapter-1`;
  try {
    assert.equal((await fetch(base, { method: "DELETE" })).status, 401);
    assert.equal((await fetch(base, { method: "DELETE", headers: { Authorization: "Bearer reader" } })).status, 403);
    assert.equal(documents.get("chapters/chapter-1").status, "published");

    const deleted = await fetch(base, { method: "DELETE", headers: { Authorization: "Bearer author" } });
    assert.equal(deleted.status, 204);
    assert.equal(documents.get("chapters/chapter-1").status, "deleted");
    assert.equal(documents.get("chapters/chapter-1").content, "");
    assert.equal(documents.get("stories/book").chapterCount, 2);
    assert.equal(documents.has("paidChapterContent/chapter-1"), false);
    assert.equal(documents.has("chapterUnlocks/reader_chapter-1"), true);
    assert.equal(documents.has("walletTransactions/reader_tx"), true);

    assert.equal((await fetch(base, { method: "DELETE", headers: { Authorization: "Bearer author" } })).status, 204);
    assert.equal(documents.get("stories/book").chapterCount, 2, "retry must not decrement the story count twice");
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
