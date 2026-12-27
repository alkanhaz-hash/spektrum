import AudioBadge from "@/components/AudioBadge";
import BoostedStories from "@/components/BoostedStories";
import { AppLayout } from "@/components/layout/AppLayout";
import { useGetTrendingStories } from "@workspace/api-client-react";
import { Link } from "wouter";
import { GENRES, getDiscoverFeed, Story } from "@/lib/firestore-service";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { motion } from "framer-motion";
import { BookOpen, Clock, MessageSquare, TrendingUp, Pen } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { StatusBar } from "@/components/StatusBar";
import { useLocale } from "@/contexts/LocaleContext";
import { translateGenre } from "@workspace/spektrum-i18n";

const GENRE_PHOTOS: Record<string, string> = {
  Fantastik: "/genre-images/genre-fantastik.jpg",
  Romantik: "/genre-images/genre-romantik.jpg",
  Gizem: "/genre-images/genre-gizem.jpg",
  Korku: "/genre-images/genre-korku.jpg",
  "Bilim Kurgu": "/genre-images/genre-bilim-kurgu.jpg",
  Macera: "/genre-images/genre-macera.jpg",
  Dram: "/genre-images/genre-dram.jpg",
  Psikolojik: "/genre-images/genre-psikolojik.jpg",
  Tarihi: "/genre-images/genre-tarihi.jpg",
  Gençlik: "/genre-images/genre-genclik.jpg",
  Gerilim: "/genre-images/genre-gerilim.jpg",
  Komedi: "/genre-images/genre-komedi.jpg",
  Şiir: "/genre-images/genre-siir.jpg",
  Deneme: "/genre-images/genre-deneme.jpg",
  Spor: "/genre-images/genre-spor.jpg",
};

export default function HomePage() {
  const { locale, t } = useLocale();
  const { data: trending, isLoading: trendingLoading, isError: trendingError } = useGetTrendingStories();
  const { user } = useAuth();
  const [discoverStories, setDiscoverStories] = useState<Story[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [discoverError, setDiscoverError] = useState(false);

  useEffect(() => {
    getDiscoverFeed().then(res => {
      setDiscoverStories(res);
      setDiscoverLoading(false);
    }).catch(() => {
      setDiscoverLoading(false);
      setDiscoverError(true);
    });
  }, []);

  return (
    <AppLayout>
      <div className="container mx-auto px-4 py-8">

        {/* 24 saatlik durumlar — ana sayfanın en üstünde */}
        <StatusBar />

        {/* Hero Section */}
        <section className="py-20 flex flex-col items-center text-center space-y-8 relative overflow-hidden rounded-3xl mb-16" style={{ background: "linear-gradient(135deg, #f8f7ff 0%, #ede9fe 40%, #e0f2fe 100%)" }}>
          <div className="absolute top-0 right-0 w-96 h-96 rounded-full pointer-events-none opacity-40" style={{ background: "radial-gradient(circle, #8b5cf630, transparent 70%)", transform: "translate(30%, -30%)" }} />
          <div className="absolute bottom-0 left-0 w-64 h-64 rounded-full pointer-events-none opacity-30" style={{ background: "radial-gradient(circle, #06b6d420, transparent 70%)", transform: "translate(-30%, 30%)" }} />

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="relative z-10 space-y-6 max-w-3xl"
          >
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold uppercase tracking-widest border" style={{ background: "rgba(255,255,255,0.8)", color: "#6b7280", borderColor: "#e5e7eb" }}>
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              {t("Türkçe Yazarlık Platformu")}
            </div>
            <h1 className="text-5xl md:text-7xl font-bold tracking-tighter text-balance leading-tight font-serif text-gray-900">
              {t("Hikayeler")}{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-secondary">
                {t("Burada Yaşar")}
              </span>
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground leading-relaxed">
              {t("Spektrum; satır aralarında kaybolabileceğin, düşüncelerini her paragrafta paylaşabileceğin ve yeni yetenekleri keşfedebileceğin temiz bir kütüphane.")}
            </p>
            <div className="flex items-center justify-center gap-4 pt-4">
              <Link href="/discover" className="inline-flex items-center justify-center rounded-xl text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/25 h-12 px-8">
                {t("Keşfetmeye Başla")}
              </Link>
              <Link href="/write" className="inline-flex items-center justify-center rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border-2 border-border bg-white/80 text-foreground hover:bg-white h-12 px-8">
                {t("Hikayeni Yaz")}
              </Link>
            </div>
          </motion.div>
        </section>

        <BoostedStories />

        {/* Trending Section */}
        <section className="mb-16">
          <div className="flex items-center gap-2 mb-6">
            <TrendingUp className="text-primary w-5 h-5" />
            <h2 className="text-2xl font-bold font-serif">{t("Trend Olanlar")}</h2>
          </div>
          
          {trendingLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-48 rounded-xl" />)}
            </div>
          ) : trendingError || !trending?.length ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3">
              <TrendingUp className="w-10 h-10 opacity-20" />
              <p className="text-sm">
                {trendingError ? t("Trend verisi yüklenemedi. Lütfen sayfayı yenile.") : t("Henüz trend hikaye yok.")}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {trending.map((story, i) => (
                <motion.div
                  key={story.storyId}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.1 }}
                >
                  <Link href={`/story/${story.storyId}`}>
                    <Card className="h-full overflow-hidden hover:border-primary/50 transition-colors bg-card/50 backdrop-blur group cursor-pointer">
                      <CardContent className="p-6 h-full flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-start mb-4">
                            <Badge variant="secondary" className="bg-secondary/10 text-secondary border-secondary/20">{translateGenre(locale, story.genre)}</Badge>
                            <span className="text-2xl font-bold text-primary/20 group-hover:text-primary/40 transition-colors">#{i + 1}</span>
                          </div>
                          <h3 className="text-xl font-bold font-serif mb-2 line-clamp-2">{story.title}</h3>
                          <p className="text-sm text-muted-foreground mb-4">{t("Yazar: ")}<span className="text-foreground">{story.authorName}</span></p>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground">
                          <span className="flex items-center gap-1"><MessageSquare className="w-4 h-4" /> {story.commentCount}</span>
                           <span className="flex items-center gap-1"><TrendingUp className="w-4 h-4" /> {Math.round(story.engagementScore)}{t(" Puan")}</span>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </section>

        {/* Genres */}
        <section className="mb-16">
          <h2 className="text-2xl font-bold font-serif mb-6">{t("Kategoriler")}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {GENRES.map(genre => (
              <Link
                key={genre}
                href={`/discover?genre=${encodeURIComponent(genre)}`}
                aria-label={`${translateGenre(locale, genre)} hikâyelerini keşfet`}
                className="group relative isolate flex aspect-[1.65] items-end overflow-hidden rounded-xl border border-border/50 bg-muted shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <img
                  src={GENRE_PHOTOS[genre] ?? GENRE_PHOTOS.Fantastik}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 z-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                <span className="relative z-20 p-3 text-sm font-semibold text-white drop-shadow-md">
                  {translateGenre(locale, genre)}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Discover Feed */}
        <section>
          <div className="flex items-center gap-2 mb-6">
            <Clock className="text-secondary w-5 h-5" />
            <h2 className="text-2xl font-bold font-serif">{t("Yeni Eklenenler")}</h2>
          </div>
          
          {discoverLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-64 rounded-xl" />)}
            </div>
          ) : discoverError || !discoverStories.length ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground gap-3">
              <BookOpen className="w-10 h-10 opacity-20" />
              <p className="text-sm">
                {discoverError ? t("Hikayeler yüklenemedi. Lütfen sayfayı yenile.") : t("Henüz yayınlanmış hikaye yok.")}
              </p>
              {!discoverError && (
                <Link href="/write">
                  <button className="flex items-center gap-2 mt-2 px-5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm transition-all hover:shadow-[0_0_14px_hsl(var(--primary)/0.3)]">
                    <Pen className="w-4 h-4" /> {t("İlk Hikayeyi Sen Yaz")}
                  </button>
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {discoverStories.map((story, i) => (
                <motion.div
                  key={story.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.05 }}
                >
                  <Link href={`/story/${story.id}`}>
                    <Card className="h-full overflow-hidden hover:border-secondary/50 transition-all hover:shadow-[0_0_15px_hsl(var(--secondary)/0.15)] group cursor-pointer border-border/50">
                      <div className="aspect-[3/4] bg-muted relative overflow-hidden">
                        <AudioBadge storyId={story.id} />
                        {story.coverUrl ? (
                          <img src={story.coverUrl} alt={story.title} className="object-cover w-full h-full group-hover:scale-105 transition-transform duration-500" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-card">
                            <span className="font-serif text-3xl font-bold text-muted-foreground/30">{story.title.charAt(0)}</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent opacity-60 group-hover:opacity-80 transition-opacity" />
                        <div className="absolute bottom-4 left-4 right-4">
                          <Badge variant="secondary" className="mb-2 bg-background/50 backdrop-blur text-xs">{translateGenre(locale, story.genre)}</Badge>
                          <h3 className="font-bold font-serif leading-tight text-lg shadow-sm">{story.title}</h3>
                        </div>
                      </div>
                    </Card>
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </section>

      </div>
    </AppLayout>
  );
}
