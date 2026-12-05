import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import express from "express";
import { createChapterAudioRouter } from "../src/routes/chapter-audio";
import { createR2AudioStore } from "../src/lib/chapter-audio-storage";

// Explicit opt-in; touches only this test's unique object prefix, never customer records.
test("chapter audio API uploads to R2, issues private tickets, supports ranges and deletes", {
  skip: process.env.RUN_R2_AUDIO_SMOKE !== "1",
}, async () => {
  const store = createR2AudioStore();
  assert(store);
  const uid = `qa-audio-${randomUUID()}`;
  const documents = new Map<string, any>([
    [`users/${uid}`, { role: "user" }],
    ["stories/qa-book", { authorId: uid, status: "published" }],
    ["chapters/qa-chapter", { storyId: "qa-book", status: "published", isPaid: false }],
  ]);
  const makeRef = (name: string, id: string) => ({
    path: `${name}/${id}`,
    get: async () => ({ exists: documents.has(`${name}/${id}`), data: () => documents.get(`${name}/${id}`) }),
  });
  const db = {
    collection: (name: string) => ({ doc: (id: string) => makeRef(name, id) }),
    runTransaction: async (work: any) => work({
      get: (ref: any) => ref.get(),
      set: (ref: any, data: any) => documents.set(ref.path, data),
      delete: (ref: any) => documents.delete(ref.path),
    }),
  };
  const app = express();
  app.use((req, _res, next) => { (req as any).log = { error() {}, warn() {} }; next(); });
  app.use("/api", createChapterAudioRouter({
    auth: (() => ({
      verifyIdToken: async (token: string) => {
        if (token !== "qa-author") throw new Error("invalid");
        return { uid, email_verified: true, firebase: { sign_in_provider: "password" } };
      },
    })) as any,
    db: (() => db) as any,
    bucket: (() => { throw new Error("Legacy Firebase Storage must not be used"); }) as any,
    uploadStorage: store, legacyStorage: store,
    signingSecret: "disposable-audio-http-test",
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const endpoint = `${base}/api/chapter-audio/qa-chapter`;
  const authorization = { Authorization: "Bearer qa-author" };
  const mp3 = await readFile(new URL("../../../generated-artifacts/audio-test.mp3", import.meta.url));
  try {
    assert.deepEqual(await (await fetch(endpoint)).json(), { audio: null, canUpload: true });
    assert.equal((await fetch(endpoint, { method: "PUT", body: mp3 })).status, 401);
    const response = await fetch(endpoint, {
      method: "PUT",
      headers: { ...authorization, "If-Match": "none", "X-Audio-Name": "Deneme.mp3", "Content-Type": "audio/mpeg" },
      body: mp3,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { audio } = await response.json() as any;
    assert.equal(audio.fileName, "Deneme.mp3");
    assert.equal(documents.get("chapterAudio/qa-chapter").storageProvider, "r2");
    const partial = await fetch(`${base}${audio.playbackUrl}`, { headers: { Range: "bytes=0-127" } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), `bytes 0-127/${mp3.length}`);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), mp3.subarray(0, 128));
    assert.equal((await fetch(`${base}/api/chapter-audio-stream?ticket=invalid`)).status, 403);
    documents.get("chapters/qa-chapter").status = "draft";
    assert.equal((await fetch(endpoint)).status, 403, "guest cannot access draft audio");
    documents.get("chapters/qa-chapter").status = "published";
    const removed = await fetch(endpoint, { method: "DELETE", headers: { ...authorization, "If-Match": audio.id } });
    assert.equal(removed.status, 204);
    assert.equal(documents.has("chapterAudio/qa-chapter"), false);
  } finally {
    await store.deletePrefix(`chapter-audio/${uid}/`);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
