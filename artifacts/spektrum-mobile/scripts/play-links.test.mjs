import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const withPlayExisting = require("../plugins/with-play-existing.js");

test("existing Play app accepts shared book links", () => {
  const previousTarget = process.env.SPEKTRUM_ANDROID_TARGET;
  const previousVersion = process.env.SPEKTRUM_ANDROID_VERSION_CODE;
  process.env.SPEKTRUM_ANDROID_TARGET = "existing-play";
  process.env.SPEKTRUM_ANDROID_VERSION_CODE = "43";

  try {
    const config = withPlayExisting({ android: {} });
    assert.equal(config.android.package, "com.alkanhaz.spektrum");
    assert.equal(config.android.versionCode, 43);
    const verifiedLinkFilter = config.android.intentFilters.find(filter =>
      filter.autoVerify && filter.data.some(item => item.pathPrefix === "/story/"),
    );
    assert.ok(verifiedLinkFilter, "book URL should open through the verified Android App Link");
  } finally {
    if (previousTarget === undefined) delete process.env.SPEKTRUM_ANDROID_TARGET;
    else process.env.SPEKTRUM_ANDROID_TARGET = previousTarget;
    if (previousVersion === undefined) delete process.env.SPEKTRUM_ANDROID_VERSION_CODE;
    else process.env.SPEKTRUM_ANDROID_VERSION_CODE = previousVersion;
  }
});
