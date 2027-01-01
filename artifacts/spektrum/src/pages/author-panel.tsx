import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import {
  applyAsAuthor, boostStory, getAuthorPanel, getMe, getMoneyConfig, requestPayout,
  type AuthorPanel, type AuthorStatus, type MoneyConfig,
} from "@/lib/monetization";
import { newestTransactions, transactionDate, transactionSource } from "@/components/author-dashboard/earnings";
import "@/components/author-dashboard/author-dashboard.css";

const PAYOUT_LABEL: Record<string, string> = { pending: "İnceleniyor", paid: "Ödendi", rejected: "Reddedildi" };
const number = (value: number) => value.toLocaleString("tr-TR");
const amount = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const formatDuration = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours} sa ${minutes} dk` : `${minutes} dk`;
};

export default function AuthorPanelPage() {
  const { user, loading: authLoading } = useAuth();
  const [config, setConfig] = useState<MoneyConfig | null>(null);
  const [status, setStatus] = useState<AuthorStatus | null>(null);
  const [needsAgreementAcceptance, setNeedsAgreementAcceptance] = useState(false);
  const [panel, setPanel] = useState<AuthorPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [jetons, setJetons] = useState("");
  const [fullName, setFullName] = useState("");
  const [iban, setIban] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [referralCopied, setReferralCopied] = useState(false);

  const load = useCallback(async (period: 7 | 30 | 90 = days) => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const [nextConfig, me] = await Promise.all([getMoneyConfig(), getMe()]);
      setConfig(nextConfig);
      setStatus(me.authorStatus);
      setNeedsAgreementAcceptance(me.needsAgreementAcceptance);
      setPanel(me.authorStatus === "approved" && !me.needsAgreementAcceptance ? await getAuthorPanel(period) : null);
    } catch (e) {
      setError((e as Error).message || "Panel yüklenemedi.");
    } finally { setLoading(false); }
  }, [user?.uid, days]);

  useEffect(() => { void load(days); }, [load, days]);

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); await load(days); }
    catch (e) { setError((e as Error).message || "İşlem tamamlanamadı."); }
    finally { setBusy(false); }
  };

  const amountToPay = Number(jetons) || 0;
  const referralUrl = panel ? `${window.location.origin}/auth?ref=${encodeURIComponent(panel.referrals.code)}` : "";
  const copyReferral = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setReferralCopied(true);
      window.setTimeout(() => setReferralCopied(false), 2000);
    } catch { setError("Davet bağlantısı panoya kopyalanamadı."); }
  };

  const sectionTitle = (eyebrow: string, title: string, side?: ReactNode) => (
    <div className="author-section-heading">
      <div><p className="author-eyebrow">{eyebrow}</p><h2>{title}</h2></div>{side}
    </div>
  );
  const metric = (label: string, value: string, detail?: string, featured = false) => (
    <div className={`author-metric${featured ? " author-metric-featured" : ""}`} key={label}>
      <span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}
    </div>
  );

  return (
    <AppLayout>
      <main className="author-dashboard">
        <div className="author-shell">
          <header className="author-topline">
            <Link href="/" className="author-brand"><span className="author-brand-mark">S</span><span>SPEKTRUM <i>YAZAR ALANI</i></span></Link>
            {status === "approved" && <span className="author-trust"><span /> Onaylı yazar hesabı</span>}
          </header>

          {(error) && <div role="alert" className="author-alert"><span>{error}</span><button onClick={() => void load(days)}>Tekrar dene</button></div>}

          {authLoading || loading ? (
            <div className="author-loading" aria-label="Yükleniyor">
              <div className="author-skeleton author-skeleton-title" /><div className="author-skeleton author-skeleton-wide" />
              <div className="author-skeleton-grid">{[0, 1, 2, 3].map(i => <div className="author-skeleton" key={i} />)}</div>
              <div className="author-skeleton author-skeleton-block" />
            </div>
          ) : !user ? (
            <section className="author-gate"><p className="author-eyebrow">SPEKTRUM · YAZARLAR</p><h1>Hikâyen burada<br />okurunu bulsun.</h1><p>Yazar paneline devam etmek için hesabına giriş yap.</p><Link href="/auth" className="author-button">Giriş yap</Link></section>
          ) : !config || !status ? (
            <section className="author-gate"><h1>Şu an yüklenemedi.</h1><p>Bağlantını kontrol edip tekrar deneyebilirsin.</p><button className="author-button" onClick={() => void load(days)}>Tekrar dene</button></section>
          ) : status === "pending" ? (
            <section className="author-status-page">
              <div className="author-status-symbol">01 / İNCELEME</div><p className="author-eyebrow">YAZAR BAŞVURUSU</p>
              <h1>Başvurun<br /><em>masamızda.</em></h1>
              <p className="author-lead">Ekibimiz hikâyelerini, okunma ve takipçi durumunu inceliyor. Sonuçlandığında bilgilendirileceksin. Onay sonrası bu alan yazar çalışma masan olacak.</p>
              <div className="author-status-note"><span className="author-status-dot" /> Başvuru durumu: <strong>İnceleniyor</strong></div>
            </section>
          ) : status === "approved" && needsAgreementAcceptance ? (
            <section className="author-application">
              <p className="author-eyebrow">GÜNCELLENEN YAZAR SÖZLEŞMESİ</p>
              <h1>Gelir paylaşımını<br /><em>gözden geçir.</em></h1>
              <p className="author-lead">Ücretli yayın yapmaya devam etmeden önce güncel gelir paylaşımı koşullarını okuyup kabul etmelisin.</p>
              <div className="author-agreement">
                <div className="author-agreement-head"><span>SÖZLEŞME</span><small>Sürüm {config.agreementVersion}</small></div>
                {config.agreement.map((section, index) => <article key={section.title}><span className="author-agreement-index">{String(index + 1).padStart(2, "0")}</span><div><h3>{section.title}</h3><p>{section.content}</p></div></article>)}
              </div>
              <label className="author-check"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /><span className="author-check-box" /><span>Güncel sözleşmeyi okudum ve kabul ediyorum</span></label>
              <button className="author-button" disabled={!accepted || busy} onClick={() => void run(() => applyAsAuthor(config.agreementVersion))}>{busy ? "Kaydediliyor…" : "Sözleşmeyi kabul et"} <span>→</span></button>
            </section>
          ) : status !== "approved" ? (
            <section className="author-application">
              <p className="author-eyebrow">{status === "rejected" ? "YENİDEN BAŞVURU" : "YAZAR PROGRAMI"}</p>
              <h1>Kelime kelime<br /><em>kendi yolun.</em></h1>
              <p className="author-lead">Ücretli bölümler yayımla, okur ilgisini takip et ve hikâyelerinle gelir elde et. Ücretsiz hikâye yayımlamak için başvuru gerekmez.</p>
              {status === "rejected" && <div className="author-alert author-alert-warm">Önceki başvurun onaylanmadı. Sözleşmeyi yeniden inceleyip tekrar başvurabilirsin.</div>}
              <div className="author-agreement">
                <div className="author-agreement-head"><span>SÖZLEŞME</span><small>Sürüm {config.agreementVersion}</small></div>
                {config.agreement.map((section, index) => <article key={section.title}><span className="author-agreement-index">{String(index + 1).padStart(2, "0")}</span><div><h3>{section.title}</h3><p>{section.content}</p></div></article>)}
              </div>
              <label className="author-check"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /><span className="author-check-box" /><span>Yazarlık sözleşmesini okudum ve kabul ediyorum</span></label>
              <button className="author-button" disabled={!accepted || busy} onClick={() => void run(() => applyAsAuthor(config.agreementVersion))}>{busy ? "Gönderiliyor…" : "Başvuruyu gönder"} <span>→</span></button>
            </section>
          ) : panel ? (
            <>
              <section className="author-hero">
                <div className="author-hero-copy"><p className="author-eyebrow">YAZAR ÇALIŞMA MASASI</p><h1>Merhaba,<br /><em>yazar.</em></h1><p>Hikâyelerinin okurla buluştuğu yer. Performansını gör, sıradaki bölümünü planla.</p></div>
                <div className="author-hero-art" aria-hidden="true"><span className="author-art-ring author-ring-one" /><span className="author-art-ring author-ring-two" /><span className="author-art-glyph">S</span><span className="author-art-caption">SÖZÜN<br />YANKISI</span></div>
                <div className="author-hero-footer"><span>BUGÜNÜN DEĞİL, BİRİKENİN HİKÂYESİ</span><span>01 — YAZAR PANELİ</span></div>
              </section>

              <section className="author-overview">
                {sectionTitle("GENEL BAKIŞ", "Okurla kurduğun bağ", <span className="author-period-label">TÜM ZAMANLAR</span>)}
                <div className="author-metrics author-metrics-five">
                  {metric("Toplam okunma", number(panel.totalReads), "Hikâyelerinin toplamı", true)}
                   {metric("Hikâye beğenisi", number(panel.totalLikes), "Hikâye düzeyinde")}
                   {metric("Bölüm beğenisi", number(panel.totalChapterLikes), "Bölümlerin toplamı")}
                  {metric("Yorum", number(panel.totalComments), "Okur sohbetleri")}
                   {metric("Ücretli açılış", number(panel.wallet.paidReads), "Tüm zamanlar")}
                </div>
              </section>

              <section className="author-period-section">
                {sectionTitle("SON DÖNEM", "Okur hareketi", <div className="author-period-switch" role="group" aria-label="İstatistik dönemi">{([7, 30, 90] as const).map(option => <button key={option} className={days === option ? "active" : ""} onClick={() => setDays(option)} aria-pressed={days === option}>{option} gün</button>)}</div>)}
                <p className="author-explainer">Seçilen {days} günlük dönemin verileri. Ziyaret ve oturum sayıları tekil kişi sayısı değildir.</p>
                <div className="author-metrics author-metrics-period">
                  {metric("Ziyaret", number(panel.period.visitCount), `${number(panel.period.sessionCount)} oturum`)}
                  {metric("Tamamlanan okuma", number(panel.period.completedCount), `%${amount(panel.period.completionRate)} tamamlama`)}
                  {metric("Aktif okuma", formatDuration(panel.period.activeSeconds), panel.period.truncated ? "Veri kısmi olabilir" : `${number(panel.period.paidUnlocks)} ücretli açılış`)}
                  {metric("Dönem kazancı", `${amount(panel.period.earnedJetons)} jeton`, `Referans: ${amount(panel.period.referralEarnedJetons)} jeton`, true)}
                </div>
                <div className="author-breakdown-heading"><span>DÖNEM KAZANCI KAYNAKLARI</span><small>Seçili {days} gün · jeton</small></div>
                <div className="author-money-grid author-money-grid-breakdown">
                  <div className="author-money-cell"><span>Bölüm satışları</span><strong>{amount(panel.period.chapterSalesJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Haftalık oy ödülleri</span><strong>{amount(panel.period.weeklyPrizeJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Davet komisyonları</span><strong>{amount(panel.period.referralEarnedJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Diğer krediler</span><strong>{amount(panel.period.otherEarnedJetons)} jeton</strong></div>
                </div>
                {panel.period.truncated && <p className="author-data-note">Bu döneme ait okuma verilerinin bir bölümü henüz işleniyor olabilir.</p>}
              </section>

              <section className="author-wallet">
                 <div className="author-wallet-main"><p className="author-eyebrow">BOZDURULABİLİR BAKİYE</p><strong>{amount(panel.wallet.earned)} <small>jeton</small></strong><p>Yaklaşık ₺{(panel.wallet.earned * config.payoutTryPerJeton).toFixed(2)} · 1 jeton = ₺{config.payoutTryPerJeton.toFixed(2)}</p>
                   {panel.share.assigned ? <span>{panel.share.special ? "Özel anlaşma" : `İlk ücretli yayın sırası: ${panel.share.cohortPosition}`} · Net gelirin %{panel.share.percent}'i</span> : <span>İlk ücretli yayında sıra belirlenir: ilk 40 yazara %{config.earlyAuthorSharePercent}, sonrakilere %{config.standardAuthorSharePercent}.</span>}
                   {panel.share.assigned && panel.share.cohortPosition !== null && panel.share.cohortPosition <= config.earlyAuthorCohortSize && panel.share.firstYearEndsAt
                     ? <small>Bir yıllık süre: {new Date(panel.share.contractEffectiveAt).toLocaleDateString("tr-TR")} – {new Date(panel.share.firstYearEndsAt).toLocaleDateString("tr-TR")}</small>
                     : null}
                   {panel.share.reviewRequired && <small className="author-share-review">İlk yıl sona erdi. Yeni oran admin tarafından belirlenecek; şu anki oran korunuyor.</small>}
                 </div>
                <div className="author-wallet-side"><span>ÖMÜR BOYU KAZANÇ</span><strong>{amount(panel.wallet.lifetimeEarned)} jeton</strong><span>Satın alınan bakiye: {amount(panel.wallet.purchased)} jeton</span><Link href="/jetonlar" className="author-text-link">Jetonlarım <b>↗</b></Link></div>
              </section>

              <section className="author-money-section" aria-labelledby="author-earnings-title">
                {sectionTitle("KAZANÇLAR", "Gelir dökümü")}
                <p className="author-explainer" id="author-earnings-title">Tüm tutarlar jetondur. Satın alınan jetonlar kazanç toplamına dahil değildir.</p>
                <div className="author-money-grid author-money-grid-balances">
                  <div className="author-money-cell author-money-available"><span>Kullanılabilir kazanç</span><strong>{amount(panel.earnings.availableJetons)} jeton</strong><small>Şu an ödeme talebinde kullanılabilir</small></div>
                  <div className="author-money-cell author-money-pending"><span>Bekleyen ödeme</span><strong>{amount(panel.earnings.pendingPayoutJetons)} jeton</strong><small>İnceleme sürecindeki talepler</small></div>
                  <div className="author-money-cell author-money-paid"><span>Ödenmiş toplam</span><strong>{amount(panel.earnings.paidPayoutJetons)} jeton</strong><small>Tamamlanan ödemeler</small></div>
                  <div className="author-money-cell author-money-lifetime"><span>Ömür boyu kazanılan</span><strong>{amount(panel.earnings.lifetimeEarnedJetons)} jeton</strong><small>Toplam kredilenen yazar geliri</small></div>
                </div>
                <div className="author-breakdown-heading"><span>ÖMÜR BOYU GELİR KAYNAKLARI</span><small>Jeton · satın alınan bakiyeler hariç</small></div>
                <div className="author-money-grid author-money-grid-breakdown">
                  <div className="author-money-cell"><span>Bölüm satışları</span><strong>{amount(panel.earnings.chapterSalesJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Haftalık oy ödülleri</span><strong>{amount(panel.earnings.weeklyPrizeJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Davet komisyonları</span><strong>{amount(panel.earnings.referralCommissionJetons)} jeton</strong></div>
                  <div className="author-money-cell"><span>Diğer krediler</span><strong>{amount(panel.earnings.otherEarnedJetons)} jeton</strong></div>
                </div>
                <p className="author-money-callout">Bekleyen ve ödenmiş ödeme tutarları ayrı toplamlar olarak gösterilir; <strong>kullanılabilir bakiyeye eklenmez.</strong></p>
                <div className="author-transaction-list" aria-label="Kazanç işlemleri">
                  <div className="author-transaction-heading"><div><h3>Son kazanç işlemleri</h3><p>En yeni 50 kayıt · tüm zamanlar · dönem seçiminizden bağımsız</p></div><span>{panel.earnings.transactions.length} kayıt</span></div>
                  {newestTransactions(panel.earnings.transactions).length ? newestTransactions(panel.earnings.transactions).map(transaction => {
                    const story = panel.stories.find(item => item.id === transaction.storyId);
                    const chapter = story?.chapters.find(item => item.id === transaction.chapterId);
                    const scope = chapter ? `${story?.title ?? "Hikâye"} · ${chapter.title}` : story?.title
                      ?? (transaction.weekId ? `Hafta ${transaction.weekId}` : "Genel kazanç kaydı");
                    return (
                    <article className="author-transaction" key={transaction.id}>
                      <div><span className="author-transaction-source">{transactionSource(transaction.type, transaction.title)}</span>
                        {transaction.title && transactionSource(transaction.type) !== transaction.title && <span className="author-transaction-title">{transaction.title}</span>}
                        <span className="author-transaction-scope">Kapsam: {scope}</span>
                      </div>
                      <time className="author-transaction-date" dateTime={transaction.createdAt > 0 ? new Date(transaction.createdAt).toISOString() : undefined}>{transactionDate(transaction.createdAt)}</time>
                      <strong className="author-transaction-amount">+{amount(transaction.amount)} jeton</strong>
                    </article>
                  );
                  }) : <p className="author-history-empty">Henüz kazanç işlemi yok.</p>}
                </div>
              </section>

              <section className="author-books">
                {sectionTitle("KÜTÜPHANEN", "Hikâyelerin", <Link href="/write" className="author-text-link">Yeni hikâye yaz <b>＋</b></Link>)}
                {panel.stories.length === 0 ? <div className="author-empty"><span className="author-empty-mark">—</span><h3>İlk hikâyen için boş bir sayfa.</h3><p>Yazmaya başla; okur istatistiklerin burada görünecek.</p><Link href="/write" className="author-button author-button-small">Hikâye oluştur</Link></div> : (
                  <div className="author-book-list">{panel.stories.map((story, index) => <article key={story.id} className="author-book">
                    <div className="author-book-index">{String(index + 1).padStart(2, "0")}</div>
                    <div className="author-book-main"><div className="author-book-title"><h3>{story.title}</h3><span className={`author-book-status status-${story.status}`}>{story.status === "published" ? "Yayımlanıyor" : story.status === "completed" ? "Tamamlandı" : story.status === "draft" ? "Taslak" : story.status}</span></div><p>{story.chapterCount} bölüm <i>·</i> {story.paidChapterCount} ücretli bölüm <i>·</i> {number(story.paidReads)} ücretli açılış <i>·</i> {amount(story.earned)} jeton toplam</p>
                       <div className="author-book-stats"><div><b>{number(story.readCount)}</b><span>Okunma</span></div><div><b>{number(story.likeCount)}</b><span>Hikâye beğenisi</span></div><div><b>{number(story.chapterLikeCount)}</b><span>Bölüm beğenisi</span></div><div><b>{number(story.commentCount)}</b><span>Yorum</span></div><div><b>{number(story.periodPaidReads)}</b><span>{days} günde açılış</span></div><div><b>{amount(story.periodEarned)}</b><span>{days} günde jeton</span></div></div>
                      <div className="author-reading-line"><span>Okuma: {number(story.reading.visitCount)} ziyaret · {number(story.reading.sessionCount)} oturum · %{amount(story.reading.completionRate)} tamamlanma</span>{story.reading.truncated && <small>Veri kısmi</small>}</div>
                       <div className="author-chapter-summary"><strong>{number(story.chapterLikeCount)}</strong> bölüm beğenisi · bölüm bazında</div>
                       {story.chapters.length ? <div className="author-chapter-list" aria-label={`${story.title} bölüm istatistikleri`}>
                         {[...story.chapters].sort((a, b) => a.order - b.order).map(chapter => <div className="author-chapter-row" key={chapter.id}>
                           <div className="author-chapter-name">{chapter.title}<small>Bölüm {number(chapter.order)} · {chapter.status === "published" ? "Yayımlanıyor" : chapter.status === "draft" ? "Taslak" : chapter.status}</small></div>
                           <div className="author-chapter-value"><b>{number(chapter.likeCount)}</b>Beğeni</div>
                           <div className="author-chapter-value"><b>{number(chapter.readCount)}</b>Okunma</div>
                           <div className="author-chapter-value"><b>{number(chapter.paidReads)}</b>Ücretli açılış</div>
                           <div className="author-chapter-value"><b>{amount(chapter.earned)}</b>Jeton</div>
                         </div>)}
                       </div> : <p className="author-chapter-empty">Bu hikâye için henüz bölüm istatistiği yok.</p>}
                    </div>
                    <div className="author-book-actions"><Link href={`/write/${story.id}`} className="author-text-link">Bölümler <b>↗</b></Link><Link href={`/reading-stats/${story.id}`} className="author-text-link">Detaylı okuma <b>↗</b></Link>
                      {story.boostedUntil ? <span className="author-boosted">Öne çıkarılıyor · {new Date(story.boostedUntil).toLocaleDateString("tr-TR")}</span> : ["published", "completed"].includes(story.status) && <button className="author-boost-button" disabled={busy} onClick={() => { if (window.confirm(`"${story.title}" ${config.boostDays} gün boyunca ${config.boostCost} jetonla öne çıkarılsın mı?`)) void run(() => boostStory(story.id)); }}>Öne çıkar · {config.boostCost} jeton</button>}
                    </div>
                  </article>)}</div>
                )}
              </section>

              <div className="author-lower-grid">
                <section className="author-referral">
                  <p className="author-eyebrow">YAZAR AĞI</p><h2>Birlikte büyüyelim.</h2><p>Davet ettiğin yazar kazandıkça kazancının %{panel.referrals.commissionPercent}'i sana komisyon olarak gelir; yazarın payından kesilmez.</p>
                  <div className="author-referral-stats"><div><b>{number(panel.referrals.referredUsers)}</b><span>Kayıt</span></div><div><b>{number(panel.referrals.approvedAuthors)}</b><span>Onaylı yazar</span></div><div><b>{amount(panel.referrals.commissionJetons)}</b><span>Jeton komisyon</span></div></div>
                  <div className="author-copy-row"><input readOnly value={referralUrl} aria-label="Yazar davet bağlantısı" /><button onClick={() => void copyReferral()}>{referralCopied ? "Kopyalandı" : "Kopyala"}</button></div>
                </section>
                <section className="author-payout">
                  <p className="author-eyebrow">ÖDEME</p><h2>Jetonlarını bozdur.</h2><p>En az {number(config.minPayoutJetons)} kazanılmış jeton, 18 yaş ve kendi adına kayıtlı TR IBAN gerekir.</p>
                   <p className="author-payout-balance-note">Kullanılabilir: {amount(panel.earnings.availableJetons)} jeton · Bekleyen talep: {amount(panel.earnings.pendingPayoutJetons)} jeton · Daha önce ödenen: {amount(panel.earnings.paidPayoutJetons)} jeton. Bekleyen veya ödenmiş tutarlar yeni talep bakiyesine eklenmez.</p>
                   <form onSubmit={event => { event.preventDefault(); void run(async () => { await requestPayout({ jetons: amountToPay, fullName, iban, requestId }); setJetons(""); setRequestId(crypto.randomUUID()); }); }}>
                    <label>Jeton miktarı<input inputMode="numeric" value={jetons} onChange={e => setJetons(e.target.value.replace(/\D/g, ""))} placeholder={`En az ${number(config.minPayoutJetons)}`} /></label>
                    <label>Hesap sahibi<input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Ad soyad" /></label>
                    <label>TR IBAN<input value={iban} onChange={e => setIban(e.target.value.toLocaleUpperCase("tr-TR"))} placeholder="TR00 0000 0000 0000 0000 0000 00" /></label>
                    {amountToPay > 0 && <div className="author-payout-estimate">Tahmini ödeme <strong>₺{(Math.floor(amountToPay * config.payoutTryPerJeton * 100) / 100).toFixed(2)}</strong></div>}
                    <button className="author-button author-button-small" disabled={busy || amountToPay < config.minPayoutJetons || amountToPay > panel.wallet.earned || !fullName.trim() || !iban.trim()}>Ödeme talebi oluştur <span>→</span></button>
                  </form>
                  <div className="author-payout-history"><h3>Talep geçmişi</h3>{panel.payouts.length ? panel.payouts.map(item => <div className="author-payout-row" key={item.id}><span>{new Date(item.createdAt).toLocaleDateString("tr-TR")}</span><b>{number(item.jetons)} jeton</b><span>₺{item.tryAmount.toFixed(2)}</span><em className={`payout-${item.status}`}>{PAYOUT_LABEL[item.status] ?? item.status}</em></div>) : <p>Henüz ödeme talebin yok.</p>}</div>
                </section>
              </div>
              <footer className="author-footer">SPEKTRUM <span>Her hikâye bir yerden başlar.</span></footer>
            </>
          ) : <div className="author-gate"><h1>Panel verisi alınamadı.</h1><button className="author-button" onClick={() => void load(days)}>Tekrar dene</button></div>}
        </div>
      </main>
    </AppLayout>
  );
}
