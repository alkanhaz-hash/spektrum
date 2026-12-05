import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { withNormalizedAudio } from "../src/lib/chapter-audio-normalize";
import { createAudioPlaybackService, validPlaybackCopy, type StoredAudio } from "../src/lib/chapter-audio-playback";
import type { AudioObjectStore } from "../src/lib/chapter-audio-storage";

const recording = execFileSync("ffmpeg", [
  "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2",
  "-c:a", "libopus", "-f", "webm", "pipe:1",
]);
async function bytes(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
function fixture() {
  const audio: StoredAudio = {
    id: "source-version", ownerUid: "author", fileName: "recording.webm", sizeBytes: recording.length,
    mime: "audio/webm", objectPath: "chapter-audio/author/chapter/source-version", storageProvider: "r2",
  };
  let document: StoredAudio | undefined = { ...audio };
  const objects = new Map<string, Buffer>([[audio.objectPath, recording]]);
  let reads = 0, uploads = 0, beforeTransaction: (() => void) | undefined, loseAcknowledgement = false;
  const store: AudioObjectStore = {
    provider: "r2",
    read(key) { ++reads; return Readable.from(objects.get(key) ?? []); },
    async upload(key, stream) { ++uploads; objects.set(key, await bytes(stream)); },
    async delete(key) { objects.delete(key); },
    async deletePrefix() { return 0; }, async prefixExists() { return false; },
  };
  const ref = { get: async () => ({ data: () => document }) };
  const db = {
    collection: () => ({ doc: () => ref }),
    runTransaction: async (work: any) => {
      beforeTransaction?.();
      const result = await work({
        get: () => ref.get(),
        update: (_ref: unknown, value: Partial<StoredAudio>) => { document = { ...document!, ...value }; },
      });
      if (loseAcknowledgement) throw new Error("commit acknowledgement lost");
      return result;
    },
  };
  const service = createAudioPlaybackService({ db: (() => db) as any, storeFor: () => store, uploadStore: () => store });
  return {
    audio, objects, service, get document() { return document; }, get reads() { return reads; }, get uploads() { return uploads; },
    replaceDuringConversion() { beforeTransaction = () => { document = { ...audio, id: "replacement" }; }; },
    loseCommitAcknowledgement() { loseAcknowledgement = true; },
  };
}

test("a streamed durationless WebM becomes fast-start AAC/M4A with finite duration", async () => {
  const normalized = await withNormalizedAudio(() => Readable.from(recording), async result => {
    assert.equal(result.mime, "audio/mp4");
    const data = await bytes(result.stream);
    assert.equal(data.length, result.sizeBytes);
    return data;
  });
  assert.equal(normalized.subarray(4, 8).toString(), "ftyp");
  assert(normalized.indexOf("moov") < normalized.indexOf("mdat"), "metadata precedes audio for streaming");
  const probe = JSON.parse(execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration:stream=codec_name", "-of", "json", "pipe:0",
  ], { input: normalized }).toString());
  assert.equal(probe.streams[0].codec_name, "aac");
  assert(Number(probe.format.duration) >= 1);
});

test("existing audio gains one cached playback copy; original and source version are preserved", async () => {
  const f = fixture();
  const [first, concurrent] = await Promise.all([f.service.ensure("chapter", f.audio), f.service.ensure("chapter", f.audio)]);
  assert.deepEqual(first, concurrent);
  assert.equal(first.id, f.audio.id);
  assert.equal(f.reads, 1);
  assert.equal(f.uploads, 1);
  assert(f.objects.get(f.audio.objectPath)?.equals(recording));
  assert(validPlaybackCopy(first));
  assert.deepEqual(await f.service.ensure("chapter", f.document!), first);
  assert.equal(f.uploads, 1);
});

test("a concurrent replacement cannot be overwritten; its unused conversion is removed", async () => {
  const f = fixture();
  f.replaceDuringConversion();
  await assert.rejects(f.service.ensure("chapter", f.audio), /değişti/);
  assert.equal(f.document?.id, "replacement");
  assert.deepEqual([...f.objects.keys()], [f.audio.objectPath]);
});

test("MP3/M4A playback bypasses conversion and invalid/stale cached paths are not trusted", async () => {
  const f = fixture();
  const mp3 = { ...f.audio, mime: "audio/mpeg", fileName: "audio.mp3" };
  assert.equal(await f.service.ensure("chapter", mp3), mp3);
  assert.equal(f.reads, 0);
  assert.equal(validPlaybackCopy({ ...f.audio, playback: {
    sourceId: "other-version", objectPath: `${f.audio.objectPath}.playback/a.m4a`, sizeBytes: 1000, mime: "audio/mp4", storageProvider: "r2",
  } }), null);
});

test("a lost database acknowledgement cannot delete an already attached playback copy", async () => {
  const f = fixture();
  f.loseCommitAcknowledgement();
  await assert.rejects(f.service.ensure("chapter", f.audio), /acknowledgement lost/);
  const copy = validPlaybackCopy(f.document!);
  assert(copy);
  assert(f.objects.has(copy.objectPath));
  assert(f.objects.has(f.audio.objectPath));
  assert.equal((await f.service.ensure("chapter", f.document!)).playback?.objectPath, copy.objectPath);
});

test("new uploads keep their source and return a private normalized copy before attachment", async () => {
  const f = fixture();
  const prepared = await f.service.prepareUpload(f.audio);
  assert(validPlaybackCopy(prepared));
  assert(f.objects.get(f.audio.objectPath)?.equals(recording));
  assert.equal(f.document?.playback, undefined, "new metadata is not committed before caller's ownership transaction");
});

test("corrupt WebM conversion rejects without changing the source metadata", async () => {
  await assert.rejects(withNormalizedAudio(() => Readable.from(Buffer.from("not a WebM")), async () => {
    assert.fail("invalid conversion must not be consumed");
  }), /normalization failed/);
});
