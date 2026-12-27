import { auth } from "./firebase";

// Must match the server format: [[gorsel:<uid>/<32 hex>]]
const MARKER = /\[\[gorsel:([A-Za-z0-9_-]{1,128}\/[a-f0-9]{32})\]\]/g;

export const chapterImageUrl = (key: string) => `/api/chapter-images/${key}`;
export const stripImageMarkers = (content: string) => content.replace(MARKER, " ");
export const imageKeys = (content: string) => [...content.matchAll(MARKER)].map(match => match[1]!);
export const removeImage = (content: string, key: string) =>
  content.replace(`[[gorsel:${key}]]`, "").replace(/\n{3,}/g, "\n\n").trim();

export function insertImage(content: string, marker: string, position: number) {
  const before = content.slice(0, position).replace(/\s+$/, "");
  const after = content.slice(position).replace(/^\s+/, "");
  return `${before}${before ? "\n\n" : ""}${marker}\n\n${after}`;
}

export type ChapterBlock = { type: "text"; text: string; textIndex: number } | { type: "image"; key: string };

export function chapterBlocks(content: string): ChapterBlock[] {
  let textIndex = 0;
  return content.replace(MARKER, "\n$&\n").split(/\n+/).filter(p => p.trim())
    .map((p): ChapterBlock => {
      const key = imageKeys(p)[0];
      return key ? { type: "image", key } : { type: "text", text: p, textIndex: textIndex++ };
    });
}

async function toJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Görsel hazırlanamadı.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error("Görsel hazırlanamadı.")), "image/jpeg", 0.7));
}

export async function uploadChapterImage(file: File): Promise<string> {
  if (!auth.currentUser) throw new Error("Görsel eklemek için giriş yapmalısın.");
  const response = await fetch("/api/chapter-images", {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: await toJpeg(file),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.marker) throw new Error(body?.error ?? "Görsel yüklenemedi. Tekrar dene.");
  return body.marker;
}
