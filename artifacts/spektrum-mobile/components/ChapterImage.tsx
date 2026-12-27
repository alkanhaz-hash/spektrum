import React, { useState } from "react";
import { Image, Text } from "react-native";
import { useColors } from "@/hooks/useColors";
import { chapterImageUrl } from "@/lib/chapter-images";

export default function ChapterImage({ imageKey }: { imageKey: string }) {
  const colors = useColors();
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  if (failed) return <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Görsel yüklenemedi.</Text>;
  return (
    <Image
      source={{ uri: chapterImageUrl(imageKey) }}
      style={{ width: "100%", aspectRatio: ratio, borderRadius: 12, backgroundColor: colors.card }}
      resizeMode="contain"
      accessibilityLabel="Bölüm görseli"
      onLoad={({ nativeEvent }) => {
        const { width, height } = nativeEvent.source ?? {};
        if (width && height) setRatio(width / height);
      }}
      onError={() => setFailed(true)}
    />
  );
}
