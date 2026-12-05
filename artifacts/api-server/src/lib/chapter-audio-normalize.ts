import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AudioError, MAX_AUDIO_BYTES } from "./chapter-audio-core";

let active = 0;
const MAX_CONVERSIONS = 2;
const TIMEOUT_MS = 5 * 60_000;

/** Disk-backed, bounded conversion. Originals never change; no arbitrary URLs or shell input. */
export async function withNormalizedAudio<T>(
  source: () => Readable,
  consume: (audio: { stream: Readable; sizeBytes: number; mime: "audio/mp4" }) => Promise<T>,
): Promise<T> {
  if (active >= MAX_CONVERSIONS) throw new AudioError(429, "Ses işleme şu an yoğun. Biraz sonra tekrar dene.");
  ++active;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(path.join(tmpdir(), "spektrum-audio-"));
    const input = path.join(directory, "source.webm");
    const output = path.join(directory, "playback.m4a");
    let bytes = 0;
    const guard = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        done(bytes > MAX_AUDIO_BYTES ? new AudioError(413, "Ses dosyası 100 MB sınırını aşıyor.") : null, chunk);
      },
    });
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), TIMEOUT_MS);
    try {
      await pipeline(source(), guard, createWriteStream(input, { flags: "wx", mode: 0o600 }), { signal: deadline.signal });
      await new Promise<void>((resolve, reject) => {
        const child = spawn("ffmpeg", [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-protocol_whitelist", "file,pipe", "-f", "matroska", "-i", input,
          "-map", "0:a:0", "-vn", "-map_metadata", "-1",
          "-c:a", "aac", "-b:a", "96k", "-ar", "48000", "-threads", "1",
          "-movflags", "+faststart", "-fs", String(MAX_AUDIO_BYTES + 65536), output,
        ], { stdio: ["ignore", "ignore", "pipe"], signal: deadline.signal, killSignal: "SIGKILL" });
        let detail = "";
        child.stderr.on("data", chunk => { if (detail.length < 4096) detail += String(chunk).slice(0, 4096 - detail.length); });
        child.once("error", reject);
        child.once("close", code => code === 0 ? resolve() : reject(new Error(`Audio normalization failed (${code}): ${detail}`)));
      });
      const result = await stat(output);
      if (result.size < 128) throw new AudioError(415, "Bu kayıt işlenemedi. Geçerli bir MP3 veya M4A dosyası seç.");
      if (result.size > MAX_AUDIO_BYTES) throw new AudioError(413, "İşlenen ses dosyası 100 MB sınırını aşıyor. Daha kısa bir kayıt seç.");
      return await consume({ stream: createReadStream(output), sizeBytes: result.size, mime: "audio/mp4" });
    } finally { clearTimeout(timer); }
  } finally {
    try { if (directory) await rm(directory, { recursive: true, force: true }); }
    finally { --active; }
  }
}
