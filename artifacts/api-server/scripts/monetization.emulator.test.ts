// Run with: pnpm --filter @workspace/api-server test:money  (Firestore + Auth emulators only)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createFixture } from "./weekly-voting-fixture.mjs";
import { createMonetizationRouter } from "../src/routes/monetization";
import { createChapterPublishRouter } from "../src/routes/chapter-publish";

let f: any, server: any, base = "";
before(async () => {
  f = await createFixture();
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.log = { error: console.error, warn() {} }; next(); });
  const services = { auth: () => f.auth, db: () => f.db };
  const fakeStore = async () => new Response(JSON.stringify({ subscriber: { non_subscriptions: {
    spektrum_jeton_starter: [{ id: "a", store: "play_store", is_sandbox: false, store_transaction_id: "GPA.1" }],
    spektrum_jeton_mega: [{ id: "b", store: "play_store", is_sandbox: true, store_transaction_id: "GPA.SANDBOX" }],
    spektrum_jeton_super: [{ id: "c", store: "app_store", is_sandbox: true, store_transaction_id: "APP.1" }],
  } } }));
  app.use("/api", createMonetizationRouter({ ...services, fetch: fakeStore as typeof fetch }));
  app.use("/api", createChapterPublishRouter(services));
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { server?.closeAllConnections(); server?.close(); await f?.close(); });

async function call(role: string | null, path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(role ? { Authorization: `Bearer ${f.accounts[role].token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() as any };
}
const text = Array.from({ length: 150 }, (_, i) => `kelime${i}`).join(" ");

test("apply, approve, sell, unlock, boost and cash out", async () => {
  const author = f.accounts.writer.uid, reader = f.accounts.reader.uid;
  const storyId = f.storyId;
  const paid = { storyId, title: "Ücretli", content: text, order: 1, isPaid: true, price: 10 };

  assert.equal((await call("writer", "/chapters/publish", paid)).status, 409, "unapproved authors cannot sell");
  assert.equal((await call("writer", "/monetization/author-panel")).status, 403);
  assert.equal((await call("writer", "/monetization/apply", { accepted: false })).status, 400);
  const config = (await call(null, "/monetization/config")).data;
  assert.match(config.agreementVersion, /-2$/, "the revised agreement must have a new version");
  const readingTerms = config.agreement.find((section: { title: string }) => section.title.startsWith("2."));
  assert.match(readingTerms.content, /dilediği zaman değiştirebilir/);
  assert.match(readingTerms.content, /yalnızca yürürlük tarihinden sonra/);
  assert.match(readingTerms.content, /geriye dönük değiştirilmez/);
  const version = config.agreementVersion;
  assert.equal((await call("writer", "/monetization/apply", { accepted: true, agreementVersion: version })).data.authorStatus, "pending");

  await f.db.doc(`authorAccounts/${f.accounts.other.uid}`).set({ status: "approved" });
  const referrerPanel = (await call("other", "/monetization/author-panel")).data;
  const referralCode = referrerPanel.referrals.code;
  assert.match(referralCode, /^[A-Z0-9_-]{8,32}$/);
  assert.equal((await call("other", "/monetization/referrals/attribute", { code: referralCode })).status, 400,
    "authors cannot refer themselves");
  const linkedReferral = await call("writer", "/monetization/referrals/attribute", { code: referralCode });
  assert.equal(linkedReferral.status, 200);
  assert.equal((await call("writer", "/monetization/referrals/attribute", { code: referralCode })).data.alreadyLinked, true,
    "attribution retries are idempotent");

  assert.equal((await call("reader", "/monetization/admin/queue")).status, 403);
  assert.equal((await call("reader", `/monetization/admin/applications/${author}`, { action: "approve" })).status, 403);
  await f.db.doc(`users/${f.accounts.other.uid}`).update({ role: "moderator" });
  const queue = (await call("other", "/monetization/admin/queue")).data;
  assert.equal(queue.applications[0].uid, author);
  assert.equal(queue.applications[0].storyCount, 1);
  assert.equal((await call("other", `/monetization/admin/applications/${author}`, { action: "approve" })).status, 200);
  assert.equal((await call("other", `/monetization/admin/applications/${author}`, { action: "reject" })).status, 409);

  await f.db.doc(`stories/${storyId}`).update({ status: "draft" });
  const published = await call("writer", "/chapters/publish", paid);
  assert.equal(published.status, 200, JSON.stringify(published.data));
  assert.ok((await f.db.doc(`stories/${storyId}`).get()).data()?.publishedAt,
    "the server records the first automatic publication timestamp");
  const chapterId = published.data.chapterId;
  const visible = (await f.db.doc(`chapters/${chapterId}`).get()).data();
  assert.ok(!visible.content.includes("kelime100"), "the public document must only hold the preview");
  assert.equal(visible.wordCount, 150);
  assert.equal((await call("writer", "/chapters/publish", { storyId, chapterId, title: "Eski", content: visible.content })).status, 409,
    "an old app must not overwrite the full text with the preview");

  assert.deepEqual((await call(null, `/chapters/${chapterId}/content`)).data, { paid: true, locked: true, price: 10 });
  assert.equal((await call("reader", `/chapters/${chapterId}/content`)).data.locked, true);
  assert.equal((await call("writer", `/chapters/${chapterId}/content`)).data.content, text);
  assert.equal((await call("other", `/chapters/${chapterId}/content`)).data.content, text, "moderators review the full text");

  // A client-written balance on the profile is worthless.
  await f.db.doc(`users/${reader}`).update({ jetonBalance: 999999 });
  assert.equal((await call("reader", "/monetization/unlock", { chapterId, price: 10 })).status, 402);
  await f.db.doc(`wallets/${reader}`).set({ purchased: 10, earned: 0 });
  assert.equal((await call("reader", "/monetization/unlock", { chapterId, price: 5 })).status, 409);
  const results = await Promise.all([1, 2, 3].map(() => call("reader", "/monetization/unlock", { chapterId, price: 10 })));
  assert.deepEqual(results.map(r => r.data.charged).sort(), [0, 0, 10], "parallel taps charge exactly once");
  assert.equal((await f.db.doc(`wallets/${reader}`).get()).data().purchased, 0);
  assert.equal((await f.db.doc(`wallets/${author}`).get()).data().earned, 8, "80% goes to the author");
  assert.equal((await f.db.doc(`wallets/${f.accounts.other.uid}`).get()).data().earned, 0.4,
    "the referrer receives 5% of the author's credited earnings");
  const updatedReferrerPanel = (await call("other", "/monetization/author-panel")).data;
  assert.equal(updatedReferrerPanel.referrals.referredUsers, 1);
  assert.equal(updatedReferrerPanel.referrals.approvedAuthors, 1);
  assert.equal(updatedReferrerPanel.referrals.commissionJetons, 0.4);
  assert.equal((await call("reader", `/chapters/${chapterId}/content`)).data.content, text);

  assert.equal((await call("writer", "/monetization/boost", { storyId })).status, 402);
  await f.db.doc(`wallets/${author}`).update({ purchased: 150, earned: 700 });
  assert.equal((await call("writer", "/monetization/boost", { storyId })).status, 200);
  assert.equal((await call("writer", "/monetization/boost", { storyId })).status, 409);
  let wallet = (await f.db.doc(`wallets/${author}`).get()).data();
  assert.deepEqual([wallet.purchased, wallet.earned], [0, 650], "bought jetons are spent first");
  assert.equal((await call(null, "/monetization/boosted")).data.stories[0].id, storyId);

  const payout = { jetons: 500, fullName: "Deneme Yazar", iban: "TR33 0006 1005 1978 6457 8413 26", requestId: "req1" };
  assert.equal((await call("writer", "/monetization/payouts", payout)).status, 403, "no birth date means no payout");
  await f.db.doc(`users/${author}`).update({ birthDate: "1990-01-01" });
  assert.equal((await call("writer", "/monetization/payouts", { ...payout, iban: "TR000000000000000000000000" })).status, 400);
  assert.equal((await call("writer", "/monetization/payouts", { ...payout, jetons: 100 })).status, 400);
  const first = await call("writer", "/monetization/payouts", payout);
  assert.equal(first.status, 200);
  assert.equal((await call("writer", "/monetization/payouts", payout)).data.id, first.data.id);
  wallet = (await f.db.doc(`wallets/${author}`).get()).data();
  assert.equal(wallet.earned, 150, "a repeated request is deducted once");

  assert.deepEqual((await call("other", "/monetization/admin/queue")).data.payouts, [], "moderators never see bank details");
  assert.equal((await call("other", `/monetization/admin/payouts/${first.data.id}`, { action: "paid" })).status, 403);
  await f.db.doc(`users/${f.accounts.other.uid}`).update({ role: "admin" });
  assert.equal((await call("other", "/monetization/admin/queue")).data.payouts[0].tryAmount, 100);
  assert.equal((await call("other", `/monetization/admin/payouts/${first.data.id}`, { action: "rejected" })).status, 200);
  assert.equal((await f.db.doc(`wallets/${author}`).get()).data().earned, 650);

  const panel = (await call("writer", "/monetization/author-panel")).data;
  assert.equal(panel.stories.find((s: any) => s.id === storyId).paidReads, 1);
  assert.ok(!JSON.stringify(panel).includes(reader), "authors do not learn who unlocked");
});

test("purchases are credited once, from the store record only", async () => {
  const original = {
    publicKey: process.env.REVENUECAT_ANDROID_PUBLIC_KEY,
    secretKey: process.env.REVENUECAT_SECRET_KEY,
    allowSandbox: process.env.REVENUECAT_ALLOW_SANDBOX,
  };
  try {
    process.env.REVENUECAT_ANDROID_PUBLIC_KEY = "goog_test";
    delete process.env.REVENUECAT_SECRET_KEY;
    delete process.env.REVENUECAT_ALLOW_SANDBOX;
    assert.equal((await call("unverified", "/monetization/purchases/sync", {})).status, 503);
    process.env.REVENUECAT_SECRET_KEY = "sk_test";
    assert.equal((await call("unverified", "/monetization/purchases/sync", { credited: 9999 })).data.credited, 300);
    assert.equal((await call("unverified", "/monetization/purchases/sync", {})).data.credited, 0);

    process.env.REVENUECAT_ALLOW_SANDBOX = "true";
    assert.equal((await call("unverified", "/monetization/purchases/sync", {})).data.credited, 2500,
      "development can credit Play sandbox purchases");
    assert.equal((await call("unverified", "/monetization/purchases/sync", {})).data.credited, 0,
      "repeated sandbox syncs are idempotent");
    assert.equal((await f.db.doc(`wallets/${f.accounts.unverified.uid}`).get()).data().purchased, 2800,
      "non-Play purchases are never credited");
  } finally {
    if (original.publicKey === undefined) delete process.env.REVENUECAT_ANDROID_PUBLIC_KEY;
    else process.env.REVENUECAT_ANDROID_PUBLIC_KEY = original.publicKey;
    if (original.secretKey === undefined) delete process.env.REVENUECAT_SECRET_KEY;
    else process.env.REVENUECAT_SECRET_KEY = original.secretKey;
    if (original.allowSandbox === undefined) delete process.env.REVENUECAT_ALLOW_SANDBOX;
    else process.env.REVENUECAT_ALLOW_SANDBOX = original.allowSandbox;
  }
});

test("publishing as free again removes the lock", async () => {
  const storyId = f.storyId;
  const paid = await call("writer", "/chapters/publish", { storyId, title: "B", content: text, order: 2, isPaid: true, price: 5 });
  const chapterId = paid.data.chapterId;
  await call("writer", "/chapters/publish", { storyId, chapterId, title: "B", content: text, order: 2, isPaid: false });
  assert.equal((await f.db.doc(`paidChapterContent/${chapterId}`).get()).exists, false);
  assert.equal((await f.db.doc(`chapters/${chapterId}`).get()).data().content, text);
});
