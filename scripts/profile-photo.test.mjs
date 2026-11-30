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

  test(`${platform}: profile images use bounded dimensions and owner-scoped replacement paths`, async () => {
    const { service, uploads, dimensions } = loadService(platform);
    const extension = platform === "web" ? "webp" : "jpg";
    assert.equal(await service.uploadUserAvatar("owner", {}), `https://example.test/avatars/owner/avatar.${extension}`);
    assert.equal(await service.uploadUserCover("owner", {}), `https://example.test/covers/users/owner/cover.${extension}`);
    assert.equal(uploads.length, 2);
    assert.equal(uploads[0][2].contentType, platform === "web" ? "image/webp" : "image/jpeg");
    if (platform === "web") {
      assert.deepEqual(JSON.parse(JSON.stringify(dimensions)), [[512, 256], [1280, 640]]);
    } else {
      assert.deepEqual(JSON.parse(JSON.stringify(dimensions.map(entry => entry.actions))), [
        [{ resize: { width: 512 } }], [{ resize: { width: 1280 } }],
      ]);
    }
  });

  test(`${platform}: quota failures propagate instead of reporting a false save`, async () => {
    const failure = Object.assign(new Error("upload rejected"), { code: "storage/quota-exceeded" });
    const { service } = loadService(platform, {
      modules: {
        "firebase/storage": {
          ref: (_storage, path) => path,
          uploadBytes: async () => { throw failure; },
          getDownloadURL: () => assert.fail("must not return a URL after failed upload"),
        },
      },
    });
    await assert.rejects(service.uploadUserAvatar("owner", {}), error => error === failure);
  });
}
