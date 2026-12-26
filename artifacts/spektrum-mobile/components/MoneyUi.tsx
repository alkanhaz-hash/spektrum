import React from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";

export const money = (value: number) => value.toLocaleString("tr-TR");

export function ScreenHeader({ title }: { title: string }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.border }}>
      <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Geri">
        <Feather name="arrow-left" size={22} color={colors.foreground} />
      </TouchableOpacity>
      <Text style={{ color: colors.foreground, fontSize: 17, fontFamily: "Inter_700Bold" }}>{title}</Text>
    </View>
  );
}

export function Card({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 }}>{children}</View>;
}

export function Button({ label, onPress, disabled, busy, outline }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; outline?: boolean }) {
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityLabel={label}
      style={{ minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 16,
        backgroundColor: outline ? "transparent" : colors.primary, borderWidth: 1, borderColor: outline ? colors.border : colors.primary, opacity: disabled ? 0.5 : 1 }}
    >
      {busy ? <ActivityIndicator color={outline ? colors.primary : "#fff"} />
        : <Text style={{ color: outline ? colors.foreground : "#fff", fontFamily: "Inter_600SemiBold" }}>{label}</Text>}
    </TouchableOpacity>
  );
}
