import { test } from "node:test";
import assert from "node:assert/strict";
import { createR2AudioStore } from "../src/lib/chapter-audio-storage";

test("R2 remains disabled until every server-side setting exists", () => {
  assert.equal(createR2AudioStore({}), null);
  assert.throws(
    () => createR2AudioStore({ R2_ACCOUNT_ID: "account-only" }),
    /dört R2 ayarının tamamı/,
  );
});

test("complete R2 settings create a private S3-compatible audio store", () => {
  const store = createR2AudioStore({
    R2_ACCOUNT_ID: "account-id",
    R2_ACCESS_KEY_ID: "test-access-key",
    R2_SECRET_ACCESS_KEY: "test-secret-key",
    R2_BUCKET_NAME: "spektrum-audio",
  });
  assert.equal(store?.provider, "r2");
});
