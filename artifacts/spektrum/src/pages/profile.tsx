import { AppLayout } from "@/components/layout/AppLayout";
import { useParams, Link, useLocation } from "wouter";
import { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Timestamp } from "firebase/firestore";
import {
  BookOpen, Users, Edit3, Instagram, Globe, Camera,
  MessageSquarePlus, Check, Trash2, Send, X, Pencil, ExternalLink, Bookmark, Flag, Ban, ShieldOff, AlertTriangle, Share2
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { qaErrorMessage } from "@/lib/anonymous-qa";
import { questionInvitationUrl, shareQuestionInvitation, shareQuestionCard } from "@/lib/qa-sharing";
import { useAuth } from "@/contexts/AuthContext";
import { watchUserProfile, updateUserProfile, ensureUserProfile, deleteAccount, UserProfile } from "@/lib/auth-service";
import {
  getStoriesByAuthor, Story,
  listenAnsweredQuestions, listenUnansweredQuestions, sendAnonymousQuestion, answerQuestion, deleteQuestion, AnonymousQuestion,
  getOrCreateConversation,
  followUser, unfollowUser, isFollowingUser,
  getFollowers, getFollowing,
  getBookmarkedStories, createNotification, reportContent,
  blockUser, unblockUser, isUserBlocked,
} from "@/lib/firestore-service";
import { uploadUserAvatar, uploadUserCover } from "@/lib/storage-service";
import { getProfileSaveError } from "@/lib/profile-upload-error";
import { moderateText } from "@/lib/moderation-service";
import { useToast } from "@/hooks/use-toast";

// ─── BADGES ──────────────────────────────────────────────────────────────────

const BADGE_DEFS = [
  // Yazarlık rozetleri
  { id: "author", emoji: "✍️", label: "Hikayeci", desc: "İlk hikayesini yayınladı", condition: (p: UserProfile) => (p.storyCount ?? 0) >= 1 },
  { id: "ink_master", emoji: "🖋️", label: "Mürekkep Ustası", desc: "5+ hikaye yazdı", condition: (p: UserProfile) => (p.storyCount ?? 0) >= 5 },
  // Okuma rozetleri
  { id: "bookworm", emoji: "📚", label: "Kitap Kurdu", desc: "10+ hikaye okudu", condition: (p: UserProfile) => (p.readCount ?? 0) >= 10 },
  // Takipçi rozetleri — kademeli
  { id: "rising", emoji: "🌱", label: "Yükselen", desc: "50+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 50 },
  { id: "shining", emoji: "💫", label: "Parlayan", desc: "200+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 200 },
  { id: "popular", emoji: "🔥", label: "Popüler", desc: "1.000+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 1000 },
  { id: "celebrated", emoji: "⭐", label: "Ünlü", desc: "5.000+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 5000 },
  { id: "icon", emoji: "💎", label: "İkon", desc: "10.000+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 10000 },
  { id: "elite", emoji: "👑", label: "Elit", desc: "50.000+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 50000 },
  { id: "legend", emoji: "🏆", label: "Efsane", desc: "100.000+ takipçi", condition: (p: UserProfile) => (p.followerCount ?? 0) >= 100000 },
];

function getBadges(profile: UserProfile) {
  return BADGE_DEFS.filter(b => b.condition(profile));
}

// ─── EDIT PROFILE PANEL ───────────────────────────────────────────────────────

interface EditPanelProps {
  profile: UserProfile;
  onSave: (updated: UserProfile) => void;
  onClose: () => void;
}

function EditPanel({ profile, onSave, onClose }: EditPanelProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    displayName: profile.displayName || "",
    bio: profile.bio || "",
    instagram: profile.instagram || "",
    tiktok: profile.tiktok || "",
    website: profile.website || "",
    pinterest: profile.pinterest || "",
    snapchat: profile.snapchat || "",
  });
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState(profile.avatarUrl || "");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState(profile.coverUrl || "");
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (avatarPreview.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (coverPreview.startsWith("blob:")) URL.revokeObjectURL(coverPreview);
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      let avatarUrl = profile.avatarUrl;
      let coverUrl = profile.coverUrl;
      if (avatarFile) avatarUrl = await uploadUserAvatar(user.uid, avatarFile);
      if (coverFile) coverUrl = await uploadUserCover(user.uid, coverFile);

      const stripHandle = (v: string) => v.trim().replace(/^@+/, "").trim();
      const sanitized = {
        instagram: stripHandle(form.instagram),
        tiktok: stripHandle(form.tiktok),
        pinterest: stripHandle(form.pinterest),
        snapchat: stripHandle(form.snapchat),
        website: form.website.trim(),
      };
      const updated = { ...form, ...sanitized, avatarUrl, coverUrl };
      await updateUserProfile(user.uid, updated);
      onSave({ ...profile, ...updated });
      toast({ title: "Profil güncellendi!" });
      onClose();
    } catch (err: unknown) {
      toast({
        title: "Profil kaydedilemedi",
        description: getProfileSaveError(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
        className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border sticky top-0 bg-card z-10">
          <h2 className="font-bold text-lg font-serif">Profili Düzenle</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-6 space-y-5">
          {/* Cover Photo */}
          <div>
            <label className="text-sm font-medium text-muted-foreground mb-2 block">Kapak Fotoğrafı</label>
            <div
              className="relative h-32 rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 border border-border overflow-hidden cursor-pointer group"
              onClick={() => coverInputRef.current?.click()}
            >
              {coverPreview && <img src={coverPreview} alt="Kapak" className="w-full h-full object-cover" />}
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="w-6 h-6 text-white" />
                <span className="text-white text-sm ml-2">Değiştir</span>
              </div>
            </div>
            <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverChange} />
          </div>

          {/* Avatar */}
          <div>
            <label className="text-sm font-medium text-muted-foreground mb-2 block">Profil Fotoğrafı</label>
            <div className="flex items-center gap-4">
              <div
                className="relative w-20 h-20 rounded-2xl bg-primary/10 border-2 border-border overflow-hidden cursor-pointer group flex-shrink-0"
                onClick={() => avatarInputRef.current?.click()}
              >
                {avatarPreview
                  ? <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-2xl font-bold text-primary">{form.displayName.charAt(0)}</div>
                }
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Camera className="w-5 h-5 text-white" />
                </div>
              </div>
              <button onClick={() => avatarInputRef.current?.click()} className="text-sm text-primary hover:underline">
                Fotoğraf Seç
              </button>
              <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
            </div>
          </div>

          {/* Display Name */}
          <div>
            <label className="text-sm font-medium text-muted-foreground mb-1 block">Kullanıcı Adı</label>
            <input value={form.displayName} onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))}
              className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
          </div>

          {/* Bio */}
          <div>
            <label className="text-sm font-medium text-muted-foreground mb-1 block">Hakkında</label>
            <textarea value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
              placeholder="Kendinden biraz bahset..." rows={3} maxLength={300}
              className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>

          {/* Social Links */}
          <div className="space-y-3">
            <label className="text-sm font-medium text-muted-foreground block">Sosyal Medya</label>
            <div className="flex items-center gap-3">
              <Instagram className="w-4 h-4 text-pink-400 shrink-0" />
              <input value={form.instagram} onChange={e => setForm(f => ({ ...f, instagram: e.target.value }))}
                placeholder="instagram.com/kullanici" 
                className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[15px] shrink-0">🎵</span>
              <input value={form.tiktok} onChange={e => setForm(f => ({ ...f, tiktok: e.target.value }))}
                placeholder="tiktok.com/@kullanici"
                className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[15px] shrink-0">📌</span>
              <input value={form.pinterest} onChange={e => setForm(f => ({ ...f, pinterest: e.target.value }))}
                placeholder="pinterest.com/kullanici"
                className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[15px] shrink-0">👻</span>
              <input value={form.snapchat} onChange={e => setForm(f => ({ ...f, snapchat: e.target.value }))}
                placeholder="snapchat.com/add/kullanici"
                className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex items-center gap-3">
              <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
              <input value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))}
                placeholder="https://websiteniz.com"
                className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>
        </div>

        <div className="px-6 pb-6 flex gap-3">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-border text-sm hover:bg-muted transition-colors">İptal</button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-all disabled:opacity-60">
            {saving ? "Kaydediliyor..." : "Kaydet"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── ANONYMOUS Q&A ────────────────────────────────────────────────────────────

function QASection({ profile, isOwner }: { profile: UserProfile; isOwner: boolean }) {
  const { locale } = useLocale();
  const { user } = useAuth();
  const { toast } = useToast();
  const [answered, setAnswered] = useState<AnonymousQuestion[]>([]);
  const [pending, setPending] = useState<AnonymousQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [answerText, setAnswerText] = useState<Record<string, string>>({});
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [qaError, setQaError] = useState("");
  const [sharingId, setSharingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true); setAnswered([]); setPending([]); setQaError("");
    setQuestion(""); setAnswerText({}); setAnsweringId(null);
    let unsubAnswered: (() => void) | null = null;
    let unsubPending: (() => void) | null = null;
    let answeredReady = false;
    let pendingReady = !isOwner;

    const checkReady = () => { if (answeredReady && pendingReady) setLoading(false); };

    const onError = (error: Error) => { setQaError(error.message); setLoading(false); };
    unsubAnswered = listenAnsweredQuestions(profile.uid, list => {
      setAnswered(list);
      answeredReady = true;
      checkReady();
    }, onError);

    if (isOwner) {
      unsubPending = listenUnansweredQuestions(profile.uid, list => {
        setPending(list);
        pendingReady = true;
        checkReady();
      }, onError);
    }

    return () => {
      unsubAnswered?.();
      unsubPending?.();
    };
  }, [profile.uid, isOwner]);

  const handleSend = async () => {
    if (!question.trim() || sending) return;
    setSending(true);
    try {
      await sendAnonymousQuestion(profile.uid, question.trim());
      setQuestion("");
      toast({ title: "Soru gönderildi!", description: "Yanıtlandığında profilinde görünecek." });
    } catch (error) {
      toast({ title: "Soru gönderilemedi", description: qaErrorMessage(error), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const handleAnswer = async (qid: string) => {
    const ans = answerText[qid];
    if (!ans?.trim()) return;
    try {
      await answerQuestion(qid, ans.trim());
      setAnsweringId(null);
      toast({ title: "Yanıtlandı!" });
    } catch (error) {
      toast({ title: "Yanıt gönderilemedi", description: qaErrorMessage(error), variant: "destructive" });
    }
  };

  const handleDelete = async (qid: string, isPending: boolean) => {
    try {
      await deleteQuestion(qid);
      if (isPending) setPending(prev => prev.filter(p => p.id !== qid));
      else setAnswered(prev => prev.filter(a => a.id !== qid));
    } catch (error) {
      toast({ title: "Soru silinemedi", description: qaErrorMessage(error), variant: "destructive" });
    }
  };

  if (loading) return <div className="py-8 flex justify-center"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-6">
      {qaError && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{qaError}</p>}
      {isOwner && <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5 space-y-3">
        <h3 className="font-semibold">Sosyal medyadan anonim soru topla</h3>
        <p className="text-sm text-muted-foreground">Bağlantını Instagram veya Snapchat’te paylaş. Sorular buraya gelir; cevapladıklarını görsel kart olarak paylaşabilirsin. Uygulama seçenekleri cihazının paylaşım menüsüne bağlıdır; doğrudan Story paylaşımı garanti değildir. Görseldeki adres tıklanmaz; soru bağlantını ayrıca ekle.</p>
        <input aria-label="Anonim soru bağlantın" readOnly value={questionInvitationUrl(profile.uid)} className="w-full rounded-lg border border-border bg-background p-2 text-sm" onFocus={e => e.target.select()} />
        <button data-testid="qa-share-invitation" className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={async () => {
          try { const result = await shareQuestionInvitation(profile.uid, profile.displayName, locale); if (result) toast({ title: result }); }
          catch (error) { toast({ title: "Bağlantı paylaşılamadı", description: qaErrorMessage(error), variant: "destructive" }); }
        }}><Share2 className="h-4 w-4" /> Soru bağlantımı paylaş</button>
      </div>}
      {/* Send question box (not shown to owner) */}
      {!isOwner && (
        <div className="bg-gradient-to-br from-primary/5 to-secondary/5 border border-primary/20 rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquarePlus className="w-5 h-5 text-primary" />
            <span className="font-semibold text-sm">Anonim Soru Sor</span>
            <span className="text-xs text-muted-foreground ml-auto">Gönderen gösterilmez</span>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Kimliğin güvenlik için sistemde tutulur; soruyu alan kişiye veya paylaşımı görenlere gösterilmez. Sorun ve cevabı herkese açık paylaşılabilir.</p>
          <textarea
            value={question}
            onChange={e => setQuestion(e.target.value)}
            placeholder="Aklındaki soruyu yaz..."
            rows={3}
            maxLength={280}
            className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none mb-3"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{question.length}/280</span>
            <button onClick={handleSend} disabled={sending || !question.trim()}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-all disabled:opacity-50">
              <Send className="w-3.5 h-3.5" />
              {sending ? "Gönderiliyor..." : "Gönder"}
            </button>
          </div>
        </div>
      )}

      {/* Pending (only owner sees) */}
      {isOwner && pending.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            Yanıt Bekleyen ({pending.length})
          </h3>
          <div className="space-y-3">
            {pending.map(q => (
              <div key={q.id} className="border border-amber-500/20 bg-amber-500/5 rounded-2xl p-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <p className="text-sm font-medium">{q.question}</p>
                  <button onClick={() => handleDelete(q.id, true)} className="text-muted-foreground hover:text-destructive shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {answeringId === q.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={answerText[q.id] || ""}
                      onChange={e => setAnswerText(prev => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder="Yanıtını yaz..."
                      rows={2}
                      maxLength={1000}
                      className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                    />
                    <div className="flex gap-2">
                      <button onClick={() => handleAnswer(q.id)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold">
                        <Check className="w-3 h-3" /> Yanıtla
                      </button>
                      <button onClick={() => setAnsweringId(null)} className="px-3 py-1.5 rounded-lg border border-border text-xs">İptal</button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => setAnsweringId(q.id)}
                    className="text-xs text-primary hover:underline flex items-center gap-1">
                    <Pencil className="w-3 h-3" /> Yanıtla
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Answered Q&As */}
      {answered.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-border rounded-2xl">
          <MessageSquarePlus className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
          <p className="text-muted-foreground text-sm">Henüz yanıtlanmış soru yok.</p>
          {!isOwner && <p className="text-muted-foreground text-xs mt-1">İlk soruyu sormak için yukarıdaki kutuyu kullan.</p>}
        </div>
      ) : (
        <div className="space-y-4">
          {answered.map(q => (
            <motion.div key={q.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              className="border border-border rounded-2xl overflow-hidden">
              <div className="bg-muted/30 px-5 py-3">
                <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{q.question}</p>
              </div>
              <div className="px-5 py-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm whitespace-pre-wrap break-words">{q.answer}</p>
                  {isOwner && <button disabled={sharingId !== null} data-testid={`qa-share-card-${q.id}`} className="mt-3 flex items-center gap-2 text-xs text-primary disabled:opacity-50" onClick={async () => {
                    setSharingId(q.id);
                    try { const result = await shareQuestionCard(q, profile.displayName, locale); if (result) toast({ title: result }); }
                    catch (error) { toast({ title: "Kart paylaşılamadı", description: qaErrorMessage(error), variant: "destructive" }); }
                    finally { setSharingId(null); }
                  }}><Share2 className="h-3.5 w-3.5" />{sharingId === q.id ? "Kart hazırlanıyor…" : "Kartı paylaş / PNG indir"}</button>}
                </div>
                {isOwner && (
                  <button onClick={() => handleDelete(q.id, false)} className="text-muted-foreground hover:text-destructive shrink-0 mt-0.5">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── FOLLOW LIST MODAL ────────────────────────────────────────────────────────

function FollowListModal({ uid, type, onClose }: { uid: string; type: "followers" | "following"; onClose: () => void }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fn = type === "followers" ? getFollowers : getFollowing;
    fn(uid).then(setUsers).catch(() => {}).finally(() => setLoading(false));
  }, [uid, type]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
        className="w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl overflow-hidden max-h-[70vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border sticky top-0 bg-card">
          <h2 className="font-bold text-base">{type === "followers" ? "Takipçiler" : "Takip Edilenler"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto flex-1 p-3">
          {loading ? (
            <div className="flex justify-center py-10">
              <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : users.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground text-sm">
              {type === "followers" ? "Henüz takipçi yok." : "Henüz kimse takip edilmiyor."}
            </div>
          ) : (
            <div className="space-y-1">
              {users.map(u => (
                <Link key={u.uid} href={`/profile/${u.uid}`} onClick={onClose}>
                  <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted transition-colors cursor-pointer">
                    <div className="w-9 h-9 rounded-full bg-primary/10 border border-primary/20 overflow-hidden shrink-0">
                      {u.avatarUrl
                        ? <img src={u.avatarUrl} alt={u.displayName} className="w-full h-full object-cover" />
                        : <div className="w-full h-full flex items-center justify-center text-sm font-bold text-primary">{u.displayName?.charAt(0) || "?"}</div>
                      }
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{u.displayName}</p>
                      {u.bio && <p className="text-xs text-muted-foreground truncate">{u.bio}</p>}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── MAIN PROFILE PAGE ────────────────────────────────────────────────────────

import { useLocale } from "@/contexts/LocaleContext";

export default function ProfilePage() {
  const { t } = useLocale();
  const { uid } = useParams<{ uid: string }>();
  const [, setLocation] = useLocation();
  const { user, profile: myProfile, loading: authLoading, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [messaging, setMessaging] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"stories" | "qa" | "bookmarks">("stories");
  const [bookmarkedStories, setBookmarkedStories] = useState<Story[]>([]);
  const [bookmarksLoading, setBookmarksLoading] = useState(false);
  const [bookmarksKey, setBookmarksKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);

  const isOwner = user?.uid === uid;
  const [following, setFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [followListModal, setFollowListModal] = useState<"followers" | "following" | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [deleteModal, setDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const needsDeletePassword = user?.providerData.some(provider => provider.providerId === "password") ?? false;
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!uid || authLoading) return;
    setLoading(true);
    setProfile(null);
    setProfileLoading(true);
    setError(null);
    let active = true;
    const stop = watchUserProfile(uid, p => {
      if (active) { setProfile(p); setProfileLoading(false); setError(null); }
    }, err => {
      if (active) { setError(err.message || "Profil yüklenemedi"); setProfileLoading(false); setLoading(false); }
    });
    const fetch = async () => {
      try {
        if (isOwner && user) await ensureUserProfile(user);
        const s = await getStoriesByAuthor(uid, !isOwner);
        if (active) setStories(s);
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : "Profil yüklenemedi");
      } finally {
        if (active) setLoading(false);
      }
    };
    fetch();
    return () => { active = false; stop(); };
  }, [uid, authLoading, isOwner]);

  useEffect(() => {
    if (!user || !uid || isOwner) return;
    isFollowingUser(user.uid, uid).then(setFollowing).catch(() => {});
    isUserBlocked(user.uid, uid).then(setBlocked).catch(() => {});
  }, [user, uid, isOwner]);

  useEffect(() => {
    if (activeTab !== "bookmarks" || !uid) return;
    setBookmarksLoading(true);
    getBookmarkedStories(uid)
      .then(setBookmarkedStories)
      .catch(() => {})
      .finally(() => setBookmarksLoading(false));
  }, [activeTab, uid, bookmarksKey]);

  const handleFollow = async () => {
    if (!user) { setLocation("/auth"); return; }
    setFollowLoading(true);
    try {
      if (following) {
        await unfollowUser(user.uid, uid);
        setFollowing(false);
      } else {
        await followUser(user.uid, uid);
        setFollowing(true);
        if (myProfile) {
          createNotification({
            recipientId: uid,
            senderId: user.uid,
            senderName: myProfile.displayName,
            senderAvatar: myProfile.avatarUrl ?? "",
            type: "follow",
          }).catch(() => {});
        }
      }
    } catch {
      toast({ title: "Hata", description: "İşlem başarısız.", variant: "destructive" });
    } finally {
      setFollowLoading(false);
    }
  };

  const handleShareProfile = async () => {
    const url = new URL(`${import.meta.env.BASE_URL}profile/${encodeURIComponent(uid)}`, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${profile?.displayName ?? "Yazar"} | SPEKTRUM`,
          text: `${profile?.displayName ?? "Bu yazar"}’ın SPEKTRUM profilini keşfet.`,
          url,
        });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Profil bağlantısı kopyalandı" });
    } catch {
      toast({ title: "Bağlantı kopyalanamadı", description: "Tarayıcının adres çubuğundaki bağlantıyı paylaşabilirsin.", variant: "destructive" });
    }
  };

  const handleMessageUser = async () => {
    if (!user || !myProfile || !profile) return;
    if (blocked) { toast({ title: "Bu kullanıcıyı engelledin", description: "Mesaj atmak için engeli kaldır.", variant: "destructive" }); return; }
    setMessaging(true);
    try {
      const convId = await getOrCreateConversation(
        user.uid,
        uid,
        { [user.uid]: myProfile.displayName, [uid]: profile.displayName },
        { [user.uid]: myProfile.avatarUrl ?? "", [uid]: profile.avatarUrl ?? "" },
      );
      setLocation(`/messages/${convId}`);
    } catch {
      toast({ title: "Hata", description: "Konuşma başlatılamadı.", variant: "destructive" });
    } finally {
      setMessaging(false);
    }
  };

  const handleBlock = async () => {
    if (!user || isOwner) return;
    setBlockLoading(true);
    try {
      if (blocked) {
        await unblockUser(user.uid, uid);
        setBlocked(false);
        toast({ title: `${profile?.displayName} engeli kaldırıldı` });
      } else {
        await blockUser(user.uid, uid);
        setBlocked(true);
        // Engellenince takipten çıkar
        if (following) {
          await unfollowUser(user.uid, uid).catch(() => {});
          setFollowing(false);
        }
        toast({ title: `${profile?.displayName} engellendi`, description: "Bu kullanıcı sana artık DM gönderemez." });
      }
    } catch {
      toast({ title: "İşlem başarısız", variant: "destructive" });
    } finally {
      setBlockLoading(false);
    }
  };

  const handleReportUser = async () => {
    if (!user) { toast({ title: "Giriş gerekli" }); return; }
    if (!profile || isOwner) return;
    try {
      await reportContent({ reportedId: uid, reportedType: "user", reporterId: user.uid });
      toast({ title: "Kullanıcı şikayet edildi", description: "Moderatörler inceleyecek." });
    } catch {
      toast({ title: "Şikayet gönderilemedi", variant: "destructive" });
    }
  };

  const handleDeleteAccount = async () => {
    if (needsDeletePassword && !deletePassword) return;
    setDeleting(true);
    try {
      await deleteAccount(deletePassword);
      toast({ title: "Hesap silindi", description: "Hesabın kalıcı olarak silindi." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Doğrulama başarısız.";
      toast({ title: "Hata", description: msg, variant: "destructive" });
      setDeleting(false);
      setDeletePassword("");
    }
  };

  const handleProfileSave = async (updated: UserProfile) => {
    setProfile(updated);
    await refreshProfile();
  };

  if ((loading || profileLoading || authLoading) && !error) {
    return (
      <AppLayout>
        <div className="max-w-3xl mx-auto px-4 py-10 space-y-4">
          <Skeleton className="h-52 rounded-2xl" />
          <div className="flex items-end gap-4 -mt-10 px-4">
            <Skeleton className="w-24 h-24 rounded-2xl shrink-0" />
            <div className="flex-1 space-y-2 pb-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-64" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
        </div>
      </AppLayout>
    );
  }

  if (error) {
    return (
      <AppLayout>
        <div className="text-center py-20">
          <p className="text-destructive font-medium mb-2">Profil yüklenemedi</p>
          <p className="text-muted-foreground text-sm mb-4">{error}</p>
          <button onClick={() => window.location.reload()} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm">Tekrar Dene</button>
        </div>
      </AppLayout>
    );
  }

  if (!profile) {
    return <AppLayout><div className="text-center py-20 text-muted-foreground">Kullanıcı bulunamadı.</div></AppLayout>;
  }

  const badges = getBadges(profile);

  return (
    <AppLayout>
      {/* Edit Panel */}
      <AnimatePresence>
        {editOpen && (
          <EditPanel
            profile={profile}
            onSave={handleProfileSave}
            onClose={() => setEditOpen(false)}
          />
        )}
        {followListModal && (
          <FollowListModal
            uid={uid}
            type={followListModal}
            onClose={() => setFollowListModal(null)}
          />
        )}
        {deleteModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !deleting && (setDeleteModal(false), setDeletePassword(""))}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-card border border-red-500/30 rounded-2xl p-6 w-full max-w-sm space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-red-400" />
                </div>
                <div>
                  <p className="font-semibold">Hesabı Kalıcı Sil</p>
                  <p className="text-xs text-muted-foreground">Bu işlem geri alınamaz</p>
                </div>
                <button onClick={() => !deleting && (setDeleteModal(false), setDeletePassword(""))} className="ml-auto text-muted-foreground hover:text-foreground">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Hesabınla birlikte tüm hikayeler, yorumlar ve mesajlar kalıcı olarak silinecek.{" "}
                {needsDeletePassword ? "Devam etmek için şifreni gir." : "Devam edersen Google hesabınla doğrulama yapacaksın."}
              </p>
              {needsDeletePassword && <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Şifre</label>
                <input
                  type="password"
                  value={deletePassword}
                  onChange={e => setDeletePassword(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleDeleteAccount()}
                  placeholder="Mevcut şifreni gir"
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-red-500/50"
                  disabled={deleting}
                />
              </div>}
              <div className="flex gap-3">
                <button
                  onClick={() => !deleting && (setDeleteModal(false), setDeletePassword(""))}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-border text-sm font-semibold hover:border-primary/50 transition-colors"
                  disabled={deleting}
                >
                  İptal
                </button>
                <button
                  onClick={handleDeleteAccount}
                  disabled={(needsDeletePassword && !deletePassword) || deleting}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors disabled:opacity-60"
                >
                  {deleting ? "Siliniyor..." : "Hesabı Sil"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-3xl mx-auto px-4 pb-16">

        {/* ── Cover ── */}
        <div className="relative h-52 bg-gradient-to-br from-primary/30 via-secondary/20 to-background border-b border-border overflow-hidden">
          {profile.coverUrl && <img src={profile.coverUrl} alt="Kapak" className="w-full h-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-background/80 via-transparent to-transparent" />
          {isOwner && (
            <button
              onClick={() => setEditOpen(true)}
              className="absolute top-4 right-4 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/50 backdrop-blur border border-white/20 text-white text-xs hover:bg-black/70 transition-colors"
            >
              <Edit3 className="w-3 h-3" /> Profili Düzenle
            </button>
          )}
        </div>

        {/* ── Avatar + Info ── */}
        <div className="px-4 sm:px-6">
          <div className="flex items-end justify-between -mt-12 mb-4">
            <div className="relative">
              <div className="w-24 h-24 rounded-2xl border-4 border-background bg-card overflow-hidden shadow-xl">
                {profile.avatarUrl
                  ? <img src={profile.avatarUrl} alt={profile.displayName} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-3xl font-bold text-primary bg-primary/10">{profile.displayName?.charAt(0) || "?"}</div>
                }
              </div>
            </div>
            {isOwner && (
              <Link href="/write">
                <button className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-all hover:shadow-[0_0_16px_hsl(var(--primary)/0.3)]">
                  <Edit3 className="w-3.5 h-3.5" /> Yaz
                </button>
              </Link>
            )}
            {!isOwner && (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleFollow}
                  disabled={followLoading}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all disabled:opacity-60 ${
                    following
                      ? "bg-card border border-border text-foreground hover:border-destructive/50 hover:text-destructive"
                      : "bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-[0_0_16px_hsl(var(--primary)/0.3)]"
                  }`}
                >
                  {following ? "Takip Ediliyor" : "Takip Et"}
                </button>
                <button
                  onClick={user ? handleMessageUser : () => setLocation("/auth")}
                  disabled={messaging}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-card border border-border text-sm font-semibold hover:border-primary/50 transition-all disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {messaging ? "Açılıyor..." : "Mesaj At"}
                </button>
                {user && (
                  <button
                    onClick={handleBlock}
                    disabled={blockLoading}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-sm font-medium transition-all disabled:opacity-60 ${
                      blocked
                        ? "bg-red-500/10 border-red-500/40 text-red-400 hover:bg-red-500/20"
                        : "bg-card border-border text-muted-foreground/60 hover:text-red-400 hover:border-red-500/30"
                    }`}
                    title={blocked ? "Engeli kaldır" : "Engelle"}
                  >
                    {blocked ? <ShieldOff className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{blocked ? "Engeli Kaldır" : "Engelle"}</span>
                  </button>
                )}
                {user && (
                  <button
                    onClick={handleReportUser}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-card border border-border text-sm text-muted-foreground/60 hover:text-red-400 hover:border-red-500/30 transition-all"
                    title="Kullanıcıyı şikayet et"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Ban Banner */}
          {profile.banned && (
            <div className="mb-4 flex items-center gap-3 px-4 py-3 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400">
              <Ban className="w-5 h-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">Bu hesap askıya alınmıştır</p>
                {profile.banReason && <p className="text-xs text-red-400/70 mt-0.5 truncate">Sebep: {profile.banReason}</p>}
              </div>
            </div>
          )}

          {/* Name + Status */}
          <div className="mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold font-serif">{profile.displayName}</h1>
              {profile.role === "admin" && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-semibold">
                  👑 Admin
                </span>
              )}
              {profile.role === "moderator" && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 border border-primary/30 text-primary text-xs font-semibold">
                  🛡️ Moderatör
                </span>
              )}
            </div>
          </div>

          {/* Bio */}
          {profile.bio && <p className="text-muted-foreground text-sm mb-4 max-w-lg leading-relaxed">{profile.bio}</p>}

          <button
            onClick={handleShareProfile}
            className="inline-flex items-center gap-2 px-4 py-2 mb-4 rounded-xl border border-border text-sm font-semibold hover:border-primary/50 hover:text-primary transition-colors"
            data-testid="button-share-profile"
          >
            <Share2 className="w-4 h-4" /> Profili paylaş
          </button>

          {/* Social Links */}
          {(profile.instagram || profile.tiktok || profile.pinterest || profile.snapchat || profile.website) && (
            <div className="flex items-center gap-3 mb-4 flex-wrap">
              {profile.instagram && (
                <a href={profile.instagram.startsWith("http") ? profile.instagram : `https://instagram.com/${profile.instagram}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-pink-400 transition-colors border border-border hover:border-pink-400/50 rounded-lg px-3 py-1.5">
                  <Instagram className="w-3.5 h-3.5" /> Instagram
                </a>
              )}
              {profile.tiktok && (
                <a href={profile.tiktok.startsWith("http") ? profile.tiktok : `https://tiktok.com/@${profile.tiktok}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors border border-border hover:border-primary/50 rounded-lg px-3 py-1.5">
                  🎵 TikTok
                </a>
              )}
              {profile.pinterest && (
                <a href={profile.pinterest.startsWith("http") ? profile.pinterest : `https://pinterest.com/${profile.pinterest}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-red-400 transition-colors border border-border hover:border-red-400/50 rounded-lg px-3 py-1.5">
                  📌 Pinterest
                </a>
              )}
              {profile.snapchat && (
                <a href={profile.snapchat.startsWith("http") ? profile.snapchat : `https://snapchat.com/add/${profile.snapchat}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-yellow-400 transition-colors border border-border hover:border-yellow-400/50 rounded-lg px-3 py-1.5">
                  👻 Snapchat
                </a>
              )}
              {profile.website && (
                <a href={profile.website.startsWith("http") ? profile.website : `https://${profile.website}`} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-cyan-400 transition-colors border border-border hover:border-cyan-400/50 rounded-lg px-3 py-1.5">
                  <Globe className="w-3.5 h-3.5" /> Website
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* Stats */}
          <div className="flex items-center gap-6 mb-5 text-sm">
            <div className="text-center">
              <p className="font-bold text-lg">{profile.storyCount ?? 0}</p>
              <p className="text-muted-foreground text-xs">Hikaye</p>
            </div>
            <div className="w-px h-8 bg-border" />
            <button
              className="text-center hover:text-primary transition-colors"
              onClick={() => setFollowListModal("followers")}
            >
              <p className="font-bold text-lg">{profile.followerCount ?? 0}</p>
              <p className="text-muted-foreground text-xs hover:text-primary transition-colors">Takipçi</p>
            </button>
            <div className="w-px h-8 bg-border" />
            <button
              className="text-center hover:text-primary transition-colors"
              onClick={() => setFollowListModal("following")}
            >
              <p className="font-bold text-lg">{profile.followingCount ?? 0}</p>
              <p className="text-muted-foreground text-xs hover:text-primary transition-colors">Takip</p>
            </button>
          </div>

          {/* Badges */}
          {badges.length > 0 && (
            <div className="flex items-center gap-2 mb-6 flex-wrap">
              {badges.map(b => (
                <div key={b.id} title={t(b.desc)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-primary/10 to-secondary/10 border border-primary/20 text-xs font-semibold cursor-default">
                  <span>{b.emoji}</span>
                  <span>{t(b.label)}</span>
                </div>
              ))}
            </div>
          )}

          {/* ── Tabs ── */}
          <div className="flex gap-1 border-b border-border mb-6 overflow-x-auto">
            {[
              { key: "stories", label: "Hikayeleri", icon: <BookOpen className="w-4 h-4" /> },
              { key: "qa", label: "Soru & Cevap", icon: <MessageSquarePlus className="w-4 h-4" /> },
              { key: "bookmarks", label: isOwner ? "Favori Kitaplarım" : "Favorileri", icon: <Bookmark className="w-4 h-4" /> },
            ].map(tab => (
              <button key={tab.key}
                onClick={() => {
                  setActiveTab(tab.key as "stories" | "qa" | "bookmarks");
                  if (tab.key === "bookmarks") setBookmarksKey(k => k + 1);
                }}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  activeTab === tab.key
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}>
                {tab.icon} {t(tab.label)}
              </button>
            ))}
          </div>

          {/* ── Stories Tab ── */}
          {activeTab === "stories" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {stories.length === 0 ? (
                <div className="py-16 text-center border border-dashed border-border rounded-2xl">
                  <Users className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="text-muted-foreground">{isOwner ? "Henüz hikaye yazmamışsın." : "Yayınlanmış hikaye yok."}</p>
                  {isOwner && (
                    <Link href="/write">
                      <button className="mt-3 px-5 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                        İlk Hikayeni Yaz
                      </button>
                    </Link>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {stories.map((s, i) => (
                    <motion.div key={s.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                      <div className="group">
                        {/* Kapak — yazar için write sayfasına, diğerleri story sayfasına */}
                        <Link href={isOwner ? `/write/${s.id}` : `/story/${s.id}`}>
                          <div className="aspect-[2/3] rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 border border-border overflow-hidden mb-2 cursor-pointer group-hover:border-primary/50 transition-all group-hover:shadow-[0_0_16px_hsl(var(--primary)/0.2)]">
                            {s.coverUrl && <img src={s.coverUrl} alt={s.title} className="w-full h-full object-cover" />}
                          </div>
                        </Link>
                        <Link href={isOwner ? `/write/${s.id}` : `/story/${s.id}`}>
                          <h3 className="text-sm font-semibold hover:text-primary transition-colors truncate cursor-pointer">{s.title}</h3>
                        </Link>
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          <Badge variant="outline" className="text-xs border-primary/20 text-primary/70">{s.genre}</Badge>
                          {isOwner && s.status === "published" && (
                            <Link href={`/story/${s.id}`}>
                              <span className="text-xs text-primary/60 hover:text-primary cursor-pointer underline underline-offset-2 transition-colors">Oku</span>
                            </Link>
                          )}
                          {isOwner && s.status !== "published" && (
                            <Badge variant="secondary" className="text-xs">
                              {s.status === "draft" ? "Taslak" : s.status === "completed" ? "Tamamlandı" : s.status}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ── Q&A Tab ── */}
          {activeTab === "qa" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <QASection profile={profile} isOwner={isOwner} />
            </motion.div>
          )}

          {/* ── Kaydedilenler Tab ── */}
          {activeTab === "bookmarks" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {bookmarksLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {[1, 2, 3].map(i => <div key={i} className="aspect-[2/3] rounded-xl bg-muted animate-pulse" />)}
                </div>
              ) : bookmarkedStories.length === 0 ? (
                <div className="py-16 text-center border border-dashed border-border rounded-2xl">
                  <Bookmark className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  {isOwner ? (
                    <>
                      <p className="text-muted-foreground">Henüz kaydettiğin hikaye yok.</p>
                      <p className="text-xs text-muted-foreground mt-1">Bir hikaye sayfasında "Kaydet" butonuna basarak buraya ekleyebilirsin.</p>
                    </>
                  ) : (
                    <p className="text-muted-foreground">Henüz favori kitap eklenmemiş.</p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {bookmarkedStories.map((s, i) => (
                    <motion.div key={s.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                      <Link href={`/story/${s.id}`}>
                        <div className="group cursor-pointer">
                          <div className="aspect-[2/3] rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 border border-border overflow-hidden mb-2 group-hover:border-primary/50 transition-all group-hover:shadow-[0_0_16px_hsl(var(--primary)/0.2)]">
                            {s.coverUrl && <img src={s.coverUrl} alt={s.title} className="w-full h-full object-cover" />}
                          </div>
                          <h3 className="text-sm font-semibold group-hover:text-primary transition-colors truncate">{s.title}</h3>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{s.authorName}</p>
                          <Badge variant="outline" className="text-xs border-primary/20 text-primary/70 mt-1">{s.genre}</Badge>
                        </div>
                      </Link>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
