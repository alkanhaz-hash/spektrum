import React from "react";
import { View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useHasAudio } from "@/lib/audiobooks";

/** Headphone mark on top of a cover. */
export default function AudioBadge({ storyId, size = 14, style }: { storyId: string; size?: number; style?: object }) {
  if (!useHasAudio(storyId)) return null;
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel="Sesli kitap"
      style={[{ position: "absolute", top: 6, right: 6, zIndex: 2, elevation: 3, padding: 5, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.75)" }, style]}
    >
      <Feather name="headphones" size={size} color="#fff" />
    </View>
  );
}
