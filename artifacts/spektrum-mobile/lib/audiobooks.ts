import { useEffect, useState } from "react";

let cache: { ids: Promise<string[]>; until: number } | null = null;

export function getAudiobookIds(): Promise<string[]> {
  if (!cache || cache.until <= Date.now()) {
    const base = (process.env.EXPO_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");
    const ids = fetch(`${base}/api/audiobooks`).then(async response => {
      if (!response.ok) throw new Error("Sesli kitaplar yüklenemedi.");
      return (await response.json()).storyIds as string[];
    });
    cache = { ids, until: Date.now() + 60_000 };
    ids.catch(() => { cache = null; });
  }
  return cache.ids;
}

export function useHasAudio(storyId: string) {
  const [has, setHas] = useState(false);
  useEffect(() => {
    getAudiobookIds().then(ids => setHas(ids.includes(storyId))).catch(() => {});
  }, [storyId]);
  return has;
}
