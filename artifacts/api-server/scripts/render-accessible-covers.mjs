import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { targets, ROOT, MAX_COVER_BYTES, coverDataUrl, sha256, check } from "./cover-refresh-core.mjs";

const serif = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf";
const sans = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
await mkdir(ROOT, { recursive: true });
const rows = [];
for (const book of await targets()) {
  const output = `${ROOT}/${book.id}.webp`;
  if (book.language === "tr") {
    // Restore the exact latest corrected artwork; resizing preserves the composition.
    execFileSync("magick", [book.originalFile, "-resize", "600x900!", "-strip", "-quality", "82", output]);
  } else {
    const fontSize = book.title.length > 25 ? "43" : "49";
    execFileSync("magick", [book.artFile, "-resize", "600x900^", "-gravity", "center", "-extent", "600x900",
      "-colorspace", "sRGB",
      "(", "-size", "600x375", "gradient:#07131cf5-#07131c00", ")", "-gravity", "north",
      "-compose", "over", "-composite",
      "(", "-size", "600x115", "gradient:#07131c00-#07131cb0", ")", "-gravity", "south", "-composite",
      "(", "-background", "none", "-fill", "#fff6e4", "-font", serif, "-pointsize", fontSize,
      "-interline-spacing", "3", "-size", "530x235", "-gravity", "north",
      `caption:${book.title}`, ")", "-gravity", "north", "-geometry", "+0+42", "-composite",
      "-font", sans, "-pointsize", "16", "-fill", "#fff6e4", "-gravity", "south",
      "-annotate", "+0+24", "S P E K T R U M", "-strip", "-quality", "82", output]);
  }
  // Bound Firestore document and feed payload sizes without changing storage for user uploads.
  let bytes = await readFile(output);
  if (bytes.length > MAX_COVER_BYTES) {
    execFileSync("magick", [output, "-quality", "70", output]);
    bytes = await readFile(output);
  }
  coverDataUrl(bytes);
  const dimensions = execFileSync("magick", ["identify", "-format", "%wx%h", output], { encoding: "utf8" });
  check(dimensions === "600x900", "Unexpected cover dimensions.");
  rows.push({ ...book, output, sha256: sha256(bytes), bytes: bytes.length,
    originalSha256: sha256(await readFile(book.originalFile)) });
}
await writeFile(`${ROOT}/manifest.json`, JSON.stringify(rows, null, 2));
for (const language of ["tr", "en"]) {
  execFileSync("magick", ["montage", "-font", sans, ...rows.filter(r => r.language === language).map(r => r.output),
    "-thumbnail", "240x360", "-tile", "5x", "-geometry", "+10+10", "-background", "#e9e7e2",
    `${ROOT}/${language}-covers.jpg`]);
}
console.log(JSON.stringify({rendered:rows.length, maxBytes:Math.max(...rows.map(r=>r.bytes)),
  totalBytes:rows.reduce((s,r)=>s+r.bytes,0), manifest:resolve(`${ROOT}/manifest.json`)}));
