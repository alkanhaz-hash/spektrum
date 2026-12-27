import { Platform } from "react-native";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";

// Must match the server format: [[gorsel:<uid>/<32 hex>]]
const MARKER = /\[\[gorsel:([A-Za-z0-9_-]{1,128}\/[a-f0-9]{32})\]\]/g;
const base = () => (process.env.EXPO_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");

export const chapterImageUrl = (key: string) => `${base()}/api/chapter-images/${key}`;
export const stripImageMarkers = (content: string) => content.replace(MARKER, " ");
export const imageKeys = (content: string) => [...content.matchAll(MARKER)].map(match => match[1]!);
export const removeImage = (content: string, key: string) =>
  content.replace(`[[gorsel:${key}]]`, "").replace(/\n{3,}/g, "\n\n").trim();

/** Puts the marker on its own paragraph at the cursor. */
export function insertImage(content: string, marker: string, position: number) {
  const before = content.slice(0, position).replace(/\s+$/, "");
  const after = content.slice(position).replace(/^\s+/, "");
  return `${before}${before ? "\n\n" : ""}${marker}\n\n${after}`;
}

export type ChapterBlock = { type: "text"; text: string; textIndex: number } | { type: "image"; key: string };

/** textIndex counts only text paragraphs, so existing line comments keep their position. */
export function chapterBlocks(content: string): ChapterBlock[] {
  let textIndex = 0;
  return content.replace(MARKER, "\n\n$&\n\n").split(/\n\n+/).map(p => p.trim()).filter(Boolean)
    .map((p): ChapterBlock => {
      const key = imageKeys(p)[0];
      return key ? { type: "image", key } : { type: "text", text: p, textIndex: textIndex++ };
    });
}

export async function uploadChapterImage(localUri: string, width: number, height: number): Promise<string> {
  const { auth } = await import("./firebase");
  if (!auth.currentUser) throw new Error("Görsel eklemek için giriş yapmalısın.");
  const image = await manipulateAsync(localUri,
    Math.max(width, height) > 1280 ? [{ resize: width >= height ? { width: 1280 } : { height: 1280 } }] : [],
    { compress: 0.7, format: SaveFormat.JPEG });
  const url = `${base()}/api/chapter-images`;
  const headers = { "Content-Type": "image/jpeg", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` };
  let status: number, text: string;
  if (Platform.OS === "web") {
    const response = await fetch(url, { method: "PUT", headers, body: await (await fetch(image.uri)).blob() });
    status = response.status; text = await response.text();
  } else {
    const response = await FileSystem.uploadAsync(url, image.uri, {
      httpMethod: "PUT", headers, uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    });
    status = response.status; text = response.body;
  }
  let body: { marker?: string; error?: string } | null = null;
  try { body = JSON.parse(text); } catch { /* handled below */ }
  if (status !== 200 || !body?.marker) throw new Error(body?.error ?? "Görsel yüklenemedi. Tekrar dene.");
  return body.marker;
}
