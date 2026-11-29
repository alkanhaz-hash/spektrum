/** Verify only the thirty intended seed records as an unauthenticated reader. */
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, getDoc, doc } from "firebase/firestore";
import { ROOT, targets, decodeCover, sha256, check, PROJECT } from "../../api-server/scripts/cover-refresh-core.mjs";

check(process.env.VITE_FIREBASE_PROJECT_ID === PROJECT, "Unexpected public Firebase project.");
const expected = JSON.parse(await readFile(`${ROOT}/verification.json`, "utf8"));
const books = await targets();
check(expected.length === 30 && new Set(expected.map(row=>row.id)).size === 30 &&
  books.every(book=>expected.some(row=>row.id===book.id && row.title===book.title)), "Public verification targets changed.");
const app = initializeApp({
  apiKey: process.env.VITE_FIREBASE_API_KEY, projectId:process.env.VITE_FIREBASE_PROJECT_ID,
  appId:process.env.VITE_FIREBASE_APP_ID,
}, "public-cover-verification");
const results = [];
try {
  const db = getFirestore(app);
  for (const row of expected) {
    const snapshot = await getDoc(doc(db, "stories", row.id));
    const data = snapshot.data();
    check(snapshot.exists() && data.title === row.title && ["published","completed"].includes(data.status),
      "A published book cannot be read without signing in.");
    const bytes = decodeCover(data.coverUrl);
    check(sha256(bytes) === row.sha256 && bytes.length === row.bytes, "Public cover differs from the verified live image.");
    const dimensions = execFileSync("magick", ["identify", "-format", "%wx%h", "-"], {
      input:bytes, encoding:"utf8",
    });
    check(dimensions === "600x900", "Public image cannot be decoded at the correct dimensions.");
    results.push({id:row.id,title:row.title,publicRead:true,imageDecoded:true,bytes:bytes.length});
  }
  await writeFile(`${ROOT}/public-verification.json`,JSON.stringify(results,null,2));
  console.table(results.map(row=>({kitap:row.title,misafirErişimi:"doğrulandı",görsel:"çözümlendi"})));
  console.log("All 30 covers verified with an unauthenticated Firebase client. No live writes.");
} catch(error) {
  console.error(error?.code ? `Public cover verification failed (${String(error.code)}).`
    : "Public cover verification failed; no sensitive data printed.");
  process.exitCode = 1;
} finally {
  await deleteApp(app);
}
