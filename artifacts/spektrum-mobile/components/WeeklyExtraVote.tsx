import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator } from "react-native";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useLocale } from "@/contexts/LocaleContext";
import { castPaidWeeklyVote, getMyWeeklyVoteDetails, type WeeklyVoteDetails } from "@/lib/weekly-voting";

const newRequestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 6)}`;

export function WeeklyExtraVote({ storyId }: { storyId: string }) {
  const colors = useColors();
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
  const short = !!details && details.balance < cost;
  const label = short ? `${t("Ek oy için jeton al")} (${cost})`
    : confirming ? `${cost} ${t("jeton harca")}` : `${t("Ek oy ver")} (${cost} ${t("jeton")})`;
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 10, gap: 8 }}>
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>}
      {details && <Text style={{ color: colors.mutedForeground, fontSize: 13 }}>{t("Ek oy")}: {details.paidVotes} · {t("Bakiye")}: {details.balance.toLocaleString("tr-TR")} {t("jeton")}</Text>}
      <TouchableOpacity
        disabled={!details || pending}
        accessibilityRole="button"
        onPress={() => short ? router.push("/jetonlar") : confirming ? void buy() : setConfirming(true)}
        style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, alignItems: "center", justifyContent: "center", opacity: !details || pending ? 0.6 : 1 }}
      >
        {pending ? <ActivityIndicator color={colors.primary} />
          : <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>{label}</Text>}
      </TouchableOpacity>
      {confirming && !pending && (
        <TouchableOpacity accessibilityRole="button" onPress={() => setConfirming(false)} style={{ minHeight: 36, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colors.mutedForeground }}>{t("Vazgeç")}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
