import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp, type Firestore, type Transaction } from "firebase-admin/firestore";
import {
  AGREEMENT_VERSION, AUTHOR_REFERRAL_COMMISSION_PERCENT, AUTHOR_SHARE_PERCENT, BOOST_COST, BOOST_DAYS, CHAPTER_PRICES,
  EARLY_AUTHOR_COHORT_SIZE, EARLY_AUTHOR_SHARE_PERCENT, STANDARD_AUTHOR_SHARE_PERCENT,
  JETON_PRODUCTS, MIN_PAYOUT_AGE, MIN_PAYOUT_JETONS, payoutRate,
} from "./monetization-config";

/**
 * All money state lives in collections that Firestore rules deny to clients
 * (authorAccounts, wallets, walletTransactions, paidChapterContent,
 * chapterUnlocks, storyBoosts, payoutRequests, purchaseReceipts).
 * users/{uid}.jetonBalance is deliberately ignored: a client can seed it.
 */

export class MoneyError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);

export type Wallet = { purchased: number; earned: number; lifetimeEarned: number; paidReads: number };

export function walletOf(data: Record<string, any> | undefined): Wallet {
  return {
    purchased: data?.purchased ?? 0, earned: data?.earned ?? 0,
    lifetimeEarned: data?.lifetimeEarned ?? 0, paidReads: data?.paidReads ?? 0,
  };
}

export const isBlocked = (profile: Record<string, any> | undefined) =>
  !profile || !!(profile.banned || profile.isBanned || profile.isFrozen || profile.accountDeletionPending);

export const isStaff = (profile: Record<string, any> | undefined) =>
  profile?.role === "admin" || profile?.role === "moderator";

/** Purchased jetons are spent first so that withdrawable earnings are kept. */
function spend(wallet: Wallet, amount: number) {
  if (wallet.purchased + wallet.earned < amount) {
    throw new MoneyError(402, "Jeton bakiyen yetersiz.", "INSUFFICIENT_BALANCE");
  }
  const fromPurchased = Math.min(wallet.purchased, amount);
  return { purchased: wallet.purchased - fromPurchased, earned: wallet.earned - (amount - fromPurchased) };
}

function record(db: Firestore, tx: Transaction, entry: Record<string, unknown>) {
  tx.set(db.collection("walletTransactions").doc(), { ...entry, createdAt: FieldValue.serverTimestamp() });
}

export function authorShare(price: number, percent = AUTHOR_SHARE_PERCENT) {
  return Math.round((price * percent)) / 100;
}

const roundJetons = (value: number) => Math.round(value * 1000) / 1000;

function millis(value: any): number {
  if (typeof value === "number") return value;
  return value?.toMillis?.() ?? 0;
}

export function authorShareInfo(account: Record<string, any> | undefined, now = Date.now()) {
  const storedPosition = Number(account?.cohortPosition);
  const cohortPosition = Number.isSafeInteger(storedPosition) && storedPosition > 0
    ? storedPosition
    : null;
  const contractEffectiveAt = millis(account?.contractEffectiveAt);
  const firstYearEndsAt = contractEffectiveAt ? contractEffectiveAt + 365 * 86_400_000 : null;
  const specialSharePercent = Number(account?.shareOverridePercent);
  const overrideActive = Number.isInteger(specialSharePercent) && specialSharePercent >= 0 && specialSharePercent <= 100
    && (!millis(account?.shareOverrideEffectiveAt) || millis(account?.shareOverrideEffectiveAt) <= now)
    && (!millis(account?.shareOverrideExpiresAt) || millis(account?.shareOverrideExpiresAt) > now);
  if (overrideActive) {
    return {
      percent: specialSharePercent,
      cohortPosition,
      assigned: cohortPosition !== null,
      contractEffectiveAt,
      firstYearEndsAt,
      special: true,
      reviewRequired: false,
    };
  }

  const firstCohort = cohortPosition !== null && cohortPosition <= EARLY_AUTHOR_COHORT_SIZE;
  const firstYearActive = firstCohort && !!firstYearEndsAt && now < firstYearEndsAt;
  const postYearPercent = Number(account?.postYearSharePercent);
  const postYearConfigured = Number.isInteger(postYearPercent) && postYearPercent >= 0 && postYearPercent <= 100;
  return {
    percent: cohortPosition === null ? null : firstCohort
      ? (firstYearActive || !postYearConfigured ? EARLY_AUTHOR_SHARE_PERCENT : postYearPercent)
      : STANDARD_AUTHOR_SHARE_PERCENT,
    cohortPosition,
    assigned: cohortPosition !== null,
    contractEffectiveAt,
    firstYearEndsAt,
    special: false,
    reviewRequired: firstCohort && !!firstYearEndsAt && now >= firstYearEndsAt && !postYearConfigured,
  };
}

export async function assignPaidAuthorCohortPosition(
  db: Firestore,
  tx: Transaction,
  uid: string,
  existingAccount: Record<string, any> | undefined,
): Promise<number> {
  const existingPosition = Number(existingAccount?.cohortPosition);
  if (Number.isSafeInteger(existingPosition) && existingPosition > 0) return existingPosition;
  const counterRef = db.collection("monetizationSettings").doc("paidAuthorCohort");
  const counter = await tx.get(counterRef);
  const position = Number(counter.data()?.count ?? 0) + 1;
  tx.set(counterRef, { count: position, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  tx.set(db.collection("authorAccounts").doc(uid), {
    cohortPosition: position,
    firstPaidPublishedAt: FieldValue.serverTimestamp(),
    contractEffectiveAt: existingAccount?.contractEffectiveAt ?? existingAccount?.acceptedAt ?? FieldValue.serverTimestamp(),
  }, { merge: true });
  return position;
}

/** The free preview: at most 60 words and at most a fifth of the chapter. */
export function teaserOf(content: string) {
  const words = [...content.matchAll(/\S+/g)];
  const count = Math.min(60, Math.floor(words.length / 5));
  if (count < 1) return "…";
  const last = words[count - 1]!;
  return `${content.slice(0, last.index! + last[0].length).trim()}…`;
}

export const unlockId = (uid: string, chapterId: string) => `${uid}_${chapterId}`;

export async function authorStatus(db: Firestore, uid: string): Promise<"none" | "pending" | "approved" | "rejected"> {
  return (await db.collection("authorAccounts").doc(uid).get()).data()?.status ?? "none";
}

export function referralCommissionForEarnedAmount(authorEarnedJetons: number): number {
  if (!Number.isFinite(authorEarnedJetons) || authorEarnedJetons <= 0) return 0;
  return Math.round(authorEarnedJetons * AUTHOR_REFERRAL_COMMISSION_PERCENT * 10) / 1000;
}

export async function ensureAuthorReferralCode(db: Firestore, uid: string): Promise<string> {
  if (await authorStatus(db, uid) !== "approved") {
    throw new MoneyError(403, "Referans bağlantısı onaylı yazarlara açıktır.");
  }
  const ownerRef = db.collection("authorReferralOwners").doc(uid);
  const existing = (await ownerRef.get()).data()?.code;
  if (typeof existing === "string") return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = randomBytes(8).toString("base64url").toUpperCase();
    const codeRef = db.collection("authorReferralCodes").doc(candidate);
    const code = await db.runTransaction(async (tx) => {
      const [ownerSnap, codeSnap] = await Promise.all([tx.get(ownerRef), tx.get(codeRef)]);
      if (ownerSnap.exists) return String(ownerSnap.data()?.code ?? "");
      if (codeSnap.exists) return "";
      tx.create(codeRef, { uid, createdAt: FieldValue.serverTimestamp() });
      tx.create(ownerRef, { code: candidate, createdAt: FieldValue.serverTimestamp() });
      return candidate;
    });
    if (code) return code;
  }
  throw new MoneyError(503, "Referans bağlantısı oluşturulamadı. Tekrar dene.");
}

export async function attributeAuthorReferral(db: Firestore, referredUid: string, rawCode: unknown) {
  if (typeof rawCode !== "string") throw new MoneyError(400, "Referans kodu geçersiz.");
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{8,32}$/.test(code)) throw new MoneyError(400, "Referans kodu geçersiz.");

  const attributionRef = db.collection("authorReferralAttributions").doc(referredUid);
  const codeRef = db.collection("authorReferralCodes").doc(code);
  const walletRef = db.collection("wallets").doc(referredUid);
  return db.runTransaction(async (tx) => {
    const [attributionSnap, codeSnap, profileSnap, walletSnap] = await Promise.all([
      tx.get(attributionRef), tx.get(codeRef),
      tx.get(db.collection("users").doc(referredUid)), tx.get(walletRef),
    ]);
    if (attributionSnap.exists) {
      if (attributionSnap.data()?.code === code) return { linked: true, alreadyLinked: true };
      throw new MoneyError(409, "Bu hesap için başka bir referans zaten kayıtlı.");
    }
    const profile = profileSnap.data();
    const referrerUid = codeSnap.data()?.uid;
    if (!profile || typeof referrerUid !== "string") throw new MoneyError(404, "Referans kodu bulunamadı.");
    if (referrerUid === referredUid) throw new MoneyError(400, "Kendi referans bağlantını kullanamazsın.");
    const wallet = walletOf(walletSnap.data());
    if (wallet.paidReads > 0 || wallet.lifetimeEarned > 0) {
      throw new MoneyError(409, "Referans yalnızca ilk kazançtan önce bağlanabilir.");
    }

    const [ownerSnap, referrerProfileSnap, referrerAccountSnap] = await Promise.all([
      tx.get(db.collection("authorReferralOwners").doc(referrerUid)),
      tx.get(db.collection("users").doc(referrerUid)),
      tx.get(db.collection("authorAccounts").doc(referrerUid)),
    ]);
    if (ownerSnap.data()?.code !== code || referrerAccountSnap.data()?.status !== "approved"
      || isBlocked(referrerProfileSnap.data())) {
      throw new MoneyError(409, "Bu referans bağlantısı şu anda kullanılamıyor.");
    }
    tx.create(attributionRef, {
      referredUid,
      referrerUid,
      code,
      createdAt: FieldValue.serverTimestamp(),
      commissionJetons: 0,
    });
    return { linked: true, alreadyLinked: false };
  });
}

export async function applyAsAuthor(db: Firestore, uid: string, version: unknown) {
  if (version !== AGREEMENT_VERSION) throw new MoneyError(409, "Sözleşme güncellendi. Ekranı yenileyip tekrar oku.");
  const ref = db.collection("authorAccounts").doc(uid);
  return db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    const status = current?.status === "approved" || current?.status === "pending" ? current.status : "pending";
    const now = FieldValue.serverTimestamp();
    tx.set(ref, {
      uid, status, agreementVersion: AGREEMENT_VERSION,
      acceptedAt: now,
      contractEffectiveAt: current?.cohortPosition ? current.contractEffectiveAt ?? current.acceptedAt ?? now : now,
      ...(status === "pending" ? { appliedAt: current?.status === "pending" ? current.appliedAt ?? now : now } : {}),
    }, { merge: true });
    return status as string;
  });
}

export async function decideApplication(db: Firestore, moderatorUid: string, uid: string, approve: boolean) {
  const ref = db.collection("authorAccounts").doc(uid);
  const notificationRef = db.collection("notifications").doc();
  await db.runTransaction(async tx => {
    const [application, moderator, applicant] = await Promise.all([
      tx.get(ref), tx.get(db.collection("users").doc(moderatorUid)), tx.get(db.collection("users").doc(uid)),
    ]);
    if (application.data()?.status !== "pending") throw new MoneyError(409, "Bu başvuru zaten sonuçlandırılmış.");
    if (approve && isBlocked(applicant.data())) throw new MoneyError(409, "Bu hesap şu anda onaylanamaz.");
    tx.update(ref, {
      status: approve ? "approved" : "rejected",
      decidedBy: moderatorUid, decidedAt: FieldValue.serverTimestamp(),
    });
    if (moderatorUid !== uid) {
      tx.set(notificationRef, {
        recipientId: uid, senderId: moderatorUid,
        senderName: moderator.data()?.displayName ?? "SPEKTRUM",
        senderAvatar: "", type: "moderator_directive", storyId: null, storyTitle: null,
        directiveMessage: approve
          ? "Yazarlık başvurun onaylandı. Yazar Paneli artık profil menünde."
          : "Yazarlık başvurun şu an onaylanmadı. Profil menüsünden tekrar başvurabilirsin.",
        read: false, createdAt: FieldValue.serverTimestamp(),
      });
    }
  });
  return moderatorUid !== uid ? notificationRef.id : null;
}

export async function unlockChapter(db: Firestore, uid: string, chapterId: string, expectedPrice: unknown) {
  if (!validId(chapterId)) throw new MoneyError(404, "Bölüm bulunamadı.");
  return db.runTransaction(async tx => {
    const chapterRef = db.collection("chapters").doc(chapterId);
    const unlockRef = db.collection("chapterUnlocks").doc(unlockId(uid, chapterId));
    const [chapterSnap, paidSnap, unlockSnap, buyerSnap] = await Promise.all([
      tx.get(chapterRef), tx.get(db.collection("paidChapterContent").doc(chapterId)),
      tx.get(unlockRef), tx.get(db.collection("users").doc(uid)),
    ]);
    const chapter = chapterSnap.data(), paid = paidSnap.data();
    if (unlockSnap.exists) return { charged: 0 };
    if (isBlocked(buyerSnap.data())) throw new MoneyError(403, "Hesabın bu işleme kapalı.");
    if (!chapter || chapter.status !== "published" || chapter.isPaid !== true || !paid) {
      throw new MoneyError(404, "Satın alınabilir bölüm bulunamadı.");
    }
    const storyRef = db.collection("stories").doc(chapter.storyId);
    const story = (await tx.get(storyRef)).data();
    if (!story || !["published", "completed"].includes(story.status) || story.authorId !== paid.authorUid) {
      throw new MoneyError(404, "Satın alınabilir bölüm bulunamadı.");
    }
    if (story.authorId === uid) return { charged: 0 };
    const price = paid.price as number;
    if (!CHAPTER_PRICES.includes(price as never)) throw new MoneyError(409, "Bölüm fiyatı geçersiz.");
    if (expectedPrice !== price) throw new MoneyError(409, "Bölümün fiyatı değişti. Ekranı yenile.", "PRICE_CHANGED");
    const buyerWalletRef = db.collection("wallets").doc(uid);
    const authorWalletRef = db.collection("wallets").doc(story.authorId);
    const [buyerWallet, authorWallet, authorProfile, authorAccount] = await Promise.all([
      tx.get(buyerWalletRef), tx.get(authorWalletRef),
      tx.get(db.collection("users").doc(story.authorId)), tx.get(db.collection("authorAccounts").doc(story.authorId)),
    ]);
    if (isBlocked(authorProfile.data()) || authorAccount.data()?.status !== "approved") {
      throw new MoneyError(409, "Bu bölüm şu anda satışta değil.");
    }
    if (authorAccount.data()?.agreementVersion !== AGREEMENT_VERSION) {
      throw new MoneyError(409, "Yazarın güncel gelir paylaşımı sözleşmesini kabul etmesi gerekiyor.");
    }
    const sharePercent = authorShareInfo(authorAccount.data()).percent ?? STANDARD_AUTHOR_SHARE_PERCENT;
    const share = authorShare(price, sharePercent);
    const seller = walletOf(authorWallet.data());
    const referralAttributionRef = db.collection("authorReferralAttributions").doc(story.authorId);
    const referralAttributionSnap = await tx.get(referralAttributionRef);
    const referralAttribution = referralAttributionSnap.data();
    const referrerUid = referralAttribution?.referrerUid;
    let referrerWalletRef: FirebaseFirestore.DocumentReference | null = null;
    let referrerWallet = walletOf(undefined);
    let referralCommission = 0;
    if (typeof referrerUid === "string" && referrerUid !== uid && referrerUid !== story.authorId) {
      const referrerWalletDoc = db.collection("wallets").doc(referrerUid);
      const [referrerWalletSnap, referrerProfileSnap, referrerAccountSnap] = await Promise.all([
        tx.get(referrerWalletDoc),
        tx.get(db.collection("users").doc(referrerUid)),
        tx.get(db.collection("authorAccounts").doc(referrerUid)),
      ]);
      if (referrerAccountSnap.data()?.status === "approved" && !isBlocked(referrerProfileSnap.data())) {
        referrerWalletRef = referrerWalletDoc;
        referrerWallet = walletOf(referrerWalletSnap.data());
        referralCommission = referralCommissionForEarnedAmount(share);
      }
    }
    tx.set(buyerWalletRef, spend(walletOf(buyerWallet.data()), price), { merge: true });
    tx.set(authorWalletRef, {
      earned: roundJetons(seller.earned + share),
      lifetimeEarned: roundJetons(seller.lifetimeEarned + share),
      paidReads: seller.paidReads + 1,
    }, { merge: true });
    tx.set(unlockRef, {
      uid, chapterId, storyId: chapter.storyId, authorUid: story.authorId, price,
      createdAt: FieldValue.serverTimestamp(),
    });
    const common = { storyId: chapter.storyId, chapterId, title: `${story.title} — ${chapter.title}` };
    record(db, tx, { ...common, uid, type: "unlock", amount: -price });
    // The author's record deliberately carries no reader identity.
    record(db, tx, {
      ...common, uid: story.authorId, type: "earn", amount: share, platformFee: price - share,
      authorSharePercent: sharePercent,
      payoutTryPerJeton: payoutRate(),
      estimatedNetTry: Math.round(share * payoutRate() * 100) / 100,
      referralCommissionJetons: referralCommission,
    });
    if (referrerWalletRef && referralAttributionRef && referralCommission > 0) {
      const totalCommission = roundJetons((referralAttribution?.commissionJetons ?? 0) + referralCommission);
      tx.set(referrerWalletRef, {
        earned: roundJetons(referrerWallet.earned + referralCommission),
        lifetimeEarned: roundJetons(referrerWallet.lifetimeEarned + referralCommission),
      }, { merge: true });
      tx.update(referralAttributionRef, {
        commissionJetons: totalCommission,
        updatedAt: FieldValue.serverTimestamp(),
      });
      record(db, tx, {
        uid: referrerUid, type: "referral_earn", amount: referralCommission,
        title: "Yazar referans komisyonu", referredAuthorUid: story.authorId,
        storyId: chapter.storyId, chapterId, basisJetons: share,
      });
    }
    return { charged: price };
  });
}

export async function boostStory(db: Firestore, uid: string, storyId: string) {
  if (!validId(storyId)) throw new MoneyError(404, "Hikâye bulunamadı.");
  return db.runTransaction(async tx => {
    const walletRef = db.collection("wallets").doc(uid);
    const boostRef = db.collection("storyBoosts").doc(storyId);
    const [story, wallet, boost, account, profile] = await Promise.all([
      tx.get(db.collection("stories").doc(storyId)), tx.get(walletRef), tx.get(boostRef),
      tx.get(db.collection("authorAccounts").doc(uid)), tx.get(db.collection("users").doc(uid)),
    ]);
    if (isBlocked(profile.data()) || account.data()?.status !== "approved") throw new MoneyError(403, "Öne çıkarma onaylı yazarlara açıktır.");
    if (story.data()?.authorId !== uid || !["published", "completed"].includes(story.data()?.status)) {
      throw new MoneyError(403, "Yalnızca kendi yayımlanmış hikâyeni öne çıkarabilirsin.");
    }
    // One active boost at a time prevents an accidental double charge.
    if ((boost.data()?.boostedUntil?.toMillis() ?? 0) > Date.now()) {
      throw new MoneyError(409, "Bu hikâye zaten öne çıkarılıyor.");
    }
    const boostedUntil = Date.now() + BOOST_DAYS * 86_400_000;
    tx.set(walletRef, spend(walletOf(wallet.data()), BOOST_COST), { merge: true });
    tx.set(boostRef, { authorUid: uid, boostedUntil: Timestamp.fromMillis(boostedUntil) });
    record(db, tx, { uid, type: "boost", amount: -BOOST_COST, storyId, title: story.data()!.title });
    return { boostedUntil };
  });
}

export function normalizeIban(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const iban = value.replace(/\s/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) return null;
  let remainder = 0;
  for (const digit of `${iban.slice(4)}2927${iban.slice(2, 4)}`) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1 ? iban : null;
}

export function ageOn(birthDate: unknown, now = new Date()) {
  if (typeof birthDate !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(birthDate)) return 0;
  const [y, m, d] = birthDate.slice(0, 10).split("-").map(Number) as [number, number, number];
  const beforeBirthday = now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d);
  return now.getUTCFullYear() - y - (beforeBirthday ? 1 : 0);
}

export async function requestPayout(db: Firestore, uid: string, input: { jetons?: unknown; fullName?: unknown; iban?: unknown; requestId?: unknown }) {
  const jetons = input.jetons as number;
  if (!Number.isSafeInteger(jetons) || jetons < MIN_PAYOUT_JETONS) {
    throw new MoneyError(400, `En az ${MIN_PAYOUT_JETONS} kazanılmış jeton bozdurabilirsin.`);
  }
  const fullName = typeof input.fullName === "string" ? input.fullName.trim() : "";
  if (fullName.length < 5 || fullName.length > 100 || !fullName.includes(" ")) throw new MoneyError(400, "IBAN sahibinin adını ve soyadını yaz.");
  const iban = normalizeIban(input.iban);
  if (!iban) throw new MoneyError(400, "Geçerli bir TR IBAN yaz.");
  if (!validId(input.requestId)) throw new MoneyError(400, "Talep kimliği eksik.");
  const id = createHash("sha256").update(`${uid}:${input.requestId}`).digest("hex").slice(0, 32);
  return db.runTransaction(async tx => {
    const ref = db.collection("payoutRequests").doc(id);
    const walletRef = db.collection("wallets").doc(uid);
    const [existing, walletSnap, account, profile] = await Promise.all([
      tx.get(ref), tx.get(walletRef), tx.get(db.collection("authorAccounts").doc(uid)), tx.get(db.collection("users").doc(uid)),
    ]);
    if (existing.exists) return { id };
    if (isBlocked(profile.data()) || account.data()?.status !== "approved") throw new MoneyError(403, "Ödeme talebi onaylı yazarlara açıktır.");
    if (ageOn(profile.data()?.birthDate) < MIN_PAYOUT_AGE) throw new MoneyError(403, "Ödeme almak için 18 yaşını doldurmuş olmalısın.");
    const wallet = walletOf(walletSnap.data());
    if (wallet.earned < jetons) throw new MoneyError(402, "Kazanılmış jeton bakiyen yetersiz.");
    const rate = payoutRate();
    const tryAmount = Math.floor(jetons * rate * 100) / 100;
    tx.set(walletRef, { earned: wallet.earned - jetons }, { merge: true });
    tx.set(ref, { uid, jetons, rate, tryAmount, fullName, iban, status: "pending", createdAt: FieldValue.serverTimestamp() });
    record(db, tx, { uid, type: "payout", amount: -jetons, title: `${tryAmount.toFixed(2)} TL ödeme talebi` });
    return { id };
  });
}

export async function decidePayout(db: Firestore, adminUid: string, id: string, action: unknown) {
  if (!validId(id) || (action !== "paid" && action !== "rejected")) throw new MoneyError(400, "Geçersiz işlem.");
  await db.runTransaction(async tx => {
    const ref = db.collection("payoutRequests").doc(id);
    const payout = (await tx.get(ref)).data();
    if (!payout || payout.status !== "pending") throw new MoneyError(409, "Bu talep zaten sonuçlandırılmış.");
    const walletRef = db.collection("wallets").doc(payout.uid);
    const wallet = walletOf((await tx.get(walletRef)).data());
    tx.update(ref, { status: action, decidedBy: adminUid, decidedAt: FieldValue.serverTimestamp() });
    if (action === "rejected") {
      tx.set(walletRef, { earned: wallet.earned + payout.jetons }, { merge: true });
      record(db, tx, { uid: payout.uid, type: "payout_refund", amount: payout.jetons, title: "Reddedilen ödeme talebi iadesi" });
    }
  });
}

/** Idempotent per store transaction, so repeated syncs never credit twice. */
export async function creditPurchase(db: Firestore, uid: string, productId: string, transactionId: string) {
  const jetons = JETON_PRODUCTS[productId];
  if (!jetons || !transactionId) return 0;
  const receiptRef = db.collection("purchaseReceipts").doc(createHash("sha256").update(transactionId).digest("hex"));
  return db.runTransaction(async tx => {
    const walletRef = db.collection("wallets").doc(uid);
    const [receipt, wallet] = await Promise.all([tx.get(receiptRef), tx.get(walletRef)]);
    if (receipt.exists) return 0;
    tx.set(receiptRef, { uid, productId, jetons, createdAt: FieldValue.serverTimestamp() });
    tx.set(walletRef, { purchased: walletOf(wallet.data()).purchased + jetons }, { merge: true });
    record(db, tx, { uid, type: "purchase", amount: jetons, title: `${jetons} jeton satın alındı` });
    return jetons;
  });
}
