import { Router, type Request, type Response } from "express";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../lib/firebase-admin";
import { dispatchPushEvent } from "../lib/push-events";
import {
  AGREEMENT_VERSION, AUTHOR_AGREEMENT, AUTHOR_SHARE_PERCENT, BOOST_COST, BOOST_DAYS, CHAPTER_PRICES,
  AUTHOR_REFERRAL_COMMISSION_PERCENT, JETON_PRODUCTS, MIN_PAID_WORDS, MIN_PAYOUT_JETONS, ROYALTY_PLATFORM_PERCENT, payoutRate,
  EARLY_AUTHOR_COHORT_SIZE, EARLY_AUTHOR_SHARE_PERCENT, STANDARD_AUTHOR_SHARE_PERCENT,
} from "../lib/monetization-config";
import {
  MoneyError, applyAsAuthor, attributeAuthorReferral, authorShareInfo, authorStatus, boostStory, creditPurchase, decideApplication, decidePayout,
  ensureAuthorReferralCode,
  isBlocked, isStaff, requestPayout, unlockChapter, unlockId, validId, walletOf,
} from "../lib/monetization";

function purchaseKeys() {
  const publicKey = process.env.REVENUECAT_ANDROID_PUBLIC_KEY?.trim();
  const secretKey = process.env.REVENUECAT_SECRET_KEY?.trim();
  return publicKey && secretKey ? { publicKey, secretKey } : null;
}

const millis = (value: any) => value?.toMillis?.() ?? 0;

export function createMonetizationRouter(services: {
  auth: typeof adminAuth; db: typeof adminDb; fetch?: typeof fetch;
} = { auth: adminAuth, db: adminDb }) {
  const router = Router();

  async function identify(req: Request) {
    const bearer = req.headers.authorization;
    if (!bearer?.startsWith("Bearer ")) throw new MoneyError(401, "Önce giriş yapmalısın.");
    let uid: string;
    try {
      const token = await services.auth().verifyIdToken(bearer.slice(7), true);
      if (token.accountDeletionPending || token.firebase?.sign_in_provider === "anonymous") throw new Error("inactive");
      uid = token.uid;
    } catch { throw new MoneyError(401, "Oturumunu yenileyip tekrar dene."); }
    const profile = (await services.db().collection("users").doc(uid).get()).data();
    if (isBlocked(profile)) throw new MoneyError(403, "Hesabın bu işleme kapalı.");
    return { uid, profile: profile! };
  }

  function handle(work: (req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      try { res.json(await work(req, res)); }
      catch (error) {
        if (error instanceof MoneyError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
        req.log.error({ message: error instanceof Error ? error.message : "Unknown monetization failure" }, "Monetization request failed");
        res.status(503).json({ error: "İşlem şu anda tamamlanamadı. Lütfen tekrar dene." });
      }
    };
  }

  router.get("/monetization/config", handle(async () => ({
    agreementVersion: AGREEMENT_VERSION, agreement: AUTHOR_AGREEMENT,
    chapterPrices: CHAPTER_PRICES, minPaidWords: MIN_PAID_WORDS,
    authorSharePercent: AUTHOR_SHARE_PERCENT,
    earlyAuthorCohortSize: EARLY_AUTHOR_COHORT_SIZE,
    earlyAuthorSharePercent: EARLY_AUTHOR_SHARE_PERCENT,
    standardAuthorSharePercent: STANDARD_AUTHOR_SHARE_PERCENT,
    royaltyPlatformPercent: ROYALTY_PLATFORM_PERCENT,
    boostCost: BOOST_COST, boostDays: BOOST_DAYS,
    minPayoutJetons: MIN_PAYOUT_JETONS, payoutTryPerJeton: payoutRate(),
    products: JETON_PRODUCTS, purchaseKey: purchaseKeys()?.publicKey ?? null,
  })));

  router.get("/monetization/me", handle(async req => {
    const { uid } = await identify(req);
    const db = services.db();
    const [account, wallet, history] = await Promise.all([
      db.collection("authorAccounts").doc(uid).get(), db.collection("wallets").doc(uid).get(),
      db.collection("walletTransactions").where("uid", "==", uid).get(),
    ]);
    const authorAccount = account.data();
    return {
      authorStatus: authorAccount?.status ?? "none",
      agreementVersion: authorAccount?.agreementVersion ?? null,
      needsAgreementAcceptance: authorAccount?.status === "approved" && authorAccount?.agreementVersion !== AGREEMENT_VERSION,
      share: authorShareInfo(authorAccount),
      wallet: walletOf(wallet.data()),
      transactions: history.docs
        .map(doc => {
          const { type, amount, title, createdAt } = doc.data();
          return { id: doc.id, type, amount, title, createdAt: millis(createdAt) };
        })
        .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50),
    };
  }));

  router.post("/monetization/apply", handle(async req => {
    const { uid } = await identify(req);
    if (req.body?.accepted !== true) throw new MoneyError(400, "Başvuru için yazarlık sözleşmesini kabul etmelisin.");
    return { authorStatus: await applyAsAuthor(services.db(), uid, req.body.agreementVersion) };
  }));

  router.post("/monetization/referrals/attribute", handle(async req => {
    const { uid } = await identify(req);
    return attributeAuthorReferral(services.db(), uid, req.body?.code);
  }));

  router.get("/monetization/author-panel", handle(async req => {
    const { uid } = await identify(req);
    const db = services.db();
    const authorAccount = (await db.collection("authorAccounts").doc(uid).get()).data();
    if (authorAccount?.status !== "approved") throw new MoneyError(403, "Yazar Paneli onaylı yazarlara açıktır.", "NOT_AUTHOR");
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (![7, 30, 90].includes(days)) throw new MoneyError(400, "İstatistik dönemi 7, 30 veya 90 gün olmalı.");
    const now = Date.now();
    const since = now - days * 86_400_000;
    const [wallet, stories, paid, history, payouts, boosts] = await Promise.all([
      db.collection("wallets").doc(uid).get(),
      db.collection("stories").where("authorId", "==", uid).get(),
      db.collection("paidChapterContent").where("authorUid", "==", uid).get(),
      db.collection("walletTransactions").where("uid", "==", uid).get(),
      db.collection("payoutRequests").where("uid", "==", uid).get(),
      db.collection("storyBoosts").where("authorUid", "==", uid).get(),
    ]);
    const [referralCode, referredUsers] = await Promise.all([
      ensureAuthorReferralCode(db, uid),
      db.collection("authorReferralAttributions").where("referrerUid", "==", uid).get(),
    ]);
    const referredAuthorAccounts = await Promise.all(
      referredUsers.docs.map(doc => db.collection("authorAccounts").doc(doc.id).get()),
    );
    const referralEarnings = history.docs
      .map(doc => doc.data())
      .filter(entry => entry.type === "referral_earn")
      .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
    const earnings = history.docs.map(doc => doc.data()).filter(entry => entry.type === "earn");
    const periodEarnings = earnings.filter(entry => millis(entry.createdAt) >= since && millis(entry.createdAt) <= now);
    const allCredits = history.docs.map(doc => Object.assign({ id: doc.id }, doc.data()) as {
      id: string; type?: unknown; amount?: unknown; createdAt?: unknown; title?: unknown;
      storyId?: unknown; chapterId?: unknown; weekId?: unknown;
    })
      .filter(entry => Number(entry.amount) > 0 && entry.type !== "purchase");
    const periodCredits = allCredits.filter(entry => millis(entry.createdAt) >= since && millis(entry.createdAt) <= now);
    const sumCredits = (entries: typeof allCredits) =>
      entries.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
    const earningTransactions = allCredits
      .map(entry => ({
        id: entry.id,
        type: String(entry.type ?? "earn"),
        amount: Number(entry.amount ?? 0),
        title: typeof entry.title === "string" ? entry.title : undefined,
        createdAt: millis(entry.createdAt),
        storyId: typeof entry.storyId === "string" ? entry.storyId : undefined,
        chapterId: typeof entry.chapterId === "string" ? entry.chapterId : undefined,
        weekId: typeof entry.weekId === "string" ? entry.weekId : undefined,
      }))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    const payoutRows = payouts.docs.map(doc => {
      const value = doc.data();
      return { id: doc.id, jetons: Number(value.jetons ?? 0), tryAmount: Number(value.tryAmount ?? 0), status: String(value.status ?? "pending"), createdAt: millis(value.createdAt) };
    });
    const payoutTotal = (status: string) =>
      payoutRows.filter(item => item.status === status).reduce((sum, item) => sum + item.jetons, 0);
    const rows = (await Promise.all(stories.docs.map(async doc => {
      const story = doc.data();
      const sales = earnings.filter(entry => entry.storyId === doc.id);
      const periodSales = periodEarnings.filter(entry => entry.storyId === doc.id);
      const boostedUntil = millis(boosts.docs.find(boost => boost.id === doc.id)?.data().boostedUntil);
      const [sessionsSnap, chaptersSnap] = await Promise.all([
        db.collection(`readingAnalytics/${doc.id}/sessions`)
          .where("startedAt", ">=", since).orderBy("startedAt", "desc").limit(5001).get(),
        db.collection("chapters").where("storyId", "==", doc.id).get(),
      ]);
      const sessions = sessionsSnap.docs.map(session => session.data());
      const visits = new Set(sessions.map(session => String(session.visitId ?? "")).filter(Boolean));
      const completedSessions = sessions.filter(session => Number(session.progress ?? 0) >= 90
        && Number(session.activeSeconds ?? 0) >= 10).length;
      const chapters = chaptersSnap.docs.map(chapterDoc => {
        const chapter = chapterDoc.data();
        const chapterSales = earnings.filter(entry => entry.chapterId === chapterDoc.id);
        return {
          id: chapterDoc.id,
          title: typeof chapter.title === "string" ? chapter.title : "Bölüm",
          order: Number.isSafeInteger(chapter.order) ? chapter.order : 0,
          status: typeof chapter.status === "string" ? chapter.status : "draft",
          readCount: Number(chapter.readCount ?? 0),
          likeCount: Number(chapter.likeCount ?? 0),
          paidReads: chapterSales.length,
          earned: chapterSales.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        };
      }).sort((a, b) => a.order - b.order);
      return {
        id: doc.id, title: story.title ?? "", status: story.status ?? "draft",
        readCount: story.readCount ?? 0, likeCount: story.likeCount ?? 0, commentCount: story.commentCount ?? 0,
        chapterCount: story.chapterCount ?? 0,
        chapterLikeCount: chapters.reduce((sum, chapter) => sum + chapter.likeCount, 0),
        chapters,
        paidChapterCount: paid.docs.filter(chapter => chapter.data().storyId === doc.id).length,
        paidReads: sales.length, earned: sales.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        periodPaidReads: periodSales.length,
        periodEarned: periodSales.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        reading: {
          visitCount: visits.size,
          sessionCount: sessions.length,
          completedCount: completedSessions,
          completionRate: sessions.length ? Math.round(completedSessions * 1000 / sessions.length) / 10 : 0,
          activeSeconds: sessions.reduce((sum, entry) => sum + Number(entry.activeSeconds ?? 0), 0),
          truncated: sessionsSnap.size > 5000,
        },
        boostedUntil: boostedUntil > Date.now() ? boostedUntil : null,
      };
    }))).sort((a, b) => b.readCount - a.readCount);
    const reading = rows.reduce((total, story) => ({
      visitCount: total.visitCount + story.reading.visitCount,
      sessionCount: total.sessionCount + story.reading.sessionCount,
      completedCount: total.completedCount + story.reading.completedCount,
      activeSeconds: total.activeSeconds + story.reading.activeSeconds,
      truncated: total.truncated || story.reading.truncated,
    }), { visitCount: 0, sessionCount: 0, completedCount: 0, activeSeconds: 0, truncated: false });
    return {
      share: authorShareInfo(authorAccount),
      wallet: walletOf(wallet.data()),
      totalReads: rows.reduce((sum, row) => sum + row.readCount, 0),
      totalLikes: rows.reduce((sum, row) => sum + row.likeCount, 0),
      totalChapterLikes: rows.reduce((sum, row) => sum + row.chapterLikeCount, 0),
      totalComments: rows.reduce((sum, row) => sum + row.commentCount, 0),
      period: {
        days, ...reading,
        completionRate: reading.sessionCount ? Math.round(reading.completedCount * 1000 / reading.sessionCount) / 10 : 0,
        paidUnlocks: periodEarnings.length,
        earnedJetons: sumCredits(periodCredits),
        chapterSalesJetons: periodEarnings.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        weeklyPrizeJetons: periodCredits.filter(entry => entry.type === "weekly_prize")
          .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        referralEarnedJetons: periodCredits.filter(entry => entry.type === "referral_earn")
          .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        otherEarnedJetons: periodCredits.filter(entry => !["earn", "weekly_prize", "referral_earn"].includes(String(entry.type)))
          .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
      },
      earnings: {
        availableJetons: walletOf(wallet.data()).earned,
        lifetimeEarnedJetons: walletOf(wallet.data()).lifetimeEarned,
        chapterSalesJetons: earnings.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        weeklyPrizeJetons: allCredits.filter(entry => entry.type === "weekly_prize")
          .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        referralCommissionJetons: referralEarnings,
        otherEarnedJetons: allCredits.filter(entry => !["earn", "weekly_prize", "referral_earn"].includes(String(entry.type)))
          .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0),
        pendingPayoutJetons: payoutTotal("pending"),
        paidPayoutJetons: payoutTotal("paid"),
        transactions: earningTransactions,
      },
      stories: rows,
      referrals: {
        code: referralCode,
        referredUsers: referredUsers.size,
        approvedAuthors: referredAuthorAccounts.filter(doc => doc.data()?.status === "approved").length,
        commissionPercent: AUTHOR_REFERRAL_COMMISSION_PERCENT,
         commissionJetons: Math.round(referralEarnings * 1000) / 1000,
      },
      payouts: payoutRows.sort((a, b) => b.createdAt - a.createdAt),
    };
  }));

  router.post("/monetization/unlock", handle(async req => {
    const { uid } = await identify(req);
    return unlockChapter(services.db(), uid, String(req.body?.chapterId ?? ""), req.body?.price);
  }));

  // Full text of a paid chapter: author, staff, or a reader who unlocked it.
  router.get("/chapters/:chapterId/content", handle(async req => {
    const chapterId = String(req.params.chapterId);
    if (!validId(chapterId)) throw new MoneyError(404, "Bölüm bulunamadı.");
    const viewer = req.headers.authorization ? await identify(req) : null;
    const db = services.db();
    const [chapterSnap, paidSnap] = await Promise.all([
      db.collection("chapters").doc(chapterId).get(), db.collection("paidChapterContent").doc(chapterId).get(),
    ]);
    const chapter = chapterSnap.data(), paid = paidSnap.data();
    if (!chapter) throw new MoneyError(404, "Bölüm bulunamadı.");
    const privileged = !!viewer && (isStaff(viewer.profile) || (!!paid && paid.authorUid === viewer.uid));
    const story = (await db.collection("stories").doc(chapter.storyId).get()).data();
    const visible = chapter.status === "published" && ["published", "completed"].includes(story?.status);
    if (!visible && !privileged && story?.authorId !== viewer?.uid) throw new MoneyError(404, "Bölüm bulunamadı.");
    if (!paid || chapter.isPaid !== true) return { paid: false, locked: false };
    const unlocked = privileged || (!!viewer
      && (await db.collection("chapterUnlocks").doc(unlockId(viewer.uid, chapterId)).get()).exists);
    return unlocked
      ? { paid: true, locked: false, price: paid.price, content: paid.content, authorNote: paid.authorNote ?? "" }
      : { paid: true, locked: true, price: paid.price };
  }));

  router.post("/monetization/boost", handle(async req => {
    const { uid } = await identify(req);
    return boostStory(services.db(), uid, String(req.body?.storyId ?? ""));
  }));

  router.get("/monetization/boosted", handle(async () => {
    const db = services.db();
    const active = await db.collection("storyBoosts").where("boostedUntil", ">", Timestamp.now()).limit(20).get();
    const stories = await Promise.all(active.docs.map(doc => db.collection("stories").doc(doc.id).get()));
    return {
      stories: stories
        .filter(story => ["published", "completed"].includes(story.data()?.status))
        .map(story => {
          const { title, coverUrl, authorName, authorId, genre, contentLanguage } = story.data()!;
          return { id: story.id, title, coverUrl: coverUrl ?? "", authorName, authorId, genre, contentLanguage: contentLanguage ?? "tr" };
        }),
    };
  }));

  router.post("/monetization/payouts", handle(async req => {
    const { uid } = await identify(req);
    return requestPayout(services.db(), uid, req.body ?? {});
  }));

  // ─── Staff ────────────────────────────────────────────────────────────────
  router.get("/monetization/admin/queue", handle(async req => {
    const { profile } = await identify(req);
    if (!isStaff(profile)) throw new MoneyError(403, "Bu bölüm yalnızca moderatör ve adminlere açıktır.");
    const db = services.db();
    const applications = await db.collection("authorAccounts").where("status", "==", "pending").get();
    const approvedAccounts = await db.collection("authorAccounts").where("status", "==", "approved").limit(200).get();
    const applicants = await Promise.all(applications.docs.map(async doc => {
      const user = (await db.collection("users").doc(doc.id).get()).data();
      // Reviewers decide on real audience numbers, computed from the stories themselves.
      const stories = (await db.collection("stories").where("authorId", "==", doc.id).get()).docs
        .map(story => story.data()).filter(story => ["published", "completed"].includes(story.status));
      const total = (field: string) => stories.reduce((sum, story) => sum + (story[field] ?? 0), 0);
      return {
        uid: doc.id, displayName: user?.displayName ?? "Silinmiş hesap",
        followerCount: user?.followerCount ?? 0, storyCount: stories.length,
        chapterCount: total("chapterCount"), readCount: total("readCount"), likeCount: total("likeCount"),
        joinedAt: millis(user?.createdAt), appliedAt: millis(doc.data().appliedAt),
      };
    }));
    const authors = await Promise.all(approvedAccounts.docs.map(async doc => {
      const user = (await db.collection("users").doc(doc.id).get()).data();
      const account = doc.data();
      return {
        uid: doc.id,
        displayName: user?.displayName ?? "Silinmiş hesap",
        share: authorShareInfo(account),
        shareOverridePercent: Number.isInteger(account.shareOverridePercent) ? account.shareOverridePercent : null,
        postYearSharePercent: Number.isInteger(account.postYearSharePercent) ? account.postYearSharePercent : null,
      };
    }));
    // Bank details are visible to admins only.
    const payouts = profile.role === "admin"
      ? (await db.collection("payoutRequests").where("status", "==", "pending").get()).docs.map(doc => {
          const { uid, jetons, tryAmount, fullName, iban, createdAt } = doc.data();
          return { id: doc.id, uid, jetons, tryAmount, fullName, iban, createdAt: millis(createdAt) };
        })
      : [];
    return {
      applications: applicants.sort((a, b) => a.appliedAt - b.appliedAt),
      authors: authors.sort((a, b) => (a.share.cohortPosition ?? Number.MAX_SAFE_INTEGER) - (b.share.cohortPosition ?? Number.MAX_SAFE_INTEGER)),
      payouts: payouts.sort((a, b) => a.createdAt - b.createdAt),
    };
  }));

  router.post("/monetization/admin/authors/:uid/share", handle(async req => {
    const { uid: adminUid, profile } = await identify(req);
    if (profile.role !== "admin") throw new MoneyError(403, "Yazar gelir oranlarını yalnızca admin değiştirebilir.");
    const targetUid = String(req.params.uid);
    if (!validId(targetUid)) throw new MoneyError(400, "Geçersiz yazar hesabı.");
    const hasSpecial = Object.prototype.hasOwnProperty.call(req.body ?? {}, "specialPercent");
    const hasPostYear = Object.prototype.hasOwnProperty.call(req.body ?? {}, "postYearPercent");
    const specialPercent = req.body?.specialPercent;
    const postYearPercent = req.body?.postYearPercent;
    const expiresAt = req.body?.specialExpiresAt;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if ((!hasSpecial && !hasPostYear)
      || (hasSpecial && specialPercent !== null && (!Number.isInteger(specialPercent) || specialPercent < 40 || specialPercent > 100))
      || (hasSpecial && specialPercent !== null && (reason.length < 5 || reason.length > 500))
      || (hasPostYear && postYearPercent !== null && (!Number.isInteger(postYearPercent) || postYearPercent < 0 || postYearPercent > 100))
      || (hasSpecial && specialPercent !== null && expiresAt !== undefined && expiresAt !== null
        && (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()))) {
      throw new MoneyError(400, "Oran yüzde 0–100 aralığında tam sayı olmalı; özel oran en az %40 olabilir.");
    }

    const db = services.db();
    const accountRef = db.collection("authorAccounts").doc(targetUid);
    await db.runTransaction(async tx => {
      const accountSnap = await tx.get(accountRef);
      const account = accountSnap.data();
      if (!accountSnap.exists || account?.status !== "approved") throw new MoneyError(404, "Onaylı yazar bulunamadı.");
      const updates: Record<string, unknown> = { updatedAt: Timestamp.now(), shareUpdatedBy: adminUid };
      if (hasSpecial) {
        if (specialPercent === null) {
          updates.shareOverridePercent = FieldValue.delete();
          updates.shareOverrideEffectiveAt = FieldValue.delete();
          updates.shareOverrideExpiresAt = FieldValue.delete();
          updates.shareOverrideReason = FieldValue.delete();
        } else {
          updates.shareOverridePercent = specialPercent;
          updates.shareOverrideEffectiveAt = Timestamp.now();
          updates.shareOverrideExpiresAt = expiresAt ? Timestamp.fromMillis(expiresAt) : FieldValue.delete();
          updates.shareOverrideReason = reason;
        }
      }
      if (hasPostYear) {
        if (postYearPercent === null) {
          updates.postYearSharePercent = FieldValue.delete();
          updates.postYearShareSetAt = FieldValue.delete();
        } else {
          updates.postYearSharePercent = postYearPercent;
          updates.postYearShareSetAt = Timestamp.now();
        }
      }
      tx.set(accountRef, updates, { merge: true });
    });
    return { ok: true };
  }));

  router.post("/monetization/admin/applications/:uid", handle(async req => {
    const { uid: moderator, profile } = await identify(req);
    if (!isStaff(profile)) throw new MoneyError(403, "Bu işlem yalnızca moderatör ve adminlere açıktır.");
    const target = String(req.params.uid);
    const action = req.body?.action;
    if (!validId(target) || (action !== "approve" && action !== "reject")) throw new MoneyError(400, "Geçersiz işlem.");
    const notification = await decideApplication(services.db(), moderator, target, action === "approve");
    if (notification) {
      void dispatchPushEvent(services.db(), "notifications", notification, moderator)
        .catch(() => req.log.warn("Author decision push delivery failed"));
    }
    return { ok: true };
  }));

  router.post("/monetization/admin/payouts/:id", handle(async req => {
    const { uid, profile } = await identify(req);
    if (profile.role !== "admin") throw new MoneyError(403, "Ödemeleri yalnızca admin sonuçlandırabilir.");
    await decidePayout(services.db(), uid, String(req.params.id), req.body?.action);
    return { ok: true };
  }));

  // Credits are read from RevenueCat with the server key; the client is never trusted.
  router.post("/monetization/purchases/sync", handle(async req => {
    const { uid } = await identify(req);
    const keys = purchaseKeys();
    if (!keys) throw new MoneyError(503, "Jeton satışı henüz etkin değil.");
    const response = await (services.fetch ?? fetch)(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`,
      { headers: { Authorization: `Bearer ${keys.secretKey}` }, signal: AbortSignal.timeout(15_000) },
    );
    if (!response.ok) throw new MoneyError(503, "Satın alma doğrulanamadı. Ücretin kaybolmaz; biraz sonra tekrar dene.");
    const data = await response.json() as any;
    let credited = 0;
    for (const [productId, purchases] of Object.entries<any[]>(data.subscriber?.non_subscriptions ?? {})) {
      for (const purchase of purchases) {
        if (purchase.store !== "play_store") continue;
        if (purchase.is_sandbox && process.env.REVENUECAT_ALLOW_SANDBOX !== "true") continue;
        credited += await creditPurchase(services.db(), uid, productId, String(purchase.store_transaction_id ?? purchase.id ?? ""));
      }
    }
    return { credited };
  }));

  return router;
}

export default createMonetizationRouter();
