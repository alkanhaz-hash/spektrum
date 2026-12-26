import { useEffect, useState } from "react";
import { Link } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { getMe, getMoneyConfig, type Me, type MoneyConfig } from "@/lib/monetization";

export default function JetonlarPage() {
  const { user, loading } = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<MoneyConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    Promise.all([getMe(), getMoneyConfig()]).then(([a, b]) => { setMe(a); setConfig(b); }).catch(e => setError(e.message));
  }, [user?.uid]);
  const number = (value: number) => value.toLocaleString("tr-TR");
  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 py-10 space-y-4">
        <h1 className="text-2xl font-bold font-serif">Jetonlarım</h1>
        {!loading && !user ? <Link href="/auth" className="text-primary underline">Giriş yap</Link>
        : error ? <p role="alert">{error}</p>
        : !me || !config ? <p className="text-muted-foreground">Yükleniyor...</p>
        : (
          <>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-sm text-muted-foreground">Toplam bakiye</p>
              <p className="text-3xl font-bold">{number(me.wallet.purchased + me.wallet.earned)} jeton</p>
              <p className="text-sm text-muted-foreground">Satın alınan {number(me.wallet.purchased)} · Kazanılan {number(me.wallet.earned)}</p>
            </div>
            <p className="rounded-xl border border-border p-4 text-sm">
              Jeton paketleri ({Object.values(config.products).map(number).join(", ")}) yalnızca SPEKTRUM Android uygulamasından satın alınır. Aynı hesapla burada da harcayabilirsin.
            </p>
            <h2 className="font-semibold">Hareketler</h2>
            {!me.transactions.length && <p className="text-sm text-muted-foreground">Henüz hareket yok.</p>}
            {me.transactions.map(item => (
              <div key={item.id} className="flex gap-3 rounded-xl border border-border p-3 text-sm">
                <span className="flex-1">{item.title ?? item.type}</span>
                <span className={item.amount > 0 ? "text-emerald-500 font-semibold" : "font-semibold"}>{item.amount > 0 ? "+" : ""}{number(item.amount)}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </AppLayout>
  );
}
