import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import {
  applyAsAuthor, boostStory, getAuthorPanel, getMe, getMoneyConfig, requestPayout,
  type AuthorPanel, type AuthorStatus, type MoneyConfig,
} from "@/lib/monetization";

const PAYOUT_LABEL: Record<string, string> = { pending: "İnceleniyor", paid: "Ödendi", rejected: "Reddedildi" };
const number = (value: number) => value.toLocaleString("tr-TR");
const card = "rounded-2xl border border-border bg-card p-4 space-y-2";
const button = "px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50";
const input = "w-full bg-background border border-border rounded-xl px-4 py-2 text-sm";

export default function AuthorPanelPage() {
  const { user, loading } = useAuth();
  const [config, setConfig] = useState<MoneyConfig | null>(null);
  const [status, setStatus] = useState<AuthorStatus | null>(null);
  const [panel, setPanel] = useState<AuthorPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [jetons, setJetons] = useState("");
  const [fullName, setFullName] = useState("");
  const [iban, setIban] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [referralCopied, setReferralCopied] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [nextConfig, me] = await Promise.all([getMoneyConfig(), getMe()]);
      setConfig(nextConfig);
      setStatus(me.authorStatus);
      setPanel(me.authorStatus === "approved" ? await getAuthorPanel() : null);
    } catch (e) { setError((e as Error).message); }
  }, [user?.uid]);
  useEffect(() => { void load(); }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); }
    catch (e) { setError((e as Error).message); }
    await load();
    setBusy(false);
  };
  const amount = Number(jetons) || 0;
  const referralUrl = panel
    ? `${window.location.origin}/auth?ref=${encodeURIComponent(panel.referrals.code)}`
    : "";
  const copyReferral = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setReferralCopied(true);
      window.setTimeout(() => setReferralCopied(false), 2000);
    } catch {
      setError("Davet bağlantısı panoya kopyalanamadı.");
    }
  };

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 py-10 space-y-4">
        <h1 className="text-2xl font-bold font-serif">{status === "approved" ? "Yazar Paneli" : "Yazar Başvurusu"}</h1>
        {error && <p role="alert" className="text-red-500 text-sm">{error}</p>}
        {!loading && !user ? <Link href="/auth" className="text-primary underline">Giriş yap</Link>
        : !config || !status ? <p className="text-muted-foreground">Yükleniyor...</p>
        : status === "pending" ? (
          <div className={card}>
            <p className="font-semibold">Başvurun inceleniyor</p>
            <p className="text-sm text-muted-foreground">Ekibimiz okunma, takipçi ve hikâye durumuna bakıp karar verecek. Onaylanınca Yazar Paneli menünde görünür.</p>
          </div>
        ) : status !== "approved" ? (
          <>
            <p className="text-sm text-muted-foreground">Ücretli bölüm açmak ve kazanmak için yazarlık sözleşmesini kabul edip başvur. Ücretsiz hikâye yazmak için başvuru gerekmez.</p>
            {status === "rejected" && <p className="text-sm">Önceki başvurun onaylanmadı. Yeniden başvurabilirsin.</p>}
            {config.agreement.map(section => (
              <div key={section.title} className={card}><p className="font-semibold text-sm">{section.title}</p><p className="text-sm text-muted-foreground">{section.content}</p></div>
            ))}
            <label className="flex gap-3 items-center text-sm">
              <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} />
              Yazarlık sözleşmesini okudum ve kabul ediyorum
            </label>
            <button className={button} disabled={!accepted || busy} onClick={() => void run(() => applyAsAuthor(config.agreementVersion))}>Başvuru gönder</button>
          </>
        ) : panel && (
          <>
            <div className={card}>
              <p className="text-sm text-muted-foreground">Toplam okunma</p>
              <p className="text-3xl font-bold">{number(panel.totalReads)}</p>
              <p className="text-sm text-muted-foreground">Ücretli bölüm açılışı: {number(panel.wallet.paidReads)} · Toplam kazanç: {number(panel.wallet.lifetimeEarned)} jeton</p>
            </div>
            <div className={card}>
              <p className="text-sm text-muted-foreground">Bozdurulabilir kazanç</p>
              <p className="text-3xl font-bold">{number(panel.wallet.earned)} jeton</p>
              <p className="text-sm text-muted-foreground">≈ ₺{(panel.wallet.earned * config.payoutTryPerJeton).toFixed(2)} (1 jeton = ₺{config.payoutTryPerJeton.toFixed(2)}) · Okuma kazancının %{config.authorSharePercent}'i senin.</p>
              <Link href="/jetonlar" className="text-primary text-sm underline">Jetonlarım</Link>
            </div>
            <div className={card}>
              <p className="font-semibold">Yazar davet bağlantın</p>
              <p className="text-sm text-muted-foreground">Davet ettiğin yazar kazandıkça kazancının %{panel.referrals.commissionPercent}'i sana komisyon olarak verilir; yazarın payından kesilmez.</p>
              <input className={input} readOnly value={referralUrl} aria-label="Yazar davet bağlantısı" />
              <button className={button} disabled={busy || !referralUrl} onClick={() => void copyReferral()}>
                {referralCopied ? "Kopyalandı" : "Bağlantıyı kopyala"}
              </button>
              <p className="text-sm text-muted-foreground">{number(panel.referrals.referredUsers)} kayıt · {number(panel.referrals.approvedAuthors)} onaylı yazar · {panel.referrals.commissionJetons.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} jeton referans kazancı</p>
            </div>
            <h2 className="font-semibold">Hikâyelerim</h2>
            {!panel.stories.length && <p className="text-sm text-muted-foreground">Henüz hikâyen yok.</p>}
            {panel.stories.map(story => (
              <div key={story.id} className={card}>
                <p className="font-semibold">{story.title}</p>
                <p className="text-sm text-muted-foreground">{number(story.readCount)} okunma · {story.chapterCount} bölüm ({story.paidChapterCount} ücretli) · {number(story.paidReads)} açılış · {number(story.earned)} jeton</p>
                <div className="flex flex-wrap gap-3 items-center">
                  <Link href={`/write/${story.id}`} className="text-primary text-sm underline">Bölümleri yönet</Link>
                  <Link href={`/reading-stats/${story.id}`} className="text-primary text-sm underline">Okuma istatistiği</Link>
                  {story.boostedUntil ? <span className="text-sm">{new Date(story.boostedUntil).toLocaleDateString("tr-TR")} tarihine kadar öne çıkıyor</span>
                    : ["published", "completed"].includes(story.status) && (
                      <button className={button} disabled={busy} onClick={() => {
                        if (window.confirm(`"${story.title}" ${config.boostDays} gün boyunca ${config.boostCost} jetonla öne çıkarılsın mı?`)) void run(() => boostStory(story.id));
                      }}>Öne çıkar ({config.boostCost} jeton)</button>
                    )}
                </div>
              </div>
            ))}
            <h2 className="font-semibold">Jeton bozdur</h2>
            <form className={card} onSubmit={event => {
              event.preventDefault();
              void run(async () => {
                await requestPayout({ jetons: amount, fullName, iban, requestId });
                setJetons(""); setRequestId(crypto.randomUUID());
              });
            }}>
              <p className="text-sm text-muted-foreground">En az {number(config.minPayoutJetons)} kazanılmış jeton, 18 yaş ve kendi adına TR IBAN gerekir.</p>
              <input className={input} inputMode="numeric" value={jetons} onChange={e => setJetons(e.target.value.replace(/\D/g, ""))} placeholder="Jeton miktarı" aria-label="Jeton miktarı" />
              <input className={input} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="IBAN sahibinin adı soyadı" aria-label="IBAN sahibinin adı soyadı" />
              <input className={input} value={iban} onChange={e => setIban(e.target.value)} placeholder="TR00 0000 0000 0000 0000 0000 00" aria-label="IBAN" />
              <button className={button} disabled={busy || amount < config.minPayoutJetons || amount > panel.wallet.earned || !fullName.trim() || !iban.trim()}>
                Ödeme talebi oluştur {amount > 0 && `(₺${(Math.floor(amount * config.payoutTryPerJeton * 100) / 100).toFixed(2)})`}
              </button>
            </form>
            {panel.payouts.map(item => (
              <p key={item.id} className="text-sm text-muted-foreground">{new Date(item.createdAt).toLocaleDateString("tr-TR")} · {number(item.jetons)} jeton · ₺{item.tryAmount.toFixed(2)} · {PAYOUT_LABEL[item.status] ?? item.status}</p>
            ))}
          </>
        )}
      </div>
    </AppLayout>
  );
}
