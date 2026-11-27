import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const copyPath = fileURLToPath(new URL("../artifacts/spektrum-mobile/components/first-run-tour-copy.json", import.meta.url));
const componentPath = fileURLToPath(new URL("../artifacts/spektrum-mobile/components/FirstRunTour.tsx", import.meta.url));
const [copy, component] = await Promise.all([
  readFile(copyPath, "utf8").then(JSON.parse),
  readFile(componentPath, "utf8"),
]);

const expectedStepCount = 9;
const allowedIcons = new Set([
  "home", "compass", "book-open", "headphones", "users",
  "message-circle", "bell", "edit-2", "upload",
]);

for (const locale of ["tr", "en"]) {
  const tour = copy[locale];
  assert.ok(tour, `Missing ${locale} tour copy`);
  for (const key of ["skip", "back", "continue", "finish"]) {
    assert.equal(typeof tour[key], "string", `${locale}: missing ${key}`);
    assert.ok(tour[key].trim(), `${locale}: empty ${key}`);
  }
  assert.equal(tour.steps.length, expectedStepCount, `${locale}: expected all nine feature steps`);
  assert.equal(new Set(tour.steps.map(step => step.visualLabel)).size, expectedStepCount, `${locale}: duplicate step labels`);

  for (const [index, step] of tour.steps.entries()) {
    for (const key of ["title", "body", "visualLabel", "visualTitle", "visualCaption"]) {
      assert.equal(typeof step[key], "string", `${locale} step ${index + 1}: missing ${key}`);
      assert.ok(step[key].trim(), `${locale} step ${index + 1}: empty ${key}`);
    }
    assert.ok(allowedIcons.has(step.icon), `${locale} step ${index + 1}: unknown icon ${step.icon}`);
    const words = step.body.trim().split(/\s+/u).length;
    assert.ok(words >= 8 && words <= 32, `${locale} step ${index + 1}: body has ${words} words`);
  }
}

const trText = JSON.stringify(copy.tr).toLocaleLowerCase("tr");
const enText = JSON.stringify(copy.en).toLowerCase();
for (const [label, text, patterns] of [
  ["Turkish", trText, [/ara/u, /oylama/u, /bölüm/u, /ses kaydı/u, /takip/u, /mesaj/u, /anonim/u, /bildirim/u, /docx/u]],
  ["English", enText, [/search/u, /vote/u, /chapter/u, /audio/u, /follow/u, /message/u, /anonymous/u, /notification/u, /docx/u]],
]) {
  for (const pattern of patterns) assert.match(text, pattern, `${label} copy is missing ${pattern}`);
}

assert.match(component, /STEP \$\{step \+ 1\} \/ \$\{copy\.steps\.length\}/u);
assert.match(component, /ADIM \$\{step \+ 1\} \/ \$\{copy\.steps\.length\}/u);
assert.match(component, /max: copy\.steps\.length/u, "Progress accessibility value must track the current step count");
assert.match(component, /<ScrollView/u, "Tour content must scroll on short screens");
assert.match(component, /accessibilityLiveRegion="polite"/u, "Screen readers should announce step changes");
assert.match(component, /NEW_ACCOUNT_TOUR_WINDOW_MS = 24 \* 60 \* 60 \* 1000/u);
assert.match(component, /\(!user \|\| isNewAccount\)/u, "Existing accounts must not be forced through the tour");
assert.match(component, /accessibilityLabel=\{copy\.back\}/u);
assert.match(component, /accessibilityLabel=\{copy\.skip\}/u);

console.log("First-run tour content and accessibility checks passed for Turkish and English.");
