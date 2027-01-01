import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Share, Text, TextInput, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { getPublicShareUrl } from "@/lib/share-links";
import { Card, Button, ScreenHeader, money } from "@/components/MoneyUi";
import {
  applyAsAuthor, boostStory, getAuthorPanel, getMe, getMoneyConfig, requestPayout,
  type AuthorPanel, type AuthorStatus, type MoneyConfig,
} from "@/lib/monetization";

const PAYOUT_LABEL: Record<string, string> = { pending: "İnceleniyor", paid: "Ödendi", rejected: "Reddedildi" };
const newRequestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function AuthorPanelScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const [config, setConfig] = useState<MoneyConfig | null>(null);
  const [status, setStatus] = useState<AuthorStatus | null>(null);
  const [panel, setPanel] = useState<AuthorPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [jetons, setJetons] = useState("");
  const [fullName, setFullName] = useState("");
  const [iban, setIban] = useState("");
  const [requestId, setRequestId] = useState(newRequestId);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [nextConfig, me] = await Promise.all([getMoneyConfig(), getMe()]);
      setConfig(nextConfig);
      setStatus(me.authorStatus);
      setPanel(me.authorStatus === "approved" ? await getAuthorPanel() : null);
    } catch (e) { setError((e as Error).message); }
  }, [user?.uid]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); await load(); }
    catch (e) { Alert.alert("İşlem tamamlanamadı", (e as Error).message); }
    finally { setBusy(false); }
  };

  const text = { color: colors.foreground, fontFamily: "Inter_600SemiBold" } as const;
  const muted = { color: colors.mutedForeground, fontSize: 12, lineHeight: 18 } as const;
  const input = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, color: colors.foreground } as const;

  const boost = (id: string, title: string) => config && Alert.alert(
    "Öne çıkar", `"${title}" ${config.boostDays} gün boyunca ${config.boostCost} jetonla öne çıkarılsın mı?`,
    [{ text: "Vazgeç", style: "cancel" }, { text: "Öne çıkar", onPress: () => void run(() => boostStory(id)) }],
  );

  const shareReferral = async () => {
    if (!panel) return;
    const url = getPublicShareUrl(`/auth?ref=${encodeURIComponent(panel.referrals.code)}`);
    if (!url) {
      Alert.alert("Bağlantı hazır değil", "Davet bağlantısı için web sitesi ayarı eksik.");
      return;
    }
    try {
      await Share.share({
        title: "SPEKTRUM yazar daveti",
        message: `SPEKTRUM'a yazar olarak katıl: ${url}`,
        url,
      });
    } catch {
      Alert.alert("Paylaşım açılamadı", "Davet bağlantısını tekrar paylaşmayı dene.");
    }
  };

  const amount = Number(jetons) || 0;
  const payout = () => config && Alert.alert(
    "Ödeme talebi", `${money(amount)} jeton karşılığı ₺${(Math.floor(amount * config.payoutTryPerJeton * 100) / 100).toFixed(2)} için talep açılsın mı?`,
    [{ text: "Vazgeç", style: "cancel" }, {
      text: "Talep aç", onPress: () => void run(async () => {
        await requestPayout({ jetons: amount, fullName, iban, requestId });
        setJetons(""); setRequestId(newRequestId());
        Alert.alert("Talebin alındı", "İncelendikten sonra IBAN'ına ödenecek.");
      }),
    }],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={status === "approved" ? "Yazar Paneli" : "Yazar Başvurusu"} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        {!user ? <Button label="Giriş yap" onPress={() => router.push("/auth")} />
        : error ? <Card><Text style={text}>{error}</Text><Button label="Tekrar dene" onPress={() => void load()} /></Card>
        : !config || !status ? <ActivityIndicator color={colors.primary} />
        : status === "pending" ? (
          <Card>
            <Feather name="clock" size={28} color={colors.primary} />
            <Text style={[text, { fontSize: 17 }]}>Başvurun inceleniyor</Text>
            <Text style={muted}>Ekibimiz okunma, takipçi ve hikâye durumuna bakıp karar verecek. Sonuç bildirim olarak gelir; onaylanınca Yazar Paneli profil menünde görünür.</Text>
          </Card>
        ) : status !== "approved" ? (
          <>
            <Text style={muted}>Ücretli bölüm açmak ve kazanmak için yazarlık sözleşmesini kabul edip başvur. Ücretsiz hikâye yazmak için başvuru gerekmez.</Text>
            {status === "rejected" && <Card><Text style={text}>Önceki başvurun onaylanmadı. Yeniden başvurabilirsin.</Text></Card>}
            {config.agreement.map(section => (
              <Card key={section.title}><Text style={text}>{section.title}</Text><Text style={muted}>{section.content}</Text></Card>
            ))}
            <TouchableOpacity onPress={() => setAccepted(value => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: accepted }} style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 8 }}>
              <Feather name={accepted ? "check-square" : "square"} size={22} color={colors.primary} />
              <Text style={[text, { flex: 1 }]}>Yazarlık sözleşmesini okudum ve kabul ediyorum</Text>
            </TouchableOpacity>
            <Button label="Başvuru gönder" disabled={!accepted} busy={busy} onPress={() => void run(() => applyAsAuthor(config.agreementVersion))} />
          </>
        ) : panel ? (
          <>
            <Card>
              <Text style={muted}>Toplam okunma</Text>
              <Text style={[text, { fontSize: 28 }]}>{money(panel.totalReads)}</Text>
              <Text style={muted}>Ücretli bölüm açılışı: {money(panel.wallet.paidReads)} · Toplam kazanç: {money(panel.wallet.lifetimeEarned)} jeton</Text>
            </Card>
            <Card>
              <Text style={muted}>Bozdurulabilir kazanç</Text>
              <Text style={[text, { fontSize: 28 }]}>{money(panel.wallet.earned)} jeton</Text>
              <Text style={muted}>≈ ₺{(panel.wallet.earned * config.payoutTryPerJeton).toFixed(2)} (1 jeton = ₺{config.payoutTryPerJeton.toFixed(2)}) · Okuma kazancının %{config.authorSharePercent}'i senin.</Text>
              <Button label="Jetonlarım ve paketler" outline onPress={() => router.push("/jetonlar")} />
            </Card>
            <Card>
              <Text style={text}>Yazar davet bağlantın</Text>
              <Text style={muted}>Davet ettiğin yazar kazandıkça kazancının %{panel.referrals.commissionPercent}'i sana komisyon olarak verilir; yazarın payından kesilmez.</Text>
              <Text selectable style={[muted, { color: colors.primary }]}>{getPublicShareUrl(`/auth?ref=${encodeURIComponent(panel.referrals.code)}`) ?? panel.referrals.code}</Text>
              <Text style={muted}>{panel.referrals.referredUsers} kayıt · {panel.referrals.approvedAuthors} onaylı yazar · {panel.referrals.commissionJetons.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} jeton referans kazancı</Text>
              <Button label="Davet bağlantısını paylaş" outline onPress={() => void shareReferral()} />
            </Card>
            <Text style={[text, { fontSize: 17 }]}>Hikâyelerim</Text>
            {!panel.stories.length && <Text style={muted}>Henüz hikâyen yok. Yaz sekmesinden başlayabilirsin.</Text>}
            {panel.stories.map(story => (
              <Card key={story.id}>
                <Text style={text}>{story.title}</Text>
                <Text style={muted}>{money(story.readCount)} okunma · {story.chapterCount} bölüm ({story.paidChapterCount} ücretli) · {money(story.paidReads)} açılış · {money(story.earned)} jeton</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Button label="Bölümleri yönet" outline onPress={() => router.push({ pathname: "/story-manage/[id]", params: { id: story.id } })} />
                  <Button label="Okuma istatistiği" outline onPress={() => router.push({ pathname: "/reading-stats/[id]", params: { id: story.id } })} />
                  {story.boostedUntil ? <Text style={[muted, { alignSelf: "center" }]}>Öne çıkarılıyor: {new Date(story.boostedUntil).toLocaleDateString("tr-TR")} tarihine kadar</Text>
                    : ["published", "completed"].includes(story.status) && <Button label={`Öne çıkar (${config.boostCost} jeton)`} busy={busy} onPress={() => boost(story.id, story.title)} />}
                </View>
              </Card>
            ))}
            <Text style={[text, { fontSize: 17 }]}>Jeton bozdur</Text>
            <Card>
              <Text style={muted}>En az {money(config.minPayoutJetons)} kazanılmış jeton, 18 yaş ve kendi adına TR IBAN gerekir.</Text>
              <TextInput style={input} value={jetons} onChangeText={value => setJetons(value.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="Jeton miktarı" placeholderTextColor={colors.mutedForeground} />
              <TextInput style={input} value={fullName} onChangeText={setFullName} placeholder="IBAN sahibinin adı soyadı" placeholderTextColor={colors.mutedForeground} />
              <TextInput style={input} value={iban} onChangeText={setIban} autoCapitalize="characters" autoCorrect={false} placeholder="TR00 0000 0000 0000 0000 0000 00" placeholderTextColor={colors.mutedForeground} />
              <Button label="Ödeme talebi oluştur" busy={busy} disabled={amount < config.minPayoutJetons || amount > panel.wallet.earned || !fullName.trim() || !iban.trim()} onPress={() => void payout()} />
            </Card>
            {panel.payouts.map(item => (
              <Card key={item.id}>
                <Text style={muted}>{new Date(item.createdAt).toLocaleDateString("tr-TR")} · {money(item.jetons)} jeton · ₺{item.tryAmount.toFixed(2)} · {PAYOUT_LABEL[item.status] ?? item.status}</Text>
              </Card>
            ))}
          </>
        ) : <ActivityIndicator color={colors.primary} />}
      </ScrollView>
    </View>
  );
}
