import React, { useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { router, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { useColors } from "@/hooks/useColors";
import { completeGoogleProfile, logoutUser } from "@/lib/auth-service";
import { needsProfileSetup } from "@/lib/profile-setup";
import { formatBirthDateInput, parseBirthDateInput } from "@/lib/birth-date";

export default function ProfileSetupGate() {
  const { user, profile } = useAuth();
  const pathname = usePathname();
  const legalPage = pathname === "/terms" || pathname === "/kvkk";
  const isGoogleUser = user?.providerData.some(p => p.providerId === "google.com") ?? false;
  if (!user || !needsProfileSetup(profile, isGoogleUser)) return null;
  // Remount on account switch; never carry another account's form values over.
  return <SetupForm key={user.uid} uid={user.uid} visible={!legalPage} />;
}

function SetupForm({ uid, visible }: { uid: string; visible: boolean }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { locale, t } = useLocale();
  const [displayName, setDisplayName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [kvkkAcknowledged, setKvkkAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (saving) return;
    setSaving(true); setError("");
    try {
      const birthDateIso = parseBirthDateInput(birthDate);
      if (!birthDateIso) throw new Error("Doğum tarihini GG.AA.YYYY biçiminde gir.");
      await completeGoogleProfile(uid, { displayName, birthDate: birthDateIso, gender, termsAccepted, kvkkAcknowledged });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Bilgiler kaydedilemedi, tekrar dene."));
    } finally { setSaving(false); }
  };
  const input = {
    color: colors.foreground, borderColor: colors.border, borderWidth: 1,
    borderRadius: 12, padding: 14, marginTop: 8, marginBottom: 18,
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => {}}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: 24, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28 }}>
        <Text style={{ color: colors.foreground, fontSize: 24, fontWeight: "700" }}>{t("Profilini Oluştur")}</Text>
        <Text style={{ color: colors.mutedForeground, marginTop: 12, marginBottom: 24 }}>
          {t("Google hesabın doğrulandı. Devam etmek için takma adını ve doğum tarihini belirle.")}
        </Text>
        <Text style={{ color: colors.foreground }}>{t("Takma ad")}</Text>
        <TextInput accessibilityLabel={t("Takma ad")} value={displayName} onChangeText={setDisplayName}
          editable={!saving} maxLength={30} autoCapitalize="none" style={input} />
        <Text style={{ color: colors.foreground }}>{t("Doğum tarihi (GG.AA.YYYY)")}</Text>
        <TextInput accessibilityLabel={t("Doğum tarihi (GG.AA.YYYY)")} value={birthDate}
          onChangeText={(value) => setBirthDate(formatBirthDateInput(value))}
          editable={!saving} maxLength={10} placeholder={locale === "en" ? "DD.MM.YYYY" : "GG.AA.YYYY"} placeholderTextColor={colors.mutedForeground}
          keyboardType="numbers-and-punctuation" style={input} />
        <Text style={{ color: colors.mutedForeground, marginBottom: 14 }}>{t("En az 13 yaşında olmalısın.")}</Text>
        <Text style={{ color: colors.foreground }}>{t("Cinsiyet")}</Text>
        {([["kadin", "Kadın"], ["erkek", "Erkek"], ["belirtmiyorum", "Belirtmek istemiyorum"]] as const).map(([value, label]) => (
          <TouchableOpacity key={value} disabled={saving} onPress={() => setGender(value)} accessibilityRole="radio"
            accessibilityState={{ selected: gender === value }} style={{ paddingVertical: 12 }}>
            <Text style={{ color: gender === value ? colors.primary : colors.foreground }}>{gender === value ? "● " : "○ "}{t(label)}</Text>
          </TouchableOpacity>
        ))}
        <Text style={{ color: colors.mutedForeground, marginVertical: 16 }}>
          {t("Google profil fotoğrafın otomatik eklenmez. İstersen daha sonra profilinden fotoğraf seçebilirsin.")}
        </Text>
        <TouchableOpacity disabled={saving} onPress={() => setTermsAccepted(v => !v)}
          accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }} style={{ paddingVertical: 14 }}>
          <Text style={{ color: colors.foreground }}>{termsAccepted ? "☑ " : "☐ "}{t("Kullanıcı Sözleşmesi'ni okudum ve onaylıyorum")}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.push("/terms")}><Text style={{ color: colors.primary, paddingBottom: 12 }}>{t("Kullanıcı Sözleşmesi")}</Text></TouchableOpacity>
        <TouchableOpacity disabled={saving} onPress={() => setKvkkAcknowledged(v => !v)}
          accessibilityRole="checkbox" accessibilityState={{ checked: kvkkAcknowledged }} style={{ paddingVertical: 14 }}>
          <Text style={{ color: colors.foreground }}>{kvkkAcknowledged ? "☑ " : "☐ "}{t("KVKK Aydınlatma Metni'ni okudum")}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.push("/kvkk")}><Text style={{ color: colors.primary, paddingBottom: 18 }}>{t("KVKK Aydınlatma Metni")}</Text></TouchableOpacity>
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.destructive, marginBottom: 18 }}>{t(error)}</Text>}
        <TouchableOpacity disabled={saving} onPress={save} style={{ backgroundColor: colors.primary, padding: 16, borderRadius: 12, alignItems: "center" }}>
          {saving ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ color: colors.primaryForeground }}>{t("Devam Et")}</Text>}
        </TouchableOpacity>
        <TouchableOpacity disabled={saving} onPress={async () => {
          try { await logoutUser(); } catch { setError("Çıkış yapılamadı. Tekrar dene."); }
        }} style={{ padding: 18, alignItems: "center" }}>
          <Text style={{ color: colors.mutedForeground }}>{t("Çıkış Yap")}</Text>
        </TouchableOpacity>
      </ScrollView>
    </Modal>
  );
}
