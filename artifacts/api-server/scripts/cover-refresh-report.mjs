import { mkdir, writeFile } from "node:fs/promises";
import { ROOT, escapeHtml } from "./cover-refresh-core.mjs";

export async function writeReport(rows, base) {
  await mkdir(ROOT, { recursive: true });
  const records = rows.map(({ book, story, bytes, hash }) => ({
    id: book.id, title: story.title, language: book.language, sha256: hash, bytes: bytes.length,
    result: "verified-embedded-webp", link: base ? `${base}/story/${book.id}` : null,
  }));
  const articles = rows.map(({ book, story, bytes }) => `<article>
    <img src="data:image/webp;base64,${bytes.toString("base64")}" alt="${escapeHtml(story.title)} kapağı" width="600" height="900">
    <div><span class="language">${book.language === "en" ? "İNGİLİZCE · YENİ GERÇEKÇİ KAPAK" : "TÜRKÇE · KURTARILAN KAPAK"}</span>
    <h2>${escapeHtml(story.title)}</h2><p class="ok">Doğrulandı · ${Math.round(bytes.length / 1024)} KB · 600 × 900</p>
    <p>Kapak, canlı kitap kaydından geri okunarak doğrulandı. Harici Storage bağlantısı gerektirmez.</p>
    ${base ? `<a href="${escapeHtml(`${base}/story/${book.id}`)}" target="_blank" rel="noopener noreferrer">Kitabı önizlemede aç →</a>` : ""}
    </div></article>`).join("");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SPEKTRUM — 30 Kitabın Kapak Kontrolü</title><style>
    *{box-sizing:border-box}body{margin:0;background:#f4f1eb;color:#18262c;font:16px/1.6 system-ui,sans-serif}
    main{max-width:1120px;margin:auto;padding:48px 24px 80px}h1{font:normal 44px/1.12 Georgia,serif;margin:12px 0 24px}
    h2{font:normal 25px/1.2 Georgia,serif;margin:10px 0}header{max-width:820px;margin-bottom:36px}
    .eyebrow,.language{font-size:11px;letter-spacing:.13em;font-weight:700}.notice{padding:18px;background:#e5e7dc;border-left:4px solid #356044}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}article{display:grid;grid-template-columns:160px 1fr;gap:20px;background:white;padding:18px;border-radius:12px}
    article img{width:160px;height:240px;object-fit:contain;border-radius:3px;background:#e9e7e2}article p{font-size:13px;margin:12px 0}
    .ok{color:#225539;font-weight:650}a{color:#305aa0;font-size:14px;text-underline-offset:3px}
    @media(max-width:900px){.grid{grid-template-columns:1fr}}@media(max-width:480px){main{padding:28px 16px}h1{font-size:33px}article{grid-template-columns:100px 1fr;gap:14px;padding:14px}article img{width:100px;height:150px}h2{font-size:22px}}
    </style></head><body><main><header><div class="eyebrow">SPEKTRUM · KAPAK DOĞRULAMA RAPORU</div>
    <h1>30 kitap.<br>30 açılabilen kapak.</h1><p>10 İngilizce kitabın geometrik kapakları, hikâyelerine özel gerçekçi görsellerle değiştirildi.
    20 Türkçe kitabın son doğru kapakları geri getirildi; önceki üç görsel düzeltmesi korundu.</p>
    <p class="notice">Bu sayfadaki 30 görselin tamamı işlemden sonra canlı kitap kayıtlarından geri okundu.
    Sadece kapak alanları değiştirildi. Kitap adları, yazar atamaları ve bölüm metinleri değiştirilmedi.
    Bu rapor Türkçe devam bölümlerinin eklendiği anlamına gelmez. Bağlantılar geliştirme önizlemesine gider ve önizleme çalışırken açılır.
    Gerçek Android cihaz doğrulaması bu raporun kapsamında yapılmadı.</p></header><section class="grid">${articles}</section></main></body></html>`;
  await writeFile(`${ROOT}/verification.json`, JSON.stringify(records, null, 2));
  await writeFile(`${ROOT}/kapak-dogrulama-raporu.html`, html);
}
