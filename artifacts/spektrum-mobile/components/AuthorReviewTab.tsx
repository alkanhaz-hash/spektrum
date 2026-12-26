import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { Card, Button, money } from "@/components/MoneyUi";
import { decideApplication, decidePayout, getReviewQueue, type ReviewQueue } from "@/lib/monetization";

const day = (value: number) => (value ? new Date(value).toLocaleDateString("tr-TR") : "—");

export default function AuthorReviewTab() {
  const colors = useColors();
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setQueue(await getReviewQueue()); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const confirm = (title: string, message: string, work: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: "Vazgeç", style: "cancel" },
      { text: "Onayla", onPress: async () => {
        setBusy(true);
        try { await work(); } catch (e) { Alert.alert("Hata", (e as Error).message); }
        await load();
        setBusy(false);
      } },
    ]);

  const text = { color: colors.foreground, fontFamily: "Inter_600SemiBold" } as const;
  const muted = { color: colors.mutedForeground, fontSize: 12, lineHeight: 18 } as const;
  if (error) return <Card><Text style={text}>{error}</Text><Button label="Tekrar dene" onPress={() => void load()} /></Card>;
  if (!queue) return <ActivityIndicator color={colors.primary} />;
  return (
    <View style={{ gap: 10 }}>
      <Text style={[text, { fontSize: 16 }]}>Yazarlık başvuruları ({queue.applications.length})</Text>
      {!queue.applications.length && <Text style={muted}>Bekleyen başvuru yok.</Text>}
      {queue.applications.map(item => (
        <Card key={item.uid}>
          <Text style={text}>{item.displayName}</Text>
          <Text style={muted}>
            {money(item.readCount)} okunma · {money(item.followerCount)} takipçi · {money(item.likeCount)} beğeni{"\n"}
            {item.storyCount} yayımlanmış hikâye · {item.chapterCount} bölüm{"\n"}
            Üyelik: {day(item.joinedAt)} · Başvuru: {day(item.appliedAt)}
          </Text>
          <Button label="Profili incele" outline onPress={() => router.push({ pathname: "/user/[id]", params: { id: item.uid } })} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Reddet" outline disabled={busy} onPress={() => confirm("Başvuruyu reddet", item.displayName, () => decideApplication(item.uid, "reject"))} /></View>
            <View style={{ flex: 1 }}><Button label="Yazar yap" disabled={busy} onPress={() => confirm("Yazar olarak onayla", item.displayName, () => decideApplication(item.uid, "approve"))} /></View>
          </View>
        </Card>
      ))}
      {queue.payouts.length > 0 && <Text style={[text, { fontSize: 16 }]}>Ödeme talepleri ({queue.payouts.length})</Text>}
      {queue.payouts.map(item => (
        <Card key={item.id}>
          <Text style={text}>₺{item.tryAmount.toFixed(2)} · {money(item.jetons)} jeton</Text>
          <Text selectable style={muted}>{item.fullName}{"\n"}{item.iban}{"\n"}{day(item.createdAt)}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Reddet ve iade et" outline disabled={busy} onPress={() => confirm("Talebi reddet", "Jetonlar yazara geri yüklenecek.", () => decidePayout(item.id, "rejected"))} /></View>
            <View style={{ flex: 1 }}><Button label="Ödedim" disabled={busy} onPress={() => confirm("Ödemeyi onayla", "Havaleyi bankadan yaptıysan onayla.", () => decidePayout(item.id, "paid"))} /></View>
          </View>
        </Card>
      ))}
    </View>
  );
}
