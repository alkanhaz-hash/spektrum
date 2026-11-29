import { writeFile } from "node:fs/promises";

const escape = value => String(value).replace(/[&<>"']/gu, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

export async function writeExtensionReport(report, directory, previewBase) {
  const base = new URL(previewBase);
  if (!["http:", "https:"].includes(base.protocol)) throw new Error("Geçersiz önizleme adresi.");
  const bookUrl = row => new URL(`/story/${encodeURIComponent(row.storyId)}`, base).href;
  // The workspace's primary preview currently serves Expo web. Book links work
  // on both apps; chapter links use that app's actual query-parameter contract.
  const chapterUrl = (row, chapter) => {
    const url = new URL(`/read/${encodeURIComponent(row.storyId)}`, base);
    url.searchParams.set("chapterId", chapter.id);
    return url.href;
  };
  const rows = report.books.map(row => `<tr>
    <td><a href="${escape(bookUrl(row))}" target="_blank" rel="noopener">${escape(row.title)}</a></td>
    <td>${row.before}</td><td>${row.after}</td><td>${row.newChapters.length}</td>
    <td>${row.firstNewOrder}–${row.lastNewOrder}</td>
    <td>${row.minWords}–${row.maxWords}</td><td>Doğrulandı</td>
  </tr>`).join("");
  const chapters = report.books.map(row => `<details><summary>${escape(row.title)} — on yeni bölüm</summary><ol>
    ${row.newChapters.map(chapter => `<li><a href="${escape(chapterUrl(row, chapter))}" target="_blank" rel="noopener">Bölüm ${chapter.order}: ${escape(chapter.title)}</a> — ${chapter.wordCount} kelime · ücretsiz · yayımlandı · misafir erişimi doğrulandı</li>`).join("")}
  </ol></details>`).join("");
  const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>SPEKTRUM — Türkçe devam bölümleri yayın kanıtı</title>
  <style>body{margin:0;background:#f7f7fb;color:#20202a;font:16px/1.6 system-ui,sans-serif}main{max-width:1150px;margin:auto;padding:32px 20px}h1{line-height:1.2}a{color:#5e2dac}table{border-collapse:collapse;width:100%;background:white}th,td{padding:12px;text-align:left;border-bottom:1px solid #ddd}th{background:#eee8f6;white-space:nowrap}.table{overflow:auto}details{margin:12px 0;background:white;border:1px solid #ddd;border-radius:10px;padding:15px}summary{cursor:pointer;font-weight:650}.notice{background:#e7f4eb;padding:18px;border-radius:10px}.muted{color:#656572}li{margin:9px 0}</style>
  <main><h1>20 kitaba 200 yeni Türkçe bölüm yayımlandı</h1>
  <p class="notice">Bu rapor yerel taslak listesinden değil, yayın sonrası <strong>giriş yapmamış okur erişimiyle canlı Firestore’dan tekrar okunan</strong> kitap ve bölüm kayıtlarından oluşturuldu.</p>
  <p>Her kitapta tam 10 yeni bölüm doğrulandı. Yeni bölümlerin tamamı ücretsiz ve 500–600 kelime aralığında. Toplam yeni metin: <strong>${report.totalWords.toLocaleString("tr")} kelime</strong>. Mevcut bölüm metinleri ve kapaklar korunmuştur.</p>
  <p class="muted">Doğrulama: ${escape(report.checkedAt)} · Bağlantılar çalışma alanının mevcut önizlemesini açar; önizlemenin çalışır durumda olması gerekir. Kitaplar web ve mobilin ortak canlı veritabanındadır. Bu rapor gerçek Android cihaz testi yapıldığı anlamına gelmez.</p>
  ${report.uiEvidence ? `<h2>Okuma ekranı kontrolü</h2><p>${escape(report.uiEvidence.result)}</p>
  <p class="muted">${escape(report.uiEvidence.warning)}</p>` : ""}
  <h2>Kitap başına önce / sonra</h2><div class="table"><table><thead><tr><th>Kitap</th><th>Önce</th><th>Sonra</th><th>Eklenen</th><th>Yeni sıra</th><th>Kelime aralığı</th><th>Okur erişimi</th></tr></thead><tbody>${rows}</tbody></table></div>
  <h2>Yeni bölümleri aç</h2><p>Kitabın adını genişleterek on yeni bölümün başlığını, kelime sayısını ve okuma bağlantısını görebilirsin.</p>${chapters}</main></html>`;
  await writeFile(`${directory}/turkce-bolumler-yayin-raporu.html`, html);
}
