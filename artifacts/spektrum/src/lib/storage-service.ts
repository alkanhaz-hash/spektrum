import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { storage } from "./firebase";

/**
 * Converts any image file to WebP using canvas API.
 * Falls back to original file if browser doesn't support it.
 */
async function convertToWebP(file: File, maxDimension?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = maxDimension ? Math.min(1, maxDimension / Math.max(img.width, img.height)) : 1;
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        if (maxDimension) reject(new Error("Fotoğraf hazırlanamadı."));
        else resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          if (maxDimension && !blob) reject(new Error("Fotoğraf hazırlanamadı."));
          else resolve(blob || file);
        },
        "image/webp",
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (maxDimension) reject(new Error("Fotoğraf okunamadı."));
      else resolve(file);
    };
    img.src = url;
  });
}

export async function uploadStoryCover(uid: string, storyId: string, file: File): Promise<string> {
  const webpBlob = await convertToWebP(file);
  // Sahibe göre izole yol — Storage kuralları yalnızca sahibinin yazmasına izin verir.
  const storageRef = ref(storage, `story-covers/${uid}/${storyId}.webp`);
  await uploadBytes(storageRef, webpBlob, { contentType: "image/webp" });
  return getDownloadURL(storageRef);
}

export async function uploadMessageMedia(conversationId: string, uid: string, file: File): Promise<string> {
  const isGif = file.type === "image/gif";
  const ext = isGif ? "gif" : "webp";
  const uploadBlob: Blob = isGif ? file : await convertToWebP(file);
  // BUG FIX: uploadBlob'un gerçek MIME tipini kullan (WebP dönüşümü sonrası file.type geçersiz olur)
  const contentType = isGif ? "image/gif" : "image/webp";
  const storageRef = ref(storage, `messages/${conversationId}/${uid}/${Date.now()}.${ext}`);
  await uploadBytes(storageRef, uploadBlob, { contentType });
  return getDownloadURL(storageRef);
}

export async function uploadUserAvatar(uid: string, file: File): Promise<string> {
  const webpBlob = await convertToWebP(file, 512);
  const storageRef = ref(storage, `avatars/${uid}/avatar.webp`);
  await uploadBytes(storageRef, webpBlob, { contentType: webpBlob.type });
  return getDownloadURL(storageRef);
}

export async function uploadUserCover(uid: string, file: File): Promise<string> {
  const webpBlob = await convertToWebP(file, 1280);
  const storageRef = ref(storage, `covers/users/${uid}/cover.webp`);
  await uploadBytes(storageRef, webpBlob, { contentType: webpBlob.type });
  return getDownloadURL(storageRef);
}


export async function uploadStatusImage(uid: string, file: File): Promise<string> {
  const isGif = file.type === "image/gif";
  const ext = isGif ? "gif" : "webp";
  const uploadBlob: Blob = isGif ? file : await convertToWebP(file);
  const contentType = isGif ? "image/gif" : "image/webp";
  const storageRef = ref(storage, `statuses/${uid}/${Date.now()}.${ext}`);
  await uploadBytes(storageRef, uploadBlob, { contentType });
  return getDownloadURL(storageRef);
}

export async function uploadTalentWork(userId: string, file: File): Promise<string> {
  const webpBlob = await convertToWebP(file);
  const storageRef = ref(storage, `talent/${userId}/${Date.now()}.webp`);
  await uploadBytes(storageRef, webpBlob, { contentType: "image/webp" });
  return getDownloadURL(storageRef);
}

/**
 * Firebase Storage download URL'sinden storage path'ini çıkararak dosyayı siler.
 * BUG FIX: refFromURL() modüler SDK'da (v9+) bulunmaz.
 * Download URL formatı: https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{encodedPath}?alt=media&token=...
 */
export async function deleteFile(url: string): Promise<void> {
  try {
    const match = url.match(/\/o\/(.+?)(\?|$)/);
    if (!match) return;
    const storagePath = decodeURIComponent(match[1]);
    const fileRef = ref(storage, storagePath);
    await deleteObject(fileRef);
  } catch {
    // Zaten silinmiş veya bulunamayan dosyalar için sessizce geç
  }
}
