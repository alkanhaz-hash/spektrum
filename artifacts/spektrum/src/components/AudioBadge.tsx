import { useEffect, useState } from "react";
import { Headphones } from "lucide-react";

let cache: { ids: Promise<string[]>; until: number } | null = null;

export function getAudiobookIds(): Promise<string[]> {
  if (!cache || cache.until <= Date.now()) {
    const ids = fetch("/api/audiobooks").then(async response => {
      if (!response.ok) throw new Error("Sesli kitaplar yüklenemedi.");
      return (await response.json()).storyIds as string[];
    });
    cache = { ids, until: Date.now() + 60_000 };
    ids.catch(() => { cache = null; });
  }
  return cache.ids;
}

/** Headphone mark on a cover; the cover wrapper must be "relative". */
export default function AudioBadge({ storyId }: { storyId: string }) {
  const [has, setHas] = useState(false);
  useEffect(() => { getAudiobookIds().then(ids => setHas(ids.includes(storyId))).catch(() => {}); }, [storyId]);
  if (!has) return null;
  return (
    <span role="img" aria-label="Sesli kitap" title="Sesli kitap" className="absolute top-1 right-1 z-10 rounded-full bg-black/75 p-1.5 text-white">
      <Headphones className="w-3.5 h-3.5" />
    </span>
  );
}
