import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { test } from "node:test";
import { getProfileSaveError as webError } from "../artifacts/spektrum/src/lib/profile-upload-error.ts";
import { getProfileSaveError as mobileError } from "../artifacts/spektrum-mobile/lib/profile-upload-error.ts";

const require = createRequire(new URL("../artifacts/spektrum-mobile/package.json", import.meta.url));
const ts = require("typescript");

function loadService(platform, overrides = {}) {
  const uploads = [];
  const dimensions = [];
  const blob = { type: platform === "web" ? "image/webp" : "image/jpeg" };
  const modules = {
    "firebase/storage": {
      ref: (_storage, path) => path,
      uploadBytes: async (...args) => { uploads.push(args); },
      getDownloadURL: async path => `https://example.test/${path}`,
    },
    "./firebase": { storage: {} },
    "./profile-photo": {
      uploadProfilePhoto: async (uid, kind, input) => {
        const call = { uid, kind, input };
        uploads.push(call);
        return `https://example.test/api/profile-media/${uid}/${kind}?v=new`;
      },
    },
    "expo-image-manipulator": {
      SaveFormat: { JPEG: "jpeg" },
      manipulateAsync: async (_uri, actions, options) => {
        dimensions.push({ actions, options });
        return { uri: "file:///prepared.jpg" };
      },
    },
    ...overrides.modules,
  };
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ drawImage: () => dimensions.push([canvas.width, canvas.height]) }),
    toBlob: callback => callback(blob),
  };
  const sandbox = {
    exports: {},
    require: name => { assert.ok(name in modules, name); return modules[name]; },
    URL: { createObjectURL: () => "blob:input", revokeObjectURL: () => {} },
    document: { createElement: () => canvas },
    Image: class {
      width = 4000; height = 2000;
      set src(_value) { this.onload(); }
    },
    fetch: async () => ({ ok: true, blob: async () => blob }),
    ...overrides.globals,
  };
  const path = platform === "web"
    ? "../artifacts/spektrum/src/lib/storage-service.ts"
    : "../artifacts/spektrum-mobile/lib/storage-service.ts";
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, sandbox);
  return { service: sandbox.exports, uploads, dimensions };
}

for (const [platform, errorMessage] of [["web", webError], ["mobile", mobileError]]) {
  test(`${platform}: quota, permission and generic failures are explained without leaking raw errors`, () => {
    assert.match(errorMessage({ code: "storage/quota-exceeded" }), /kota veya faturalandırma/);
    assert.match(errorMessage({ code: "storage/unauthorized" }), /izni/);
    assert.match(errorMessage({ code: "storage/unauthenticated" }), /Oturumunu/);
    assert.match(errorMessage(null), /İnternet bağlantını/);
    assert.doesNotMatch(errorMessage(new Error("sensitive internals")), /sensitive internals/);
  });

  test(`${platform}: both profile images bypass Firebase Storage`, async () => {
    const { service, uploads, dimensions } = loadService(platform);
    assert.equal(await service.uploadUserAvatar("owner", {}), "https://example.test/api/profile-media/owner/avatar?v=new");
    assert.equal(await service.uploadUserCover("owner", {}), "https://example.test/api/profile-media/owner/cover?v=new");
    assert.equal(uploads.length, 2);
    assert.equal(uploads[0].kind, "avatar");
    assert.equal(uploads[1].kind, "cover");
    assert.equal(dimensions.length, 0);
  });

  test(`${platform}: quota failures propagate instead of reporting a false save`, async () => {
    const failure = Object.assign(new Error("upload rejected"), { code: "storage/quota-exceeded" });
    const { service } = loadService(platform, {
      modules: {
        "./profile-photo": { uploadProfilePhoto: async () => { throw failure; } },
      },
    });
    await assert.rejects(service.uploadUserAvatar("owner", {}), error => error === failure);
  });
}

function loadProfileUploader(platform, status = 200) {
  const calls = [];
  const auth = { currentUser: { uid: "owner", getIdToken: async () => "disposable-test-token" } };
  const blob = { type: "image/jpeg", size: 100 };
  const reply = JSON.stringify(status === 200 ? { url: "/api/profile-media/owner/avatar?v=new" } : { error: "Lütfen biraz bekle." });
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(callback, type, quality) {
      calls.push({ type, quality, width: canvas.width, height: canvas.height });
      callback(blob);
    },
  };
  const modules = {
    "./firebase": { auth },
    "react-native": { Platform: { OS: platform === "native" ? "android" : "web" } },
    "expo-image-manipulator": {
      SaveFormat: { JPEG: "jpeg" },
      manipulateAsync: async (uri, actions, options) => {
        calls.push({ uri, actions, options });
        return { uri: "file:///prepared.jpg" };
      },
    },
    "expo-file-system/legacy": {
      FileSystemUploadType: { BINARY_CONTENT: 0 },
      getInfoAsync: async () => ({ exists: true, size: 100 }),
      uploadAsync: async (url, uri, options) => {
        calls.push({ url, uri, options });
        return { status, body: reply };
      },
      deleteAsync: async uri => { calls.push({ deleted: uri }); },
    },
  };
  const sandbox = {
    exports: {}, Error,
    require: name => { assert.ok(name in modules, name); return modules[name]; },
    process: { env: { EXPO_PUBLIC_API_BASE: "https://api.test" } },
    window: { location: { origin: "https://site.test" } },
    AbortSignal: { timeout: () => undefined },
    URL: class extends URL {
      static createObjectURL() { return "blob:input"; }
      static revokeObjectURL() {}
    },
    document: { createElement: () => canvas },
    Image: class {
      width = 4000; height = 2000;
      set src(_value) { this.onload(); }
    },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return { ok: status === 200, status, json: async () => JSON.parse(reply), text: async () => reply, blob: async () => blob };
    },
  };
  const path = platform === "web"
    ? "../artifacts/spektrum/src/lib/profile-photo.ts"
    : "../artifacts/spektrum-mobile/lib/profile-photo.ts";
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, sandbox);
  return { service: sandbox.exports, calls, auth };
}

for (const platform of ["web", "mobile-web", "native"]) {
  test(`${platform}: actual uploader sends a JPEG with authentication, returns a cross-platform URL, and rejects failures`, async () => {
    const { service, calls, auth } = loadProfileUploader(platform);
    const url = await service.uploadProfilePhoto("owner", "avatar", "file:///original.jpg");
    assert.equal(url, `${platform === "web" ? "https://site.test" : "https://api.test"}/api/profile-media/owner/avatar?v=new`);
    const request = calls.find(call => call.url?.endsWith("/api/profile-media/avatar"));
    const options = request.options;
    assert.equal(options.headers.Authorization, "Bearer disposable-test-token");
    assert.equal(options.headers["Content-Type"], "image/jpeg");
    assert.equal(options.method ?? options.httpMethod, "PUT");
    if (platform === "web") {
      assert.deepEqual(calls[0], { type: "image/jpeg", quality: 0.75, width: 384, height: 192 });
    }
    if (platform === "native") assert.ok(calls.some(call => call.deleted === "file:///prepared.jpg"));
    auth.currentUser = null;
    await assert.rejects(service.uploadProfilePhoto("owner", "avatar", "file:///original.jpg"), /giriş yapmalısın/);
    const failure = loadProfileUploader(platform, 429);
    await assert.rejects(failure.service.uploadProfilePhoto("owner", "avatar", "file:///original.jpg"),
      error => error.code === "profile-photo/rejected" && error.message === "Lütfen biraz bekle.");
  });
}
