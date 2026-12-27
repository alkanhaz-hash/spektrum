import AudioBadge from "@/components/AudioBadge";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { BookOpen } from "lucide-react";
import { getBoostedStories, type BoostedStory } from "@/lib/monetization";

export default function BoostedStories() {
  const [stories, setStories] = useState<BoostedStory[]>([]);
  useEffect(() => { getBoostedStories().then(data => setStories(data.stories)).catch(() => {}); }, []);
  if (!stories.length) return null;
  return (
    <section className="container mx-auto px-4 py-8">
      <h2 className="text-xl font-bold font-serif mb-4">Öne Çıkanlar</h2>
      <div className="flex gap-4 overflow-x-auto pb-2">
        {stories.map(story => (
          <Link key={story.id} href={`/story/${story.id}`} className="w-32 shrink-0">
            <div className="relative h-44 rounded-xl overflow-hidden bg-card border border-border flex items-center justify-center">
              <AudioBadge storyId={story.id} />
              {story.coverUrl ? <img src={story.coverUrl} alt={story.title} className="w-full h-full object-cover" /> : <BookOpen className="w-6 h-6 text-muted-foreground" />}
            </div>
            <p className="text-sm font-semibold mt-2 line-clamp-2">{story.title}</p>
            <p className="text-xs text-muted-foreground truncate">{story.authorName}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
