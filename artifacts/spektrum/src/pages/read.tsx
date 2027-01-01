import { chapterBlocks, chapterImageUrl } from "@/lib/chapter-images";
import { getChapterContent, getChapterLikeInfo, getMe, setChapterLike, unlockChapter } from "@/lib/monetization";
import { AppLayout } from "@/components/layout/AppLayout";
import { useParams, Link, useLocation } from "wouter";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, MessageSquare, Heart, Send, X, List, Flag, UserPlus, UserCheck, BookOpen } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
  getStory, getChapter, getChaptersByStory, getInlineComments,
  addInlineComment, likeInlineComment, incrementUserReadCount, incrementChapterReadCount, incrementStoryReadCount,
  createNotification, reportContent, followUser, unfollowUser, isFollowingUser,
  Story, Chapter, InlineComment
} from "@/lib/firestore-service";
import { useToast } from "@/hooks/use-toast";
import { useReadingAnalytics } from "@/hooks/use-reading-analytics";
import { useLocale } from "@/contexts/LocaleContext";
import ChapterAudioSection from "@/components/ChapterAudioSection";

interface CommentThreadProps {
  paragraphIndex: number;
  paragraphAnchor: string;
  storyId: string;
  chapterId: string;
  comments: InlineComment[];
  onClose: () => void;
  onAddComment: (text: string, paragraphIndex: number, paragraphAnchor: string) => Promise<void>;
  onLike: (commentId: string, liked: boolean) => void;
  onReport: (commentId: string) => void;
  userId?: string;
}

function CommentThread({ paragraphIndex, paragraphAnchor, storyId: _storyId, chapterId: _chapterId, comments, onClose, onAddComment, onLike, onReport, userId }: CommentThreadProps) {
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { t, locale } = useLocale();

  // Anchor metin eşleşmesi öncelikli; eski yorumlar index ile eşleşir
  const threadComments = comments.filter(c =>
    c.paragraphAnchor ? c.paragraphAnchor === paragraphAnchor : c.paragraphIndex === paragraphIndex
  );

  const handleSubmit = async () => {
    if (!text.trim() || submitting) return;
    setSubmitting(true);
    await onAddComment(text.trim(), paragraphIndex, paragraphAnchor);
    setText("");
    setSubmitting(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95, y: 10 }}
      className="absolute left-0 right-0 mt-2 z-20 bg-card border border-border rounded-xl shadow-2xl shadow-primary/10 p-4"
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold text-primary">{t("Satır Arası Yorumlar")}</span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors" data-testid="button-close-thread">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3 max-h-60 overflow-y-auto mb-3">
        {threadComments.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-2">{t("İlk yorumu sen yap!")}</p>
        )}
        {threadComments.map(c => (
          <div key={c.id} className="flex gap-2">
            <div className="w-6 h-6 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-bold text-primary shrink-0">
              {c.authorName.charAt(0)}
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-semibold">{c.authorName}</span>
                {userId && userId !== c.authorId && (
                  <button
                    onClick={() => onReport(c.id)}
                    className="text-muted-foreground/50 hover:text-red-400 transition-colors"
                    title="Yorumu bildir"
                  >
                    <Flag className="w-3 h-3" />
                  </button>
                )}
              </div>
              <time className="block text-[11px] text-muted-foreground mb-1">
                {c.createdAt?.toDate
                  ? c.createdAt.toDate().toLocaleString(locale === "tr" ? "tr-TR" : "en-US", { dateStyle: "short", timeStyle: "short" })
                  : ""}
              </time>
              <p className="text-sm text-foreground/90">{c.text}</p>
              <button
                onClick={() => onLike(c.id, !c.likedBy?.includes(userId || ""))}
                className={`flex items-center gap-1 text-xs mt-1 transition-colors ${c.likedBy?.includes(userId || "") ? "text-pink-400" : "text-muted-foreground hover:text-pink-400"}`}
                data-testid={`button-like-comment-${c.id}`}
              >
                <Heart className={`w-3 h-3 ${c.likedBy?.includes(userId || "") ? "fill-pink-400" : ""}`} /> {c.likeCount}
              </button>
            </div>
          </div>
        ))}
      </div>

      {userId && (
        <div className="flex gap-2">
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSubmit()}
            placeholder="Yorumunu yaz..."
            className="flex-1 bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            data-testid="input-comment"
          />
          <button
            onClick={handleSubmit}
            disabled={!text.trim() || submitting}
            className="px-3 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50"
            data-testid="button-submit-comment"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      )}
      {!userId && <p className="text-xs text-muted-foreground text-center">{t("Yorum yapmak için")} <Link href="/auth" className="text-primary hover:underline">{t("giriş yap")}</Link>.</p>}
    </motion.div>
  );
}

export default function ReadPage() {
  const { t } = useLocale();
  const { storyId, chapterId } = useParams<{ storyId: string; chapterId: string }>();
  const [, setLocation] = useLocation();
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [story, setStory] = useState<Story | null>(null);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [allChapters, setAllChapters] = useState<Chapter[]>([]);
  const [lock, setLock] = useState<{ price: number | null; balance: number | null } | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [reload, setReload] = useState(0);
  const [comments, setComments] = useState<InlineComment[]>([]);
  const [chapterLikeCount, setChapterLikeCount] = useState(0);
  const [chapterLiked, setChapterLiked] = useState(false);
  const [chapterLikePending, setChapterLikePending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [openThread, setOpenThread] = useState<number | null>(null);
  const [showToc, setShowToc] = useState(false);
  const readingContentRef = useReadingAnalytics(
    storyId, chapterId,
    !loading && !!chapter && chapter.id === chapterId && chapter.status === "published"
      && !!story && ["published", "completed"].includes(story.status) && story.authorId !== user?.uid,
    openThread !== null || showToc,
  );
  const [isFollowing, setIsFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  // Font boyutu localStorage'de korunuyor — bölümler arası kaybolmaz
  const [fontSize, setFontSize] = useState(() => {
    const saved = localStorage.getItem("spektrum_font_size");
    return saved ? Number(saved) : 18;
  });
  const isReviewPreview = !!chapter && (
    chapter.status !== "published" || !["published", "completed"].includes(story?.status ?? "")
  );

  // Font boyutu değişince localStorage'e kaydet
  useEffect(() => {
    localStorage.setItem("spektrum_font_size", String(fontSize));
  }, [fontSize]);

  // Yazar takip durumu
  useEffect(() => {
    if (!user || !story) return;
    if (user.uid === story.authorId) return;
    isFollowingUser(user.uid, story.authorId).then(setIsFollowing).catch(() => {});
  }, [user?.uid, story?.authorId]);

  useEffect(() => {
    if (!storyId || !chapterId) return;
    let active = true;
    setLoading(true);
    setChapterLikeCount(0);
    setChapterLiked(false);
    // Kritik: hikaye + bölüm birlikte yükle. Diğerleri başarısız olsa sayfa çökmez.
    Promise.all([
      getStory(storyId),
      getChapter(chapterId),
    ]).then(async ([s, ch]) => {
      // Güvenlik: taslak/reddedilen bölüm yalnızca yazar ve moderatör/admin görebilir
      if (ch && ch.status !== "published"
          && user?.uid !== s?.authorId
          && profile?.role !== "moderator"
          && profile?.role !== "admin") {
        setLocation(`/story/${storyId}`);
        return;
      }
      let visible = ch;
      let nextLock: { price: number | null; balance: number | null } | null = null;
      if (ch?.isPaid) {
        try {
          const access = await getChapterContent(chapterId);
          if (access.content) visible = { ...ch, content: access.content };
          else if (access.locked) {
            const balance = user ? await getMe().then(me => me.wallet.purchased + me.wallet.earned).catch(() => null) : null;
            nextLock = { price: access.price ?? null, balance };
          }
        } catch {
          nextLock = { price: null, balance: null };
        }
      }
      setLock(nextLock);
      setStory(s);
      setChapter(visible);
      setLoading(false);
      setChapterLikeCount(ch?.likeCount ?? 0);
      if (ch?.status === "published" && ["published", "completed"].includes(s?.status ?? "")) {
        getChapterLikeInfo(chapterId).then(result => {
          if (!active) return;
          setChapterLikeCount(result.likeCount);
          setChapterLiked(result.isLiked);
        }).catch(() => {});
      }
      // Firestore kuralı isSignedIn() gerektiriyor; kullanıcı yokken
      // sessionStorage anahtarını YAZMA — auth yüklenince tekrar dener.
      if (user && ch?.status === "published" && (s?.status === "published" || s?.status === "completed")) {
        const sessionKey = `spektrum_read_${chapterId}`;
        if (!sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, "1");
          incrementChapterReadCount(chapterId).catch(e => console.error("[readCount] chapter:", e));
          incrementStoryReadCount(storyId).catch(e => console.error("[readCount] story:", e));
          incrementUserReadCount(user.uid).catch(e => console.error("[readCount] user:", e));
        }
      }
      // İkincil veriler — hata olsa sayfa çökmez
      const canReviewUnpublished = !!s && !!user && (
        user.uid === s.authorId || profile?.role === "moderator" || profile?.role === "admin"
      );
      getChaptersByStory(storyId, !canReviewUnpublished)
        .then(allCh => setAllChapters(allCh.filter(c =>
          canReviewUnpublished || c.status === "published" || c.id === chapterId
        )))
        .catch(() => {});
      if (ch?.status === "published" && (s?.status === "published" || s?.status === "completed")) {
        getInlineComments(chapterId)
          .then(cmts => setComments(cmts))
          .catch(() => {});
      } else {
        setComments([]);
      }
    }).catch(() => setLoading(false));
    return () => { active = false; };
  }, [storyId, chapterId, user?.uid, profile?.role, reload]);

  const unlock = async () => {
    if (!user) { setLocation("/auth"); return; }
    if (!chapterId || lock?.price == null) { setReload(value => value + 1); return; }
    if (lock.balance != null && lock.balance < lock.price) { setLocation("/jetonlar"); return; }
    setUnlocking(true);
    try {
      await unlockChapter(chapterId, lock.price);
    } catch (error) {
      toast({ title: "Bölüm açılamadı", description: (error as Error).message, variant: "destructive" });
    }
    setUnlocking(false);
    setReload(value => value + 1);
  };

  const blocks = chapterBlocks(chapter?.content ?? "");
  const paragraphs = blocks.flatMap(block => block.type === "text" ? [block.text] : []);

  // Paragraf anchor'ı: ilk 60 karakter
  const getParagraphAnchor = (para: string) => para.trim().slice(0, 60);

  // Anchor eşleşmesi öncelikli, yoksa index
  const commentCountForParagraph = (idx: number) => {
    const anchor = paragraphs[idx] ? getParagraphAnchor(paragraphs[idx]) : "";
    return comments.filter(c =>
      c.paragraphAnchor ? c.paragraphAnchor === anchor : c.paragraphIndex === idx
    ).length;
  };

  const handleAddComment = async (text: string, paragraphIndex: number, paragraphAnchor: string) => {
    if (!user || !profile || !storyId || !chapterId) return;
    if (profile.banned) {
      toast({ title: "Hesabın askıya alındı", description: profile.banReason || "Askıya alınan hesaplar yorum gönderemez.", variant: "destructive" });
      return;
    }
    try {
      await addInlineComment({ storyId, chapterId, paragraphIndex, paragraphAnchor, authorId: user.uid, authorName: profile.displayName, authorAvatar: profile.avatarUrl, text });
      const updated = await getInlineComments(chapterId);
      setComments(updated);
      if (story && story.authorId !== user.uid) {
        createNotification({
          recipientId: story.authorId,
          senderId: user.uid,
          senderName: profile.displayName,
          senderAvatar: profile.avatarUrl ?? "",
          type: "comment",
          storyId: storyId,
          storyTitle: story.title,
        }).catch(() => {});
      }
    } catch {
      toast({ title: t("Yorum gönderilemedi"), description: t("Lütfen tekrar dene."), variant: "destructive" });
    }
  };

  const handleReport = async (commentId: string) => {
    if (!user) { toast({ title: t("Giriş gerekli") }); return; }
    try {
      await reportContent({ reportedId: commentId, reportedType: "comment", reporterId: user.uid, contextId: storyId ?? undefined });
      toast({ title: t("Yorum bildirildi"), description: t("Moderatörler inceleyecek.") });
    } catch {
      toast({ title: "Bildirilemedi", variant: "destructive" });
    }
  };

  const handleFollow = async () => {
    if (!user || !story) return;
    setFollowLoading(true);
    try {
      if (isFollowing) {
        await unfollowUser(user.uid, story.authorId);
        setIsFollowing(false);
      } else {
        await followUser(user.uid, story.authorId);
        setIsFollowing(true);
        if (profile) {
          createNotification({
            recipientId: story.authorId,
            senderId: user.uid,
            senderName: profile.displayName,
            senderAvatar: profile.avatarUrl ?? "",
            type: "follow",
          }).catch(() => {});
        }
      }
    } catch {
      toast({ title: t("İşlem başarısız"), variant: "destructive" });
    } finally {
      setFollowLoading(false);
    }
  };

  const handleLike = async (commentId: string, liked: boolean) => {
    if (!user) { toast({ title: t("Giriş gerekli"), description: t("Beğenmek için giriş yapmalısın.") }); return; }
    await likeInlineComment(commentId, user.uid, liked);
    setComments(prev => prev.map(c => c.id === commentId
      ? { ...c, likeCount: c.likeCount + (liked ? 1 : -1), likedBy: liked ? [...(c.likedBy || []), user.uid] : (c.likedBy || []).filter(id => id !== user.uid) }
      : c
    ));
  };

  const handleChapterLike = async () => {
    if (!user) {
      toast({ title: t("Giriş gerekli"), description: t("Beğenmek için giriş yapmalısın.") });
      return;
    }
    if (!chapter || isReviewPreview || lock || chapterLikePending) return;
    setChapterLikePending(true);
    try {
      const next = await setChapterLike(chapter.id, !chapterLiked);
      setChapterLikeCount(next.likeCount);
      setChapterLiked(next.isLiked);
    } catch {
      toast({ title: t("Beğeni kaydedilemedi"), description: t("Bağlantını kontrol edip tekrar dene."), variant: "destructive" });
    } finally {
      setChapterLikePending(false);
    }
  };

  const currentIndex = allChapters.findIndex(c => c.id === chapterId);
  const prevChapter = currentIndex > 0 ? allChapters[currentIndex - 1] : null;
  const nextChapter = currentIndex < allChapters.length - 1 ? allChapters[currentIndex + 1] : null;

  if (loading) {
    return (
      <AppLayout>
        <div className="max-w-2xl mx-auto px-4 py-10">
          <Skeleton className="h-8 w-48 mb-6" />
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-4 rounded mb-3" />)}
        </div>
      </AppLayout>
    );
  }

  if (!chapter) {
    return <AppLayout><div className="text-center py-20 text-muted-foreground">{t("Bölüm bulunamadı.")}</div></AppLayout>;
  }

  return (
    <AppLayout>
      <div className="max-w-2xl mx-auto px-4 py-10">
        {/* Header */}
        <div className="mb-8">
          <Link href={`/story/${storyId}`}>
            <span className="text-sm text-muted-foreground hover:text-primary transition-colors cursor-pointer flex items-center gap-1 mb-2">
              <ChevronLeft className="w-4 h-4" /> {story?.title}
            </span>
          </Link>
          <h1 className="text-2xl font-bold font-serif">{chapter.title}</h1>

          {/* Yazar bilgisi + takip butonu */}
          {story && (
            <div className="flex items-center gap-3 mt-3 mb-1">
              <Link href={`/profile/${story.authorId}`} className="flex items-center gap-2 group">
                <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 overflow-hidden shrink-0">
                  {story.authorAvatar
                    ? <img src={story.authorAvatar} alt={story.authorName} className="w-full h-full object-cover" />
                    : <span className="w-full h-full flex items-center justify-center text-xs font-bold text-primary">{story.authorName.charAt(0)}</span>
                  }
                </div>
                <span className="text-sm font-medium group-hover:text-primary transition-colors">{story.authorName}</span>
              </Link>
              {user && user.uid !== story.authorId && (
                <button
                  onClick={handleFollow}
                  disabled={followLoading}
                  className={`flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border font-medium transition-all ${
                    isFollowing
                      ? "border-border text-muted-foreground hover:border-red-400/50 hover:text-red-400"
                      : "border-primary/40 text-primary bg-primary/5 hover:bg-primary/10"
                  }`}
                >
                  {isFollowing
                    ? <><UserCheck className="w-3.5 h-3.5" /> Takip Ediliyor</>
                    : <><UserPlus className="w-3.5 h-3.5" /> Takip Et</>
                  }
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-3 mt-2 text-sm text-muted-foreground flex-wrap">
            <span>{t("Bölüm")} {chapter.order}</span>
            <span>{chapter.wordCount.toLocaleString("tr-TR")} kelime</span>
            <div className="flex items-center gap-2 ml-auto">
              {!isReviewPreview && !lock && (
                <button
                  onClick={() => void handleChapterLike()}
                  disabled={chapterLikePending}
                  aria-pressed={chapterLiked}
                  aria-label={chapterLiked ? t("Bölüm beğenisini geri al") : t("Bölümü beğen")}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-60 ${chapterLiked ? "border-rose-300/60 text-rose-500 bg-rose-500/5" : "border-border text-muted-foreground hover:text-rose-500 hover:border-rose-300/60"}`}
                  data-testid="button-like-chapter"
                >
                  <Heart className={`w-3.5 h-3.5 ${chapterLiked ? "fill-current" : ""}`} />
                  <span>{chapterLikeCount}</span>
                </button>
              )}
              {/* İçindekiler */}
              <div className="relative">
                <button
                  onClick={() => setShowToc(v => !v)}
                  className="flex items-center gap-1.5 text-xs px-2 py-1 rounded border border-border hover:border-primary/50 transition-colors"
                  title={t("İçindekiler")}
                >
                  <List className="w-3.5 h-3.5" /> {t("İçindekiler")}
                </button>
                <AnimatePresence>
                  {showToc && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="absolute right-0 top-full mt-2 w-64 bg-card border border-border rounded-xl shadow-2xl z-30 max-h-72 overflow-y-auto"
                    >
                      <div className="p-2 space-y-0.5">
                        {allChapters.map((ch, i) => (
                          <Link key={ch.id} href={`/read/${storyId}/${ch.id}`} onClick={() => setShowToc(false)}>
                            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors ${ch.id === chapterId ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted text-foreground/80"}`}>
                              <BookOpen className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{i + 1}. {ch.title}</span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <button onClick={() => setFontSize(f => Math.max(14, f - 2))} className="text-xs px-2 py-1 rounded border border-border hover:border-primary/50 transition-colors">A-</button>
              <button onClick={() => setFontSize(f => Math.min(26, f + 2))} className="text-xs px-2 py-1 rounded border border-border hover:border-primary/50 transition-colors">A+</button>
              {user && story && user.uid !== story.authorId && !isReviewPreview && (
                <button
                  onClick={async () => {
                    if (!chapterId) return;
                    try {
                      await reportContent({ reportedId: chapterId, reportedType: "chapter", reporterId: user.uid, contextId: storyId ?? undefined });
                      toast({ title: t("Bölüm şikayet edildi"), description: t("Moderatörler inceleyecek.") });
                    } catch {
                      toast({ title: t("Şikayet gönderilemedi"), variant: "destructive" });
                    }
                  }}
                  className="text-muted-foreground/50 hover:text-red-400 transition-colors p-1"
                  title={t("Bölümü şikayet et")}
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mb-6">
          {!lock && !isReviewPreview && <ChapterAudioSection key={chapter.id} chapterId={chapter.id} />}
        </div>

        {/* Content with inline comments */}
        <p className="text-xs text-muted-foreground mb-4">
          {isReviewPreview
            ? "Moderatör inceleme önizlemesi. Okuma ve yorum istatistiklerine dahil edilmez."
            : t("Okuma ilerleyişi, hesap bilgisi olmadan yazara toplu oturum istatistiği olarak sunulur.")}
        </p>
        <div ref={readingContentRef} className="space-y-1" onClick={() => setShowToc(false)}>
          {blocks.map((block, position) => {
            if (block.type === "image") return (
              <img key={position} src={chapterImageUrl(block.key)} alt="Bölüm görseli" loading="lazy" className="mx-auto my-3 max-w-full rounded-xl" />
            );
            const { text: para, textIndex: idx } = block;
            const anchor = getParagraphAnchor(para);
            return (
              <div key={idx} className="relative group">
                <div
                  className={`relative py-3 ${isReviewPreview ? "" : "pr-10 cursor-pointer hover:bg-primary/5"} leading-relaxed rounded-lg transition-colors group`}
                  style={{ fontSize: `${fontSize}px` }}
                  onClick={() => !isReviewPreview && setOpenThread(openThread === idx ? null : idx)}
                  data-testid={`paragraph-${idx}`}
                >
                  {para}
                  {!isReviewPreview && (
                    <button className="absolute right-2 top-1/2 -translate-y-1/2 opacity-30 group-hover:opacity-100 transition-opacity flex items-center gap-1 text-xs text-muted-foreground bg-card border border-border rounded-full px-2 py-1 hover:border-primary/50 hover:text-primary">
                      <MessageSquare className="w-3 h-3" />
                      {commentCountForParagraph(idx) > 0 && <span>{commentCountForParagraph(idx)}</span>}
                    </button>
                  )}
                </div>

                {commentCountForParagraph(idx) > 0 && openThread !== idx && (
                  <div className="flex items-center gap-1 text-xs text-primary/60 pl-2 pb-1 cursor-pointer" onClick={() => setOpenThread(idx)}>
                    <MessageSquare className="w-3 h-3" /> {commentCountForParagraph(idx)} yorum
                  </div>
                )}

                <AnimatePresence>
                  {openThread === idx && !isReviewPreview && (
                    <CommentThread
                      paragraphIndex={idx}
                      paragraphAnchor={anchor}
                      storyId={storyId!}
                      chapterId={chapterId!}
                      comments={comments}
                      onClose={() => setOpenThread(null)}
                      onAddComment={handleAddComment}
                      onLike={handleLike}
                      onReport={handleReport}
                      userId={user?.uid}
                    />
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        {lock && (
          <div className="mt-6 p-6 rounded-2xl border border-primary/30 bg-primary/5 text-center space-y-3">
            <p className="font-semibold">🔒 Bu bölümün devamı kilitli</p>
            <p className="text-sm text-muted-foreground">
              {lock.price == null ? "Erişim bilgisi alınamadı."
                : `${lock.price} jetonla kalıcı olarak aç.${lock.balance == null ? "" : ` Bakiyen: ${lock.balance} jeton.`}`}
            </p>
            <button onClick={() => void unlock()} disabled={unlocking} className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60">
              {!user ? "Açmak için giriş yap" : lock.price == null ? "Tekrar dene"
                : lock.balance != null && lock.balance < lock.price ? "Bakiye yetersiz — Jetonlarım" : unlocking ? "Açılıyor..." : `${lock.price} jetonla aç`}
            </button>
          </div>
        )}

        {/* Chapter nav */}
        <div className="flex items-center justify-between mt-16 pt-8 border-t border-border">
          {prevChapter ? (
            <Link href={`/read/${storyId}/${prevChapter.id}`}>
              <button className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border hover:border-primary/50 text-sm transition-colors" data-testid="button-prev-chapter">
                <ChevronLeft className="w-4 h-4" /> {t("Önceki Bölüm")}
              </button>
            </Link>
          ) : <div />}
          {nextChapter ? (
            <Link href={`/read/${storyId}/${nextChapter.id}`}>
              <button className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm transition-all hover:shadow-[0_0_16px_hsl(var(--primary)/0.4)]" data-testid="button-next-chapter">
                {t("Sonraki Bölüm")} <ChevronRight className="w-4 h-4" />
              </button>
            </Link>
          ) : (
            <div className="flex items-center gap-3 flex-wrap justify-end">
              <Link href={`/story/${storyId}`}>
                <button className="px-4 py-2 rounded-xl border border-border hover:border-primary/50 text-sm transition-colors">{t("Hikayeye Dön")}</button>
              </Link>
            </div>
          )}
        </div>

        {/* Son bölüm tebrik mesajı */}
        {!nextChapter && (
          <div className="mt-8 p-5 rounded-2xl border border-primary/20 bg-primary/5 text-center space-y-2">
            <p className="text-lg font-serif font-semibold">🎉 {t("Hikayenin sonuna ulaştın!")}</p>
            <p className="text-sm text-muted-foreground">{t("Bu hikayeyi beğendiysen yazarı takip etmeyi unutma.")}</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
