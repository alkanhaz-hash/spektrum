import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { decideApplication, decidePayout, getReviewQueue, type ReviewQueue } from "@/lib/monetization";

const day = (value: number) => (value ? new Date(value).toLocaleDateString("tr-TR") : "—");
const number = (value: number) => value.toLocaleString("tr-TR");
const card = "rounded-2xl border border-border bg-card p-4 space-y-2";
const button = "px-4 py-2 rounded-xl text-sm font-semibold border border-border disabled:opacity-50";

export default function AuthorReviewTab() {
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
