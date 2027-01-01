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
const precise = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const duration = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours} sa ${minutes} dk` : `${minutes} dk`;
};

export default function AuthorPanelScreen() {
  const colors = useColors();
  const { user } = useAuth();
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
  const [requestId, setRequestId] = useState(newRequestId);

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
    } catch (e) { setError((e as Error).message || "Panel yüklenemedi."); }
    finally { setLoading(false); }
  }, [user?.uid, days]);
  useFocusEffect(useCallback(() => { void load(days); }, [load, days]));

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); await load(days); }
    catch (e) { const message = (e as Error).message || "İşlem tamamlanamadı."; setError(message); Alert.alert("İşlem tamamlanamadı", message); }
    finally { setBusy(false); }
  };
  const amount = Number(jetons) || 0;
  const text = { color: colors.foreground, fontFamily: "Inter_600SemiBold" } as const;
  const muted = { color: colors.mutedForeground, fontSize: 12, lineHeight: 18 } as const;
  const tiny = { color: colors.mutedForeground, fontSize: 10, lineHeight: 15 } as const;
  const input = { borderWidth: 1, borderColor: colors.border, borderRadius: 11, padding: 13, color: colors.foreground, backgroundColor: colors.background, fontSize: 13 } as const;
  const panelSurface = { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 17, padding: 16, gap: 11 } as const;
  const green = colors.primary;
  const metric = (label: string, value: string, detail?: string) => (
    <View key={label} style={{ flexBasis: "47%", flexGrow: 1, minHeight: 82, borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, paddingRight: 8 }}>
      <Text style={tiny}>{label}</Text><Text style={[text, { color: green, fontSize: 22, marginTop: 3 }]}>{value}</Text>{detail ? <Text style={tiny}>{detail}</Text> : null}
    </View>
  );
  const sectionHead = (eyebrow: string, title: string) => (
    <View style={{ gap: 4, marginTop: 12, marginBottom: 1 }}>
      <Text style={{ color: green, fontSize: 9, letterSpacing: 1.8, fontFamily: "Inter_700Bold" }}>{eyebrow}</Text>
      <Text style={[text, { fontSize: 21 }]}>{title}</Text>
    </View>
  );
  const boost = (id: string, title: string) => config && Alert.alert(
    "Öne çıkar", `"${title}" ${config.boostDays} gün boyunca ${config.boostCost} jetonla öne çıkarılsın mı?`,
    [{ text: "Vazgeç", style: "cancel" }, { text: "Öne çıkar", onPress: () => void run(() => boostStory(id)) }],
  );
  const shareReferral = async () => {
    if (!panel) return;
    const url = getPublicShareUrl(`/auth?ref=${encodeURIComponent(panel.referrals.code)}`);
    if (!url) { Alert.alert("Bağlantı hazır değil", "Davet bağlantısı için web sitesi ayarı eksik."); return; }
    try { await Share.share({ title: "SPEKTRUM yazar daveti", message: `SPEKTRUM'a yazar olarak katıl: ${url}`, url }); }
    catch { Alert.alert("Paylaşım açılamadı", "Davet bağlantısını tekrar paylaşmayı dene."); }
  };
  const payout = () => config && Alert.alert(
    "Ödeme talebi",
    `${money(amount)} jeton karşılığı ₺${(Math.floor(amount * config.payoutTryPerJeton * 100) / 100).toFixed(2)} için talep açılsın mı?`,
    [{ text: "Vazgeç", style: "cancel" }, { text: "Talep aç", onPress: () => void run(async () => {
      await requestPayout({ jetons: amount, fullName, iban, requestId });
      setJetons(""); setRequestId(newRequestId());
      Alert.alert("Talebin alındı", "İncelendikten sonra IBAN'ına ödenecek.");
    }) }],
  );
  const errorBox = error ? (
    <View style={{ backgroundColor: colors.destructive + "18", borderRadius: 13, padding: 13, gap: 8 }}>
      <Text style={[text, { color: colors.destructive, fontSize: 12 }]}>{error}</Text>
      <TouchableOpacity onPress={() => void load(days)} accessibilityRole="button"><Text style={{ color: green, fontSize: 12, fontFamily: "Inter_700Bold" }}>Tekrar dene</Text></TouchableOpacity>
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={status === "approved" ? "Yazar Paneli" : "Yazar Başvurusu"} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 90 }} keyboardShouldPersistTaps="handled">
        {!user ? <Card><Text style={text}>Yazar paneli için hesabına giriş yap.</Text><Button label="Giriş yap" onPress={() => router.push("/auth")} /></Card>
        : loading ? (
          <View style={{ gap: 12, paddingTop: 10 }}>
            <View style={{ height: 150, borderRadius: 17, backgroundColor: colors.card, opacity: .7 }} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>{[0, 1, 2, 3].map(i => <View key={i} style={{ width: "47%", height: 82, borderRadius: 12, backgroundColor: colors.card, opacity: .7 }} />)}</View>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : error && (!config || !status) ? errorBox
        : !config || !status ? <Card><Text style={text}>Yazar paneli şu an yüklenemedi.</Text><Button label="Tekrar dene" onPress={() => void load(days)} /></Card>
        : status === "pending" ? (
          <View style={[panelSurface, { padding: 22, marginTop: 12 }]}>
            <Text style={{ color: green, fontSize: 10, letterSpacing: 1.5, fontFamily: "Inter_700Bold" }}>BAŞVURU DURUMU · İNCELEMEDE</Text>
            <Feather name="clock" size={28} color={green} style={{ marginTop: 14 }} />
            <Text style={[text, { fontSize: 25, lineHeight: 31 }]}>Başvurun{"\n"}masamızda.</Text>
            <Text style={muted}>Ekibimiz hikâyelerini, okunma ve takipçi durumunu inceliyor. Sonuçlandığında bilgilendirileceksin. Onay sonrası burası yazar çalışma masan olacak.</Text>
            <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, marginTop: 4, flexDirection: "row", gap: 8, alignItems: "center" }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: green }} /><Text style={tiny}>Başvuru alındı · İnceleniyor</Text>
            </View>
          </View>
        ) : status === "approved" && needsAgreementAcceptance ? (
          <>
            <View style={[panelSurface, { padding: 20, marginTop: 12 }]}>
              <Text style={{ color: green, fontSize: 9, letterSpacing: 1.6, fontFamily: "Inter_700Bold" }}>GÜNCELLENEN YAZAR SÖZLEŞMESİ</Text>
              <Text style={[text, { fontSize: 25, lineHeight: 31, marginTop: 8 }]}>Gelir paylaşımını gözden geçir.</Text>
              <Text style={muted}>Ücretli yayın yapmaya devam etmeden önce güncel koşulları okuyup kabul etmelisin.</Text>
            </View>
            {config.agreement.map((section, index) => (
              <View key={section.title} style={[panelSurface, { flexDirection: "row", gap: 12 }]}>
                <Text style={{ color: green, fontFamily: "Inter_700Bold", fontSize: 11, paddingTop: 2 }}>{String(index + 1).padStart(2, "0")}</Text>
                <View style={{ flex: 1, gap: 7 }}><Text style={text}>{section.title}</Text><Text style={muted}>{section.content}</Text></View>
              </View>
            ))}
            <TouchableOpacity onPress={() => setAccepted(value => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: accepted }} style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 7 }}>
              <Feather name={accepted ? "check-square" : "square"} size={21} color={green} />
              <Text style={[text, { flex: 1, fontSize: 12 }]}>Güncel sözleşmeyi okudum ve kabul ediyorum</Text>
            </TouchableOpacity>
            <Button label="Sözleşmeyi kabul et" disabled={!accepted} busy={busy} onPress={() => void run(() => applyAsAuthor(config.agreementVersion))} />
          </>
        ) : status !== "approved" ? (
          <>
            <View style={[panelSurface, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "25", padding: 20, marginTop: 2 }]}>
              <Text style={{ color: green, fontSize: 9, letterSpacing: 1.8, fontFamily: "Inter_700Bold" }}>{status === "rejected" ? "YENİDEN BAŞVURU" : "SPEKTRUM YAZAR PROGRAMI"}</Text>
              <Text style={[text, { fontSize: 30, lineHeight: 36, marginTop: 8 }]}>Kelime kelime{"\n"}kendi yolun.</Text>
              <Text style={muted}>Ücretli bölümler yayımla, okur ilgisini takip et ve hikâyelerinle gelir elde et. Ücretsiz hikâye yayımlamak için başvuru gerekmez.</Text>
            </View>
            {status === "rejected" && <Card><Text style={text}>Önceki başvurun onaylanmadı. Sözleşmeyi yeniden inceleyip tekrar başvurabilirsin.</Text></Card>}
            {config.agreement.map((section, index) => (
              <View key={section.title} style={[panelSurface, { flexDirection: "row", gap: 12 }]}>
                <Text style={{ color: green, fontFamily: "Inter_700Bold", fontSize: 11, paddingTop: 2 }}>{String(index + 1).padStart(2, "0")}</Text>
                <View style={{ flex: 1, gap: 7 }}><Text style={text}>{section.title}</Text><Text style={muted}>{section.content}</Text></View>
              </View>
            ))}
            <TouchableOpacity onPress={() => setAccepted(value => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: accepted }} style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 7 }}>
              <Feather name={accepted ? "check-square" : "square"} size={21} color={green} />
              <Text style={[text, { flex: 1, fontSize: 12 }]}>Yazarlık sözleşmesini okudum ve kabul ediyorum</Text>
            </TouchableOpacity>
            <Button label="Başvuruyu gönder" disabled={!accepted} busy={busy} onPress={() => void run(() => applyAsAuthor(config.agreementVersion))} />
          </>
        ) : panel ? (
          <>
            {errorBox}
            <View style={{ backgroundColor: colors.primary, borderRadius: 18, padding: 20, minHeight: 175, justifyContent: "space-between", overflow: "hidden" }}>
              <View style={{ position: "absolute", width: 180, height: 180, borderRadius: 100, borderWidth: 1, borderColor: "rgba(255,255,255,.20)", right: -48, top: -40 }} />
              <View style={{ position: "absolute", width: 125, height: 175, borderRadius: 100, borderWidth: 1, borderColor: "rgba(255,255,255,.16)", right: 5, top: 6, transform: [{ rotate: "28deg" }] }} />
              <Text style={{ color: colors.primaryForeground ?? "#fff", fontSize: 9, letterSpacing: 1.7, fontFamily: "Inter_700Bold" }}>SPEKTRUM · YAZAR ÇALIŞMA MASASI</Text>
              <Text style={{ color: colors.primaryForeground ?? "#fff", fontSize: 36, lineHeight: 40, fontFamily: "Inter_700Bold", marginTop: 18 }}>Merhaba,{"\n"}yazar.</Text>
              <Text style={{ color: colors.primaryForeground ?? "#fff", opacity: .78, fontSize: 11, marginTop: 10, maxWidth: 260, lineHeight: 17 }}>Hikâyelerinin okurla buluştuğu yer. Performansını gör, sıradaki bölümünü planla.</Text>
            </View>

            {sectionHead("GENEL BAKIŞ", "Okurla kurduğun bağ")}
            <View style={[panelSurface, { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2 }]}>
              {metric("Toplam okunma", money(panel.totalReads), "Tüm hikâyeler")}
              {metric("Beğeni", money(panel.totalLikes), "Toplam")}
              {metric("Yorum", money(panel.totalComments), "Okur sohbetleri")}
              {metric("Ücretli açılış", money(panel.wallet.paidReads), "Tüm zamanlar")}
            </View>

            <View style={{ marginTop: 7 }}>
              {sectionHead("SON DÖNEM", "Okur hareketi")}
              <Text style={[tiny, { marginBottom: 10 }]}>Ziyaret ve oturum sayılarıdır; tekil kişi sayısı değildir.</Text>
              <View style={{ flexDirection: "row", padding: 4, borderRadius: 11, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginBottom: 13 }}>
                {([7, 30, 90] as const).map(option => <TouchableOpacity key={option} onPress={() => setDays(option)} accessibilityRole="button" accessibilityState={{ selected: days === option }} style={{ flex: 1, paddingVertical: 9, alignItems: "center", borderRadius: 8, backgroundColor: days === option ? green : "transparent" }}><Text style={{ color: days === option ? (colors.primaryForeground ?? "#fff") : colors.mutedForeground, fontSize: 11, fontFamily: "Inter_700Bold" }}>{option} gün</Text></TouchableOpacity>)}
              </View>
              <View style={[panelSurface, { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2 }]}>
                {metric("Ziyaret", money(panel.period.visitCount), `${money(panel.period.sessionCount)} oturum`)}
                {metric("Tamamlanan okuma", money(panel.period.completedCount), `%${precise(panel.period.completionRate)} tamamlama`)}
                {metric("Aktif okuma", duration(panel.period.activeSeconds), panel.period.truncated ? "Veri kısmi olabilir" : `${money(panel.period.paidUnlocks)} ücretli açılış`)}
                {metric("Dönem kazancı", `${precise(panel.period.earnedJetons)} jeton`, `Referans: ${precise(panel.period.referralEarnedJetons)}`)}
              </View>
              {panel.period.truncated && <Text style={[tiny, { color: colors.destructive, marginTop: 8 }]}>Bu döneme ait okuma verilerinin bir bölümü henüz işleniyor olabilir.</Text>}
            </View>

            <View style={[panelSurface, { padding: 0, overflow: "hidden", gap: 0, marginTop: 8 }]}>
              <View style={{ backgroundColor: colors.primary + "18", padding: 17, gap: 6 }}>
                <Text style={{ color: green, fontSize: 9, letterSpacing: 1.4, fontFamily: "Inter_700Bold" }}>BOZDURULABİLİR BAKİYE</Text>
                <Text style={[text, { fontSize: 31, color: green }]}>{precise(panel.wallet.earned)} <Text style={{ fontSize: 14 }}>jeton</Text></Text>
                 <Text style={tiny}>{panel.share.assigned
                   ? `${panel.share.special ? "Özel anlaşma" : `İlk ücretli yayın sırası: ${panel.share.cohortPosition}`} · Net gelirin %${panel.share.percent}'i`
                   : `İlk ücretli yayında sıra belirlenir: ilk 40 yazara %${config.earlyAuthorSharePercent}, sonrakilere %${config.standardAuthorSharePercent}.`}</Text>
                 {panel.share.assigned && panel.share.cohortPosition !== null && panel.share.cohortPosition <= config.earlyAuthorCohortSize && panel.share.firstYearEndsAt
                   ? <Text style={tiny}>Bir yıllık süre: {new Date(panel.share.contractEffectiveAt).toLocaleDateString("tr-TR")} – {new Date(panel.share.firstYearEndsAt).toLocaleDateString("tr-TR")}</Text>
                   : null}
                 {panel.share.reviewRequired && <Text style={[tiny, { color: colors.destructive }]}>İlk yıl sona erdi. Yeni oran admin tarafından belirlenecek; şu anki oran korunuyor.</Text>}
                 <Text style={tiny}>Yaklaşık ₺{(panel.wallet.earned * config.payoutTryPerJeton).toFixed(2)} · 1 jeton = ₺{config.payoutTryPerJeton.toFixed(2)}</Text>
              </View>
              <View style={{ padding: 16, gap: 9 }}>
                <Text style={tiny}>Ömür boyu kazanç: <Text style={text}>{precise(panel.wallet.lifetimeEarned)} jeton</Text></Text>
                <Text style={tiny}>Satın alınan bakiye: <Text style={text}>{precise(panel.wallet.purchased)} jeton</Text></Text>
                <Button label="Jetonlarım ve paketler" outline onPress={() => router.push("/jetonlar")} />
              </View>
            </View>

            <View style={{ marginTop: 6 }}>
              {sectionHead("KÜTÜPHANEN", "Hikâyelerin")}
              {!panel.stories.length ? (
                <View style={[panelSurface, { alignItems: "center", paddingVertical: 24, marginTop: 12 }]}>
                  <Text style={{ color: green, fontFamily: "Inter_700Bold", fontSize: 22 }}>—</Text>
                  <Text style={[text, { fontSize: 16 }]}>İlk hikâyen için boş bir sayfa.</Text>
                  <Text style={[muted, { textAlign: "center" }]}>Yazmaya başla; okur istatistiklerin burada görünecek.</Text>
                  <Button label="Hikâye oluştur" onPress={() => router.push("/write")} />
                </View>
              ) : panel.stories.map((story, index) => (
                <View key={story.id} style={[panelSurface, { marginTop: 11, padding: 15 }]}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={{ color: green, fontSize: 9, letterSpacing: 1.3, fontFamily: "Inter_700Bold" }}>HİKÂYE {String(index + 1).padStart(2, "0")}</Text>
                      <Text style={[text, { fontSize: 17, lineHeight: 23 }]}>{story.title}</Text>
                    </View>
                    <View style={{ backgroundColor: colors.primary + "14", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5 }}><Text style={{ color: green, fontSize: 9, fontFamily: "Inter_700Bold" }}>{story.status === "published" ? "Yayımlanıyor" : story.status === "completed" ? "Tamamlandı" : story.status === "draft" ? "Taslak" : story.status}</Text></View>
                  </View>
                  <Text style={tiny}>{story.chapterCount} bölüm · {story.paidChapterCount} ücretli · {money(story.paidReads)} ücretli açılış · {precise(story.earned)} jeton toplam</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 11, rowGap: 11, marginTop: 3 }}>
                    {[
                      ["Okunma", money(story.readCount)], ["Beğeni", money(story.likeCount)], ["Yorum", money(story.commentCount)],
                      [`${days}g açılış`, money(story.periodPaidReads)], [`${days}g jeton`, precise(story.periodEarned)],
                    ].map(([label, value]) => <View key={label} style={{ width: "33.33%", gap: 3 }}><Text style={[text, { fontSize: 14 }]}>{value}</Text><Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{label}</Text></View>)}
                  </View>
                  <Text style={tiny}>Okuma: {money(story.reading.visitCount)} ziyaret · {money(story.reading.sessionCount)} oturum · %{precise(story.reading.completionRate)} tamamlanma{story.reading.truncated ? " · Veri kısmi" : ""}</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
                    <Button label="Bölümler" outline onPress={() => router.push({ pathname: "/story-manage/[id]", params: { id: story.id } })} />
                    <Button label="Detaylı okuma" outline onPress={() => router.push({ pathname: "/reading-stats/[id]", params: { id: story.id } })} />
                    {story.boostedUntil ? <Text style={[tiny, { alignSelf: "center", color: green }]}>Öne çıkarılıyor · {new Date(story.boostedUntil).toLocaleDateString("tr-TR")}</Text> : ["published", "completed"].includes(story.status) && <Button label={`Öne çıkar · ${config.boostCost} jeton`} busy={busy} onPress={() => boost(story.id, story.title)} />}
                  </View>
                </View>
              ))}
            </View>

            <View style={[panelSurface, { marginTop: 5, backgroundColor: colors.primary + "0D" }]}>
              <Text style={{ color: green, fontSize: 9, letterSpacing: 1.6, fontFamily: "Inter_700Bold" }}>YAZAR AĞI</Text>
              <Text style={[text, { fontSize: 21 }]}>Birlikte büyüyelim.</Text>
              <Text style={muted}>Davet ettiğin yazar kazandıkça kazancının %{panel.referrals.commissionPercent}'i sana komisyon olarak gelir; yazarın payından kesilmez.</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 12, rowGap: 12 }}>
                {[[money(panel.referrals.referredUsers), "Kayıt"], [money(panel.referrals.approvedAuthors), "Onaylı yazar"], [precise(panel.referrals.commissionJetons), "Jeton komisyon"]].map(([value, label]) => <View key={label} style={{ width: "33.33%", gap: 4 }}><Text style={[text, { fontSize: 16 }]}>{value}</Text><Text style={tiny}>{label}</Text></View>)}
              </View>
              <Text selectable style={[tiny, { color: green }]}>{getPublicShareUrl(`/auth?ref=${encodeURIComponent(panel.referrals.code)}`) ?? panel.referrals.code}</Text>
              <Button label="Davet bağlantısını paylaş" outline onPress={() => void shareReferral()} />
            </View>

            <View style={[panelSurface, { marginTop: 4 }]}>
              <Text style={{ color: green, fontSize: 9, letterSpacing: 1.6, fontFamily: "Inter_700Bold" }}>ÖDEME</Text>
              <Text style={[text, { fontSize: 21 }]}>Jetonlarını bozdur.</Text>
              <Text style={muted}>En az {money(config.minPayoutJetons)} kazanılmış jeton, 18 yaş ve kendi adına kayıtlı TR IBAN gerekir.</Text>
              <TextInput style={input} value={jetons} onChangeText={value => setJetons(value.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="Jeton miktarı" placeholderTextColor={colors.mutedForeground} />
              <TextInput style={input} value={fullName} onChangeText={setFullName} placeholder="IBAN sahibinin adı soyadı" placeholderTextColor={colors.mutedForeground} />
              <TextInput style={input} value={iban} onChangeText={setIban} autoCapitalize="characters" autoCorrect={false} placeholder="TR00 0000 0000 0000 0000 0000 00" placeholderTextColor={colors.mutedForeground} />
              {amount > 0 && <Text style={[tiny, { textAlign: "right" }]}>Tahmini ödeme: ₺{(Math.floor(amount * config.payoutTryPerJeton * 100) / 100).toFixed(2)}</Text>}
              <Button label="Ödeme talebi oluştur" busy={busy} disabled={amount < config.minPayoutJetons || amount > panel.wallet.earned || !fullName.trim() || !iban.trim()} onPress={() => void payout()} />
              <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, gap: 8, marginTop: 6 }}>
                <Text style={[text, { fontSize: 15 }]}>Talep geçmişi</Text>
                {panel.payouts.length ? panel.payouts.map(item => (
                  <View key={item.id} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 9, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 5 }}>
                    <Text style={tiny}>{new Date(item.createdAt).toLocaleDateString("tr-TR")}</Text>
                    <Text style={[tiny, { color: colors.foreground }]}>{money(item.jetons)} jeton · ₺{item.tryAmount.toFixed(2)}</Text>
                    <Text style={{ color: item.status === "rejected" ? colors.destructive : green, fontSize: 10, fontFamily: "Inter_700Bold" }}>{PAYOUT_LABEL[item.status] ?? item.status}</Text>
                  </View>
                )) : <Text style={tiny}>Henüz ödeme talebin yok.</Text>}
              </View>
            </View>
          </>
        ) : <Card><Text style={text}>Panel verisi alınamadı.</Text><Button label="Tekrar dene" onPress={() => void load(days)} /></Card>}
      </ScrollView>
    </View>
  );
}
