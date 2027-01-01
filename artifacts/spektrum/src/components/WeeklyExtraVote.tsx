import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useLocale } from "@/contexts/LocaleContext";
import { castPaidWeeklyVote, getMyWeeklyVoteDetails, type WeeklyVoteDetails } from "@/lib/weekly-voting";

const newRequestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 6)}`;

export function WeeklyExtraVote({ storyId }: { storyId: string }) {
  const { t } = useLocale();
  const [details, setDetails] = useState<WeeklyVoteDetails | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The same id is reused after a failed attempt, so a retry is never charged twice.
  const requestId = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    setDetails(null); setConfirming(false); setError(null); requestId.current = null;
    getMyWeeklyVoteDetails().then(d => { if (alive) setDetails(d); }).catch(e => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [storyId]);

  const buy = async () => {
    setPending(true); setError(null);
    requestId.current ??= newRequestId();
    try {
      setDetails(await castPaidWeeklyVote(storyId, requestId.current));
      requestId.current = null;
      setConfirming(false);
    } catch (e) { setError((e as Error).message); }
    finally { setPending(false); }
  };

  const cost = details?.voteCost ?? 34;
  return (
    <div className="mt-3 border-t border-border pt-3">
      {error && <p role="alert" className="text-destructive mb-2">{error}</p>}
      {details && <p className="text-muted-foreground mb-2">{t("Ek oy")}: {details.paidVotes} · {t("Bakiye")}: {details.balance.toLocaleString("tr-TR")} {t("jeton")}</p>}
      {details && details.balance < cost ? (
        <Link href="/jetonlar" className="text-primary underline underline-offset-2">{t("Ek oy için jeton al")} ({cost})</Link>
      ) : confirming ? (
        <div className="flex gap-2">
          <button onClick={buy} disabled={pending} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-medium disabled:opacity-60">
            {pending ? t("Kaydediliyor…") : `${cost} ${t("jeton harca")}`}
          </button>
          <button onClick={() => setConfirming(false)} disabled={pending} className="px-4 py-2 rounded-lg border border-border">{t("Vazgeç")}</button>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} disabled={!details} className="px-4 py-2 rounded-lg border border-primary/40 text-primary font-medium disabled:opacity-60">
          {t("Ek oy ver")} ({cost} {t("jeton")})
        </button>
      )}
    </div>
  );
}
