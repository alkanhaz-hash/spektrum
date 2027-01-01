import { auth } from "./firebase";

export type Wallet = { purchased: number; earned: number; lifetimeEarned: number; paidReads: number };
export type AuthorStatus = "none" | "pending" | "approved" | "rejected";
export type MoneyConfig = {
  agreementVersion: string; agreement: { title: string; content: string }[];
  chapterPrices: number[]; minPaidWords: number; authorSharePercent: number;
  earlyAuthorCohortSize: number; earlyAuthorSharePercent: number; standardAuthorSharePercent: number;
  boostCost: number; boostDays: number; minPayoutJetons: number; payoutTryPerJeton: number;
  products: Record<string, number>; purchaseKey: string | null;
};
export type Me = {
  authorStatus: AuthorStatus; agreementVersion: string | null; needsAgreementAcceptance: boolean;
  share: AuthorShareInfo; wallet: Wallet;
  transactions: { id: string; type: string; amount: number; title?: string; createdAt: number }[];
};
export type AuthorShareInfo = {
  percent: number | null; cohortPosition: number | null; assigned: boolean; contractEffectiveAt: number;
  firstYearEndsAt: number | null; special: boolean; reviewRequired: boolean;
};
export type AuthorPanel = {
  wallet: Wallet; share: AuthorShareInfo; totalReads: number; totalLikes: number; totalChapterLikes: number; totalComments: number;
  period: { days: 7 | 30 | 90; visitCount: number; sessionCount: number; completedCount: number;
    completionRate: number; activeSeconds: number; truncated: boolean; paidUnlocks: number;
    earnedJetons: number; chapterSalesJetons: number; weeklyPrizeJetons: number;
    referralEarnedJetons: number; otherEarnedJetons: number };
  earnings: { availableJetons: number; lifetimeEarnedJetons: number; chapterSalesJetons: number;
    weeklyPrizeJetons: number; referralCommissionJetons: number; otherEarnedJetons: number;
    pendingPayoutJetons: number; paidPayoutJetons: number;
    transactions: { id: string; type: string; amount: number; title?: string; createdAt: number;
      storyId?: string; chapterId?: string; weekId?: string }[] };
  referrals: { code: string; referredUsers: number; approvedAuthors: number; commissionPercent: number; commissionJetons: number };
  stories: { id: string; title: string; status: string; readCount: number; chapterCount: number;
    likeCount: number; chapterLikeCount: number; chapters: { id: string; title: string; order: number;
      status: string; readCount: number; likeCount: number; paidReads: number; earned: number }[];
    commentCount: number; paidChapterCount: number; paidReads: number;
    earned: number; periodPaidReads: number; periodEarned: number;
    reading: { visitCount: number; sessionCount: number; completedCount: number; completionRate: number;
      activeSeconds: number; truncated: boolean }; boostedUntil: number | null }[];
  payouts: { id: string; jetons: number; tryAmount: number; status: string; createdAt: number }[];
};
export type ReviewQueue = {
  authors: { uid: string; displayName: string; share: AuthorShareInfo; shareOverridePercent: number | null; postYearSharePercent: number | null }[];
  applications: { uid: string; displayName: string; followerCount: number; storyCount: number;
    chapterCount: number; readCount: number; likeCount: number; joinedAt: number; appliedAt: number }[];
  payouts: { id: string; uid: string; jetons: number; tryAmount: number; fullName: string; iban: string; createdAt: number }[];
};
export type ChapterContent = { paid: boolean; locked: boolean; price?: number; content?: string; authorNote?: string };
export type BoostedStory = { id: string; title: string; coverUrl: string; authorName: string; genre: string; contentLanguage: string };

export class MoneyApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  let response: Response;
  try {
    response = await fetch(`${process.env.EXPO_PUBLIC_API_BASE ?? ""}/api${path}`, {
      method: body === undefined ? "GET" : "POST", headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new MoneyApiError("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.", 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new MoneyApiError(data?.error ?? "Sunucuya şu anda ulaşılamıyor.", response.status, data?.code);
  return data as T;
}

export const getMoneyConfig = () => call<MoneyConfig>("/monetization/config");
export const getMe = () => call<Me>("/monetization/me");
export const applyAsAuthor = (agreementVersion: string) =>
  call<{ authorStatus: AuthorStatus }>("/monetization/apply", { accepted: true, agreementVersion });
export const moderateChapter = (chapterId: string, decision: "published" | "rejected", categories?: string[]) =>
  call<{ ok: boolean }>(`/chapters/${encodeURIComponent(chapterId)}/moderate`, { decision, categories });
export const getAuthorPanel = (days: 7 | 30 | 90 = 30) =>
  call<AuthorPanel>(`/monetization/author-panel?days=${days}`);
export const attributeReferralCode = (code: string) =>
  call<{ linked: boolean; alreadyLinked: boolean }>("/monetization/referrals/attribute", { code });
export const getChapterContent = (chapterId: string) => call<ChapterContent>(`/chapters/${encodeURIComponent(chapterId)}/content`);
export type ChapterLikeInfo = { chapterId: string; likeCount: number; isLiked: boolean };
export const getChapterLikeInfo = (chapterId: string) =>
  call<ChapterLikeInfo>(`/chapters/${encodeURIComponent(chapterId)}/likes`);
export const setChapterLike = (chapterId: string, liked: boolean) =>
  call<ChapterLikeInfo>(`/chapters/${encodeURIComponent(chapterId)}/likes`, { liked });
export const unlockChapter = (chapterId: string, price: number) => call<{ charged: number }>("/monetization/unlock", { chapterId, price });
export const boostStory = (storyId: string) => call<{ boostedUntil: number }>("/monetization/boost", { storyId });
export const getBoostedStories = () => call<{ stories: BoostedStory[] }>("/monetization/boosted");
export const requestPayout = (input: { jetons: number; fullName: string; iban: string; requestId: string }) =>
  call<{ id: string }>("/monetization/payouts", input);
export const getReviewQueue = () => call<ReviewQueue>("/monetization/admin/queue");
export const decideApplication = (uid: string, action: "approve" | "reject") =>
  call<{ ok: boolean }>(`/monetization/admin/applications/${uid}`, { action });
export const decidePayout = (id: string, action: "paid" | "rejected") =>
  call<{ ok: boolean }>(`/monetization/admin/payouts/${id}`, { action });
export const setAuthorShare = (
  uid: string,
  input: { specialPercent?: number | null; postYearPercent?: number | null; specialExpiresAt?: number | null; reason?: string },
) => call<{ ok: boolean }>(`/monetization/admin/authors/${encodeURIComponent(uid)}/share`, input);
export const syncPurchases = () => call<{ credited: number }>("/monetization/purchases/sync", {});

/** Staff review must see the whole text of a paid chapter, not its public preview. */
export async function withFullContent<T extends { id: string; content?: string; authorNote?: string; isPaid?: boolean }>(chapter: T): Promise<T> {
  if (!chapter.isPaid) return chapter;
  try {
    const full = await getChapterContent(chapter.id);
    if (!full.content) return chapter;
    // The public preview must be the opening of the full text; anything else is flagged first.
    const preview = (chapter.content ?? "").replace(/…$/, "");
    const content = full.content.startsWith(preview) ? full.content
      : `[UYARI: Herkese açık önizleme tam metinle uyuşmuyor. Önizleme:]\n${chapter.content}\n\n[Tam metin:]\n${full.content}`;
    return { ...chapter, content, authorNote: full.authorNote ?? chapter.authorNote ?? "" };
  } catch {
    return { ...chapter, content: `[UYARI: Ücretli bölümün tam metni alınamadı; onaylamadan önce ekranı yenile.]\n${chapter.content ?? ""}` };
  }
}
