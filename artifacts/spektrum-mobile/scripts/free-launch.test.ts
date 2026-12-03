import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

const source = (path: string) => readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");

test("reader exposes audio playback and saved chapters expose upload controls", () => {
  assert(source("read/[storyId].tsx").includes("ChapterAudioSection"));
  assert(source("chapter-editor/[storyId].tsx").includes("ChapterAudioSection"));
});

test("profile does not advertise a wallet and legacy purchase routes return to profile", () => {
  assert(!source("(tabs)/profile.tsx").includes('router.push("/jetonlar")'));
  for (const path of ["jetonlar.tsx", "odeme.tsx"]) {
    assert(source(path).includes('"/(tabs)/profile"'), path);
    assert(!source(path).includes("purchasePackage"), path);
  }
});

test("every editor save/publish path persists free access at zero price", () => {
  const editor = source("chapter-editor/[storyId].tsx");
  assert(!editor.includes("setIsPaid"));
  assert.equal(editor.match(/isPaid: false/g)?.length, 5);
  assert.equal(editor.match(/price: 0/g)?.length, 5);
  assert(!editor.includes('name="lock"'));
});

test("help and terms no longer promise purchases or author payouts", () => {
  assert(!/jeton|ücretli|kazanç/i.test(source("sss.tsx")));
  assert(!/jeton/i.test(source("terms.tsx")));
});
