import { randomUUID } from "node:crypto";
import type { adminDb } from "./firebase-admin";
import { AudioError, MAX_AUDIO_BYTES } from "./chapter-audio-core";
import type { AudioObjectStore, AudioStorageProvider } from "./chapter-audio-storage";
import { withNormalizedAudio } from "./chapter-audio-normalize";

export type PlaybackCopy = {
  sourceId: string; objectPath: string; sizeBytes: number; mime: "audio/mp4"; storageProvider: "r2";
};
export type StoredAudio = {
  id: string; fileName: string; sizeBytes: number; mime: string; ownerUid: string; objectPath: string;
  storageProvider?: AudioStorageProvider; playback?: PlaybackCopy;
};

export function validPlaybackCopy(audio: StoredAudio): PlaybackCopy | null {
  const copy = audio.playback;
  return copy?.sourceId === audio.id && copy.storageProvider === "r2" && copy.mime === "audio/mp4"
    && copy.objectPath.startsWith(`${audio.objectPath}.playback/`)
    && Number.isSafeInteger(copy.sizeBytes) && copy.sizeBytes >= 128 && copy.sizeBytes <= MAX_AUDIO_BYTES ? copy : null;
}

/** Deduplicates conversion per source within this process; Firestore picks the winner across instances. */
export function createAudioPlaybackService(services: {
  db: typeof adminDb; storeFor: (audio: StoredAudio) => AudioObjectStore;
  uploadStore: () => AudioObjectStore | null;
}) {
  const inFlight = new Map<string, Promise<StoredAudio>>();
  const convert = async (audio: StoredAudio): Promise<StoredAudio> => {
    const store = services.uploadStore();
    if (!store || store.provider !== "r2") throw new AudioError(503, "Ses işleme için R2 depolaması kullanılamıyor.");
    const objectPath = `${audio.objectPath}.playback/${randomUUID()}.m4a`;
    try {
      const playback = await withNormalizedAudio(() => services.storeFor(audio).read(audio.objectPath), async ({ stream, sizeBytes, mime }) => {
        await store.upload(objectPath, stream, mime);
        return { sourceId: audio.id, objectPath, sizeBytes, mime, storageProvider: "r2" as const };
      });
      return { ...audio, playback };
    } catch (error) {
      await store.delete(objectPath).catch(() => {});
      throw error;
    }
  };
  return {
    // New uploads are converted before their metadata replaces the previous recording.
    prepareUpload: convert,
    async ensure(chapterId: string, audio: StoredAudio): Promise<StoredAudio> {
      if (audio.mime !== "audio/webm" || validPlaybackCopy(audio)) return audio;
      const key = `${chapterId}:${audio.id}`;
      const existing = inFlight.get(key);
      if (existing) return existing;
      const work = (async () => {
        const ref = services.db().collection("chapterAudio").doc(chapterId);
        // Another request may have finished after the caller read its metadata.
        const latest = (await ref.get()).data() as StoredAudio | undefined;
        if (!latest || latest.id !== audio.id) throw new AudioError(409, "Ses kaydı değişti. Sayfayı yenileyip tekrar dene.");
        if (validPlaybackCopy(latest)) return latest;
        const converted = await convert(audio);
        let attached = false;
        try {
          const result = await services.db().runTransaction(async tx => {
            const current = (await tx.get(ref)).data() as StoredAudio | undefined;
            if (!current || current.id !== audio.id) throw new AudioError(409, "Ses kaydı değişti. Sayfayı yenileyip tekrar dene.");
            if (validPlaybackCopy(current)) return current;
            tx.update(ref, { playback: converted.playback });
            return { ...current, playback: converted.playback };
          });
          attached = result.playback?.objectPath === converted.playback?.objectPath;
          return result;
        } finally {
          if (!attached) {
            // A transaction can commit even if its acknowledgement is lost.
            // On an uncertain read prefer a possible orphan over deleting an attached copy.
            const current = await ref.get().then(snap => ({ known: true, audio: snap.data() as StoredAudio | undefined }))
              .catch(() => ({ known: false, audio: undefined }));
            if (current.known && current.audio?.playback?.objectPath !== converted.playback!.objectPath) {
              await services.uploadStore()!.delete(converted.playback!.objectPath).catch(() => {});
            }
          }
        }
      })();
      inFlight.set(key, work);
      try { return await work; } finally { inFlight.delete(key); }
    },
  };
}
