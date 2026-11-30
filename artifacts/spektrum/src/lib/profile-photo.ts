import { auth } from "./firebase";

async function preparePhoto(file: File, kind: "avatar" | "cover"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const source = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(source);
      const max = kind === "avatar" ? 384 : 960;
      const ratio = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) { reject(new Error("Fotoğraf hazırlanamadı.")); return; }
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        if (!blob || blob.size > 512 * 1024) reject(new Error("Fotoğraf çok büyük. Daha küçük bir fotoğraf seç."));
        else resolve(blob);
      }, "image/jpeg", 0.75);
    };
    image.onerror = () => { URL.revokeObjectURL(source); reject(new Error("Fotoğraf okunamadı.")); };
    image.src = source;
  });
}

export async function uploadProfilePhoto(uid: string, kind: "avatar" | "cover", file: File): Promise<string> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) throw new Error("Fotoğraf değiştirmek için giriş yapmalısın.");
  const image = await preparePhoto(file, kind);
  const response = await fetch(`/api/profile-media/${kind}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: image,
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || typeof body?.url !== "string" || !body.url.startsWith("/api/profile-media/")) {
    throw Object.assign(new Error(body?.error ?? "Fotoğraf yüklenemedi. Tekrar dene."), { code: "profile-photo/rejected" });
  }
  return new URL(body.url, window.location.origin).href;
}
