import AsyncStorage from "@react-native-async-storage/async-storage";
import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "expo-router";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { useColors } from "@/hooks/useColors";
import tourCopy from "./first-run-tour-copy.json";

type TourIcon =
  | "home"
  | "compass"
  | "book-open"
  | "headphones"
  | "users"
  | "message-circle"
  | "bell"
  | "edit-2"
  | "upload";

type TourStep = {
  title: string;
  body: string;
  visualLabel: string;
  visualTitle: string;
  visualCaption: string;
  icon: TourIcon;
};

type TourCopy = {
  skip: string;
  back: string;
  continue: string;
  finish: string;
  steps: TourStep[];
};

const COPY = tourCopy as Record<"tr" | "en", TourCopy>;
const STORAGE_KEY = "spektrum:first-run-tour:complete";
const NEW_ACCOUNT_TOUR_WINDOW_MS = 24 * 60 * 60 * 1000;

export default function FirstRunTour() {
  const colors = useColors();
  const { locale } = useLocale();
  const { user, loading: authLoading } = useAuth();
  const pathname = usePathname();
  const accountAge = user?.metadata.creationTime
    ? Date.now() - Date.parse(user.metadata.creationTime)
    : Number.POSITIVE_INFINITY;
  const isNewAccount = accountAge >= 0 && accountAge < NEW_ACCOUNT_TOUR_WINDOW_MS;
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [step, setStep] = useState(0);
  const completing = useRef(false);
  const copy = locale === "en" ? COPY.en : COPY.tr;
  const current = copy.steps[step];
  const isLastStep = step === copy.steps.length - 1;
  const stepLabel = locale === "en"
    ? `STEP ${step + 1} / ${copy.steps.length}`
    : `ADIM ${step + 1} / ${copy.steps.length}`;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((value) => {
        if (active) {
          setCompleted(value === "true");
          setReady(true);
        }
      })
      .catch((error) => {
        console.warn("[tour] Could not load first-run tour preference", error);
        if (active) {
          setCompleted(false);
          setReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const completeTour = async () => {
    if (completing.current) return;
    completing.current = true;
    setCompleted(true);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, "true");
    } catch (error) {
      console.warn("[tour] Could not save first-run tour preference", error);
    }
  };

  useEffect(() => {
    if (!ready || authLoading || !user || isNewAccount || completed) return;
    setCompleted(true);
    AsyncStorage.setItem(STORAGE_KEY, "true").catch((error) => {
      console.warn("[tour] Could not save existing-user preference", error);
    });
  }, [authLoading, completed, isNewAccount, ready, user]);

  const advance = () => {
    if (!isLastStep) {
      setStep((currentStep) => currentStep + 1);
    } else {
      void completeTour();
    }
  };

  return (
    <Modal
      visible={
        ready &&
        !authLoading &&
        (!user || isNewAccount) &&
        !completed &&
        (pathname === "/" || pathname === "/(tabs)")
      }
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => void completeTour()}
    >
      <View
        style={[
          styles.scrim,
          {
            paddingTop: Math.max(insets.top, 16) + 12,
            paddingBottom: Math.max(insets.bottom, 16) + 12,
          },
        ]}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.topline}>
            <View style={styles.brand}>
              <View style={[styles.brandMark, { backgroundColor: colors.primary }]}>
                <View style={styles.markLine} />
                <View style={styles.markLineShort} />
              </View>
              <Text style={[styles.brandName, { color: colors.foreground }]}>SPEKTRUM</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.skip}
              onPress={() => void completeTour()}
              hitSlop={10}
              style={({ pressed }) => [styles.skipButton, pressed && styles.pressed]}
            >
              <Text style={[styles.skipText, { color: colors.mutedForeground }]}>{copy.skip}</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.contentScroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={stepLabel}
              accessibilityLiveRegion="polite"
              accessibilityValue={{ min: 1, max: copy.steps.length, now: step + 1 }}
              style={styles.progressTrack}
            >
              {copy.steps.map((item, index) => (
                <View
                  key={item.visualLabel}
                  style={[
                    styles.progressSegment,
                    { backgroundColor: index <= step ? colors.primary : colors.border },
                  ]}
                />
              ))}
            </View>

            <View
              style={[
                styles.illustration,
                { backgroundColor: colors.muted, borderColor: colors.border },
              ]}
              accessible
              accessibilityLabel={`${current.visualLabel}. ${current.visualTitle}. ${current.visualCaption}`}
            >
              <View style={styles.illustrationTop}>
                <View style={[styles.iconTile, { backgroundColor: colors.primary + "1A" }]}>
                  <Feather name={current.icon} size={20} color={colors.primary} />
                </View>
                <Text style={[styles.visualEyebrow, { color: colors.mutedForeground }]}>
                  {current.visualLabel}
                </Text>
                <View style={[styles.visualRule, { backgroundColor: colors.border }]} />
              </View>
              <Text style={[styles.visualTitle, { color: colors.foreground }]}>
                {current.visualTitle}
              </Text>
              <View style={styles.visualBottom}>
                <View style={[styles.visualAccent, { backgroundColor: colors.secondary }]} />
                <Text style={[styles.visualCaption, { color: colors.mutedForeground }]}>
                  {current.visualCaption}
                </Text>
              </View>
            </View>

            <View style={styles.copyBlock}>
              <Text
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                style={[styles.stepLabel, { color: colors.primary }]}
              >
                {stepLabel}
              </Text>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
                {current.title}
              </Text>
              <Text style={[styles.body, { color: colors.mutedForeground }]}>{current.body}</Text>
            </View>
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {step > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy.back}
                onPress={() => setStep((currentStep) => Math.max(0, currentStep - 1))}
                style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
              >
                <Feather name="chevron-left" size={17} color={colors.foreground} />
                <Text style={[styles.backButtonText, { color: colors.foreground }]}>{copy.back}</Text>
              </Pressable>
            ) : (
              <View style={styles.backSpacer} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isLastStep ? copy.finish : copy.continue}
              onPress={advance}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.primary },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>
                {isLastStep ? copy.finish : copy.continue}
              </Text>
              <Feather
                name={isLastStep ? "arrow-right" : "chevron-right"}
                size={17}
                color={colors.primaryForeground}
              />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    backgroundColor: "rgba(18, 17, 28, 0.72)",
  },
  sheet: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "100%",
    alignSelf: "center",
    borderWidth: 1,
    borderRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 10,
    shadowColor: "#080711",
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.24,
    shadowRadius: 30,
    elevation: 12,
    overflow: "hidden",
  },
  topline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 },
  brandMark: {
    width: 25,
    height: 25,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    transform: [{ rotate: "-8deg" }],
  },
  markLine: { width: 12, height: 2, borderRadius: 2, backgroundColor: "#FFFFFF" },
  markLineShort: { width: 8, height: 2, borderRadius: 2, backgroundColor: "#FFFFFF" },
  brandName: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 2.1 },
  skipButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  skipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  contentScroll: { flexShrink: 1 },
  content: { paddingBottom: 12 },
  progressTrack: { flexDirection: "row", gap: 4, marginTop: 14, marginBottom: 14 },
  progressSegment: { height: 3, flex: 1, borderRadius: 3 },
  illustration: {
    minHeight: 142,
    borderWidth: 1,
    borderRadius: 19,
    paddingHorizontal: 17,
    paddingVertical: 14,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  illustrationTop: { flexDirection: "row", alignItems: "center", gap: 9 },
  iconTile: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  visualEyebrow: { fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 1.5 },
  visualRule: { height: 1, flex: 1, marginLeft: 3 },
  visualTitle: {
    maxWidth: 310,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.45,
  },
  visualBottom: { flexDirection: "row", alignItems: "center", gap: 8 },
  visualAccent: { width: 16, height: 2, borderRadius: 2 },
  visualCaption: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular", flex: 1 },
  copyBlock: { paddingTop: 17, paddingBottom: 8 },
  stepLabel: { fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 1.5, marginBottom: 7 },
  title: { fontSize: 23, lineHeight: 29, fontFamily: "Inter_700Bold", letterSpacing: -0.55 },
  body: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular", marginTop: 7 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 5,
    borderRadius: 14,
  },
  backButtonText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  backSpacer: { width: 56, minHeight: 48 },
  primaryButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 15,
    borderRadius: 15,
  },
  primaryButtonText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  pressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
});
