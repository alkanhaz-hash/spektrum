import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Alert, BackHandler, Platform, View, Text } from "react-native";
import { StatusBar } from "expo-status-bar";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import FirstRunTour from "@/components/FirstRunTour";
import { AuthProvider } from "@/contexts/AuthContext";
import { LocaleProvider } from "@/contexts/LocaleContext";
import { ThemeProvider, useThemeMode } from "@/contexts/ThemeContext";
import { useLocale } from "@/contexts/LocaleContext";
import { useColors } from "@/hooks/useColors";
import { firebaseInitError } from "@/lib/firebase";
import { PushRuntime } from "@/components/PushRuntime";
import ProfileSetupGate from "@/components/ProfileSetupGate";
import { checkForPlayStoreUpdate } from "@/lib/play-store-updates";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function RootLayoutNav() {
  const pathname = usePathname();
  const { t } = useLocale();

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      const isHome = pathname === "/" || pathname === "/(tabs)" || pathname === "/(tabs)/index";
      if (!isHome) return false;

      Alert.alert(
        t("Uygulamadan çıkılsın mı?"),
        t("Uygulamayı kapatırsan hesabından çıkış yapmazsın."),
        [
          { text: t("Vazgeç"), style: "cancel" },
          { text: t("Uygulamayı Kapat"), style: "destructive", onPress: () => BackHandler.exitApp() },
        ],
      );
      return true;
    });

    return () => subscription.remove();
  }, [pathname, t]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="auth" options={{ presentation: "modal", headerShown: false }} />
      <Stack.Screen name="story/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="read/[storyId]" options={{ headerShown: false }} />
      <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="user/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="story-manage/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="reading-stats/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="book-import" options={{ headerShown: false }} />
      <Stack.Screen name="chapter-editor/[storyId]" options={{ headerShown: false }} />
      <Stack.Screen name="moderator" options={{ headerShown: false }} />
      <Stack.Screen name="author-panel" options={{ headerShown: false }} />
      <Stack.Screen name="jetonlar" options={{ headerShown: false }} />
      <Stack.Screen name="push-settings" options={{ headerShown: false }} />
      <Stack.Screen name="ask/[uid]" options={{ headerShown: false }} />
      <Stack.Screen name="qa/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="kvkk" options={{ headerShown: false }} />
      <Stack.Screen name="terms" options={{ headerShown: false }} />
    </Stack>
  );
}

function AppShell() {
  const colors = useColors();
  const { mode } = useThemeMode();

  useEffect(() => {
    void checkForPlayStoreUpdate();
  }, []);

  return (
    <>
      <StatusBar style={mode === "dark" ? "light" : "dark"} backgroundColor={colors.background} />
      <PushRuntime />
      <RootLayoutNav />
      <FirstRunTour />
      <ProfileSetupGate />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  if (firebaseInitError) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, backgroundColor: "#0B0D14", justifyContent: "center", alignItems: "center", padding: 24 }}>
          <Text style={{ color: "#A07FE6", fontSize: 18, fontWeight: "700", marginBottom: 12 }}>
            Firebase Bağlatı Hatası
          </Text>
          <Text style={{ color: "#a1a1aa", fontSize: 13, textAlign: "center" }}>
            {firebaseInitError}
          </Text>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <LocaleProvider>
        <ThemeProvider>
          <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
              <GestureHandlerRootView style={{ flex: 1 }}>
                <AuthProvider>
                  <AppShell />
                </AuthProvider>
              </GestureHandlerRootView>
            </QueryClientProvider>
          </ErrorBoundary>
        </ThemeProvider>
      </LocaleProvider>
    </SafeAreaProvider>
  );
}
