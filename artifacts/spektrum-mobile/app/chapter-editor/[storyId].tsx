import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, router, useNavigation } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import ChapterImage from "@/components/ChapterImage";
import { imageKeys, insertImage, removeImage, stripImageMarkers, uploadChapterImage } from "@/lib/chapter-images";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import {
  getChapter,
  getStory,
  getAllChapters,
  createChapter,
  updateChapter,
  updateStory,
  Chapter,
} from "@/lib/firestore-service";
import { publishChapterContent } from "@/lib/moderation-service";
import ChapterAudioSection from "@/components/ChapterAudioSection";
import { getChapterContent, getMe, getMoneyConfig } from "@/lib/monetization";
import { deleteChapter } from "@/lib/chapter-management";

type ModerationStatus = "idle" | "checking" | "approved" | "pending_review" | "rejected";

export default function ChapterEditorScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { storyId, chapterId } = useLocalSearchParams<{ storyId: string; chapterId?: string }>();
  const { user, profile } = useAuth();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [authorNote, setAuthorNote] = useState("");
  const [loading, setLoading] = useState(!!chapterId);
  const [saving, setSaving] = useState(false);
  const [moderationStatus, setModerationStatus] = useState<ModerationStatus>("idle");
  const [moderationReason, setModerationReason] = useState<string | null>(null);
  const [nextOrder, setNextOrder] = useState(1);
  const [storyLanguage, setStoryLanguage] = useState<"tr" | "en">("tr");
  const [loadedChapterId, setLoadedChapterId] = useState<string | null>(null);
  const [storyAuthorId, setStoryAuthorId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [price, setPrice] = useState(0);
  const [prices, setPrices] = useState<number[]>([]);
  const [minPaidWords, setMinPaidWords] = useState(100);
  const [loadError, setLoadError] = useState(false);
  // A published or in-review chapter is changed only by "Yayınla"; a background
  // draft write would silently take it away from readers.
  const liveRef = useRef(false);
  const [isLive, setIsLive] = useState(false);
  const cursorRef = useRef<number | null>(null);
  const [addingImage, setAddingImage] = useState(false);
  const navigation = useNavigation();

  useEffect(() => {
    Promise.all([getMe(), getMoneyConfig()]).then(([me, config]) => {
      setPrices(me.authorStatus === "approved" ? config.chapterPrices : []);
      setMinPaidWords(config.minPaidWords);
    }).catch(() => {});
  }, [user?.uid]);

  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const publishedRef = useRef(false);
  const autoSaveInFlight = useRef<Promise<void> | null>(null);
  const savedTextRef = useRef({ title: "", content: "", authorNote: "" });
  const [autoSaveLabel, setAutoSaveLabel] = useState<"saved" | "saving" | null>(null);

  const wordCount = stripImageMarkers(content).trim().split(/\s+/).filter(Boolean).length;

  const load = useCallback(async () => {
    try {
      const story = await getStory(storyId);
      setStoryLanguage(story?.contentLanguage ?? "tr");
      setStoryAuthorId(story?.authorId ?? null);
    } catch { /* moderation remains Turkish by default */ }
    if (!chapterId) {
      try {
        const chs = await getAllChapters(storyId);
        setNextOrder(chs.length + 1);
      } catch { /* sessiz */ }
      setLoading(false);
      return;
    }
    try {
      let ch = await getChapter(chapterId);
      if (ch?.isPaid) {
        // The public document only holds the preview; editing it would destroy the chapter.
        const full = await getChapterContent(chapterId);
        if (full.content) ch = { ...ch, content: full.content, authorNote: full.authorNote ?? ch.authorNote ?? "" };
        else if (full.paid) throw new Error("locked");
        setPrice(full.price ?? ch.price ?? 0);
      }
      if (ch) {
        liveRef.current = ch.status === "published" || ch.status === "pending_review";
        setIsLive(liveRef.current);
        savedTextRef.current = { title: ch.title, content: ch.content, authorNote: ch.authorNote ?? "" };
        setTitle(ch.title);
        setContent(ch.content);
        setAuthorNote(ch.authorNote ?? "");
        setLoadedChapterId(ch.id);
      }
    } catch { setLoadError(true); }
    setLoading(false);
  }, [chapterId, storyId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (loadError || liveRef.current || !title || !content || !chapterId
      || (title === savedTextRef.current.title && content === savedTextRef.current.content
        && authorNote === savedTextRef.current.authorNote)) return;
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    autoSaveTimer.current = setTimeout(async () => {
      if (publishedRef.current) return;
      setAutoSaveLabel("saving");
      try {
        const write = updateChapter(chapterId, {
          title,
          content,
          authorNote: authorNote.trim(),
          status: "draft",
          isPaid: price > 0,
          price,
        });
        autoSaveInFlight.current = write;
        await write;
        savedTextRef.current = { title, content, authorNote: authorNote.trim() };
        setAutoSaveLabel("saved");
        setTimeout(() => setAutoSaveLabel(null), 2500);
      } catch {
        setAutoSaveLabel(null);
      } finally {
        autoSaveInFlight.current = null;
      }
    }, 3000);
    return () => { if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; } };
  }, [title, content, authorNote, chapterId, price, loadError]);

  useEffect(() => navigation.addListener("beforeRemove", (event: any) => {
    if (!liveRef.current || publishedRef.current
      || (title === savedTextRef.current.title && content === savedTextRef.current.content
        && authorNote === savedTextRef.current.authorNote)) return;
    event.preventDefault();
    Alert.alert("Kaydedilmemiş değişiklikler", "Yayınla'ya basmadan çıkarsan değişiklikler kaybolur.", [
      { text: "Düzenlemeye dön", style: "cancel" },
      { text: "Çık", style: "destructive", onPress: () => navigation.dispatch(event.data.action) },
    ]);
  }), [navigation, title, content, authorNote]);

  const addImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: "images", quality: 0.85 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    const position = cursorRef.current;
    setAddingImage(true);
    try {
      const marker = await uploadChapterImage(asset.uri, asset.width, asset.height);
      setContent(current => insertImage(current, marker, position ?? current.length));
    } catch (error) {
      Alert.alert("Görsel eklenemedi", error instanceof Error ? error.message : "Tekrar dene.");
    } finally {
      setAddingImage(false);
    }
  };

  const saveDraft = async () => {
    if (liveRef.current) {
      Alert.alert("Yayından kaldırılsın mı?", "Taslak olarak kaydedersen okurlar bu bölümü göremez.", [
        { text: "Vazgeç", style: "cancel" },
        { text: "Taslağa al", style: "destructive", onPress: () => { liveRef.current = false; setIsLive(false); void writeDraft(); } },
      ]);
      return;
    }
    await writeDraft();
  };

  const writeDraft = async () => {
    if (!title.trim() || !content.trim()) {
      Alert.alert("Eksik Alan", "Taslak kaydetmek için başlık ve içerik doldurulmalı.");
      return;
    }
    setSaving(true);
    try {
      if (!chapterId) {
        const newId = await createChapter({
          storyId,
          title: title.trim(),
          content: content.trim(),
          authorNote: authorNote.trim(),
          order: nextOrder,
          status: "draft",
          isPaid: price > 0,
          price,
        });
        router.replace({ pathname: "/chapter-editor/[storyId]", params: { storyId, chapterId: newId } });
      } else {
        const updateData: any = {
          title: title.trim(),
          content: content.trim(),
          authorNote: authorNote.trim(),
          status: "draft",
          isPaid: price > 0,
          price,
        };
        await updateChapter(chapterId, updateData);
        Alert.alert("Taslak kaydedildi");
      }
    } catch (err: any) {
      Alert.alert("Hata", `Kaydedilemedi: ${err?.message ?? "Bilinmeyen hata"}`);
    } finally {
      setSaving(false);
    }
  };

  const publishChapter = async () => {
    if (!title.trim()) { Alert.alert("Başlık gerekli"); return; }
    if (stripImageMarkers(content).trim().length < 50) { Alert.alert("İçerik çok kısa", "En az 50 karakter yazmalısın."); return; }
    if (price > 0 && wordCount < minPaidWords) { Alert.alert("Ücretli bölüm çok kısa", `Ücretli bölüm en az ${minPaidWords} kelime olmalı.`); return; }
    if (!user || !profile) return;

    if (profile.banned) {
      Alert.alert("Hesap Askıya Alındı", profile.banReason || "Yayın göndermek için hesabın aktif olmalı.");
      return;
    }

    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    publishedRef.current = true;
    setSaving(true);
    setModerationStatus("checking");
    setModerationReason(null);

    try {
      await autoSaveInFlight.current?.catch(() => {});
      const result = await publishChapterContent({
        storyId, chapterId: chapterId || undefined, title: title.trim(), content: content.trim(), order: nextOrder,
        authorNote: authorNote.trim(),
        isPaid: price > 0, price,
      });

      const chapterStatus: Chapter["status"] =
        result.action === "approved"
          ? "published"
          : result.action === "pending_review"
          ? "pending_review"
          : "rejected";

      setModerationStatus(
        chapterStatus === "published" ? "approved" : chapterStatus === "pending_review" ? "pending_review" : "rejected"
      );
      setModerationReason(result.reason);

      if (chapterStatus === "rejected") {
        publishedRef.current = false;
        Alert.alert("Yayınlanamadı", result.reason || "İçerik uyumsuz bulundu.");
        return;
      }

      setTimeout(() => {
        router.replace({ pathname: "/story-manage/[id]", params: { id: storyId } });
      }, 1500);
    } catch (error) {
      setModerationStatus("idle");
      publishedRef.current = false;
      Alert.alert("Hata", error instanceof Error ? error.message : "Yayınlama sırasında bir sorun oluştu.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteChapter = () => {
    if (!chapterId || user?.uid !== storyAuthorId || saving || deleting) return;
    Alert.alert(
      "Bölüm silinsin mi?",
      "Bölüm okurlara kapatılacak ve metni kaldırılacak. Yayımlanmış veya jetonla açılmış bölümlerde okurlar erişimi kaybeder; otomatik jeton iadesi yapılmaz. Önceki işlem kayıtları korunur. Bu işlem geri alınamaz.",
      [
        { text: "Vazgeç", style: "cancel" },
        {
          text: "Bölümü sil",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteChapter(chapterId);
              router.replace({ pathname: "/story-manage/[id]", params: { id: storyId } });
            } catch (error) {
              Alert.alert("Silinemedi", error instanceof Error ? error.message : "Bölüm silinemedi. Tekrar dene.");
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background, padding: 24, gap: 12 }]}>
        <Text style={{ color: colors.foreground, textAlign: "center" }}>Bölümün tam metni yüklenemedi. Metnini korumak için düzenleme açılmadı.</Text>
        <TouchableOpacity onPress={() => { setLoadError(false); setLoading(true); void load(); }}><Text style={{ color: colors.primary }}>Tekrar dene</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => router.back()}><Text style={{ color: colors.mutedForeground }}>Geri dön</Text></TouchableOpacity>
      </View>
    );
  }

  if (profile?.banned) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Feather name="chevron-left" size={24} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Bölüm Editörü</Text>
          <View style={{ width: 36 }} />
        </View>
        <View style={[styles.center, { flex: 1 }]}>
          <View style={[styles.banCard, { backgroundColor: "#7f1d1d22", borderColor: "#ef444440" }]}>
            <Feather name="shield-off" size={32} color="#f87171" />
            <Text style={[styles.banTitle, { color: "#f87171" }]}>Hesabın Askıya Alındı</Text>
            <Text style={[styles.banReason, { color: colors.mutedForeground }]}>
              {profile.banReason || "Topluluk kurallarını ihlal ettiğin için yayın gönderemezsin."}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Feather name="chevron-left" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>
          {chapterId ? "Bölümü Düzenle" : "Yeni Bölüm"}
        </Text>
        <View style={styles.headerActions}>
          {autoSaveLabel === "saving" && <ActivityIndicator size="small" color={colors.mutedForeground} />}
          {autoSaveLabel === "saved" && <Feather name="check" size={18} color="#22c55e" />}
          {chapterId && loadedChapterId && user?.uid === storyAuthorId && (
            <TouchableOpacity
              onPress={confirmDeleteChapter}
              disabled={saving || deleting}
              accessibilityRole="button"
              accessibilityLabel="Bölümü sil"
              style={styles.deleteButton}
            >
              {deleting ? <ActivityIndicator size="small" color="#ef4444" /> : <Feather name="trash-2" size={18} color="#ef4444" />}
            </TouchableOpacity>
          )}
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 120 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Bölüm Başlığı *</Text>
          <TextInput
            style={[styles.titleInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            placeholder="Bu bölümün adı..."
            placeholderTextColor={colors.mutedForeground}
            value={title}
            onChangeText={setTitle}
            maxLength={200}
          />

          <View style={styles.contentHeader}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>İçerik *</Text>
            <Text style={[styles.wordCount, { color: colors.mutedForeground }]}>{wordCount} kelime</Text>
          </View>
          <TextInput
            style={[styles.contentInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            placeholder="Hikayeni buraya yaz... En az 50 karakter olmalı."
            placeholderTextColor={colors.mutedForeground}
            value={content}
            onChangeText={setContent}
            onSelectionChange={event => { cursorRef.current = event.nativeEvent.selection.start; }}
            multiline
            textAlignVertical="top"
          />
          <TouchableOpacity
            onPress={addImage}
            disabled={addingImage || saving}
            accessibilityRole="button"
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.primary }}
          >
            {addingImage ? <ActivityIndicator size="small" color={colors.primary} /> : <Feather name="image" size={16} color={colors.primary} />}
            <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>İmlecin olduğu yere görsel ekle</Text>
          </TouchableOpacity>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 16 }]}>Yazar notu (isteğe bağlı)</Text>
          <TextInput
            style={[styles.noteInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            placeholder="Okurlara bu bölümle ilgili bir not bırak..."
            placeholderTextColor={colors.mutedForeground}
            value={authorNote}
            onChangeText={setAuthorNote}
            maxLength={2000}
            multiline
            textAlignVertical="top"
          />
          <Text style={{ color: colors.mutedForeground, fontSize: 11, textAlign: "right" }}>
            {authorNote.length}/2000
          </Text>
          {imageKeys(content).map((key, index) => (
            <View key={`${key}-${index}`} style={{ gap: 4, marginTop: 8 }}>
              <ChapterImage imageKey={key} />
              <TouchableOpacity onPress={() => setContent(current => removeImage(current, key))} accessibilityRole="button">
                <Text style={{ color: "#ef4444", fontSize: 13 }}>{index + 1}. görseli kaldır</Text>
              </TouchableOpacity>
            </View>
          ))}
          {isLive && (
            <Text style={[styles.priceInfoText, { color: colors.mutedForeground }]}>
              Bu bölüm yayında veya incelemede. Değişiklikler yalnızca "Yayınla" ile kaydedilir.
            </Text>
          )}

          {moderationStatus !== "idle" && (
            <View style={[
              styles.moderationBanner,
              {
                backgroundColor:
                  moderationStatus === "checking" ? colors.primary + "15" :
                  moderationStatus === "approved" ? "#22c55e15" :
                  moderationStatus === "pending_review" ? "#f59e0b15" :
                  "#ef444415",
                borderColor:
                  moderationStatus === "checking" ? colors.primary + "40" :
                  moderationStatus === "approved" ? "#22c55e40" :
                  moderationStatus === "pending_review" ? "#f59e0b40" :
                  "#ef444440",
              }
            ]}>
              {moderationStatus === "checking" ? (
                <>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.moderationText, { color: colors.primary }]}>İçerik denetleniyor...</Text>
                </>
              ) : (
                <>
                  <Feather
                    name={
                      moderationStatus === "approved" ? "check-circle" :
                      moderationStatus === "pending_review" ? "clock" :
                      "alert-triangle"
                    }
                    size={18}
                    color={
                      moderationStatus === "approved" ? "#22c55e" :
                      moderationStatus === "pending_review" ? "#f59e0b" :
                      "#ef4444"
                    }
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.moderationText, {
                      color:
                        moderationStatus === "approved" ? "#22c55e" :
                        moderationStatus === "pending_review" ? "#f59e0b" :
                        "#ef4444"
                    }]}>
                      {moderationStatus === "approved" ? "Bölüm yayınlandı!" :
                       moderationStatus === "pending_review" ? "Moderatör incelemesine gönderildi" :
                       "Bölüm yayınlanamadı"}
                    </Text>
                    {moderationStatus === "pending_review" ? (
                      <Text style={[styles.moderationReason, { color: colors.mutedForeground }]}>
                        İçeriğin ekibimiz tarafından inceleniyor. Genellikle 24 saat içinde sonuçlanır. Onaylandığında profil sayfanda bildirim alırsın.
                      </Text>
                    ) : moderationReason ? (
                      <Text style={[styles.moderationReason, { color: colors.mutedForeground }]}>{moderationReason}</Text>
                    ) : null}
                  </View>
                </>
              )}
            </View>
          )}
          <View style={[styles.paidSection, { borderColor: colors.border }]}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Bölüm erişimi</Text>
            {prices.length > 0 || price > 0 ? (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {[0, ...prices].map(value => (
                    <TouchableOpacity key={value} onPress={() => setPrice(value)} accessibilityRole="radio" accessibilityState={{ checked: price === value }}
                      style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: price === value ? colors.primary : colors.border, backgroundColor: price === value ? colors.primary + "22" : "transparent" }}>
                      <Text style={{ color: price === value ? colors.primary : colors.foreground, fontSize: 13 }}>{value === 0 ? "Ücretsiz" : `${value} jeton`}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={[styles.priceInfoText, { color: colors.mutedForeground }]}>
                  {price > 0 ? "İlk kısım ücretsiz önizleme olur. Açılışların %80'i senin. Değişiklik \"Yayınla\" ile geçerli olur." : "Bu bölümü herkes ücretsiz okur."}
                </Text>
              </>
            ) : (
              <TouchableOpacity onPress={() => router.push("/author-panel")} accessibilityRole="button">
                <Text style={[styles.priceInfoText, { color: colors.primary }]}>Ücretli bölüm açmak için yazar onayı gerekir. Başvur →</Text>
              </TouchableOpacity>
            )}
          </View>
          {(!chapterId || loadedChapterId) && (
            <View style={{ marginTop: 12 }}>
              {chapterId && loadedChapterId ? (
                <ChapterAudioSection chapterId={loadedChapterId} canManage />
              ) : null}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={[styles.actionBar, { borderTopColor: colors.border, backgroundColor: colors.background, paddingBottom: insets.bottom + 12 }]}>
        <TouchableOpacity
          style={[styles.draftBtn, { borderColor: colors.border }]}
          onPress={saveDraft}
          disabled={saving}
        >
          <Text style={[styles.draftBtnText, { color: saving ? colors.mutedForeground : colors.foreground }]}>
            Taslak Kaydet
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.publishBtn, { backgroundColor: saving ? colors.primary + "80" : colors.primary }]}
          onPress={publishChapter}
          disabled={saving}
        >
          {saving && moderationStatus === "checking" ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.publishBtnText}>
              {saving ? "İşleniyor..." : "Yayınla"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerActions: { minWidth: 36, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10 },
  deleteButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold", flex: 1, textAlign: "center" },
  body: { padding: 16, gap: 8 },
  fieldLabel: { fontSize: 13, fontFamily: "Inter_500Medium", marginBottom: 6 },
  titleInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 16,
  },
  contentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  wordCount: { fontSize: 12, fontFamily: "Inter_400Regular" },
  contentInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 24,
    minHeight: 300,
  },
  noteInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 21,
    minHeight: 96,
  },
  moderationBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  moderationText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  moderationReason: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 3, lineHeight: 17 },
  actionBar: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  draftBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
  },
  draftBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  publishBtn: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  publishBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  banCard: {
    margin: 24,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    gap: 10,
  },
  banTitle: { fontSize: 17, fontFamily: "Inter_700Bold" },
  banReason: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 19 },
  paidSection: { borderRadius: 12, borderWidth: 1, padding: 14, marginTop: 12, gap: 10 },
  priceInfoText: { fontSize: 12, fontFamily: "Inter_400Regular", flex: 1, lineHeight: 16 },
});
