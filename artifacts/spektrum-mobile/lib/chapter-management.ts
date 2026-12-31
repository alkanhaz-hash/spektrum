import { auth } from "./firebase";

type ChapterAudioResponse = { audio: { id: string } | null };

async function authenticatedFetch(path: string, init: RequestInit = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Bölüm silmek için giriş yapmalısın.");
  const token = await user.getIdToken();
  let response: Response;
  try {
    response = await fetch(`${process.env.EXPO_PUBLIC_API_BASE ?? ""}/api${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...init.headers,
      },
    });
  } catch {
    throw new Error("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.");
  }
  return response;
}

async function responseError(response: Response, fallback: string) {
  const data = await response.json().catch(() => null);
  return new Error(data?.error ?? fallback);
}

export async function deleteChapter(chapterId: string): Promise<void> {
  const encodedId = encodeURIComponent(chapterId);
  const audioResponse = await authenticatedFetch(`/chapter-audio/${encodedId}`);
  if (!audioResponse.ok) throw await responseError(audioResponse, "Bölüm sesi kontrol edilemedi.");
  const { audio } = await audioResponse.json() as ChapterAudioResponse;

  if (audio) {
    const audioDelete = await authenticatedFetch(`/chapter-audio/${encodedId}`, {
      method: "DELETE",
      headers: { "If-Match": audio.id },
    });
    if (!audioDelete.ok && audioDelete.status !== 204) {
      throw await responseError(audioDelete, "Bölüm sesi silinemedi; bölüm korunuyor.");
    }
  }

  const chapterResponse = await authenticatedFetch(`/chapters/${encodedId}`, { method: "DELETE" });
  if (!chapterResponse.ok && chapterResponse.status !== 204) {
    throw await responseError(chapterResponse, "Bölüm silinemedi.");
  }
}
