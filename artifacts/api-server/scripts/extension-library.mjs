import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const EXTENSION_ID = "spektrum-long-chapters-v1";
export const SEED_RECEIPTS = {
  "spektrum-launch-library": [
    "launch_01-kayip-renkler-atlasi",
    "launch_02-saat-dokuzu-gecmeden",
    "launch_03-sardunya-apartmani",
    "launch_04-bulut-postanesi",
    "launch_05-kod-adi-papatya",
    "launch_06-mavi-defterin-rotasi",
    "launch_07-catida-kucuk-orkestra",
    "launch_08-bir-fincanlik-gezegen",
    "launch_09-kumaslara-cizilen-deniz",
    "launch_10-yarin-acilacak-bahce",
  ],
  "spektrum-romance-adventure-library": [
    "launch_11-iki-ayin-haritasi",
    "launch_12-saat-kulesinin-sirri",
    "launch_13-cam-kalenin-alti",
    "launch_14-yitik-yildizin-pesinde",
    "launch_15-golge-pazari",
    "launch_16-son-kapinin-anahtari",
    "launch_17-fenerin-ardindaki-ses",
    "launch_18-tersine-isleyen-saat",
    "launch_19-tas-bahcenin-varisi",
    "launch_20-mor-ejderhanin-yemini",
  ],
};

export const EXPECTED_BOOKS = Object.entries(SEED_RECEIPTS).flatMap(([seedId, storyIds]) =>
  storyIds.map(storyId => ({ seedId, storyId })));
export const CONTENT_DIR = fileURLToPath(new URL("../seed-content-extensions/", import.meta.url));
export const wordCount = text => text.trim().split(/\s+/u).filter(Boolean).length;
export const sha256 = value => createHash("sha256").update(value).digest("hex");

function normalizedText(text) {
  return text.normalize("NFKC").toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ").trim();
}

export function validateBookExtension(book) {
  if (!book || typeof book !== "object" || !EXPECTED_BOOKS.some(item =>
    item.storyId === book.storyId && item.seedId === book.seedId)) {
    throw new Error("Bölüm paketi izinli seed kitaplarından biriyle eşleşmiyor.");
  }
  if (typeof book.base?.title !== "string" || !book.base.title.trim() ||
      !Number.isSafeInteger(book.base.chapterCount) || book.base.chapterCount < 1 ||
      book.base.lastChapterOrder !== book.base.chapterCount ||
      typeof book.base.lastChapterId !== "string" ||
      typeof book.base.lastChapterTitle !== "string" ||
      !/^[a-f0-9]{64}$/u.test(book.base.lastChapterSha256) ||
      !/^[a-f0-9]{64}$/u.test(book.base.existingChaptersSha256)) {
    throw new Error(`${book.storyId}: devam başlangıcı için canlı kitap makbuzu eksik.`);
  }
  if (typeof book.storyArc !== "string" || book.storyArc.trim().length < 80) {
    throw new Error(`${book.storyId}: editoryal devam özeti eksik.`);
  }
  if (!Array.isArray(book.chapters) || book.chapters.length !== 10) {
    throw new Error(`${book.storyId}: tam 10 yeni bölüm hazırlanmalı.`);
  }

  const seenTitles = new Set();
  const seenParagraphs = new Set();
  const seenBodies = new Set();
  for (const [index, chapter] of book.chapters.entries()) {
    const context = `${book.storyId} ${index + 1}. yeni bölüm`;
    if (!chapter || typeof chapter.title !== "string" || chapter.title.trim().length < 3 ||
        chapter.title.trim().length > 120 || typeof chapter.summary !== "string" ||
        chapter.summary.trim().length < 35 || typeof chapter.content !== "string") {
      throw new Error(`${context}: başlık, editoryal özet veya metin eksik.`);
    }
    const title = normalizedText(chapter.title);
    if (seenTitles.has(title)) throw new Error(`${context}: yinelenen bölüm başlığı.`);
    seenTitles.add(title);

    const count = wordCount(chapter.content);
    if (count < 500 || count > 600 || Buffer.byteLength(chapter.content, "utf8") > 100_000) {
      throw new Error(`${context}: ${count} kelime; her bölüm 500–600 kelime olmalı.`);
    }
    const body = normalizedText(chapter.content);
    if (/bir sonraki sahneye|sonraki bölümün başındaki|sahne artık tamamlanmış/iu.test(chapter.content)) {
      throw new Error(`${context}: yayımlanacak metinde editoryal geçiş notu bulundu.`);
    }
    if (seenBodies.has(body)) throw new Error(`${context}: yinelenen bölüm metni.`);
    seenBodies.add(body);
    const paragraphs = chapter.content.trim().split(/\n\s*\n/u).map(p => normalizedText(p)).filter(Boolean);
    if (paragraphs.length < 5) throw new Error(`${context}: metin en az beş okunabilir paragrafa ayrılmalı.`);
    for (const paragraph of paragraphs) {
      if (paragraph.split(" ").length < 12) continue;
      if (seenParagraphs.has(paragraph)) throw new Error(`${context}: başka bir bölümde tekrar kullanılan paragraf.`);
      seenParagraphs.add(paragraph);
    }
  }
  return book;
}

export function validateExtensionCollection(books) {
  if (!Array.isArray(books) || books.length !== EXPECTED_BOOKS.length) {
    throw new Error(`Tam ${EXPECTED_BOOKS.length} seed kitap paketi hazırlanmalı.`);
  }
  const byId = new Map();
  const allBodyHashes = new Set();
  const paragraphOwners = new Map();
  for (const book of books) {
    validateBookExtension(book);
    if (byId.has(book.storyId)) throw new Error(`Tekrarlanan kitap paketi: ${book.storyId}`);
    byId.set(book.storyId, book);
    for (const chapter of book.chapters) {
      const bodyHash = sha256(normalizedText(chapter.content));
      if (allBodyHashes.has(bodyHash)) throw new Error("Kitaplar arasında yinelenen bölüm metni bulundu.");
      allBodyHashes.add(bodyHash);
      for (const paragraph of chapter.content.trim().split(/\n\s*\n/u)) {
        const normalized = normalizedText(paragraph);
        if (normalized.split(" ").length < 12) continue;
        const owner = paragraphOwners.get(normalized);
        if (owner && owner !== book.storyId) {
          throw new Error("Kitaplar arasında tekrar kullanılan paragraf bulundu.");
        }
        paragraphOwners.set(normalized, book.storyId);
      }
    }
  }
  for (const expected of EXPECTED_BOOKS) {
    const book = byId.get(expected.storyId);
    if (!book || book.seedId !== expected.seedId) {
      throw new Error(`Beklenen eski seed kitabı eksik veya yanlış koleksiyona atanmış: ${expected.storyId}`);
    }
  }
  return books;
}

export async function loadExtensions(directory = CONTENT_DIR) {
  const allJson = (await readdir(directory)).filter(name => name.endsWith(".json")).sort();
  const names = allJson.filter(name => name !== "baselines.json");
  if (names.length !== EXPECTED_BOOKS.length) {
    throw new Error(`İçerik klasöründe tam ${EXPECTED_BOOKS.length} kitap paketi bulunmalı.`);
  }
  const baselines = JSON.parse(await readFile(`${directory}/baselines.json`, "utf8"));
  if (Object.keys(baselines).length !== EXPECTED_BOOKS.length) {
    throw new Error("Salt okunur üretim envanterinde tam yirmi kitap temeli bulunmalı.");
  }
  const books = await Promise.all(names.map(name =>
    loadBookExtension(name.slice(0, -5), directory, baselines)));
  return validateExtensionCollection(books);
}

export async function loadBookExtension(storyId, directory = CONTENT_DIR, baselines) {
  const expected = EXPECTED_BOOKS.find(book => book.storyId === storyId);
  if (!expected) throw new Error("İzinli olmayan kitap dosyası.");
  const inventory = baselines ?? JSON.parse(await readFile(`${directory}/baselines.json`, "utf8"));
  const book = JSON.parse(await readFile(`${directory}/${storyId}.json`, "utf8"));
  if (book.storyId !== storyId || !inventory[storyId] || !Array.isArray(book.chapters)) {
    throw new Error(`${storyId}: dosya kimliği veya bölüm listesi eşleşmiyor.`);
  }
  const chapters = book.chapters.map(chapter => {
    const { additionalParagraphs = [], paragraphs, ...fields } = chapter;
    if (!Array.isArray(additionalParagraphs) ||
        additionalParagraphs.some(paragraph => typeof paragraph !== "string" || !paragraph.trim()) ||
        (paragraphs !== undefined && (!Array.isArray(paragraphs) ||
          typeof chapter.content !== "undefined" || additionalParagraphs.length ||
          paragraphs.some(paragraph => typeof paragraph !== "string" || !paragraph.trim()))) ||
        (paragraphs === undefined && typeof chapter.content !== "string")) {
      throw new Error(`${storyId}: bölüm paragrafları geçersiz veya birden fazla biçimde tanımlanmış.`);
    }
    return {
      ...fields,
      content: paragraphs ? paragraphs.join("\n\n") : [chapter.content, ...additionalParagraphs].join("\n\n"),
    };
  });
  return validateBookExtension({
    ...book, chapters, seedId: expected.seedId, base: inventory[storyId],
  });
}

export function buildNewChapters(book, firstOrder) {
  validateBookExtension(book);
  if (!Number.isSafeInteger(firstOrder) || firstOrder !== book.base.chapterCount + 1) {
    throw new Error(`${book.storyId}: ilk yeni bölüm numarası geçersiz.`);
  }
  return book.chapters.map((chapter, index) => ({
    id: `${book.storyId}_chapter_${firstOrder + index}`,
    storyId: book.storyId,
    title: chapter.title.trim(),
    content: chapter.content.trim(),
    order: firstOrder + index,
    wordCount: wordCount(chapter.content),
    status: "published",
    readCount: 0,
    isPaid: false,
    price: 0,
  }));
}
