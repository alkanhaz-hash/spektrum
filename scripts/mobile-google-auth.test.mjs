import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(new URL("../artifacts/spektrum-mobile/package.json", import.meta.url));
const ts = require("typescript");

function load(relativePath, modules) {
  const filename = new URL(`../${relativePath}`, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    fileName: filename.pathname,
  }).outputText;
  const result = { exports: {} };
  vm.runInNewContext(compiled, {
    module: result, exports: result.exports, process: { env: {} }, console,
    require: (name) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return result.exports;
}

const statusCodes = {
  SIGN_IN_CANCELLED: "12501", PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE", IN_PROGRESS: "IN_PROGRESS",
};

function googleFixture({ response, signInError, recoveredToken = "recovered-token", profileError, clientId = " web-client " } = {}) {
  const calls = [];
  const api = load("artifacts/spektrum-mobile/lib/google-sign-in.ts", {
    "expo-constants": { __esModule: true, default: { expoConfig: { extra: { googleWebClientId: clientId } } } },
    "react-native": { Platform: { OS: "android" } },
    "@react-native-google-signin/google-signin": {
      statusCodes,
      GoogleSignin: {
        configure(options) { calls.push(["configure", options.webClientId]); },
        async hasPlayServices() { calls.push(["play-services"]); },
        async signOut() { calls.push(["reset-account-selection"]); },
        async signIn() {
          calls.push(["account-selection"]);
          if (signInError) throw signInError;
          return response ?? { type: "success", data: { idToken: "selected-account-token" } };
        },
        async getTokens() { calls.push(["recover-token"]); return { idToken: recoveredToken }; },
      },
    },
    "./auth-service": {
      async loginWithGoogleCredential(token) {
        calls.push(["firebase", token]);
        if (profileError) throw profileError;
        return { uid: "selected-user" };
      },
    },
  });
  return { ...api, calls };
}

test("Android selected account token reaches Firebase before success", async () => {
  const f = googleFixture();
  assert.equal((await f.signInWithGoogle()).uid, "selected-user");
  assert.deepEqual(f.calls, [
    ["configure", "web-client"], ["play-services"], ["reset-account-selection"], ["account-selection"], ["firebase", "selected-account-token"],
  ]);
});

test("successful Google response without token recovers the selected session's token", async () => {
  const f = googleFixture({ response: { type: "success", data: { idToken: null } } });
  await f.signInWithGoogle();
  assert.deepEqual(f.calls.slice(-2), [["recover-token"], ["firebase", "recovered-token"]]);
});

test("every explicit Google login resets the cached account before opening selection", async () => {
  const f = googleFixture();
  await f.signInWithGoogle();
  await f.signInWithGoogle();
  assert.equal(f.calls.filter(([name]) => name === "reset-account-selection").length, 2);
  for (let i = 0; i < f.calls.length; i++) {
    if (f.calls[i][0] === "account-selection") assert.equal(f.calls[i - 1][0], "reset-account-selection");
  }
});

test("cancelled response never authenticates an old account and is not silently accepted", async () => {
  const f = googleFixture({ response: { type: "cancelled", data: null } });
  await assert.rejects(f.signInWithGoogle(), { code: "google/cancelled" });
  assert.equal(f.calls.some(([name]) => name === "recover-token" || name === "firebase"), false);
  assert.match(f.googleSignInError({ code: "google/cancelled" }), /tamamlanmadı/);
});

test("native cancellation and configuration errors stay distinct", async () => {
  for (const code of ["12501", "10", "DEVELOPER_ERROR", "7"]) {
    const error = { code };
    const f = googleFixture({ signInError: error });
    await assert.rejects(f.signInWithGoogle(), e => e === error);
    assert.equal(f.calls.some(([name]) => name === "firebase"), false);
    assert.ok(f.googleSignInError(error).length > 20);
  }
});

test("missing tokens, missing configuration and profile permission errors cannot report success", async () => {
  const missing = googleFixture({ response: { type: "success", data: { idToken: null } }, recoveredToken: null });
  await assert.rejects(missing.signInWithGoogle(), { code: "google/missing-token" });
  const notConfigured = googleFixture({ clientId: "" });
  await assert.rejects(notConfigured.signInWithGoogle(), { code: "google/not-configured" });
  assert.equal(notConfigured.calls.length, 0);
  const permissionError = { code: "permission-denied" };
  const denied = googleFixture({ profileError: permissionError });
  await assert.rejects(denied.signInWithGoogle(), e => e === permissionError);
  assert.match(denied.googleSignInError(permissionError), /G-PROFILE/);
});

function contextFixture() {
  const state = [];
  const effects = [];
  const watchers = [];
  let nextState = 0;
  let authCallback;
  let authUnsubscribed = false;
  let cleanup;
  const react = {
    createContext: () => ({ Provider: "Provider" }),
    createElement: () => null,
    useContext: () => null,
    useEffect: effect => effects.push(effect),
    useState: initial => {
      const index = nextState++;
      state[index] = initial;
      return [initial, value => { state[index] = value; }];
    },
  };
  const { AuthProvider } = load("artifacts/spektrum-mobile/contexts/AuthContext.tsx", {
    react: { __esModule: true, default: react, ...react },
    "@/lib/auth-service": {
      onAuthChange(callback) { authCallback = callback; return () => { authUnsubscribed = true; }; },
      getUserProfile: async () => null,
      watchUserProfile(uid, onProfile, onError) {
        const watcher = { uid, onProfile, onError, stopped: false };
        watchers.push(watcher);
        return () => { watcher.stopped = true; };
      },
    },
    "@/lib/firebase": { firebaseReady: true },
    "@/lib/book-import-recovery": { clearImportRecovery: async () => {} },
  });
  AuthProvider({ children: null });
  cleanup = effects[0]();
  return {
    state, watchers, login: user => authCallback(user), cleanup,
    get authUnsubscribed() { return authUnsubscribed; },
  };
}

test("first Google profile arriving AFTER Firebase auth and a missing snapshot is displayed", () => {
  const f = contextFixture();
  f.login({ uid: "new-google-user" });
  assert.equal(f.state[2], true);
  f.watchers[0].onProfile(null);
  assert.equal(f.state[1], null);
  // This is the order that the old one-shot getDoc permanently missed.
  const savedProfile = { uid: "new-google-user", displayName: "New reader" };
  f.watchers[0].onProfile(savedProfile);
  assert.equal(f.state[1], savedProfile);
  assert.equal(f.state[2], false);
  f.cleanup();
});

test("account switch and logout ignore delayed snapshots from an earlier account", () => {
  const f = contextFixture();
  f.login({ uid: "first" });
  const first = f.watchers[0];
  f.login({ uid: "second" });
  assert.equal(first.stopped, true);
  first.onProfile({ uid: "first" });
  assert.equal(f.state[1], null);
  f.watchers[1].onProfile({ uid: "second" });
  assert.equal(f.state[1].uid, "second");
  f.login(null);
  f.watchers[1].onProfile({ uid: "second" });
  assert.equal(f.state[0], null);
  assert.equal(f.state[1], null);
  assert.equal(f.state[2], false);
  f.cleanup();
  assert.equal(f.authUnsubscribed, true);
});

test("listener errors stop the spinner and unmount prevents late state updates", () => {
  const f = contextFixture();
  f.login({ uid: "reader" });
  f.watchers[0].onError();
  assert.equal(f.state[2], false);
  f.cleanup();
  assert.equal(f.watchers[0].stopped, true);
  f.watchers[0].onProfile({ uid: "late" });
  assert.equal(f.state[1], null);
});

const setup = load("artifacts/spektrum-mobile/lib/profile-setup.ts", {});
const completeDetails = {
  displayName: "A new nickname", birthDate: "2000-02-29", gender: "belirtmiyorum",
  termsAccepted: true, kvkkAcknowledged: true,
};

test("Google accounts cannot skip nickname, birth date and consent setup, including legacy missing flags", () => {
  assert.equal(setup.needsProfileSetup({ nicknameSet: false }, true), true);
  assert.equal(setup.needsProfileSetup({}, true), true);
  assert.equal(setup.needsProfileSetup({ nicknameSet: true }, true), true);
  assert.equal(setup.needsProfileSetup({
    nicknameSet: true, birthDate: "2000-01-01", termsAcceptedAt: 1, kvkkNoticeAcknowledgedAt: 1,
  }, true), false);
  assert.equal(setup.needsProfileSetup({}, false), false);
  assert.equal(setup.needsProfileSetup(null, true), false);
});

test("setup rejects invalid dates, underage accounts, invalid nicknames and missing consent", () => {
  const today = new Date("2026-12-01T12:00:00Z");
  setup.validateProfileSetup(completeDetails, today);
  setup.validateProfileSetup({ ...completeDetails, birthDate: "2013-12-01" }, today);
  for (const patch of [
    { birthDate: "2020-01-01" }, { birthDate: "2013-12-02" }, { birthDate: "2000-02-30" },
    { birthDate: "not a date" }, { birthDate: "1899-01-01" }, { displayName: "ab" },
    { gender: "" }, { termsAccepted: false }, { kvkkAcknowledged: false },
  ]) assert.throws(() => setup.validateProfileSetup({ ...completeDetails, ...patch }, today));
});

function profileServiceFixture(platform = "mobile", initial = null) {
  let profile = initial;
  const writes = [];
  const user = { uid: "google-user", displayName: "Google Real Name", photoURL: "https://google.test/photo.jpg",
    providerData: [{ providerId: "google.com" }] };
  const firestore = {
    doc: (_db, _collection, uid) => ({ id: uid }), collection: () => null, query: () => null,
    where: () => null, limit: () => null, getDocs: async () => ({ empty: true, docs: [] }),
    getDoc: async () => ({ exists: () => profile !== null, data: () => profile, id: user.uid }),
    setDoc: async (_ref, data) => { profile = data; writes.push(data); },
    updateDoc: async (_ref, data) => { profile = { ...profile, ...data }; writes.push(data); },
    serverTimestamp: () => "timestamp", deleteField: () => "delete",
    onSnapshot: (_ref, callback) => {
      callback({ exists: () => profile !== null, data: () => profile, id: user.uid });
      return () => {};
    },
    runTransaction: async (_db, callback) => callback({
      get: async () => ({ exists: () => profile !== null }),
      set: (_ref, data) => { profile = data; writes.push(data); },
    }),
  };
  const api = load(`artifacts/${platform === "mobile" ? "spektrum-mobile/lib" : "spektrum/src/lib"}/auth-service.ts`, {
    "firebase/auth": { GoogleAuthProvider: { credential: token => token },
      signInWithCredential: async () => ({ user }) },
    "firebase/firestore": firestore, "./firebase": { auth: { currentUser: user }, db: {} },
    "./profile-setup": setup,
  });
  return { api, writes, user, get profile() { return profile; } };
}

test("new native Google accounts start incomplete and do not publish Google's profile photo", async () => {
  const f = profileServiceFixture();
  await f.api.loginWithGoogleCredential("selected-token");
  assert.equal(f.profile.nicknameSet, false);
  assert.equal(f.profile.avatarUrl, "");
});

test("returning Google login never overwrites chosen nickname, biography or photo", async () => {
  const f = profileServiceFixture("mobile", {
    displayName: "Chosen nickname", bio: "My edited biography", avatarUrl: "/my-chosen-photo",
    coverUrl: "/my-cover", role: "user", followerCount: 3, followingCount: 2, storyCount: 1, readCount: 4,
  });
  await f.api.loginWithGoogleCredential("selected-token");
  assert.equal(f.writes.length, 0);
  assert.equal(f.profile.displayName, "Chosen nickname");
  assert.equal(f.profile.bio, "My edited biography");
  assert.equal(f.profile.avatarUrl, "/my-chosen-photo");
});

test("profile completion persists all required fields in a single write", async () => {
  const f = profileServiceFixture("mobile", { nicknameSet: false });
  await f.api.completeGoogleProfile(f.user.uid, completeDetails);
  assert.equal(f.writes.length, 1);
  assert.equal(f.profile.nicknameSet, true);
  assert.equal(f.profile.displayName, completeDetails.displayName);
  assert.equal(f.profile.birthDate, completeDetails.birthDate);
  assert.ok(f.profile.termsAcceptedAt);
  assert.ok(f.profile.kvkkNoticeAcknowledgedAt);
  await assert.rejects(f.api.completeGoogleProfile("another-user", completeDetails), /Oturum/);
  await assert.rejects(f.api.completeGoogleProfile(f.user.uid, { ...completeDetails, termsAccepted: false }), /onayı/);
  assert.equal(f.writes.length, 1);
});

test("web auth initialization also marks Google setup pending without importing the Google photo", async () => {
  const f = profileServiceFixture("web");
  await f.api.ensureUserProfile(f.user);
  assert.equal(f.profile.nicknameSet, false);
  assert.equal(f.profile.avatarUrl, "");
});

test("web and mobile profile listeners use document identity for public profiles", () => {
  for (const platform of ["web", "mobile"]) {
    const f = profileServiceFixture(platform, { uid: "google-user", displayName: "Edited name", bio: "Edited biography" });
    let received;
    const stop = f.api.watchUserProfile("google-user", p => { received = p; }, () => assert.fail("unexpected listener error"));
    assert.equal(received.displayName, "Edited name");
    assert.equal(received.bio, "Edited biography");
    assert.equal(received.uid, "google-user");
    stop();
  }
});
