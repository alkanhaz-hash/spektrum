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
    ["configure", "web-client"], ["play-services"], ["account-selection"], ["firebase", "selected-account-token"],
  ]);
});

test("successful Google response without token recovers the selected session's token", async () => {
  const f = googleFixture({ response: { type: "success", data: { idToken: null } } });
  await f.signInWithGoogle();
  assert.deepEqual(f.calls.slice(-2), [["recover-token"], ["firebase", "recovered-token"]]);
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
