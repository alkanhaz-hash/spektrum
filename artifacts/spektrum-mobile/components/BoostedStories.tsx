import React, { useCallback, useState } from "react";
import { Image, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import AudioBadge from "@/components/AudioBadge";
import { useColors } from "@/hooks/useColors";
import { getBoostedStories, type BoostedStory } from "@/lib/monetization";

export default function BoostedStories() {
  const colors = useColors();
  const [stories, setStories] = useState<BoostedStory[]>([]);
  useFocusEffect(useCallback(() => {
    getBoostedStories().then(data => setStories(data.stories)).catch(() => {});
  }, []));
  if (!stories.length) return null;
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
      <Text style={{ color: colors.foreground, fontSize: 17, fontFamily: "Inter_700Bold" }}>Öne Çıkanlar</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {stories.map(story => (
          <TouchableOpacity key={story.id} style={{ width: 112, gap: 4 }} accessibilityRole="button" accessibilityLabel={story.title}
            onPress={() => router.push({ pathname: "/story/[id]", params: { id: story.id } })}>
            <View style={{ width: 112, height: 150, borderRadius: 12, overflow: "hidden", backgroundColor: colors.card, alignItems: "center", justifyContent: "center" }}>
              <AudioBadge storyId={story.id} />
              {story.coverUrl ? <Image source={{ uri: story.coverUrl }} style={{ width: 112, height: 150 }} />
                : <Feather name="book" size={24} color={colors.mutedForeground} />}
            </View>
            <Text numberOfLines={2} style={{ color: colors.foreground, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>{story.title}</Text>
            <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 11 }}>{story.authorName}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
