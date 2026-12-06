import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { readChapterAudioResponse } from "../lib/chapter-audio-response";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8" },
});
const recording = {
  id: "recording-1", fileName: "bolum.mp3", sizeBytes: 1024,
  playbackUrl: "/api/chapter-audio-stream?ticket=disposable-test-ticket",
};

test("a successful explicit null is the normal no-recording state", async () => {
  assert.equal(await readChapterAudioResponse(json({ audio: null, canUpload: false })), null);
});
test("an older server response keeps legacy playback compatible and upload disabled", async () => {
  const { readChapterAudioStateResponse } = await import("../lib/chapter-audio-response");
  assert.deepEqual(await readChapterAudioStateResponse(json({ audio: recording })), { audio: recording, canUpload: false });
});
test("existing audio preserves its signed playback path", async () => {
  assert.deepEqual(await readChapterAudioResponse(json({ audio: recording, canUpload: false })), recording);
});
test("Metro HTML is an invalid service response, never an absent recording", async () => {
  await assert.rejects(
    readChapterAudioResponse(new Response("<html>Metro</html>", { headers: { "Content-Type": "text/html" } })),
    { code: "AUDIO_INVALID_RESPONSE", status: 200 },
  );
});
test("malformed JSON is a readable error rather than a raw JSON.parse failure", async () => {
  await assert.rejects(
    readChapterAudioResponse(new Response("{", { headers: { "Content-Type": "application/json" } })),
    { code: "AUDIO_INVALID_RESPONSE" },
  );
});
test("an API error preserves its status and explanation", async () => {
  await assert.rejects(readChapterAudioResponse(json({ error: "Bu bölüme erişim iznin yok." }, 403)), {
    status: 403, message: "Bu bölüme erişim iznin yok.",
  });
});
test("missing or malformed audio metadata cannot silently become no recording", async () => {
  for (const data of [{}, [], { audio: {} }, { audio: { ...recording, playbackUrl: "https://wrong.example/audio.mp3" } }]) {
    await assert.rejects(readChapterAudioResponse(json(data)), { code: "AUDIO_INVALID_RESPONSE" });
  }
});
test("the primary preview enters the API proxy, not raw Metro", () => {
  const config = readFileSync(new URL("../../../.replit", import.meta.url), "utf8");
  const proxyPort = Number(config.match(/PORT=(\d+) pnpm --filter @workspace\/spektrum-mobile dev/)?.[1]);
  assert(proxyPort > 0);
  const ports = config.split("[[ports]]").slice(1).map(block => ({
    local: Number(block.match(/localPort\s*=\s*(\d+)/)?.[1]),
    external: Number(block.match(/externalPort\s*=\s*(\d+)/)?.[1]),
  }));
  assert.equal(ports.find(port => port.external === 80)?.local, proxyPort);
  assert.notEqual(ports.find(port => port.external === 80)?.local, proxyPort + 1);
});
test("the existing Play profile builds the intended release without automatic submission", () => {
  const eas = JSON.parse(readFileSync(new URL("../eas.json", import.meta.url), "utf8"));
  const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  assert.equal(eas.build["play-existing"].env.SPEKTRUM_ANDROID_TARGET, "existing-play");
  assert.equal(eas.build["play-existing"].env.SPEKTRUM_ANDROID_VERSION_CODE, "34");
  assert.equal(eas.build["play-existing"].extends, "production");
  assert.equal(eas.build.production.android.buildType, "app-bundle");
  assert.equal(app.expo.version, "2.0.9");
});
