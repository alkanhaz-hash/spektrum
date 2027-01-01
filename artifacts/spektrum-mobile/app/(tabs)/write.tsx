import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Image,
  AppState,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import StoryCoverCropModal from "@/components/StoryCoverCropModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { getStoriesByAuthor, createStory, updateStory, GENRES, Story } from "@/lib/firestore-service";
import { uploadStoryCover } from "@/lib/storage-service";
import { useLocale } from "@/contexts/LocaleContext";
import { translateGenre, type Locale } from "@workspace/spektrum-i18n";

const SUMMARY_MAX_LENGTH = 1000;

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  published: { label: "Yayında", color: "#22c55e" },
  draft: { label: "Taslak", color: "#f59e0b" },
  completed: { label: "Tamamlandı", color: "#E6A545" },
};

function LoginPrompt({ t }: { t: (key: string) => string }) {
  const colors = useColors();
  return (
    <View style={[lp.container, { backgroundColor: colors.background }]}>
      <Feather name="edit-2" size={52} color={colors.mutedForeground + "60"} />
      <Text style={[lp.title, { color: colors.foreground }]}>{t("Yazmaya Başla")}</Text>
      <Text style={[lp.sub, { color: colors.mutedForeground }]}>
        {t("Hikayelerini paylaşmak için giriş yapman gerekiyor.")}
      </Text>
      <TouchableOpacity style={[lp.btn, { backgroundColor: colors.primary }]} onPress={() => router.push("/auth")}>
        <Text style={lp.btnText}>{t("Giriş Yap / Kayıt Ol")}</Text>
      </TouchableOpacity>
    </View>
  );
}

const lp = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 },
  title: { fontSize: 22, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 14, textAlign: "center", fontFamily: "Inter_400Regular", lineHeight: 20 },
  btn: { marginTop: 8, paddingHorizontal: 32, paddingVertical: 14, borderRadius: 14 },
  btnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
});

function BanBanner({ reason, colors }: { reason?: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.banBanner, { backgroundColor: "#7f1d1d22", borderColor: "#ef444440" }]}>
      <Feather name="shield-off" size={28} color="#f87171" />
      <Text style={[styles.banTitle, { color: "#f87171" }]}>Hesabın Askıya Alındı</Text>
      <Text style={[styles.banReason, { color: colors.mutedForeground }]}>
        {reason || "Topluluk kurallarını ihlal ettiğin için hesabın geçici olarak askıya alındı."}
      </Text>
    </View>
  );
}

export default function WriteScreen() {
  const colors = useColors();
  const { locale, t } = useLocale();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const loadSequence = useRef(0);
  const activeUid = useRef(user?.uid);
  activeUid.current = user?.uid;
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [genre, setGenre] = useState(GENRES[0]);
  const [contentLanguage, setContentLanguage] = useState<Locale>(locale);
  const [coverUri, setCoverUri] = useState<string | null>(null);
  const [cropAsset, setCropAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);

  useEffect(() => setContentLanguage(locale), [locale]);

  const loadStories = useCallback(async () => {
    if (!user) return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(false);
    try {
      const data = await getStoriesByAuthor(user.uid);
      if (sequence === loadSequence.current && activeUid.current === user.uid) setStories(data);
    } catch {
      if (sequence === loadSequence.current && activeUid.current === user.uid) setLoadError(true);
    } finally {
      if (sequence === loadSequence.current && activeUid.current === user.uid) setLoading(false);
    }
  }, [user]);

  useFocusEffect(useCallback(() => {
    if (user) void loadStories();
    else { setStories([]); setLoading(false); }
  }, [user, loadStories]));

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && user) void loadStories();
    });
    return () => subscription.remove();
  }, [user, loadStories]);

  const pickCover = async () => {
    // Android's system photo picker does not require broad library access.
    if (Platform.OS !== "android") {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert(t("İzin Gerekli"), t("Fotoğraf seçmek için galeri iznine ihtiyaç var."));
        return;
      }
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: "images",
      allowsEditing: false,
      quality: 1,
    });
    if (!result.canceled && result.assets[0]) {
      setCropAsset(result.assets[0]);
    }
  };

  const handleCreate = async () => {
    if (!title.trim()) { Alert.alert(t("Başlık gerekli")); return; }
    if (!user || !profile) return;
    if (profile.banned) {
      Alert.alert(t("Hesabın Askıya Alındı"), t("Yeni hikaye oluşturamazsın."));
      return;
    }
    setSaving(true);
    let coverUploadFailed = false;
    try {
      const id = await createStory({
        title: title.trim(),
        summary: summary.trim(),
        genre,
        contentLanguage,
        tags: [],
        authorId: user.uid,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl ?? "",
      });
      if (coverUri) {
        try {
          const coverUrl = await uploadStoryCover(user.uid, id, coverUri);
          await updateStory(id, { coverUrl });
        } catch { coverUploadFailed = true; }
      }
      setCreating(false);
      setTitle(""); setSummary(""); setGenre(GENRES[0]); setContentLanguage(locale); setCoverUri(null);
      await loadStories();
      const openStory = () => router.push({ pathname: "/story-manage/[id]", params: { id } });
      if (coverUploadFailed) {
        Alert.alert(
          t("Hikaye oluşturuldu"),
          t("Kapak yüklenemedi. Hikayen kaydedildi; kapağı yönetim ekranından tekrar ekleyebilirsin."),
          [{ text: t("Tamam"), onPress: openStory }],
        );
      } else {
        openStory();
      }
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
      console.error("[story-create] Failed to save story", { code });
      const message = code.includes("permission-denied")
        ? t("Hikâye kaydedilemedi. Hesabını kontrol edip tekrar dene.")
        : code.includes("unavailable") || code.includes("network")
          ? t("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.")
          : t("Hikâye kaydedilemedi. Bilgilerin duruyor; tekrar deneyebilirsin.");
      Alert.alert(t("Hata"), message);
    } finally { setSaving(false); }
  };

  const closeModal = () => {
    setCreating(false);
    setCropAsset(null);
    setTitle(""); setSummary(""); setGenre(GENRES[0]); setContentLanguage(locale); setCoverUri(null);
  };

  if (!user) return <LoginPrompt t={t} />;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>{t("Hikayelerim")}</Text>
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: profile?.banned ? colors.mutedForeground : colors.primary }]}
          onPress={() => {
            if (profile?.banned) { Alert.alert(t("Hesabın Askıya Alındı"), t("Yeni hikaye oluşturamazsın.")); return; }
            setCreating(true);
          }}
        >
          <Feather name="plus" size={20} color="#fff" />
          <Text style={styles.fabText}>Yeni</Text>
        </TouchableOpacity>
      </View>

      {!profile?.banned && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("Kitabını aktar")}
          testID="button-import-book"
          onPress={() => router.push("/book-import")}
          style={{ margin: 16, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Feather name="upload" size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 14 }}>{t("Kitabını taşı")}</Text>
          </View>
          <Text style={{ marginTop: 6, color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 }}>
            {t("TXT, DOCX veya yapıştırdığın metinle kitabını taslak olarak aktar.")}
          </Text>
        </TouchableOpacity>
      )}

      {profile?.banned && (
        <BanBanner reason={profile.banReason} colors={colors} />
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : loadError ? (
        <View style={styles.center}>
          <Text style={{ color: colors.destructive }} accessibilityRole="alert">{t("Hikâyelerin yüklenemedi.")}</Text>
          <TouchableOpacity onPress={loadStories} accessibilityRole="button" testID="button-retry-my-stories">
            <Text style={{ color: colors.primary, marginTop: 12 }}>{t("Yeniden dene")}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={stories}
          keyExtractor={(s) => s.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 100 }]}
          showsVerticalScrollIndicator={false}
          renderItem={({ item: s }) => {
            const st = STATUS_LABELS[s.status] ?? { label: s.status, color: colors.mutedForeground };
            return (
              <TouchableOpacity
                style={[styles.storyCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => router.push({ pathname: "/story-manage/[id]", params: { id: s.id } })}
                activeOpacity={0.8}
              >
                {s.coverUrl ? (
                  <Image source={{ uri: s.coverUrl }} style={styles.coverThumb} />
                ) : (
                  <View style={[styles.coverThumbPlaceholder, { backgroundColor: colors.primary + "22" }]}>
                    <Feather name="book" size={16} color={colors.primary} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.storyTitle, { color: colors.foreground }]} numberOfLines={1}>
                    {s.title}
                  </Text>
                  <Text style={[styles.storyMeta, { color: colors.mutedForeground }]}>
                    {translateGenre(locale, s.genre)} · {s.chapterCount ?? 0} {t("Bölüm")}
                  </Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: st.color + "22" }]}>
                  <Text style={[styles.statusText, { color: st.color }]}>{t(st.label)}</Text>
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              <Feather name="feather" size={44} color={colors.mutedForeground + "60"} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t("Henüz hikaye yok")}</Text>
              <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
                {t("İlk hikayeni oluşturmak için \"Yeni\" butonuna dokun.")}
              </Text>
            </View>
          }
        />
      )}

      <Modal visible={creating} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeModal}>
        <KeyboardAvoidingView
          style={[styles.modal, { backgroundColor: colors.background }]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View
            style={[
              styles.modalHeader,
              {
                borderBottomColor: colors.border,
                paddingTop: Platform.OS === "android" ? insets.top + 8 : 14,
              },
            ]}
          >
            <TouchableOpacity onPress={closeModal} hitSlop={10} style={styles.modalCloseButton}>
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>{t("Yeni Hikaye")}</Text>
            <View style={styles.modalHeaderSpacer} />
          </View>
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalBody}
            keyboardShouldPersistTaps="handled"
          >
            <View style={[styles.coverPicker, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <TouchableOpacity onPress={pickCover} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Dikey kitap kapağı seç">
                {coverUri ? (
                  <Image source={{ uri: coverUri }} style={styles.coverPickerImage} />
                ) : (
                  <View style={[styles.coverPickerImage, styles.coverPickerPlaceholder, { backgroundColor: colors.primary + "12" }]}>
                    <Feather name="image" size={26} color={colors.mutedForeground} />
                  </View>
                )}
              </TouchableOpacity>
              <View style={styles.coverPickerDetails}>
                <Text style={[styles.coverPickerLabel, { color: colors.foreground }]}>Kitap kapağı</Text>
                <Text style={[styles.coverPickerSub, { color: colors.mutedForeground }]}>
                  Dikey 2:3 görünümde kadrajını ayarla.
                </Text>
                <TouchableOpacity
                  onPress={pickCover}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  style={[styles.coverPickerButton, { borderColor: colors.primary }]}
                >
                  <Feather name="image" size={15} color={colors.primary} />
                  <Text style={[styles.coverPickerButtonText, { color: colors.primary }]}>
                    {coverUri ? "Kapağı değiştir" : "Kapak seç"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{t("Başlık *")}</Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
              placeholder={t("Hikaye başlığı...")}
              placeholderTextColor={colors.mutedForeground}
              value={title}
              onChangeText={setTitle}
              maxLength={100}
            />

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{t("Özet")}</Text>
            <TextInput
              style={[styles.textInput, styles.textArea, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
              placeholder={t("Hikayeni kısaca anlat...")}
              placeholderTextColor={colors.mutedForeground}
              value={summary}
              onChangeText={setSummary}
              multiline
              numberOfLines={4}
              maxLength={SUMMARY_MAX_LENGTH}
            />
            <Text
              style={[styles.characterCounter, { color: colors.mutedForeground }]}
              accessibilityLiveRegion="polite"
            >
              {locale === "tr"
                ? `${summary.length}/${SUMMARY_MAX_LENGTH} karakter · ${SUMMARY_MAX_LENGTH - summary.length} karakter kaldı`
                : `${summary.length}/${SUMMARY_MAX_LENGTH} characters · ${SUMMARY_MAX_LENGTH - summary.length} remaining`}
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{t("Tür")}</Text>
            <View style={styles.genreGrid}>
              {GENRES.map((g) => (
                <TouchableOpacity
                  key={g}
                  style={[
                    styles.genreChip,
                    { borderColor: colors.border },
                    genre === g && { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                  onPress={() => setGenre(g)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: genre === g }}
                  testID={`story-genre-${g}`}
                >
                  <Text style={[styles.genreChipText, { color: genre === g ? "#fff" : colors.mutedForeground }]}>
                    {translateGenre(locale, g)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{t("Hikaye dili")}</Text>
            <View style={styles.genreGrid}>
              {(["tr", "en"] as const).map((language) => (
                <TouchableOpacity
                  key={language}
                  style={[
                    styles.genreChip,
                    { borderColor: colors.border },
                    contentLanguage === language && { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                  onPress={() => setContentLanguage(language)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: contentLanguage === language }}
                >
                  <Text style={[styles.genreChipText, { color: contentLanguage === language ? "#fff" : colors.mutedForeground }]}>
                    {t(language === "tr" ? "Türkçe" : "English")}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}>
              {t("Bu seçim arayüz dilinden bağımsızdır.")}
            </Text>
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 12) + 8,
              },
            ]}
          >
            <TouchableOpacity
              onPress={handleCreate}
              disabled={saving}
              accessibilityRole="button"
              testID="button-create-story"
              style={[styles.createButton, { backgroundColor: colors.primary }, saving && styles.createButtonDisabled]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.createButtonText}>{t("Oluştur")}</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <StoryCoverCropModal
        visible={!!cropAsset}
        uri={cropAsset?.uri ?? ""}
        width={cropAsset?.width ?? 1}
        height={cropAsset?.height ?? 1}
        onCancel={() => setCropAsset(null)}
        onSave={(uri) => {
          setCoverUri(uri);
          setCropAsset(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 24, fontFamily: "Inter_700Bold" },
  fab: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  fabText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
  list: { padding: 16, gap: 10 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12, minHeight: 300 },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  emptySub: { fontSize: 14, textAlign: "center", fontFamily: "Inter_400Regular" },
  storyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  coverThumb: { width: 42, height: 58, borderRadius: 8 },
  coverThumbPlaceholder: { width: 42, height: 58, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  storyTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  storyMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  statusText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  banBanner: {
    margin: 16,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    gap: 8,
  },
  banTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  banReason: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 18 },
  modal: { flex: 1 },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  modalCloseButton: { width: 40, height: 40, alignItems: "flex-start", justifyContent: "center" },
  modalHeaderSpacer: { width: 40, height: 40 },
  modalScroll: { flex: 1 },
  modalBody: { padding: 16, gap: 8 },
  modalFooter: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  createButton: { minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  createButtonDisabled: { opacity: 0.65 },
  createButtonText: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold" },
  coverPicker: {
    minHeight: 180,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 8,
  },
  coverPickerImage: { width: 104, height: 156, borderRadius: 9, resizeMode: "cover" },
  coverPickerPlaceholder: { alignItems: "center", justifyContent: "center" },
  coverPickerDetails: { flex: 1, alignItems: "flex-start", gap: 8 },
  coverPickerLabel: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  coverPickerSub: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  coverPickerButton: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1 },
  coverPickerButtonText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  fieldLabel: { fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 8, marginBottom: 4 },
  textInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  textArea: { height: 100, textAlignVertical: "top" },
  characterCounter: { fontSize: 12, textAlign: "right", marginTop: -4 },
  genreGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  genreChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  genreChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
});
