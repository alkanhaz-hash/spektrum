import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { getStory, getAllChapters, updateStory, Story, Chapter } from "@/lib/firestore-service";

const CHAPTER_STATUS: Record<string, { label: string; color: string }> = {
  published: { label: "Yayınlandı", color: "#22c55e" },
  pending_review: { label: "İnceleniyor", color: "#f59e0b" },
  draft: { label: "Taslak", color: "#64748b" },
  rejected: { label: "Reddedildi", color: "#ef4444" },
};

import { useLocale } from "@/contexts/LocaleContext";

export default function StoryManageScreen() {
  const { t } = useLocale();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [story, setStory] = useState<Story | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [s, chs] = await Promise.all([getStory(id), getAllChapters(id)]);
      setStory(s);
      setChapters(chs);
    } catch {
      Alert.alert("Hata", "Hikaye yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const openChapterEditor = (chapterId?: string) => {
    router.push({
      pathname: "/chapter-editor/[storyId]",
      params: chapterId ? { storyId: id, chapterId } : { storyId: id },
    });
  };

  const saveTitle = async () => {
    const nextTitle = draftTitle.trim();
    if (!story || user?.uid !== story.authorId) {
      Alert.alert("İşlem yapılamadı", "Yalnızca kitabın yazarı kitap adını değiştirebilir.");
      return;
    }
    if (!nextTitle) {
      Alert.alert("Kitap adı gerekli", "Lütfen boş olmayan bir kitap adı yaz.");
      return;
    }
    if (nextTitle.length > 120) {
      Alert.alert("Kitap adı çok uzun", "Kitap adı en fazla 120 karakter olabilir.");
      return;
    }

    setSavingTitle(true);
    try {
      await updateStory(story.id, { title: nextTitle });
      setStory({ ...story, title: nextTitle });
      setEditingTitle(false);
      Alert.alert("Kaydedildi", "Kitap adı güncellendi.");
    } catch {
      Alert.alert("Kaydedilemedi", "Kitap adı güncellenemedi. Bağlantını kontrol edip tekrar dene.");
    } finally {
      setSavingTitle(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Feather name="chevron-left" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]} numberOfLines={1}>
          {story?.title ?? "Hikaye"}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <FlatList
        data={chapters}
        keyExtractor={(c) => c.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            {story && (
              <View style={[styles.storyInfo, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {story.coverUrl ? (
                  <Image source={{ uri: story.coverUrl }} style={styles.cover} />
                ) : (
                  <View style={[styles.coverPlaceholder, { backgroundColor: colors.primary + "22" }]}>
                    <Feather name="book" size={28} color={colors.primary} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.storyTitle, { color: colors.foreground }]}>{story.title}</Text>
                  <Text style={[styles.storyGenre, { color: colors.mutedForeground }]}>{story.genre}</Text>
                  {story.summary ? (
                    <Text style={[styles.storySummary, { color: colors.mutedForeground }]} numberOfLines={2}>
                      {story.summary}
                    </Text>
                  ) : null}
                  {user?.uid === story.authorId && (
                    <TouchableOpacity
                      style={[styles.editTitleButton, { borderColor: colors.primary }]}
                      onPress={() => {
                        setDraftTitle(story.title);
                        setEditingTitle(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Kitap adını düzenle"
                      testID="button-edit-book-title"
                    >
                      <Feather name="edit-2" size={14} color={colors.primary} />
                      <Text style={[styles.editTitleButtonText, { color: colors.primary }]}>Kitap adını düzenle</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {story && user?.uid === story.authorId && (
              <View style={{ marginBottom: 16 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_600SemiBold", fontSize: 12, marginBottom: 8 }}>
                  Hikaye dili
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {(["tr", "en"] as const).map(language => (
                    <TouchableOpacity
                      key={language}
                      onPress={async () => {
                        try {
                          await updateStory(story.id, { contentLanguage: language });
                          setStory({ ...story, contentLanguage: language });
                        } catch {
                          Alert.alert("Hata", "Hikaye dili kaydedilemedi.");
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: (story.contentLanguage ?? "tr") === language }}
                      style={{
                        borderWidth: 1,
                        borderColor: (story.contentLanguage ?? "tr") === language ? colors.primary : colors.border,
                        backgroundColor: (story.contentLanguage ?? "tr") === language ? colors.primary + "22" : colors.card,
                        borderRadius: 18,
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                      }}
                    >
                      <Text style={{ color: (story.contentLanguage ?? "tr") === language ? colors.primary : colors.mutedForeground, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>
                        {language === "tr" ? "Türkçe" : "English"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {story && user?.uid === story.authorId && (
              <TouchableOpacity
                style={[styles.addBtn, { borderColor: colors.primary, alignSelf: "flex-start", marginBottom: 14 }]}
                onPress={() => router.push({ pathname: "/reading-stats/[id]", params: { id } })}
              >
                <Feather name="bar-chart-2" size={16} color={colors.primary} />
                <Text style={[styles.addBtnText, { color: colors.primary }]}>Okuma istatistikleri</Text>
              </TouchableOpacity>
            )}
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Bölümler</Text>
              <TouchableOpacity
                style={[styles.addBtn, { borderColor: colors.primary }]}
                onPress={() => openChapterEditor()}
              >
                <Feather name="plus" size={16} color={colors.primary} />
                <Text style={[styles.addBtnText, { color: colors.primary }]}>Yeni Bölüm</Text>
              </TouchableOpacity>
            </View>
          </>
        }
        renderItem={({ item: ch }) => {
          const st = CHAPTER_STATUS[ch.status] ?? { label: ch.status, color: colors.mutedForeground };
          return (
            <TouchableOpacity
              style={[styles.chapterCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => openChapterEditor(ch.id)}
              activeOpacity={0.8}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.chapterOrder, { color: colors.mutedForeground }]}>
                  Bölüm {ch.order}
                </Text>
                <Text style={[styles.chapterTitle, { color: colors.foreground }]} numberOfLines={1}>
                  {ch.title}
                </Text>
                {ch.status === "rejected" && ch.rejectionReason ? (
                  <Text style={[styles.rejectionReason, { color: "#ef4444" }]} numberOfLines={2}>
                    Sebep: {ch.rejectionReason}
                  </Text>
                ) : null}
                <Text style={[styles.chapterMeta, { color: colors.mutedForeground }]}>
                  {ch.wordCount ?? 0} kelime
                </Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: 8 }}>
                <View style={[styles.statusBadge, { backgroundColor: st.color + "22" }]}>
                      <Text style={[styles.statusText, { color: st.color }]}>{t(st.label)}</Text>
                </View>
                <Feather name="edit-2" size={16} color={colors.mutedForeground} />
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Feather name="book-open" size={40} color={colors.mutedForeground + "60"} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Henüz bölüm yok</Text>
            <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
              "Yeni Bölüm" butonuyla ilk bölümünü ekle.
            </Text>
          </View>
        }
      />
      <Modal
        visible={editingTitle}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditingTitle(false)}
      >
        <KeyboardAvoidingView
          style={[styles.titleModal, { backgroundColor: colors.background }]}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.titleModalHeader, { borderBottomColor: colors.border, paddingTop: Platform.OS === "android" ? insets.top + 8 : 14 }]}>
            <TouchableOpacity
              onPress={() => setEditingTitle(false)}
              disabled={savingTitle}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Düzenlemeyi kapat"
            >
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.titleModalHeading, { color: colors.foreground }]}>Kitap adını düzenle</Text>
            <View style={{ width: 22 }} />
          </View>
          <View style={styles.titleModalBody}>
            <Text style={[styles.titleModalLabel, { color: colors.mutedForeground }]}>Yeni kitap adı</Text>
            <TextInput
              value={draftTitle}
              onChangeText={setDraftTitle}
              maxLength={120}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={saveTitle}
              placeholder="Kitap adını yaz"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.titleInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
              accessibilityLabel="Yeni kitap adı"
              testID="input-book-title"
            />
            <Text style={[styles.titleCounter, { color: colors.mutedForeground }]}>{draftTitle.length}/120</Text>
          </View>
          <View style={[styles.titleModalFooter, { borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <TouchableOpacity
              onPress={saveTitle}
              disabled={savingTitle}
              accessibilityRole="button"
              testID="button-save-book-title"
              style={[styles.saveTitleButton, { backgroundColor: colors.primary }, savingTitle && styles.disabledButton]}
            >
              {savingTitle ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveTitleButtonText}>Kaydet</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold", flex: 1, textAlign: "center" },
  list: { padding: 16, gap: 10 },
  storyInfo: {
    flexDirection: "row",
    gap: 14,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  cover: { width: 64, height: 90, borderRadius: 10 },
  coverPlaceholder: { width: 64, height: 90, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  storyTitle: { fontSize: 16, fontFamily: "Inter_700Bold", lineHeight: 22 },
  storyGenre: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  storySummary: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 6, lineHeight: 18 },
  editTitleButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
  },
  editTitleButtonText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  titleModal: { flex: 1 },
  titleModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  titleModalHeading: { fontSize: 17, fontFamily: "Inter_700Bold" },
  titleModalBody: { padding: 20, flex: 1 },
  titleModalLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold", marginBottom: 8 },
  titleInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, fontFamily: "Inter_400Regular" },
  titleCounter: { textAlign: "right", fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 6 },
  titleModalFooter: { paddingHorizontal: 20, paddingTop: 14, borderTopWidth: 1 },
  saveTitleButton: { alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 14 },
  saveTitleButtonText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  disabledButton: { opacity: 0.6 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  addBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  chapterCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  chapterOrder: { fontSize: 11, fontFamily: "Inter_400Regular" },
  chapterTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", marginTop: 1 },
  rejectionReason: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 4, lineHeight: 17 },
  chapterMeta: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 4 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  statusText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  empty: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 40 },
  emptyTitle: { fontSize: 17, fontFamily: "Inter_700Bold" },
  emptySub: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
});
