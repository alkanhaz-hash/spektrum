import { auth } from "./firebase";

export async function notifyPushEvent(source: string, sourceId: string, bearer?: string) {
  const token = bearer ?? await auth.currentUser?.getIdToken();
  if (!token) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("/api/push/event", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ source, sourceId }), signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error("Push rejected");
      return;
    } catch {
      if (attempt === 1) console.warn("[push] Bildirim gönderilemedi.");
      else await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}
