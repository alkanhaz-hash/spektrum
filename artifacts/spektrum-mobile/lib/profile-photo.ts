import { Platform } from "react-native";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";
import { auth } from "./firebase";

export async function uploadProfilePhoto(uid: string, kind: "avatar" | "cover", localUri: string): Promise<string> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) throw new Error("Fotoğraf değiştirmek için giriş yapmalısın.");
  const base = (process.env.EXPO_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");
  if (!base && Platform.OS !== "web") throw new Error("Fotoğraf hizmeti bu sürümde yapılandırılmamış.");
  const image = await manipulateAsync(localUri, [{ resize: { width: kind === "avatar" ? 384 : 960 } }], {
    compress: 0.75, format: SaveFormat.JPEG,
  });
  const headers = { "Content-Type": "image/jpeg", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` };
  let status: number, text: string;
  if (Platform.OS === "web") {
    const blob = await (await fetch(image.uri)).blob();
    if (blob.size > 512 * 1024) throw new Error("Fotoğraf çok büyük. Daha küçük bir fotoğraf seç.");
    const response = await fetch(`${base}/api/profile-media/${kind}`, {
      method: "PUT", headers, body: blob, signal: AbortSignal.timeout(30_000),
    });
    status = response.status; text = await response.text();
  } else {
    try {
      const info = await FileSystem.getInfoAsync(image.uri);
      if (!info.exists || info.size > 512 * 1024) throw new Error("Fotoğraf çok büyük. Daha küçük bir fotoğraf seç.");
      const response = await FileSystem.uploadAsync(`${base}/api/profile-media/${kind}`, image.uri, {
        httpMethod: "PUT", headers, uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      });
      status = response.status; text = response.body;
    } finally {
      if (image.uri !== localUri) await FileSystem.deleteAsync(image.uri, { idempotent: true }).catch(() => {});
    }
  }
  let body;
  try { body = JSON.parse(text); } catch { throw new Error("Fotoğraf hizmetine ulaşılamadı. Tekrar dene."); }
  if (status < 200 || status >= 300 || typeof body?.url !== "string" || !body.url.startsWith("/api/profile-media/")) {
    throw Object.assign(new Error(body?.error ?? "Fotoğraf yüklenemedi. Tekrar dene."), { code: "profile-photo/rejected" });
  }
  return new URL(body.url, base || window.location.origin).href;
}
