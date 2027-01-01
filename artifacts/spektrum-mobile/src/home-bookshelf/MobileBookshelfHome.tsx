import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Image, StyleSheet } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useLocale } from "@/contexts/LocaleContext";
import { getPublishedStories, getTrendingStories, GENRES, type Story } from "@/lib/firestore-service";
import { getBoostedStories, type BoostedStory } from "@/lib/monetization";
import { getWeeklyLeaderboard, type WeeklyLeaderboard as Board } from "@/lib/weekly-voting";
import { translateGenre } from "@workspace/spektrum-i18n";
import AudioBadge from "@/components/AudioBadge";
import MobileStatusBar from "@/components/MobileStatusBar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type HomeStory = Story | BoostedStory;
type CollectionName = "featured" | "popular" | "newest";

function jumpStory(id: string) {
  router.push({ pathname: "/story/[id]", params: { id } });
}

function Cover({ url, title, colors, style }: { url?: string | null; title: string; colors: ReturnType<typeof useColors>; style?: object }) {
  return url
    ? <Image source={{ uri: url }} style={[styles.cover, style]} resizeMode="cover" accessibilityLabel={title} />
    : <View style={[styles.coverFallback, { backgroundColor: colors.muted }, style]}><Text style={[styles.coverInitial, { color: colors.mutedForeground }]}>{title.slice(0, 1)}</Text></View>;
}

function SectionTitle({ kicker, title, icon, colors }: { kicker: string; title: string; icon: string; colors: ReturnType<typeof useColors> }) {
  return <View style={styles.sectionTitleRow}>
    <View style={[styles.sectionIcon, { backgroundColor: colors.primary + "16", borderColor: colors.primary + "45" }]}><Feather name={icon as any} size={16} color={colors.primary} /></View>
    <View><Text style={[styles.kicker, { color: colors.secondary }]}>{kicker}</Text><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text></View>
  </View>;
}

function ShelfBooks({ stories, label, colors, locale, t }: { stories: HomeStory[]; label: string; colors: ReturnType<typeof useColors>; locale: "tr" | "en"; t: (value: string) => string }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.booksRow}>
    {stories.map((story, index) => {
      const id = story.id;
      return <TouchableOpacity key={id} onPress={() => jumpStory(id)} activeOpacity={0.82}
        style={styles.bookItem} accessibilityRole="button" accessibilityLabel={`${story.title}, ${story.authorName}, ${t("Hikâyeyi aç")}`}>
        <View style={styles.bookCoverWrap}>
          <AudioBadge storyId={id} size={12} />
          <Cover url={story.coverUrl} title={story.title} colors={colors} style={styles.bookCover} />
          <View style={[styles.bookSpine, { backgroundColor: colors.foreground + "17" }]} />
          {label ? <View style={[styles.bookTag, { backgroundColor: colors.primary }]}><Text style={styles.bookTagText}>{label}</Text></View> : null}
          {label === t("Popüler") && <Text style={styles.bookRank}>0{index + 1}</Text>}
        </View>
        <Text style={[styles.bookGenre, { color: colors.secondary }]} numberOfLines={1}>{translateGenre(locale, story.genre)}</Text>
        <Text style={[styles.bookTitle, { color: colors.foreground }]} numberOfLines={2}>{story.title}</Text>
        <Text style={[styles.bookAuthor, { color: colors.mutedForeground }]} numberOfLines={1}>{story.authorName}</Text>
      </TouchableOpacity>;
    })}
  </ScrollView>;
}

function LoadState({ loading, error, empty, retry, colors, t }: { loading: boolean; error: boolean; empty: boolean; retry: () => void; colors: ReturnType<typeof useColors>; t: (value: string) => string }) {
  if (loading) return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.booksRow} accessibilityLabel={t("Yükleniyor")}>{[0, 1, 2, 3].map(n => <View key={n} style={[styles.skeletonBook, { backgroundColor: colors.muted }]} />)}</ScrollView>;
  if (error) return <View style={[styles.stateBox, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Hikâyeler yüklenemedi.")}</Text><TouchableOpacity onPress={retry} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Tekrar dene")}</Text></TouchableOpacity></View>;
  if (empty) return <View style={[styles.stateBox, { borderColor: colors.border }]}><Feather name="book-open" size={18} color={colors.mutedForeground} /><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Henüz yayınlanmış hikâye yok.")}</Text><TouchableOpacity onPress={() => router.push("/(tabs)/discover")} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Hikâyeleri keşfet")}</Text></TouchableOpacity></View>;
  return null;
}

export default function MobileBookshelfHome({ topInset = 0, bottomInset = 0 }: { topInset?: number; bottomInset?: number }) {
  const colors = useColors();
  const { t, locale } = useLocale();
  const safeArea = useSafeAreaInsets();
  const topPadding = Math.max(topInset, safeArea.top);
  const bottomPadding = Math.max(bottomInset, safeArea.bottom);
  const [featured, setFeatured] = useState<BoostedStory[]>([]);
  const [popular, setPopular] = useState<Story[]>([]);
  const [newest, setNewest] = useState<Story[]>([]);
  const [loading, setLoading] = useState<Record<CollectionName, boolean>>({ featured: true, popular: true, newest: true });
  const [errors, setErrors] = useState<Record<CollectionName, boolean>>({ featured: false, popular: false, newest: false });
  const [board, setBoard] = useState<Board | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState(false);

  const setBusy = (section: CollectionName, value: boolean) => setLoading(prev => ({ ...prev, [section]: value }));
  const setFailed = (section: CollectionName, value: boolean) => setErrors(prev => ({ ...prev, [section]: value }));
  const loadFeatured = useCallback(async () => {
    setBusy("featured", true); setFailed("featured", false);
    try {
      const result = await getBoostedStories();
      const filtered = result.stories.filter(item => item.contentLanguage === locale || !item.contentLanguage);
      setFeatured(filtered);
    } catch { setFailed("featured", true); } finally { setBusy("featured", false); }
  }, [locale]);
  const loadPopular = useCallback(async () => {
    setBusy("popular", true); setFailed("popular", false);
    try { setPopular(await getTrendingStories(10)); } catch { setFailed("popular", true); } finally { setBusy("popular", false); }
  }, []);
  const loadNewest = useCallback(async () => {
    setBusy("newest", true); setFailed("newest", false);
    try { setNewest(await getPublishedStories(10, undefined, locale)); } catch { setFailed("newest", true); } finally { setBusy("newest", false); }
  }, [locale]);
  const loadBoard = useCallback(async () => {
    setBoardLoading(true); setBoardError(false);
    try { setBoard(await getWeeklyLeaderboard()); } catch { setBoardError(true); } finally { setBoardLoading(false); }
  }, []);
  useEffect(() => { void loadFeatured(); void loadPopular(); void loadNewest(); void loadBoard(); }, [loadFeatured, loadPopular, loadNewest, loadBoard]);

  const weekly = (board?.entries ?? []).slice(0, 3);
  const onRetry = (section: CollectionName) => section === "featured" ? loadFeatured() : section === "popular" ? loadPopular() : loadNewest();

  return <View style={[styles.root, { backgroundColor: colors.background }]}>
    <View style={[styles.header, { borderBottomColor: colors.border, paddingTop: topPadding + 6 }]}>
      <View><Text style={[styles.logo, { color: colors.primary }]}>SPEKTRUM</Text><Text style={[styles.headerCaption, { color: colors.mutedForeground }]}>{t("Hikâyelerin buluşma rafı")}</Text></View>
      <TouchableOpacity onPress={() => router.push("/(tabs)/write")} style={[styles.writeButton, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel={t("Hikâyeni yaz")}>
        <Feather name="edit-3" size={14} color={colors.primaryForeground} /><Text style={[styles.writeButtonText, { color: colors.primaryForeground }]}>{t("Yaz")}</Text>
      </TouchableOpacity>
    </View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: bottomPadding + 115 }]}>
      <MobileStatusBar />
      <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.heroCopy}>
          <Text style={[styles.heroKicker, { color: colors.secondary }]}>{t("OKU · YAZ · PAYLAŞ")}</Text>
          <Text style={[styles.heroTitle, { color: colors.foreground }]}>{t("Her hikâyenin bir yeri vardır.")}</Text>
          <Text style={[styles.heroSub, { color: colors.mutedForeground }]}>{t("Raflarda yeni sesler. Sayfalarında seni bekleyen okurlar.")}</Text>
          <TouchableOpacity onPress={() => router.push("/(tabs)/discover")} style={[styles.discoverButton, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel={t("Hikâyeleri keşfet")}>
            <Text style={[styles.discoverText, { color: colors.primaryForeground }]}>{t("Raflara göz at")}</Text><Feather name="arrow-right" size={15} color={colors.primaryForeground} />
          </TouchableOpacity>
        </View>
        <View style={styles.illustration} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.glow, { backgroundColor: colors.secondary + "22" }]} />
          <View style={styles.spines}>{["#45533D", "#774B4C", "#33495A", "#A27B48", "#6E4E36"].map((shade, i) => <View key={shade} style={[styles.spine, { height: i % 2 === 0 ? 83 : 101, backgroundColor: shade }]}><Text style={styles.spineLetter}>S</Text></View>)}</View>
          <View style={[styles.wood, { backgroundColor: colors.secondary + "AA" }]} />
        </View>
      </View>

      <View style={styles.section}>
        <SectionTitle kicker={t("ÖNE ÇIKAN")} title={t("Vitrindeki hikâyeler")} icon="book-open" colors={colors} />
        <LoadState loading={loading.featured} error={errors.featured} empty={!loading.featured && !errors.featured && featured.length === 0} retry={() => void onRetry("featured")} colors={colors} t={t} />
        {!loading.featured && !errors.featured && featured.length > 0 && <ShelfBooks stories={featured} label={t("Vitrinde")} colors={colors} locale={locale} t={t} />}
        <View style={[styles.shelfEdge, { backgroundColor: colors.secondary + "77" }]} />
      </View>

      <View style={styles.section}>
        <SectionTitle kicker={t("OKURLARIN SEÇİMİ")} title={t("En çok konuşulanlar")} icon="trending-up" colors={colors} />
        <LoadState loading={loading.popular} error={errors.popular} empty={!loading.popular && !errors.popular && popular.length === 0} retry={() => void onRetry("popular")} colors={colors} t={t} />
        {!loading.popular && !errors.popular && popular.length > 0 && <ShelfBooks stories={popular} label={t("Popüler")} colors={colors} locale={locale} t={t} />}
        <View style={[styles.shelfEdge, { backgroundColor: colors.secondary + "77" }]} />
      </View>

      <View style={styles.section}>
        <SectionTitle kicker={t("TAM DA ŞİMDİ")} title={t("Yeni çıkanlar")} icon="clock" colors={colors} />
        <LoadState loading={loading.newest} error={errors.newest} empty={!loading.newest && !errors.newest && newest.length === 0} retry={() => void onRetry("newest")} colors={colors} t={t} />
        {!loading.newest && !errors.newest && newest.length > 0 && <ShelfBooks stories={newest} label={t("Yeni")} colors={colors} locale={locale} t={t} />}
        <View style={[styles.shelfEdge, { backgroundColor: colors.secondary + "77" }]} />
      </View>

      <View style={[styles.weekly, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.weeklyHead}><View><Text style={[styles.kicker, { color: colors.secondary }]}>{t("HAFTALIK OYLAMA")}</Text><Text style={[styles.weeklyTitle, { color: colors.foreground }]}>{t("Bu haftanın ilk üçü")}</Text></View><Feather name="award" size={25} color={colors.secondary} /></View>
        <Text style={[styles.weeklyDesc, { color: colors.mutedForeground }]}>{t("Okurların oylarıyla haftanın en çok desteklenenleri.")}</Text>
        {boardLoading ? <View style={styles.weeklyLoading}>{[1, 2, 3].map(i => <View key={i} style={[styles.weeklyPlaceholder, { backgroundColor: colors.muted }]} />)}</View>
          : boardError ? <View style={[styles.weeklyState, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Haftalık liste yüklenemedi.")}</Text><TouchableOpacity onPress={() => void loadBoard()} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Tekrar dene")}</Text></TouchableOpacity></View>
            : weekly.length === 0 ? <View style={[styles.weeklyState, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Bu hafta henüz oy verilmedi.")}</Text></View>
              : weekly.map(entry => <TouchableOpacity key={entry.storyId} onPress={() => jumpStory(entry.storyId)} style={[styles.weeklyRow, { backgroundColor: colors.background, borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel={`${entry.rank}. ${entry.title}, ${entry.authorName}, ${entry.votes} ${t("oy")}`}>
                <View style={[styles.rankBadge, { backgroundColor: colors.primary + "1B" }]}><Text style={[styles.rankText, { color: colors.primary }]}>{entry.rank}</Text></View>
                <Cover url={entry.coverUrl} title={entry.title} colors={colors} style={styles.weeklyCover} />
                <View style={styles.weeklyCopy}><Text style={[styles.weeklyStoryTitle, { color: colors.foreground }]} numberOfLines={1}>{entry.title}</Text><Text style={[styles.weeklyAuthor, { color: colors.mutedForeground }]} numberOfLines={1}>{entry.authorName}</Text><Text style={[styles.votes, { color: colors.secondary }]}>{entry.votes.toLocaleString(locale === "en" ? "en-US" : "tr-TR")} {t("oy")}</Text></View>
                <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
              </TouchableOpacity>)}
        {board && <Text style={[styles.dateLine, { color: colors.mutedForeground }]}>{t("Hafta:")} {new Date(board.startsAt).toLocaleDateString(locale === "en" ? "en-US" : "tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} — {new Date(board.endsAt).toLocaleDateString(locale === "en" ? "en-US" : "tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })}</Text>}
      </View>

      <View style={styles.genreSection}>
        <Text style={[styles.kicker, { color: colors.secondary }]}>{t("RAFLAR ARASINDA")}</Text>
        <Text style={[styles.sectionTitle, { color: colors.foreground, marginTop: 5, marginBottom: 13 }]}>{t("Bugün ne okumak istersin?")}</Text>
        <View style={styles.genreList}>{GENRES.map(genre => <TouchableOpacity key={genre} onPress={() => router.push({ pathname: "/(tabs)/discover", params: { genre } })} style={[styles.genreChip, { backgroundColor: colors.card, borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel={`${translateGenre(locale, genre)} ${t("hikâyelerini keşfet")}`}><Text style={[styles.genreText, { color: colors.foreground }]}>{translateGenre(locale, genre)}</Text><Feather name="arrow-up-right" size={13} color={colors.secondary} /></TouchableOpacity>)}</View>
      </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { minHeight: 64, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth },
  logo: { fontFamily: "Inter_700Bold", fontSize: 18, letterSpacing: 2.2 },
  headerCaption: { fontFamily: "Inter_400Regular", fontSize: 10, marginTop: 1 },
  writeButton: { height: 36, borderRadius: 11, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 7 },
  writeButtonText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  content: { paddingBottom: 115 },
  hero: { marginHorizontal: 16, marginTop: 15, marginBottom: 8, borderWidth: 1, borderRadius: 5, overflow: "hidden", paddingHorizontal: 20, paddingTop: 22, paddingBottom: 0 },
  heroCopy: { zIndex: 1 },
  heroKicker: { fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 1.6 },
  heroTitle: { fontSize: 31, lineHeight: 36, fontFamily: "Inter_700Bold", letterSpacing: -0.6, marginTop: 8, maxWidth: 300 },
  heroSub: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, maxWidth: 300, marginTop: 7 },
  discoverButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 11, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 3, marginTop: 13 },
  discoverText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  illustration: { height: 100, justifyContent: "flex-end", alignItems: "center", marginTop: 5 },
  glow: { position: "absolute", height: 120, width: 190, borderRadius: 100, top: 0 },
  spines: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 86 },
  spine: { width: 34, borderTopLeftRadius: 3, borderTopRightRadius: 3, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#ffffff30" },
  spineLetter: { color: "#ead5a7", fontFamily: "Georgia", fontSize: 13, borderWidth: 1, borderColor: "#ead5a777", borderRadius: 12, width: 23, height: 23, textAlign: "center", textAlignVertical: "center" },
  wood: { width: "110%", height: 10, marginTop: -1 },
  section: { marginTop: 27, paddingHorizontal: 16 },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  sectionIcon: { width: 32, height: 32, borderRadius: 2, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  kicker: { fontSize: 9, letterSpacing: 1.35, fontFamily: "Inter_700Bold" },
  sectionTitle: { fontFamily: "Inter_700Bold", fontSize: 19, letterSpacing: -0.3 },
  booksRow: { gap: 15, paddingRight: 16, paddingBottom: 13 },
  bookItem: { width: 125 },
  bookCoverWrap: { height: 166, overflow: "hidden", backgroundColor: "#8b765b", elevation: 3, shadowColor: "#261b10", shadowOpacity: 0.22, shadowRadius: 5, shadowOffset: { width: 2, height: 3 } },
  cover: { width: "100%", height: "100%" },
  coverFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  coverInitial: { fontFamily: "Georgia", fontSize: 42, opacity: 0.55 },
  bookCover: { position: "absolute", inset: 0 } as any,
  bookSpine: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5 },
  bookTag: { position: "absolute", right: 0, top: 8, paddingHorizontal: 7, paddingVertical: 4 },
  bookTagText: { color: "#fff4df", fontSize: 8, fontFamily: "Inter_600SemiBold" },
  bookRank: { position: "absolute", right: 7, top: 6, fontFamily: "Georgia", fontStyle: "italic", fontSize: 20, color: "#fff0d1", textShadowColor: "#000", textShadowRadius: 4 },
  bookGenre: { fontSize: 8, fontFamily: "Inter_600SemiBold", letterSpacing: 0.75, marginTop: 8 },
  bookTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold", lineHeight: 17, marginTop: 3, minHeight: 34 },
  bookAuthor: { fontSize: 10, fontFamily: "Inter_400Regular", marginTop: 3 },
  shelfEdge: { height: 7, marginTop: -8, marginHorizontal: -16, opacity: 0.7 },
  skeletonBook: { width: 125, height: 166, opacity: 0.75, borderRadius: 3 },
  stateBox: { minHeight: 65, borderWidth: 1, borderStyle: "dashed", padding: 12, flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  stateText: { fontFamily: "Inter_400Regular", fontSize: 12, flex: 1 },
  retry: { fontFamily: "Inter_600SemiBold", fontSize: 12, paddingVertical: 7 },
  weekly: { marginTop: 35, marginHorizontal: 16, padding: 17, borderWidth: 1, borderRadius: 4 },
  weeklyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  weeklyTitle: { fontFamily: "Inter_700Bold", fontSize: 21, marginTop: 5 },
  weeklyDesc: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16, marginTop: 6, marginBottom: 12 },
  weeklyLoading: { gap: 8 },
  weeklyPlaceholder: { height: 66, borderRadius: 3 },
  weeklyState: { borderWidth: 1, padding: 12, gap: 4 },
  weeklyRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 68, padding: 8, borderWidth: 1, borderRadius: 3, marginTop: 7 },
  rankBadge: { width: 29, height: 29, alignItems: "center", justifyContent: "center" },
  rankText: { fontFamily: "Georgia", fontSize: 16 },
  weeklyCover: { width: 35, height: 49, borderRadius: 2 },
  weeklyCopy: { flex: 1, gap: 2 },
  weeklyStoryTitle: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  weeklyAuthor: { fontSize: 10, fontFamily: "Inter_400Regular" },
  votes: { fontFamily: "Inter_600SemiBold", fontSize: 9 },
  dateLine: { fontFamily: "Inter_400Regular", fontSize: 9, marginTop: 12 },
  genreSection: { marginTop: 31, paddingHorizontal: 16 },
  genreList: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  genreChip: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 2, flexDirection: "row", alignItems: "center", gap: 7 },
  genreText: { fontFamily: "Inter_400Regular", fontSize: 11 },
});
