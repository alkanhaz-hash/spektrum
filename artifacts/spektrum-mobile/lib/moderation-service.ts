export interface ModerationResult {
  safe: boolean;
  action: "approved" | "pending_review" | "rejected";
  categories: string[];
  score: number;
  reason: string | null;
}

export async function publishChapterContent(input: {
  storyId: string; chapterId?: string; title: string; content: string; order: number;
  authorNote?: string; isPaid: boolean; price: number;
}): Promise<ModerationResult & { chapterId: string }> {
  const { auth } = await import("./firebase");
  if (!auth.currentUser) throw new Error("Yayınlamak için giriş yapmalısın.");
  const response = await fetch(`${getApiBase()}/api/chapters/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Bölüm yayınlanamadı.");
  return data;
}

function getApiBase(): string {
  return process.env.EXPO_PUBLIC_API_BASE ?? "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      // "data:image/jpeg;base64,XXXX" → "XXXX"
      const base64 = result.split(",")[1] ?? "";
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Base64 dönüşümü başarısız"));
    reader.readAsDataURL(blob);
  });
}

export async function checkImageSafety(asset: {
  mimeType?: string | null;
  fileSize?: number | null;
  uri: string;
}): Promise<ModerationResult> {
  const apiBase = getApiBase();
  const url = `${apiBase}/api/moderation/media`;
  try {
    let imageBase64: string | undefined;
    try {
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      imageBase64 = await blobToBase64(blob);
    } catch {
      // Base64 alınamadı — sadece metadata gönder, sunucu yine de format kontrolü yapar
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mimeType: asset.mimeType ?? "image/jpeg",
        fileSizeBytes: asset.fileSize ?? 0,
        ...(imageBase64 ? { imageBase64 } : {}),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<ModerationResult>;
  } catch {
    // Fail-closed: moderasyon servisine ulaşılamıyorsa gönderimi engelle.
    return {
      safe: false,
      action: "rejected",
      categories: [],
      score: 0,
      reason: "Moderasyon servisine ulaşılamadı. Lütfen tekrar dene.",
    };
  }
}

export async function moderateText(text: string, language: "tr" | "en" = "tr"): Promise<ModerationResult> {
  const apiBase = getApiBase();
  const url = `${apiBase}/api/moderation/text`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<ModerationResult>;
  } catch {
    return {
      safe: true,
      action: "pending_review",
      categories: [],
      score: 0,
      reason: language === "en"
        ? "The moderation service could not be reached; the content was sent for review."
        : "Moderasyon servisine ulaşılamadı; içerik incelemeye alındı.",
    };
  }
}
