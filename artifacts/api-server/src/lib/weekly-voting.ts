import { createHash } from "node:crypto";
import { FieldValue, Timestamp, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import {
  isBlocked,
  referralCommissionForEarnedAmount,
  walletOf,
} from "./monetization";
import {
  WEEKLY_AUTHOR_POOL_PERCENT,
  WEEKLY_EXTRA_VOTE_COST,
  WEEKLY_RANK_REWARD_SPLIT,
} from "./monetization-config";

const DAY = 86_400_000;
const ISTANBUL_OFFSET = 3 * 60 * 60 * 1000;
export class VotingError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** Turkey has used UTC+03 year-round since 2016. Week ends are exclusive. */
export function getVotingWeek(at = new Date()) {
  const local = new Date(at.getTime() + ISTANBUL_OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const monday = midnight - ((local.getUTCDay() + 6) % 7) * DAY;
  return {
    weekId: new Date(monday).toISOString().slice(0, 10),
    startsAt: new Date(monday - ISTANBUL_OFFSET).toISOString(),
    endsAt: new Date(monday - ISTANBUL_OFFSET + 7 * DAY).toISOString(),
  };
}

function active(profile: FirebaseFirestore.DocumentData | undefined) {
  if (!profile || profile.banned || profile.accountFrozen || profile.accountDeletionPending) {
    throw new VotingError(403, "INACTIVE_ACCOUNT", "Bu hesapla oy kullanılamaz.");
  }
}
function eligibleStory(story: FirebaseFirestore.DocumentData | undefined) {
  return !!story && ["published", "completed"].includes(story.status)
    && !story.deleted && !story.isDeleted
    && (!story.importState || story.importState === "complete");
}
const ballotRef = (db: Firestore, weekId: string, uid: string) =>
  db.collection("weeklyStoryBallots").doc(`${weekId}_${uid}`);
const tallyRef = (db: Firestore, weekId: string, storyId: string) =>
  db.collection("weeklyStoryVotes").doc(weekId).collection("tallies").doc(storyId);
const privateKey = (...parts: string[]) =>
  createHash("sha256").update(parts.join("\0")).digest("hex");
const paidVoteRef = (db: Firestore, weekId: string, uid: string, requestId: string) =>
  db.collection("weeklyStoryPaidVotes").doc(`${weekId}_${privateKey(uid, requestId)}`);
const paidVoteTotalRef = (db: Firestore, weekId: string, uid: string) =>
  db.collection("weeklyStoryPaidVoterTotals").doc(`${weekId}_${privateKey(uid)}`);
const roundJetons = (value: number) => Math.round(value * 1000) / 1000;

export interface WeeklyVoteDetails {
  weekId: string;
  startsAt: string;
  endsAt: string;
  storyId: string | null;
  paidVotes: number;
  balance: number;
  voteCost: number;
}

export async function readWeeklyChoice(db: Firestore, uid: string, at = new Date()) {
  const week = getVotingWeek(at);
  const [profile, ballot] = await Promise.all([
    db.doc(`users/${uid}`).get(), ballotRef(db, week.weekId, uid).get(),
  ]);
  active(profile.data());
  return { ...week, storyId: (ballot.data()?.storyId as string | undefined) ?? null };
}

export async function readWeeklyVoteDetails(db: Firestore, uid: string, at = new Date()): Promise<WeeklyVoteDetails> {
  const week = getVotingWeek(at);
  const [profile, ballot, paidTotal, wallet] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    ballotRef(db, week.weekId, uid).get(),
    paidVoteTotalRef(db, week.weekId, uid).get(),
    db.doc(`wallets/${uid}`).get(),
  ]);
  active(profile.data());
  const walletData = walletOf(wallet.data());
  return {
    ...week,
    storyId: (ballot.data()?.storyId as string | undefined) ?? null,
    paidVotes: Number.isSafeInteger(paidTotal.data()?.paidVotes) ? paidTotal.data()!.paidVotes : 0,
    balance: roundJetons(walletData.purchased + walletData.earned),
    voteCost: WEEKLY_EXTRA_VOTE_COST,
  };
}

export async function recordWeeklyVote(db: Firestore, uid: string, storyId: string, at = new Date()) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(storyId)) {
    throw new VotingError(400, "INVALID_STORY", "Geçersiz hikâye.");
  }
  const week = getVotingWeek(at);
  const ballot = ballotRef(db, week.weekId, uid);
  const tally = tallyRef(db, week.weekId, storyId);
  await db.runTransaction(async transaction => {
    const [profile, story, previous, count] = await transaction.getAll(
      db.doc(`users/${uid}`), db.doc(`stories/${storyId}`), ballot, tally,
    );
    active(profile.data());
    if (!eligibleStory(story.data())) {
      throw new VotingError(403, "STORY_UNAVAILABLE", "Yalnızca yayındaki hikâyelere oy verebilirsin.");
    }
    if (story.data()?.authorId === uid) {
      throw new VotingError(403, "SELF_VOTE", "Kendi hikâyene oy veremezsin.");
    }
    if (previous.exists) {
      if (previous.data()?.storyId === storyId) return; // Lost acknowledgement / double tap.
      throw new VotingError(409, "ALREADY_VOTED", "Bu haftaki oyunu kullandın. Yeni hafta pazartesi 00.00'da başlar.");
    }
    const votes = count.data()?.votes ?? 0;
    if (!Number.isSafeInteger(votes) || votes < 0) throw new Error("Invalid weekly tally");
    transaction.create(ballot, {
      voterUid: uid, storyId, weekId: week.weekId, createdAt: FieldValue.serverTimestamp(),
    });
    transaction.set(tally, { votes: votes + 1 });
  });
  return { ...week, storyId };
}

export async function recordPaidWeeklyVote(
  db: Firestore,
  uid: string,
  storyId: string,
  requestId: string,
  at = new Date(),
) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(storyId)) {
    throw new VotingError(400, "INVALID_STORY", "Geçersiz hikâye.");
  }
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(requestId)) {
    throw new VotingError(400, "INVALID_REQUEST_ID", "Oy isteği geçersiz. Tekrar dene.");
  }
  const week = getVotingWeek(at);
  const voteRef = paidVoteRef(db, week.weekId, uid, requestId);
  const tally = tallyRef(db, week.weekId, storyId);
  const totalRef = paidVoteTotalRef(db, week.weekId, uid);
  const walletRef = db.doc(`wallets/${uid}`);
  const revenueRef = db.doc(`weeklyVoteRevenue/${week.weekId}`);
  const result = await db.runTransaction(async transaction => {
    const [profile, story, previous, count, total, wallet, revenue] = await transaction.getAll(
      db.doc(`users/${uid}`), db.doc(`stories/${storyId}`), voteRef, tally, totalRef, walletRef, revenueRef,
    );
    active(profile.data());
    if (isBlocked(profile.data())) throw new VotingError(403, "INACTIVE_ACCOUNT", "Bu hesapla oy kullanılamaz.");
    if (!eligibleStory(story.data())) {
      throw new VotingError(403, "STORY_UNAVAILABLE", "Yalnızca yayındaki hikâyelere oy verebilirsin.");
    }
    if (story.data()?.authorId === uid) {
      throw new VotingError(403, "SELF_VOTE", "Kendi hikâyene oy veremezsin.");
    }
    if (previous.exists) {
      if (previous.data()?.storyId !== storyId) {
        throw new VotingError(409, "REQUEST_REUSED", "Bu oy isteği başka bir hikâye için kullanılmış.");
      }
      const balance = walletOf(wallet.data());
      return {
        charged: 0,
        paidVotes: Number.isSafeInteger(total.data()?.paidVotes) ? total.data()!.paidVotes : 0,
        balance: roundJetons(balance.purchased + balance.earned),
      };
    }
    const currentWallet = walletOf(wallet.data());
    const balance = currentWallet.purchased + currentWallet.earned;
    if (!Number.isFinite(balance) || balance < WEEKLY_EXTRA_VOTE_COST) {
      throw new VotingError(402, "INSUFFICIENT_BALANCE", `Ek oy için ${WEEKLY_EXTRA_VOTE_COST} jeton gerekiyor.`);
    }
    const votes = count.data()?.votes ?? 0;
    const paidVotes = total.data()?.paidVotes ?? 0;
    const revenueVotes = revenue.data()?.paidVotes ?? 0;
    const tokensCollected = revenue.data()?.tokensCollected ?? 0;
    const authorPoolTokens = revenue.data()?.authorPoolTokens ?? 0;
    const platformShareTokens = revenue.data()?.platformShareTokens ?? 0;
    if (![votes, paidVotes, revenueVotes, tokensCollected, authorPoolTokens, platformShareTokens]
      .every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
      throw new Error("Invalid weekly paid vote ledger");
    }
    const fromPurchased = Math.min(currentWallet.purchased, WEEKLY_EXTRA_VOTE_COST);
    const nextWallet = {
      purchased: currentWallet.purchased - fromPurchased,
      earned: currentWallet.earned - (WEEKLY_EXTRA_VOTE_COST - fromPurchased),
    };
    const authorPoolShare = roundJetons(WEEKLY_EXTRA_VOTE_COST * WEEKLY_AUTHOR_POOL_PERCENT / 100);
    const platformShare = WEEKLY_EXTRA_VOTE_COST - authorPoolShare;
    const endsAt = Timestamp.fromDate(new Date(week.endsAt));
    transaction.create(voteRef, {
      voterUid: uid, storyId, weekId: week.weekId, requestId,
      createdAt: FieldValue.serverTimestamp(),
    });
    transaction.set(tally, { votes: votes + 1 });
    transaction.set(totalRef, {
      voterUid: uid, weekId: week.weekId, paidVotes: paidVotes + 1,
      tokensSpent: roundJetons((total.data()?.tokensSpent ?? 0) + WEEKLY_EXTRA_VOTE_COST),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(revenueRef, {
      weekId: week.weekId, startsAt: Timestamp.fromDate(new Date(week.startsAt)), endsAt,
      paidVotes: revenueVotes + 1,
      tokensCollected: roundJetons(tokensCollected + WEEKLY_EXTRA_VOTE_COST),
      authorPoolTokens: roundJetons(authorPoolTokens + authorPoolShare),
      platformShareTokens: roundJetons(platformShareTokens + platformShare),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(walletRef, nextWallet, { merge: true });
    transaction.create(db.collection("walletTransactions").doc(), {
      uid, type: "weekly_vote", amount: -WEEKLY_EXTRA_VOTE_COST,
      title: "Ek haftalık oy", storyId, weekId: week.weekId,
      createdAt: FieldValue.serverTimestamp(),
    });
    return {
      charged: WEEKLY_EXTRA_VOTE_COST,
      paidVotes: paidVotes + 1,
      balance: roundJetons(nextWallet.purchased + nextWallet.earned),
    };
  });
  return { ...week, storyId, ...result, voteCost: WEEKLY_EXTRA_VOTE_COST };
}

interface StandingEntry {
  storyId: string;
  authorId: string;
  title: string;
  authorName: string;
  coverUrl: string;
  votes: number;
  rank: number;
}

async function getStandingEntries(db: Firestore, weekId: string): Promise<StandingEntry[]> {
  const entries: StandingEntry[] = [];
  const base = db.collection("weeklyStoryVotes").doc(weekId).collection("tallies").orderBy("votes", "desc");
  let cursor: QueryDocumentSnapshot | undefined;
  // Single-field Firestore order; equal counts use the deterministic document ID order.
  for (let page = 0; page < 20; page++) {
    const snapshot = await (cursor ? base.startAfter(cursor) : base).limit(25).get();
    if (snapshot.empty) return entries;
    const stories = await db.getAll(...snapshot.docs.map(item => db.doc(`stories/${item.id}`)));
    for (const [index, item] of snapshot.docs.entries()) {
      const story = stories[index]?.data();
      const votes: unknown = item.data().votes;
      if (!eligibleStory(story) || !Number.isSafeInteger(votes) || (votes as number) <= 0) continue;
      entries.push({
        storyId: item.id,
        authorId: typeof story?.authorId === "string" ? story.authorId : "",
        title: typeof story?.title === "string" ? story.title : "",
        authorName: typeof story?.authorName === "string" ? story.authorName : "",
        coverUrl: typeof story?.coverUrl === "string" ? story.coverUrl : "",
        votes: votes as number, rank: entries.length + 1,
      });
      if (entries.length === 3) return entries;
    }
    if (snapshot.size < 25) return entries;
    cursor = snapshot.docs.at(-1);
  }
  throw new VotingError(503, "STANDINGS_BUSY", "Sıralama şu an hazırlanamadı. Lütfen tekrar dene.");
}

function splitPrizePool(poolTokens: number, entries: StandingEntry[]) {
  const totalUnits = Math.max(0, Math.round(poolTokens * 1000));
  const weights = entries.map(entry => WEEKLY_RANK_REWARD_SPLIT[entry.rank - 1] ?? 0);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0 || totalUnits <= 0) return entries.map(() => 0);
  let allocated = 0;
  return weights.map((weight, index) => {
    const units = index === weights.length - 1
      ? totalUnits - allocated
      : Math.floor(totalUnits * weight / totalWeight);
    allocated += units;
    return units / 1000;
  });
}

async function settleOneWeeklyPrize(
  db: Firestore,
  weekId: string,
  entries: StandingEntry[],
  now: Timestamp,
) {
  const revenueRef = db.doc(`weeklyVoteRevenue/${weekId}`);
  const settlementRef = db.doc(`weeklyVoteSettlements/${weekId}`);
  return db.runTransaction(async transaction => {
    const [settlement, revenue] = await transaction.getAll(settlementRef, revenueRef);
    if (settlement.exists || !revenue.exists) return false;
    const revenueData = revenue.data()!;
    const endsAt = revenueData.endsAt;
    if (!endsAt || typeof endsAt.toMillis !== "function" || endsAt.toMillis() > now.toMillis()) return false;
    const pool = revenueData.authorPoolTokens;
    if (typeof pool !== "number" || !Number.isFinite(pool) || pool < 0) {
      throw new Error("Invalid weekly author prize pool");
    }
    if (!entries.length) return false;

    const storyRefs = entries.map(entry => db.doc(`stories/${entry.storyId}`));
    const storyDocs = await transaction.getAll(...storyRefs);
    const stableEntries = entries.filter((entry, index) => {
      const story = storyDocs[index]?.data();
      return eligibleStory(story) && typeof story?.authorId === "string" && story.authorId === entry.authorId;
    });
    if (!stableEntries.length) return false;

    const authorIds = [...new Set(stableEntries.map(entry => entry.authorId))];
    const authorProfileRefs = authorIds.map(uid => db.doc(`users/${uid}`));
    const authorWalletRefs = authorIds.map(uid => db.doc(`wallets/${uid}`));
    const authorAttributionRefs = authorIds.map(uid => db.doc(`authorReferralAttributions/${uid}`));
    const authorAccountsRefs = authorIds.map(uid => db.doc(`authorAccounts/${uid}`));
    const authorDocs = await transaction.getAll(...authorProfileRefs, ...authorWalletRefs, ...authorAttributionRefs, ...authorAccountsRefs);
    const offset = authorIds.length;
    const authorProfiles = authorDocs.slice(0, offset);
    const authorWallets = authorDocs.slice(offset, offset * 2);
    const attributions = authorDocs.slice(offset * 2, offset * 3);
    const authorAccounts = authorDocs.slice(offset * 3, offset * 4);
    const indexByUid = new Map(authorIds.map((uid, index) => [uid, index]));
    const awardedEntries = stableEntries.filter(entry => {
      const index = indexByUid.get(entry.authorId)!;
      return !isBlocked(authorProfiles[index]?.data());
    });
    if (!awardedEntries.length) return false;

    const amounts = splitPrizePool(pool, awardedEntries);
    const credits = new Map<string, number>();
    const referrals = new Map<string, { amount: number; referredAuthorUids: Set<string> }>();
    awardedEntries.forEach((entry, index) => {
      const award = amounts[index];
      credits.set(entry.authorId, roundJetons((credits.get(entry.authorId) ?? 0) + award));
      const authorIndex = indexByUid.get(entry.authorId)!;
      const referrerUid = attributions[authorIndex]?.data()?.referrerUid;
      if (typeof referrerUid !== "string" || referrerUid === entry.authorId) return;
      const commission = referralCommissionForEarnedAmount(award);
      if (commission <= 0) return;
      const prior = referrals.get(referrerUid) ?? { amount: 0, referredAuthorUids: new Set<string>() };
      prior.amount = roundJetons(prior.amount + commission);
      prior.referredAuthorUids.add(entry.authorId);
      referrals.set(referrerUid, prior);
    });

    const referralUids = [...referrals.keys()];
    const externalReferralUids = referralUids.filter(uid => !indexByUid.has(uid));
    const externalRefs = externalReferralUids.flatMap(uid => [
      db.doc(`users/${uid}`), db.doc(`authorAccounts/${uid}`), db.doc(`wallets/${uid}`),
    ]);
    const externalDocs = externalRefs.length ? await transaction.getAll(...externalRefs) : [];
    const creditUids = [...new Set([...credits.keys(), ...referralUids])];
    const baseBalances = new Map<string, ReturnType<typeof walletOf>>();
    for (const uid of creditUids) {
      const winnerIndex = indexByUid.get(uid);
      if (winnerIndex !== undefined) {
        baseBalances.set(uid, walletOf(authorWallets[winnerIndex]?.data()));
        if (referrals.has(uid)
          && (isBlocked(authorProfiles[winnerIndex]?.data()) || authorAccounts[winnerIndex]?.data()?.status !== "approved")) {
          referrals.delete(uid);
        }
        continue;
      }
      const externalIndex = externalReferralUids.indexOf(uid);
      const profile = externalDocs[externalIndex * 3]?.data();
      const account = externalDocs[externalIndex * 3 + 1]?.data();
      if (isBlocked(profile) || account?.status !== "approved") {
        referrals.delete(uid);
        continue;
      }
      baseBalances.set(uid, walletOf(externalDocs[externalIndex * 3 + 2]?.data()));
    }

    for (const [uid, amount] of credits) {
      const baseWallet = baseBalances.get(uid) ?? walletOf(undefined);
      transaction.set(db.doc(`wallets/${uid}`), {
        earned: roundJetons(baseWallet.earned + amount),
        lifetimeEarned: roundJetons(baseWallet.lifetimeEarned + amount),
      }, { merge: true });
    }
    for (const [uid, referral] of referrals) {
      const baseWallet = baseBalances.get(uid);
      if (!baseWallet || referral.amount <= 0) continue;
      const creditAlreadyApplied = credits.get(uid) ?? 0;
      transaction.set(db.doc(`wallets/${uid}`), {
        earned: roundJetons(baseWallet.earned + creditAlreadyApplied + referral.amount),
        lifetimeEarned: roundJetons(baseWallet.lifetimeEarned + creditAlreadyApplied + referral.amount),
      }, { merge: true });
      for (const authorUid of referral.referredAuthorUids) {
        const authorIndex = indexByUid.get(authorUid)!;
        const attribution = attributions[authorIndex]?.data();
        const amountForAuthor = awardedEntries.reduce((sum, entry, index) => (
          entry.authorId === authorUid ? sum + referralCommissionForEarnedAmount(amounts[index]) : sum
        ), 0);
        transaction.update(db.doc(`authorReferralAttributions/${authorUid}`), {
          commissionJetons: roundJetons((attribution?.commissionJetons ?? 0) + amountForAuthor),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      transaction.create(db.collection("walletTransactions").doc(), {
        uid, type: "referral_earn", amount: referral.amount,
        title: "Yazar referans komisyonu", referredAuthorUids: [...referral.referredAuthorUids],
        weekId, basis: "weekly_vote_prize", basisJetons: [...referral.referredAuthorUids]
          .reduce((sum, authorUid) => sum + (credits.get(authorUid) ?? 0), 0),
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    awardedEntries.forEach((entry, index) => {
      transaction.create(db.collection("walletTransactions").doc(), {
        uid: entry.authorId, type: "weekly_prize", amount: amounts[index],
        title: "Haftalık oylama ödülü", weekId, storyId: entry.storyId,
        rank: entry.rank, votes: entry.votes, createdAt: FieldValue.serverTimestamp(),
      });
    });

    const winners = awardedEntries.map((entry, index) => ({
      storyId: entry.storyId, authorUid: entry.authorId, rank: entry.rank,
      votes: entry.votes, rewardJetons: amounts[index],
    }));
    transaction.create(settlementRef, {
      weekId, paidVotes: revenueData.paidVotes ?? 0,
      tokensCollected: revenueData.tokensCollected ?? 0,
      authorPoolTokens: pool, platformShareTokens: revenueData.platformShareTokens ?? 0,
      winners, settledAt: FieldValue.serverTimestamp(),
    });
    transaction.update(revenueRef, {
      settledAt: FieldValue.serverTimestamp(),
      settlementId: settlementRef.id,
      rewardedTokens: roundJetons(amounts.reduce((sum, amount) => sum + amount, 0)),
    });
    return true;
  });
}

export async function settleDueWeeklyVoteRewards(db: Firestore, at = new Date()) {
  const now = Timestamp.fromDate(at);
  const due = await db.collection("weeklyVoteRevenue")
    .where("endsAt", "<=", now).orderBy("endsAt", "desc").limit(12).get();
  let settled = 0;
  for (const revenue of due.docs) {
    if (revenue.data().settledAt) continue;
    const weekId = revenue.id;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekId)) continue;
    const entries = await getStandingEntries(db, weekId);
    if (await settleOneWeeklyPrize(db, weekId, entries, now)) settled++;
  }
  return settled;
}

export async function getWeeklyStandings(db: Firestore, at = new Date()) {
  // A failed payout is retried on the next request and must not hide the public leaderboard.
  await settleDueWeeklyVoteRewards(db, at).catch(error => console.error("Weekly prize settlement failed", error));
  const week = getVotingWeek(at);
  const entries = await getStandingEntries(db, week.weekId);
  return {
    ...week,
    entries: entries.map(({ authorId: _authorId, ...entry }) => entry),
  };
}

/** Account-deletion hook: remove private ballots and their contribution atomically. */
export async function removeWeeklyVotesForUser(db: Firestore, uid: string) {
  let removed = 0;
  while (true) {
    const ballots = await db.collection("weeklyStoryBallots").where("voterUid", "==", uid).limit(50).get();
    if (ballots.empty) break;
    for (const ballot of ballots.docs) {
      await db.runTransaction(async transaction => {
        const current = await transaction.get(ballot.ref);
        if (!current.exists) return;
        const data = current.data()!;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data.weekId) || !/^[A-Za-z0-9_-]{1,128}$/.test(data.storyId)) {
          throw new Error("Invalid stored weekly ballot");
        }
        const tally = tallyRef(db, data.weekId, data.storyId);
        const count = await transaction.get(tally);
        const votes = count.data()?.votes ?? 0;
        if (!Number.isSafeInteger(votes) || votes < 0) throw new Error("Invalid weekly tally");
        if (count.exists) {
          if (votes <= 1) transaction.delete(tally);
          else transaction.update(tally, { votes: votes - 1 });
        }
        transaction.delete(ballot.ref);
      });
      removed++;
    }
  }
  while (true) {
    const ballots = await db.collection("weeklyStoryPaidVotes").where("voterUid", "==", uid).limit(50).get();
    if (ballots.empty) break;
    for (const ballot of ballots.docs) {
      await db.runTransaction(async transaction => {
        const current = await transaction.get(ballot.ref);
        if (!current.exists) return;
        const data = current.data()!;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data.weekId) || !/^[A-Za-z0-9_-]{1,128}$/.test(data.storyId)) {
          throw new Error("Invalid stored weekly paid ballot");
        }
        const tally = tallyRef(db, data.weekId, data.storyId);
        const settlement = db.doc(`weeklyVoteSettlements/${data.weekId}`);
        const [count, settled] = await transaction.getAll(tally, settlement);
        const votes = count.data()?.votes ?? 0;
        if (!Number.isSafeInteger(votes) || votes < 0) throw new Error("Invalid weekly tally");
        if (!settled.exists && count.exists) {
          if (votes <= 1) transaction.delete(tally);
          else transaction.update(tally, { votes: votes - 1 });
        }
        transaction.delete(ballot.ref);
      });
      removed++;
    }
  }
  const totals = await db.collection("weeklyStoryPaidVoterTotals").where("voterUid", "==", uid).get();
  if (!totals.empty) {
    const batch = db.batch();
    totals.docs.forEach(total => batch.delete(total.ref));
    await batch.commit();
  }
  return removed;
}
