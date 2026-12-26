import React, { useCallback, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { getMe, type AuthorStatus } from "@/lib/monetization";

export default function AuthorMenuRows({ showWallet = true }: { showWallet?: boolean }) {
  const colors = useColors();
  const { user } = useAuth();
  const [status, setStatus] = useState<AuthorStatus | null>(null);
  useFocusEffect(useCallback(() => {
    if (!user) return;
    getMe().then(me => setStatus(me.authorStatus)).catch(() => {});
  }, [user?.uid]));

  const row = (icon: "bar-chart-2" | "edit-3" | "disc", label: string, sub: string, path: "/author-panel" | "/jetonlar") => (
    <TouchableOpacity
      key={path} onPress={() => router.push(path)} accessibilityRole="button" accessibilityLabel={label}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderBottomWidth: 1, borderColor: colors.border }}
    >
      <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary + "18" }}>
        <Feather name={icon} size={17} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontFamily: "Inter_600SemiBold" }}>{label}</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>{sub}</Text>
      </View>
      <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
    </TouchableOpacity>
  );

  return (
    <>
      {status === "approved"
        ? row("bar-chart-2", "Yazar Paneli", "Okunma · Kazanç · Öne çıkarma · Ödeme", "/author-panel")
        : row("edit-3", status === "pending" ? "Yazar başvurun inceleniyor" : "Yazar Ol", "Ücretli bölüm açmak için başvur", "/author-panel")}
      {showWallet && row("disc", "Jetonlarım", "Bakiye · Paketler · Hareketler", "/jetonlar")}
    </>
  );
}
