import type { ChapterAudio } from "@workspace/api-client-react";

type AudioResponse = Pick<Response, "ok" | "status" | "headers" | "json">;

function invalidResponse(status: number): Error {
  return Object.assign(
    new Error("Ses hizmetinden geçerli yanıt alınamadı. Lütfen tekrar dene."),
    { status, code: "AUDIO_INVALID_RESPONSE" },
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only an explicit successful { audio: null } means no recording exists. */
export async function readChapterAudioStateResponse(response: AudioResponse): Promise<{ audio: ChapterAudio | null; canUpload: boolean }> {
  if (!/\bapplication\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get("content-type") ?? "")) {
    throw invalidResponse(response.status);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw invalidResponse(response.status);
  }
  if (!response.ok) {
    const message = record(data) && typeof data.error === "string"
      ? data.error
      : "Ses yüklenemedi. Tekrar dene.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  if (!record(data) || !Object.hasOwn(data, "audio") || typeof data.canUpload !== "boolean") throw invalidResponse(response.status);
  if (data.audio === null) return { audio: null, canUpload: data.canUpload };
  const audio = data.audio;
  if (!record(audio) || typeof audio.id !== "string" || !audio.id
      || typeof audio.fileName !== "string" || !audio.fileName
      || typeof audio.sizeBytes !== "number" || !Number.isFinite(audio.sizeBytes) || audio.sizeBytes <= 0
      || typeof audio.playbackUrl !== "string" || !audio.playbackUrl.startsWith("/api/chapter-audio-stream?")) {
    throw invalidResponse(response.status);
  }
  return { audio: audio as unknown as ChapterAudio, canUpload: data.canUpload };
}

export async function readChapterAudioResponse(response: AudioResponse): Promise<ChapterAudio | null> {
  return (await readChapterAudioStateResponse(response)).audio;
}
