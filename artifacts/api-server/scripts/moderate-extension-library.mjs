/**
 * Runs exactly the application's existing moderation rules offline against
 * every new chapter. This does not publish or change Firebase data.
 * Run using: pnpm --filter @workspace/api-server exec tsx scripts/moderate-extension-library.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { scanText } from "../src/routes/moderation.ts";
import { loadExtensions, buildNewChapters, sha256 } from "./extension-library.mjs";

const books = await loadExtensions();
const results = books.flatMap(book => buildNewChapters(book, book.base.chapterCount + 1))
  .map(chapter => ({
    id: chapter.id,
    ...scanText(`${chapter.title}\n\n${chapter.content}`),
  }));
const report = {
  checkedAt: new Date().toISOString(),
  contentDigest: sha256(JSON.stringify(books)),
  status: results.every(result => !result.flagged) ? "approved" : "needs_review",
  results,
};
const directory = fileURLToPath(new URL("../../../generated-artifacts/turkish-extensions/", import.meta.url));
await mkdir(directory, { recursive: true });
await writeFile(`${directory}/moderation.json`, JSON.stringify(report, null, 2));
console.log({ chapters: results.length, status: report.status, flagged: results.filter(result => result.flagged) });
if (report.status !== "approved") process.exitCode = 1;
