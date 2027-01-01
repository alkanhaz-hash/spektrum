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
import { LinearGradient } from "expo-linear-gradient";

function ShelfLight() {
  return <LinearGradient pointerEvents="none" colors={["#ffd68d5c", "#f5bd6c18", "#fff8eb00"]} style={styles.shelfLight}><View style={styles.amberStrip} /></LinearGradient>;
}

type HomeStory = Story | BoostedStory;
type CollectionName = "featured" | "popular" | "newest";
type ShelfColors = { [K in keyof ReturnType<typeof useColors>]: K extends "radius" ? number : string };

function jumpStory(id: string) {
  router.push({ pathname: "/story/[id]", params: { id } });
}

function Cover({ url, title, colors, style }: { url?: string | null; title: string; colors: ShelfColors; style?: object }) {
  return url
    ? <Image source={{ uri: url }} style={[styles.cover, style]} resizeMode="cover" accessibilityLabel={title} />
    : <View style={[styles.coverFallback, { backgroundColor: colors.muted }, style]}><Text style={[styles.coverInitial, { color: colors.mutedForeground }]}>{title.slice(0, 1)}</Text></View>;
}

function SectionTitle({ kicker, title, icon, colors }: { kicker: string; title: string; icon: string; colors: ShelfColors }) {
  return <View style={styles.sectionTitleRow}>
    <View style={[styles.sectionIcon, { backgroundColor: colors.primary + "16", borderColor: colors.primary + "45" }]}><Feather name={icon as any} size={16} color={colors.primary} /></View>
    <View><Text style={[styles.kicker, { color: colors.secondary }]}>{kicker}</Text><Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text></View>
  </View>;
}

function ShelfBooks({ stories, label, colors, locale, t }: { stories: HomeStory[]; label: string; colors: ShelfColors; locale: "tr" | "en"; t: (value: string) => string }) {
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
          {label === t("Popüler") && <Text style={styles.bookRank}>{String(index + 1).padStart(2, "0")}</Text>}
        </View>
        <Text style={[styles.bookGenre, { color: colors.secondary }]} numberOfLines={1}>{translateGenre(locale, story.genre)}</Text>
        <Text style={[styles.bookTitle, { color: colors.foreground }]} numberOfLines={2}>{story.title}</Text>
        <Text style={[styles.bookAuthor, { color: colors.mutedForeground }]} numberOfLines={1}>{story.authorName}</Text>
      </TouchableOpacity>;
    })}
  </ScrollView>;
}

function LoadState({ loading, error, empty, emptyMessage, retry, colors, t }: { loading: boolean; error: boolean; empty: boolean; emptyMessage?: string; retry: () => void; colors: ShelfColors; t: (value: string) => string }) {
  if (loading) return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.booksRow} accessibilityLabel={t("Yükleniyor")}>{[0, 1, 2, 3].map(n => <View key={n} style={[styles.skeletonBook, { backgroundColor: colors.muted }]} />)}</ScrollView>;
  if (error) return <View style={[styles.stateBox, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Hikâyeler yüklenemedi.")}</Text><TouchableOpacity onPress={retry} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Tekrar dene")}</Text></TouchableOpacity></View>;
  if (empty) return <View style={[styles.stateBox, { borderColor: colors.border }]}><Feather name="book-open" size={18} color={colors.mutedForeground} /><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{emptyMessage ?? t("Henüz yayınlanmış hikâye yok.")}</Text><TouchableOpacity onPress={() => router.push("/(tabs)/discover")} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Hikâyeleri keşfet")}</Text></TouchableOpacity></View>;
  return null;
}

export default function MobileBookshelfHome({ topInset = 0, bottomInset = 0 }: { topInset?: number; bottomInset?: number }) {
  const appColors = useColors();
  const colors = { ...appColors, background: "#fff5e6", card: "#fffaf1", foreground: "#392b2a", mutedForeground: "#82716a", primary: "#d65e43", primaryForeground: "#fffaf1", secondary: "#168b83", border: "#ead8bd", muted: "#f4e7d3" };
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
  const popularStories = popular.length ? popular : [...newest].sort((a, b) =>
    ((b.readCount ?? 0) + (b.likeCount ?? 0) + (b.commentCount ?? 0)) - ((a.readCount ?? 0) + (a.likeCount ?? 0) + (a.commentCount ?? 0)));
  const popularLoading = !popularStories.length && (loading.popular || loading.newest);
  const popularError = !popularStories.length && errors.popular && errors.newest;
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
        <LinearGradient pointerEvents="none" colors={["#ffe0a5", "#fff0d6", "#fff9ee"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={styles.heroCopy}>
          <View style={styles.heroTextBlock}>
            <Text style={[styles.heroKicker, { color: colors.secondary }]}>{t("KENDİ DÜNYANI BUL")}</Text>
            <Text style={[styles.heroTitle, { color: colors.foreground }]}>{t("Her hikâyenin bir yeri vardır.")}</Text>
          </View>
          <TouchableOpacity onPress={() => router.push("/(tabs)/discover")} style={[styles.discoverButton, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel={t("Hikâyeleri keşfet")}>
            <Text style={[styles.discoverText, { color: colors.primaryForeground }]}>{t("Raflara göz at")}</Text><Feather name="arrow-right" size={15} color={colors.primaryForeground} />
          </TouchableOpacity>
        </View>
        <View pointerEvents="none" style={styles.heroShelfArt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.heroBooks}>
            <View style={[styles.heroBook, styles.heroBookOne]} /><View style={[styles.heroBook, styles.heroBookTwo]} />
            <View style={[styles.heroBook, styles.heroBookThree]} /><View style={[styles.heroBook, styles.heroBookFour]} />
            <View style={[styles.heroBook, styles.heroBookFive]} />
          </View>
          <LinearGradient colors={["#f6cc7d", "#bb7745", "#8b4e31"]} style={styles.heroWood} />
        </View>
      </View>

      <View style={styles.section}>
        <ShelfLight />
        <SectionTitle kicker={t("ÖNE ÇIKAN")} title={t("Vitrindeki hikâyeler")} icon="book-open" colors={colors} />
        <LoadState loading={loading.featured} error={errors.featured} empty={!loading.featured && !errors.featured && featured.length === 0} emptyMessage={t("Henüz öne çıkan hikâye yok.")} retry={() => void onRetry("featured")} colors={colors} t={t} />
        {!loading.featured && !errors.featured && featured.length > 0 && <ShelfBooks stories={featured} label={t("Vitrinde")} colors={colors} locale={locale} t={t} />}
        <LinearGradient colors={["#f8ce82", "#c9864c", "#a85d38", "#d89b5b"]} style={styles.shelfEdge} />
      </View>

      <View style={styles.section}>
        <ShelfLight />
        <SectionTitle kicker={t("OKURLARIN SEÇİMİ")} title={t("En çok konuşulanlar")} icon="trending-up" colors={colors} />
        <LoadState loading={popularLoading} error={popularError} empty={!popularLoading && !popularError && !popularStories.length} retry={() => { void loadPopular(); void loadNewest(); }} colors={colors} t={t} />
        {popularStories.length > 0 && <ShelfBooks stories={popularStories} label={t("Popüler")} colors={colors} locale={locale} t={t} />}
        <LinearGradient colors={["#f8ce82", "#c9864c", "#a85d38", "#d89b5b"]} style={styles.shelfEdge} />
      </View>

      <View style={styles.section}>
        <ShelfLight />
        <SectionTitle kicker={t("TAM DA ŞİMDİ")} title={t("Yeni çıkanlar")} icon="clock" colors={colors} />
        <LoadState loading={loading.newest} error={errors.newest} empty={!loading.newest && !errors.newest && newest.length === 0} retry={() => void onRetry("newest")} colors={colors} t={t} />
        {!loading.newest && !errors.newest && newest.length > 0 && <ShelfBooks stories={newest} label={t("Yeni")} colors={colors} locale={locale} t={t} />}
        <LinearGradient colors={["#f8ce82", "#c9864c", "#a85d38", "#d89b5b"]} style={styles.shelfEdge} />
      </View>

      <View style={[styles.weekly, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <ShelfLight />
        <View style={styles.weeklyHead}><View><Text style={[styles.kicker, { color: colors.secondary }]}>{t("HAFTALIK OYLAMA")}</Text><Text style={[styles.weeklyTitle, { color: colors.foreground }]}>{t("Bu haftanın ilk üçü")}</Text></View><Feather name="award" size={25} color={colors.secondary} /></View>
        <Text style={[styles.weeklyDesc, { color: colors.mutedForeground }]}>{t("Okurların oylarıyla haftanın en çok desteklenenleri.")}</Text>
        {boardLoading ? <View style={styles.weeklyLoading}>{[1, 2, 3].map(i => <View key={i} style={[styles.weeklyPlaceholder, { backgroundColor: colors.muted }]} />)}</View>
          : boardError ? <View style={[styles.weeklyState, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Haftalık liste yüklenemedi.")}</Text><TouchableOpacity onPress={() => void loadBoard()} accessibilityRole="button"><Text style={[styles.retry, { color: colors.primary }]}>{t("Tekrar dene")}</Text></TouchableOpacity></View>
            : weekly.length === 0 ? <View style={[styles.weeklyState, { borderColor: colors.border }]}><Text style={[styles.stateText, { color: colors.mutedForeground }]}>{t("Bu hafta henüz oy verilmedi.")}</Text></View>
              : <View style={styles.weeklyBooks}>{weekly.map(entry => <TouchableOpacity key={entry.storyId} onPress={() => jumpStory(entry.storyId)} style={styles.weeklyRow} accessibilityRole="button" accessibilityLabel={`${entry.rank}. ${entry.title}, ${entry.authorName}, ${entry.votes} ${t("oy")}`}>
                <View style={[styles.rankBadge, { backgroundColor: colors.primary + "1B" }]}><Text style={[styles.rankText, { color: colors.primary }]}>{entry.rank}</Text></View>
                <Cover url={entry.coverUrl} title={entry.title} colors={colors} style={styles.weeklyCover} />
                <View style={styles.weeklyCopy}><Text style={[styles.weeklyStoryTitle, { color: colors.foreground }]} numberOfLines={1}>{entry.title}</Text><Text style={[styles.weeklyAuthor, { color: colors.mutedForeground }]} numberOfLines={1}>{entry.authorName}</Text><Text style={[styles.votes, { color: colors.secondary }]}>{entry.votes.toLocaleString(locale === "en" ? "en-US" : "tr-TR")} {t("oy")}</Text></View>
              </TouchableOpacity>)}</View>}
        {board && <Text style={[styles.dateLine, { color: colors.mutedForeground }]}>{t("Hafta:")} {new Date(board.startsAt).toLocaleDateString(locale === "en" ? "en-US" : "tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} — {new Date(board.endsAt).toLocaleDateString(locale === "en" ? "en-US" : "tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })}</Text>}
        <LinearGradient colors={["#f8ce82", "#c9864c", "#a85d38", "#d89b5b"]} style={styles.shelfEdge} />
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
  root: { flex: 1, borderLeftWidth: 3, borderRightWidth: 3, borderColor: "#e7c99e" },
  shelfLight: { position: "absolute", top: 0, left: 0, right: 0, height: 140, alignItems: "center" },
  amberStrip: { height: 3, width: "56%", backgroundColor: "#efb85c", borderRadius: 3 },
  header: { minHeight: 64, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth },
  logo: { fontFamily: "Inter_700Bold", fontSize: 18, letterSpacing: 2.2 },
  headerCaption: { fontFamily: "Inter_400Regular", fontSize: 10, marginTop: 1 },
  writeButton: { height: 38, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 7, shadowColor: "#c5583c", shadowOpacity: 0.18, shadowRadius: 7, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  writeButtonText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  content: { paddingBottom: 115 },
  hero: { marginHorizontal: 13, marginTop: 10, marginBottom: 2, borderWidth: 1, borderRadius: 23, overflow: "hidden", paddingHorizontal: 17, paddingTop: 17, paddingBottom: 0, shadowColor: "#b98251", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  heroCopy: { zIndex: 1, alignItems: "flex-start", gap: 12 },
  heroTextBlock: { maxWidth: 290 },
  heroKicker: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 1.6, marginBottom: 5 },
  heroTitle: { fontSize: 27, lineHeight: 32, fontFamily: "Georgia", maxWidth: 290 },
  heroSub: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, maxWidth: 300, marginTop: 7 },
  discoverButton: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14 },
  discoverText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  illustration: { height: 100, justifyContent: "flex-end", alignItems: "center", marginTop: 5 },
  glow: { position: "absolute", height: 120, width: 190, borderRadius: 100, top: 0 },
  spines: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 86 },
  spine: { width: 34, borderTopLeftRadius: 3, borderTopRightRadius: 3, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#ffffff30" },
  spineLetter: { color: "#ead5a7", fontFamily: "Georgia", fontSize: 13, borderWidth: 1, borderColor: "#ead5a777", borderRadius: 12, width: 23, height: 23, textAlign: "center", textAlignVertical: "center" },
  wood: { width: "110%", height: 10, marginTop: -1 },
  heroShelfArt: { height: 54, marginTop: 10, justifyContent: "flex-end", alignItems: "center" },
  heroBooks: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 43 },
  heroBook: { width: 30, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderWidth: 1, borderColor: "#ffffff85" },
  heroBookOne: { height: 34, backgroundColor: "#cb6348" },
  heroBookTwo: { height: 41, backgroundColor: "#258a80" },
  heroBookThree: { height: 37, backgroundColor: "#e2a43d" },
  heroBookFour: { height: 43, backgroundColor: "#816b96" },
  heroBookFive: { height: 32, backgroundColor: "#d98965" },
  heroWood: { width: "112%", height: 11, borderTopWidth: 2, borderTopColor: "#ffe0a0", borderBottomWidth: 3, borderBottomColor: "#b66c42" },
  section: { marginTop: 19, marginHorizontal: 7, paddingHorizontal: 13, paddingTop: 19, backgroundColor: "#fff9ef", borderLeftWidth: 3, borderRightWidth: 3, borderTopWidth: 5, borderColor: "#d79a5d", borderRadius: 11, overflow: "hidden" },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  sectionIcon: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  kicker: { fontSize: 9, letterSpacing: 1.35, fontFamily: "Inter_700Bold" },
  sectionTitle: { fontFamily: "Georgia", fontSize: 22, letterSpacing: -0.3 },
  booksRow: { gap: 13, paddingRight: 16, paddingBottom: 13 },
  bookItem: { width: 137 },
  bookCoverWrap: { height: 194, overflow: "hidden", backgroundColor: "#f1dfc5", borderWidth: 1, borderColor: "#d7b986", borderRadius: 7, elevation: 4, shadowColor: "#78472c", shadowOpacity: 0.2, shadowRadius: 5, shadowOffset: { width: 2, height: 4 } },
  cover: { width: "100%", height: "100%" },
  coverFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  coverInitial: { fontFamily: "Georgia", fontSize: 42, opacity: 0.55 },
  bookCover: { position: "absolute", inset: 0 } as any,
  bookSpine: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5 },
  bookTag: { position: "absolute", right: 0, top: 8, paddingHorizontal: 7, paddingVertical: 4, borderTopLeftRadius: 6, borderBottomLeftRadius: 6 },
  bookTagText: { color: "#fffaf1", fontSize: 8, fontFamily: "Inter_600SemiBold" },
  bookRank: { position: "absolute", right: 7, top: 6, fontFamily: "Georgia", fontStyle: "italic", fontSize: 20, color: "#fff0d1", textShadowColor: "#000", textShadowRadius: 4 },
  bookGenre: { fontSize: 9, fontFamily: "Inter_600SemiBold", letterSpacing: 0.65, marginTop: 9 },
  bookTitle: { fontSize: 15, fontFamily: "Georgia", lineHeight: 19, marginTop: 3, minHeight: 38 },
  bookAuthor: { fontSize: 10, fontFamily: "Inter_400Regular", marginTop: 3 },
  shelfEdge: { height: 15, marginTop: 0, marginHorizontal: -16, borderTopWidth: 2, borderTopColor: "#ffe4a8", borderBottomWidth: 3, borderBottomColor: "#a65d3e" },
  skeletonBook: { width: 137, height: 194, borderWidth: 1, borderColor: "#dfc49d", borderLeftWidth: 7, borderRadius: 6 },
  stateBox: { minHeight: 65, borderWidth: 1, borderStyle: "dashed", padding: 12, flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  stateText: { fontFamily: "Inter_400Regular", fontSize: 12, flex: 1 },
  retry: { fontFamily: "Inter_600SemiBold", fontSize: 12, paddingVertical: 7 },
  weekly: { marginTop: 22, marginHorizontal: 8, padding: 16, paddingBottom: 0, borderWidth: 1, borderTopWidth: 5, borderRadius: 18, overflow: "hidden" },
  weeklyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  weeklyTitle: { fontFamily: "Georgia", fontSize: 24, marginTop: 5 },
  weeklyDesc: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16, marginTop: 6, marginBottom: 12 },
  weeklyLoading: { gap: 8 },
  weeklyPlaceholder: { height: 66, borderRadius: 3 },
  weeklyState: { borderWidth: 1, padding: 12, gap: 4 },
  weeklyBooks: { flexDirection: "row", gap: 9, alignItems: "flex-start" },
  weeklyRow: { flex: 1, minWidth: 0, gap: 7, marginTop: 7 },
  rankBadge: { width: 29, height: 29, alignItems: "center", justifyContent: "center" },
  rankText: { fontFamily: "Georgia", fontSize: 16 },
  weeklyCover: { width: "100%", height: 137, borderRadius: 7, borderWidth: 1, borderColor: "#d7b986" },
  weeklyCopy: { gap: 3, width: "100%" },
  weeklyStoryTitle: { fontSize: 13, fontFamily: "Georgia" },
  weeklyAuthor: { fontSize: 10, fontFamily: "Inter_400Regular" },
  votes: { fontFamily: "Inter_600SemiBold", fontSize: 9 },
  dateLine: { fontFamily: "Inter_400Regular", fontSize: 9, marginTop: 12, marginBottom: 12 },
  genreSection: { marginTop: 31, paddingHorizontal: 16 },
  genreList: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  genreChip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 7 },
  genreText: { fontFamily: "Inter_400Regular", fontSize: 11 },
});
