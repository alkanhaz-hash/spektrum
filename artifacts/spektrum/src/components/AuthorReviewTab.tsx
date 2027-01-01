import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { decideApplication, decidePayout, getReviewQueue, setAuthorShare, type ReviewQueue } from "@/lib/monetization";

const day = (value: number) => (value ? new Date(value).toLocaleDateString("tr-TR") : "—");
const number = (value: number) => value.toLocaleString("tr-TR");
const card = "rounded-2xl border border-border bg-card p-4 space-y-2";
const button = "px-4 py-2 rounded-xl text-sm font-semibold border border-border disabled:opacity-50";

export default function AuthorReviewTab() {
  const { profile } = useAuth();
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareDrafts, setShareDrafts] = useState<Record<string, string>>({});
  const [shareReasonDrafts, setShareReasonDrafts] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try { setQueue(await getReviewQueue()); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const confirm = async (message: string, work: () => Promise<unknown>) => {
    if (!window.confirm(message)) return;
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); }
    await load();
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-red-500 text-sm">{error}</p>}
      {!queue ? <p className="text-muted-foreground text-sm">Yükleniyor...</p> : (
        <>
          <h2 className="font-semibold">Yazar gelir payları ({queue.authors.length})</h2>
          <p className="text-sm text-muted-foreground">İlk 40 sıra, ilk ücretli bölümün yayımlanma anında atanır. Özel oranlar sonraki ücretli açılışlardan itibaren uygulanır.</p>
          {!queue.authors.length && <p className="text-sm text-muted-foreground">Henüz onaylı yazar yok.</p>}
          {queue.authors.map(author => {
            const currentDraft = shareDrafts[author.uid] ?? (author.shareOverridePercent === null ? "" : String(author.shareOverridePercent));
            const postYearDraft = shareDrafts[`${author.uid}:post-year`] ?? (author.postYearSharePercent === null ? "" : String(author.postYearSharePercent));
            const reasonDraft = shareReasonDrafts[author.uid] ?? "";
            return (
              <div key={author.uid} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/profile/${author.uid}`} className="font-semibold text-primary underline">{author.displayName}</Link>
                  <span className="text-sm font-semibold">
                    {author.share.assigned
                      ? `Sıra ${author.share.cohortPosition} · %${author.share.percent}${author.share.special ? " özel oran" : ""}`
                      : "İlk ücretli yayın sırası bekleniyor"}
                  </span>
                </div>
                {author.share.reviewRequired && <p className="text-sm text-amber-700">İlk yıl tamamlandı. Şu anki %50 oran korunuyor; yeni oran belirlenmeli.</p>}
                {profile?.role === "admin" ? (
                  <div className="grid gap-3 border-t border-border pt-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <label className="text-sm font-medium" htmlFor={`special-share-${author.uid}`}>Özel anlaşma oranı (%)</label>
                      <input
                        aria-label={`${author.displayName} özel oran anlaşma notu`}
                        type="text"
                        value={reasonDraft}
                        onChange={event => setShareReasonDrafts(previous => ({ ...previous, [author.uid]: event.target.value }))}
                        placeholder="Yazılı özel anlaşma notu"
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <input
                          id={`special-share-${author.uid}`}
                          type="number"
                          min={40}
                          max={100}
                          step={1}
                          value={currentDraft}
                          onChange={event => setShareDrafts(previous => ({ ...previous, [author.uid]: event.target.value }))}
                          placeholder="Örn. 55"
                          className="w-28 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                        />
                        <button className={button} disabled={busy || !currentDraft || Number(currentDraft) < 40 || Number(currentDraft) > 100 || reasonDraft.trim().length < 5} onClick={() => void confirm(`${author.displayName} için %${currentDraft} özel pay kaydedilsin mi?`, () => setAuthorShare(author.uid, { specialPercent: Number(currentDraft), reason: reasonDraft.trim() }))}>Kaydet</button>
                        {author.shareOverridePercent !== null && <button className={button} disabled={busy} onClick={() => void confirm(`${author.displayName} için özel oran kaldırılsın mı?`, async () => {
                          await setAuthorShare(author.uid, { specialPercent: null });
                          setShareDrafts(previous => ({ ...previous, [author.uid]: "" }));
                          setShareReasonDrafts(previous => ({ ...previous, [author.uid]: "" }));
                        })}>Sıfırla</button>}
                      </div>
                      <p className="text-xs text-muted-foreground">Süre sınırı tanımlanmadıysa özel oran admin sıfırlayana kadar sürer.</p>
                    </div>
                    {author.share.cohortPosition !== null && author.share.cohortPosition <= 40
                      && author.share.firstYearEndsAt !== null && author.share.firstYearEndsAt <= Date.now() && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium" htmlFor={`post-year-${author.uid}`}>İlk yıl sonrası oran (%)</label>
                        <div className="flex gap-2">
                          <input
                            id={`post-year-${author.uid}`}
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={postYearDraft}
                            onChange={event => setShareDrafts(previous => ({ ...previous, [`${author.uid}:post-year`]: event.target.value }))}
                            placeholder="Yıl sonunda belirle"
                            className="w-28 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          />
                          <button className={button} disabled={busy || !postYearDraft || Number(postYearDraft) < 0 || Number(postYearDraft) > 100} onClick={() => void confirm(`${author.displayName} için ilk yıl sonrası oran %${postYearDraft} olarak kaydedilsin mi?`, () => setAuthorShare(author.uid, { postYearPercent: Number(postYearDraft) }))}>Kaydet</button>
                        </div>
                        <p className="text-xs text-muted-foreground">Bu oran ilk yıl tamamlandığı için sonraki ücretli açılışlarda uygulanır.</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Oran düzenleme yalnızca admin hesabında kullanılabilir.</p>
                )}
              </div>
            );
          })}
          <h2 className="font-semibold">Yazarlık başvuruları ({queue.applications.length})</h2>
          {!queue.applications.length && <p className="text-sm text-muted-foreground">Bekleyen başvuru yok.</p>}
          {queue.applications.map(item => (
            <div key={item.uid} className={card}>
              <Link href={`/profile/${item.uid}`} className="font-semibold text-primary underline">{item.displayName}</Link>
              <p className="text-sm text-muted-foreground">
                {number(item.readCount)} okunma · {number(item.followerCount)} takipçi · {number(item.likeCount)} beğeni · {item.storyCount} yayımlanmış hikâye · {item.chapterCount} bölüm · Üyelik: {day(item.joinedAt)} · Başvuru: {day(item.appliedAt)}
              </p>
              <div className="flex gap-2">
                <button className={button} disabled={busy} onClick={() => void confirm(`${item.displayName}: başvuru reddedilsin mi?`, () => decideApplication(item.uid, "reject"))}>Reddet</button>
                <button className={`${button} bg-primary text-primary-foreground`} disabled={busy} onClick={() => void confirm(`${item.displayName} yazar yapılsın mı?`, () => decideApplication(item.uid, "approve"))}>Yazar yap</button>
              </div>
            </div>
          ))}
          {queue.payouts.length > 0 && <h2 className="font-semibold">Ödeme talepleri ({queue.payouts.length})</h2>}
          {queue.payouts.map(item => (
            <div key={item.id} className={card}>
              <p className="font-semibold">₺{item.tryAmount.toFixed(2)} · {number(item.jetons)} jeton</p>
              <p className="text-sm text-muted-foreground select-all">{item.fullName} · {item.iban} · {day(item.createdAt)}</p>
              <div className="flex gap-2">
                <button className={button} disabled={busy} onClick={() => void confirm("Talep reddedilsin ve jetonlar iade edilsin mi?", () => decidePayout(item.id, "rejected"))}>Reddet ve iade et</button>
                <button className={`${button} bg-primary text-primary-foreground`} disabled={busy} onClick={() => void confirm("Havaleyi bankadan yaptın mı?", () => decidePayout(item.id, "paid"))}>Ödedim</button>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
