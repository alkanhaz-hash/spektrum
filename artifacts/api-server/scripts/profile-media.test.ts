import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jpeg from "jpeg-js";
import { createProfileMediaRouter } from "../src/routes/profile-media";
import { compactProfileImage, profileImageKind } from "../src/lib/profile-media";

function picture(width = 800, height = 600) {
  return jpeg.encode({ width, height, data: Buffer.alloc(width * height * 4, 200) }, 75).data;
}

test("JPEGs are validated, resized, re-encoded and bounded; arbitrary files and kinds fail", () => {
  const result = compactProfileImage(picture(), "avatar");
  const image = jpeg.decode(result.bytes);
  assert.equal(image.width, 384);
  assert.equal(image.height, 288);
  assert.ok(result.bytes.length <= 64 * 1024);
  const cover = compactProfileImage(picture(1200, 600), "cover");
  assert.equal(jpeg.decode(cover.bytes).width, 960);
  assert.ok(cover.bytes.length <= 160 * 1024);
  assert.equal(compactProfileImage(picture(), "avatar").revision, result.revision);
  assert.throws(() => compactProfileImage(Buffer.from("<svg>not an image</svg>"), "avatar"));
  assert.throws(() => compactProfileImage(Buffer.alloc(512 * 1024 + 1), "avatar"));
  assert.throws(() => profileImageKind("../users"));
});

test("API enforces auth and active ownership, preserves profile fields, serves bytes, and overwrites only two media documents", async () => {
  const documents = new Map<string, Record<string, unknown>>([
    ["users/owner", { displayName: "Disposable", bio: "Keep this", avatarUrl: "https://old.test/avatar.jpg" }],
    ["users/blocked", { banned: true }],
    ["users/deleting", { accountDeletionPending: true }],
  ]);
  const db = {
    doc(path: string): any {
      return {
        path,
        collection: (name: string) => ({ doc: (id: string) => db.doc(`${path}/${name}/${id}`) }),
        get: async () => ({ exists: documents.has(path), data: () => documents.get(path) }),
      };
    },
    runTransaction: async (callback: any) => callback({
      get: (ref: any) => ref.get(),
      set: (ref: any, data: any) => documents.set(ref.path, data),
    }),
  };
  const app = express();
  app.use((req, _res, next) => { req.log = { error() {} } as any; next(); });
  app.use("/api", createProfileMediaRouter({
    auth: (() => ({
      verifyIdToken: async (token: string) => {
        if (token === "invalid") throw new Error("invalid");
        return { uid: token };
      },
    })) as any,
    db: (() => db) as any,
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/profile-media`;
  const put = (kind: string, uid?: string, body = picture(400, 300), type = "image/jpeg") => fetch(`${base}/${kind}`, {
    method: "PUT", body,
    headers: { "Content-Type": type, ...(uid ? { Authorization: `Bearer ${uid}` } : {}) },
  });
  try {
    assert.equal((await put("avatar")).status, 401);
    assert.equal((await put("avatar", "invalid")).status, 401);
    assert.equal((await put("avatar", "blocked")).status, 403);
    assert.equal((await put("avatar", "deleting")).status, 403);
    assert.equal((await put("avatar", "missing")).status, 403);
    assert.equal((await put("avatar", "owner", Buffer.from("fake"))).status, 400);
    assert.equal((await put("avatar", "owner", picture(), "image/svg+xml")).status, 415);
    for (const kind of ["avatar", "cover"]) {
      const response = await put(kind, "owner");
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.match(body.url, new RegExp(`/api/profile-media/owner/${kind}\\?v=`));
      const download = await fetch(new URL(body.url, base));
      assert.equal(download.status, 200);
      assert.equal(download.headers.get("content-type"), "image/jpeg");
      assert.equal(download.headers.get("x-content-type-options"), "nosniff");
      assert.ok(jpeg.decode(Buffer.from(await download.arrayBuffer())).width <= 960);
      const conditional = await fetch(new URL(body.url, base), { headers: { "If-None-Match": download.headers.get("etag")! } });
      assert.equal(conditional.status, 304);
    }
    assert.equal(documents.size, 5); // three fixture profiles + two owner media docs
    assert.equal(documents.get("users/owner")!.avatarUrl, "https://old.test/avatar.jpg");
    assert.equal(documents.get("users/owner")!.bio, "Keep this");
    assert.equal((await put("avatar", "owner")).status, 429);
    documents.delete("users/owner");
    assert.equal((await fetch(`${base}/owner/avatar`)).status, 404);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
