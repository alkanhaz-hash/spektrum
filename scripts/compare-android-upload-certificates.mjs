import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { execFileSync } from "node:child_process";

const [previous, current] = process.argv.slice(2);
if (!previous || !current) {
  throw new Error("Usage: node scripts/compare-android-upload-certificates.mjs <previous.aab> <current.aab>");
}

function fingerprints(file) {
  const names = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" }).trim().split("\n");
  const signatures = names.filter(name => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(name));
  assert(signatures.length > 0, "The AAB contains no upload signing certificate");
  const values = signatures.flatMap(name => {
    const block = execFileSync("unzip", ["-p", file, name], { maxBuffer: 8 * 1024 * 1024 });
    const pem = execFileSync("openssl", ["pkcs7", "-inform", "DER", "-print_certs"], {
      input: block, encoding: "utf8",
    });
    const certificates = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
    assert(certificates.length > 0, "Cannot decode the AAB upload signing certificate");
    return certificates.map(certificate => new X509Certificate(certificate).fingerprint256);
  });
  return [...new Set(values)].sort();
}

const previousFingerprints = fingerprints(previous);
const currentFingerprints = fingerprints(current);
assert.deepEqual(currentFingerprints, previousFingerprints, "The upload signing certificate changed");
console.log(JSON.stringify({
  status: "passed",
  matchesPreviousAab: true,
  sha256Fingerprints: currentFingerprints,
  limitation: "This compares the previous AAB, not the Google Play Console upload-certificate record. JAR signature integrity is checked separately.",
}, null, 2));
