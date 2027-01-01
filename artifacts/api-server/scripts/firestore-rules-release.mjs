/**
 * Operator-only Firestore rules release.
 *
 * plan -> inspect receipt -> apply <receipt.json>
 * rollback <receipt.json> restores the exact previous live ruleset.
 *
 * Credentials and access tokens are never written to disk or logged.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getApp } from "firebase-admin/app";
import { adminDb } from "../src/lib/firebase-admin.ts";

const PROJECT = "spektrum-5c7cc";
const RELEASE = `projects/${PROJECT}/releases/cloud.firestore`;
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LOCAL_RULES = resolve(ROOT, "artifacts/spektrum/firestore.rules");
const OUTPUT_ROOT = resolve(ROOT, "generated-artifacts/firestore-rules-release");
const digest = value => createHash("sha256").update(value).digest("hex");
const fail = message => { throw new Error(message); };

function credential() {
  adminDb();
  const app = getApp();
  const projectId = app.options.projectId ?? process.env.VITE_FIREBASE_PROJECT_ID;
  assert.equal(projectId, PROJECT, "Firebase Admin is not configured for the SPEKTRUM production project.");
  assert.ok(app.options.credential, "Firebase Admin credential unavailable.");
  return app.options.credential;
}

async function api(host, path, method = "GET", body) {
  const access = await credential().getAccessToken();
  const response = await fetch(`https://${host}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${access.access_token}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; }
  catch { data = {}; }
  if (!response.ok) {
    const status = /^[A-Z_]+$/.test(data.error?.status ?? "") ? data.error.status : `HTTP_${response.status}`;
    fail(`Firebase Rules API failed: ${status}`);
  }
  return data;
}

async function activeRelease() {
  return api("firebaserules.googleapis.com", `v1/${RELEASE}`);
}

async function rulesContent(rulesetName) {
  assert.ok(rulesetName?.startsWith(`projects/${PROJECT}/rulesets/`), "Unexpected active Firestore ruleset.");
  const ruleset = await api("firebaserules.googleapis.com", `v1/${rulesetName}`);
  assert.equal(ruleset.source?.files?.length, 1, "Expected a single-file Firestore ruleset.");
  return ruleset.source.files[0].content;
}

async function switchRelease(rulesetName) {
  return api(
    "firebaserules.googleapis.com",
    `v1/${RELEASE}`,
    "PATCH",
    { release: { name: RELEASE, rulesetName }, updateMask: "rulesetName" },
  );
}

async function saveReceipt(path, receipt) {
  await writeFile(path, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
}

function resolveReceiptPath(value) {
  assert.ok(value, "Pass a receipt.json path.");
  const path = isAbsolute(value) ? resolve(value) : resolve(ROOT, value);
  const fromRoot = relative(OUTPUT_ROOT, path);
  assert.ok(fromRoot && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot), "Receipt must be under generated-artifacts/firestore-rules-release.");
  return path;
}

async function readReceipt(value) {
  const path = resolveReceiptPath(value);
  const receipt = JSON.parse(await readFile(path, "utf8"));
  assert.equal(receipt.project, PROJECT, "Receipt project mismatch.");
  return { path, receipt };
}

async function plan() {
  const before = await activeRelease();
  const beforeRules = await rulesContent(before.rulesetName);
  const candidate = await readFile(LOCAL_RULES, "utf8");
  const folder = resolve(OUTPUT_ROOT, `release-${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`);
  await mkdir(folder, { recursive: true });
  await writeFile(resolve(folder, "before.rules"), beforeRules, { mode: 0o600 });
  await writeFile(resolve(folder, "candidate.rules"), candidate, { mode: 0o600 });
  const receipt = {
    project: PROJECT,
    createdAt: new Date().toISOString(),
    status: "prepared",
    originalRulesetName: before.rulesetName,
    originalRelease: before,
    beforeHash: digest(beforeRules),
    candidateHash: digest(candidate),
  };
  const receiptPath = resolve(folder, "receipt.json");
  await saveReceipt(receiptPath, receipt);
  console.log(JSON.stringify({
    status: receipt.status,
    project: PROJECT,
    receipt: relative(ROOT, receiptPath),
    activeRuleset: receipt.originalRulesetName,
    beforeHash: receipt.beforeHash,
    candidateHash: receipt.candidateHash,
    rulesWillChange: receipt.beforeHash !== receipt.candidateHash,
  }, null, 2));
}

async function apply(receiptArg) {
  const { path, receipt } = await readReceipt(receiptArg);
  assert.equal(receipt.status, "prepared", "Receipt is not in prepared state.");
  const active = await activeRelease();
  assert.equal(active.rulesetName, receipt.originalRulesetName, "Live Firestore rules changed after the backup; create a new plan.");
  const candidate = await readFile(resolve(dirname(path), "candidate.rules"), "utf8");
  assert.equal(digest(candidate), receipt.candidateHash, "Candidate rules changed after the backup.");
  const liveBefore = await rulesContent(active.rulesetName);
  assert.equal(digest(liveBefore), receipt.beforeHash, "Live rules do not match the saved backup.");

  const created = await api("firebaserules.googleapis.com", `v1/projects/${PROJECT}/rulesets`, "POST", {
    source: { files: [{ name: "firestore.rules", content: candidate }] },
  });
  assert.ok(created.name?.startsWith(`projects/${PROJECT}/rulesets/`), "Firebase did not return the expected ruleset.");
  receipt.newRulesetName = created.name;
  receipt.status = "publishing";
  await saveReceipt(path, receipt);

  let switched = false;
  try {
    await switchRelease(created.name);
    switched = true;
    const verified = await activeRelease();
    assert.equal(verified.rulesetName, created.name, "Published release does not point to the new ruleset.");
    const verifiedContent = await rulesContent(verified.rulesetName);
    assert.equal(digest(verifiedContent), receipt.candidateHash, "Published rules differ from the tested candidate.");
    receipt.status = "applied";
    receipt.appliedAt = new Date().toISOString();
    await saveReceipt(path, receipt);
    console.log(JSON.stringify({
      status: receipt.status,
      project: PROJECT,
      receipt: relative(ROOT, path),
      activeRuleset: created.name,
      candidateHash: receipt.candidateHash,
    }, null, 2));
  } catch (error) {
    if (switched) {
      try {
        await switchRelease(receipt.originalRulesetName);
        const restored = await activeRelease();
        assert.equal(restored.rulesetName, receipt.originalRulesetName, "Automatic rollback could not be verified.");
        receipt.status = "rolled_back_after_error";
        await saveReceipt(path, receipt);
      } catch {
        receipt.status = "rollback_needs_attention";
        await saveReceipt(path, receipt);
        fail("Rules verification failed and automatic rollback could not be confirmed; inspect the saved receipt immediately.");
      }
    }
    throw error;
  }
}

async function rollback(receiptArg) {
  const { path, receipt } = await readReceipt(receiptArg);
  assert.ok(["applied", "rollback_needs_attention"].includes(receipt.status), "Receipt is not eligible for rollback.");
  const active = await activeRelease();
  assert.equal(active.rulesetName, receipt.newRulesetName, "Live rules changed after this release; refusing to overwrite a newer ruleset.");
  await switchRelease(receipt.originalRulesetName);
  const restored = await activeRelease();
  assert.equal(restored.rulesetName, receipt.originalRulesetName, "Rollback verification failed.");
  receipt.status = "rolled_back";
  receipt.rolledBackAt = new Date().toISOString();
  await saveReceipt(path, receipt);
  console.log(JSON.stringify({
    status: receipt.status,
    project: PROJECT,
    receipt: relative(ROOT, path),
    activeRuleset: receipt.originalRulesetName,
  }, null, 2));
}

const [command, receiptArg] = process.argv.slice(2);
try {
  if (command === "plan") await plan();
  else if (command === "apply") await apply(receiptArg);
  else if (command === "rollback") await rollback(receiptArg);
  else fail("Use plan, apply <receipt.json>, or rollback <receipt.json>.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Firestore rules release failed.");
  process.exitCode = 1;
}
