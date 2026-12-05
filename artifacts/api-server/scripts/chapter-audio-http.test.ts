import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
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
      update: (ref: any, data: any) => documents.set(ref.path, { ...documents.get(ref.path), ...data }),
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
    const webm = execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=1.2",
      "-c:a", "libopus", "-f", "webm", "pipe:1",
    ]);
    const uploaded = await fetch(endpoint, {
      method: "PUT",
      headers: { ...authorization, "If-Match": audio.id, "X-Audio-Name": "Kayit.webm", "Content-Type": "audio/webm" },
      body: webm,
    });
    assert.equal(uploaded.status, 200, await uploaded.clone().text());
    const newAudio = (await uploaded.json() as any).audio;
    const stored = documents.get("chapterAudio/qa-chapter");
    assert.equal(stored.playback.mime, "audio/mp4");
    assert.equal(stored.id, newAudio.id);
    assert(await store.prefixExists(stored.objectPath), "original WebM is retained");
    const played = await fetch(`${base}${newAudio.playbackUrl}`, { headers: { Range: "bytes=0-127" } });
    assert.equal(played.status, 206);
    assert.equal(played.headers.get("content-type"), "audio/mp4");
    assert.equal(played.headers.get("content-range"), `bytes 0-127/${stored.playback.sizeBytes}`);
    assert.equal(Buffer.from(await played.arrayBuffer()).subarray(4, 8).toString(), "ftyp");
    const head = await fetch(`${base}${newAudio.playbackUrl}`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(stored.playback.sizeBytes));
    const removed = await fetch(endpoint, { method: "DELETE", headers: { ...authorization, "If-Match": newAudio.id } });
    assert.equal(removed.status, 204);
    assert.equal(documents.has("chapterAudio/qa-chapter"), false);
    assert.equal(await store.prefixExists(stored.objectPath), false, "explicit delete removes original and listening copy");

    // An existing WebM is upgraded lazily without replacing its source/version.
    const originalPath = `chapter-audio/${uid}/qa-chapter/existing-version`;
    await store.upload(originalPath, Readable.from(webm), "audio/webm");
    documents.set("chapterAudio/qa-chapter", {
      id: "existing-version", fileName: "Onceki.webm", sizeBytes: webm.length, mime: "audio/webm",
      ownerUid: uid, objectPath: originalPath, storageProvider: "r2",
    });
    const recovered = await fetch(endpoint);
    assert.equal(recovered.status, 200);
    const recoveredAudio = (await recovered.json() as any).audio;
    assert.equal(recoveredAudio.id, "existing-version");
    assert(documents.get("chapterAudio/qa-chapter").playback);
    assert(await store.prefixExists(originalPath));
    const playOld = await fetch(`${base}${recoveredAudio.playbackUrl}`);
    assert.equal(playOld.status, 200);
    assert.equal(playOld.headers.get("content-type"), "audio/mp4");
    const normalized = Buffer.from(await playOld.arrayBuffer());
    const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "pipe:0"], { input: normalized }).toString());
    assert(duration >= 1 && duration < 2);
    const invalid = Buffer.alloc(512); Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).copy(invalid);
    const badReplace = await fetch(endpoint, {
      method: "PUT", headers: { ...authorization, "If-Match": recoveredAudio.id, "X-Audio-Name": "Bozuk.webm", "Content-Type": "audio/webm" },
      body: invalid,
    });
    assert.equal(badReplace.status, 503);
    assert.equal(documents.get("chapterAudio/qa-chapter").id, "existing-version", "bad replacement preserves working metadata");
    assert(await store.prefixExists(originalPath), "bad replacement preserves original");
  } finally {
    await store.deletePrefix(`chapter-audio/${uid}/`);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
