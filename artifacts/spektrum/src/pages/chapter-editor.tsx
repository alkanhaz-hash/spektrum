import { chapterImageUrl, imageKeys, insertImage, removeImage, stripImageMarkers, uploadChapterImage } from "@/lib/chapter-images";
import { getChapterContent, getMe, getMoneyConfig } from "@/lib/monetization";
import { AppLayout } from "@/components/layout/AppLayout";
import { useParams, useLocation } from "wouter";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronLeft, AlertTriangle, CheckCircle, Clock,
  Mic, MicOff, Info, ShieldOff, ImagePlus
} from "lucide-react";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { createChapter, getChapter, updateChapter, getChaptersByStory, Chapter } from "@/lib/firestore-service";
import { publishChapterContent } from "@/lib/moderation-service";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import ChapterAudioSection from "@/components/ChapterAudioSection";

const schema = z.object({
  title: z.string().min(1, "Başlık zorunlu").max(200),
  content: z.string().min(50, "İçerik en az 50 karakter olmalı"),
});
type FormData = z.infer<typeof schema>;

type ModerationStatus = "idle" | "checking" | "approved" | "pending_review" | "rejected";

// ─── AI TOOLBAR ───────────────────────────────────────────────────────────────

interface AIToolbarProps {
  content: string;
  onContentChange: (val: string) => void;
}

function AIToolbar({ content, onContentChange }: AIToolbarProps) {
  const { toast } = useToast();

  // ── Sesli Yaz ──
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef(false);
  const lastResultIndexRef = useRef(0);

  // Stale closure önleme: content ve onContentChange ref'te tutulur
  const contentRef = useRef(content);
  const onContentChangeRef = useRef(onContentChange);
  useEffect(() => { contentRef.current = content; }, [content]);
  useEffect(() => { onContentChangeRef.current = onContentChange; }, [onContentChange]);

  const stopListening = useCallback(() => {
    isListeningRef.current = false;
    try { recognitionRef.current?.abort(); } catch { /* ignored */ }
    recognitionRef.current = null;
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast({
        title: "Tarayıcın desteklemiyor",
        description: "Sesli yazma için Chrome veya Edge kullan.",
        variant: "destructive",
      });
      return;
    }

    isListeningRef.current = true;
    lastResultIndexRef.current = 0;
    setIsListening(true);

    const buildRecognition = () => {
      const rec = new SR();
      rec.lang = "tr-TR";
      rec.continuous = true;
      // interimResults=false → yalnızca kesinleşmiş sonuçlar alınır;
      // tekrar yazma (5-6x) sorununu çözer
      rec.interimResults = false;

      rec.onresult = (event: any) => {
        let finalTranscript = "";
        // lastResultIndexRef ile zaten işlenmiş sonuçlar atlanır
        const startIdx = Math.max(event.resultIndex, lastResultIndexRef.current);
        for (let i = startIdx; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
            lastResultIndexRef.current = i + 1;
          }
        }
        if (finalTranscript) {
          const prev = contentRef.current;
          const sep = prev && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : "";
          onContentChangeRef.current(prev + sep + finalTranscript.trim());
        }
      };

      rec.onerror = (event: any) => {
        if (event.error === "not-allowed") {
          toast({
            title: "Mikrofon izni reddedildi",
            description: "Tarayıcı ayarlarından mikrofona izin ver.",
            variant: "destructive",
          });
          isListeningRef.current = false;
          recognitionRef.current = null;
          setIsListening(false);
        }
        // Diğer hatalar (network, no-speech) → onend tetikler → otomatik yeniden başlar
      };

      rec.onend = () => {
        // Mobilde onend her cümle sonrası tetiklenir (continuous=true olsa bile).
        // Aynı örneği yeniden başlatmak güvensiz — her zaman yeni örnek oluştur.
        if (isListeningRef.current) {
          setTimeout(() => {
            if (!isListeningRef.current) return;
            try {
              // KRİTİK: Yeni oturum 0'dan başlar; eski sayacı sıfırlamazsak
              // tüm yeni cümleler "zaten işlendi" sayılır ve atlanır.
              lastResultIndexRef.current = 0;
              const newRec = buildRecognition();
              recognitionRef.current = newRec;
              newRec.start();
            } catch {
              // Başlatma hatası — kullanıcı durdurmuş sayılır
              isListeningRef.current = false;
              setIsListening(false);
            }
          }, 150);
        }
      };

      return rec;
    };

    const recognition = buildRecognition();
    recognitionRef.current = recognition;
    recognition.start();
  }, [toast]);

  const toggleListening = () => {
    if (isListening) stopListening();
    else startListening();
  };

  useEffect(() => () => {
    isListeningRef.current = false;
    try { recognitionRef.current?.abort(); } catch { /* ignored */ }
  }, []);

  return (
    <div className="space-y-3">
      {/* Toolbar butonları */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Sesli Yaz */}
        <button
          type="button"
          onClick={toggleListening}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all border ${
            isListening
              ? "bg-red-500/15 border-red-500/50 text-red-400 hover:bg-red-500/25"
              : "bg-card border-border hover:border-primary/50 hover:text-primary"
          }`}
        >
          {isListening ? (
            <>
              <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
              <MicOff className="w-4 h-4" />
              Dinlemeyi Durdur
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              Sesli Yaz
            </>
          )}
        </button>

        {isListening && (
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-ping" />
            Türkçe sesi metne çeviriyor...
          </span>
        )}
      </div>

      {!isListening && (
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <Info className="w-3 h-3 shrink-0" />
          Sesli yazma Chrome ve Edge'de çalışır.
        </p>
      )}
    </div>
  );
}

// ─── MAIN PAGE ────────────────────────────────────────────────────────────────

export default function ChapterEditorPage() {
  const { storyId, chapterId } = useParams<{ storyId: string; chapterId: string }>();
  const [, setLocation] = useLocation();
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [loading, setLoading] = useState(chapterId !== "new");
  const [saving, setSaving] = useState(false);
  const [audioPending, setAudioPending] = useState(false);
  const [moderationStatus, setModerationStatus] = useState<ModerationStatus>("idle");
  const [moderationReason, setModerationReason] = useState<string | null>(null);
  const [nextOrder, setNextOrder] = useState(1);
  const [price, setPrice] = useState(0);
  const [prices, setPrices] = useState<number[]>([]);
  const [minPaidWords, setMinPaidWords] = useState(100);
  const [loadError, setLoadError] = useState(false);
  // A published or in-review chapter is changed only by "Yayınla".
  const liveRef = useRef(false);
  const [isLive, setIsLive] = useState(false);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [addingImage, setAddingImage] = useState(false);

  useEffect(() => {
    Promise.all([getMe(), getMoneyConfig()]).then(([me, config]) => {
      setPrices(me.authorStatus === "approved" ? config.chapterPrices : []);
      setMinPaidWords(config.minPaidWords);
    }).catch(() => {});
  }, [user?.uid]);

  const form = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", content: "" },
  });

  useEffect(() => {
    if (!user) { setLocation("/auth"); return; }
    if (chapterId === "new") {
      getChaptersByStory(storyId)
        .then(chs => { setNextOrder(chs.length + 1); setLoading(false); })
        .catch(() => setLoading(false));
      return;
    }
    getChapter(chapterId)
      .then(async ch => {
        if (ch?.isPaid) {
          // The public document only holds the preview; editing it would destroy the chapter.
          const full = await getChapterContent(chapterId);
          if (full.content) ch = { ...ch, content: full.content };
          else if (full.paid) throw new Error("locked");
          setPrice(full.price ?? ch.price ?? 0);
        }
        if (ch) { liveRef.current = ch.status === "published" || ch.status === "pending_review"; setIsLive(liveRef.current); setChapter(ch); form.reset({ title: ch.title, content: ch.content }); }
        setLoading(false);
      })
      .catch(() => { setLoadError(true); setLoading(false); });
  }, [chapterId, storyId, user]);

  const contentVal = form.watch("content");
  const titleVal = form.watch("title");
  const hasTextChanges = form.formState.isDirty;
  const wordCount = useMemo(() => stripImageMarkers(contentVal).split(/\s+/).filter(Boolean).length, [contentVal]);

  const [autoSaveLabel, setAutoSaveLabel] = useState<"saved" | "saving" | null>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveInFlight = useRef<Promise<void> | null>(null);
  // Yayınla tıklandıktan sonra auto-save'i engelle (race condition: auto-save "draft" yazmasın)
  const publishedRef = useRef(false);

  useEffect(() => {
    if (loadError || liveRef.current || !hasTextChanges || !titleVal || !contentVal || chapterId === "new") return;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(async () => {
      if (publishedRef.current) return; // Yayınlandıysa auto-save çalışmasın
      setAutoSaveLabel("saving");
      try {
        const write = updateChapter(chapterId, { title: titleVal, content: contentVal, status: "draft", wordCount, isPaid: price > 0, price });
        autoSaveInFlight.current = write;
        await write;
        setAutoSaveLabel("saved");
        setTimeout(() => setAutoSaveLabel(null), 2500);
      } catch {
        setAutoSaveLabel(null);
      } finally {
        autoSaveInFlight.current = null;
      }
    }, 3000);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [contentVal, titleVal, chapterId, hasTextChanges, price, loadError]);

  useEffect(() => {
    if (!isLive || !hasTextChanges) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isLive, hasTextChanges]);

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    const position = textRef.current?.selectionStart;
    setAddingImage(true);
    try {
      const marker = await uploadChapterImage(file);
      const current = form.getValues("content");
      form.setValue("content", insertImage(current, marker, position ?? current.length), { shouldDirty: true });
    } catch (error) {
      toast({ title: "Görsel eklenemedi", description: error instanceof Error ? error.message : "Tekrar dene.", variant: "destructive" });
    } finally {
      setAddingImage(false);
    }
  };

  const saveDraft = async () => {
    const data = form.getValues();
    if (liveRef.current) {
      if (!window.confirm("Taslak olarak kaydedersen okurlar bu bölümü göremez. Yayından kaldırılsın mı?")) return;
      liveRef.current = false;
      setIsLive(false);
    }
    if (!data.title || !data.content) {
      toast({ title: "Eksik alan", description: "Taslak kaydedebilmek için başlık ve içerik doldurulmalı." });
      return;
    }
    setSaving(true);
    try {
      if (chapterId === "new") {
        const newId = await createChapter({
          storyId, title: data.title, content: data.content, order: nextOrder,
          wordCount, status: "draft", isPaid: price > 0, price,
        });
        toast({ title: "Taslak kaydedildi" });
        setLocation(`/write/${storyId}/chapter/${newId}`);
      } else {
        await updateChapter(chapterId, { title: data.title, content: data.content, status: "draft", wordCount, isPaid: price > 0, price });
        toast({ title: "Taslak güncellendi" });
      }
    } catch {
      toast({ title: "Hata", description: "Kaydedilemedi.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const publishChapter = async (data: FormData) => {
    if (audioPending) {
      toast({ title: "Ses yüklemesi tamamlanmadı", description: "Önce sesi yükle veya seçilen kayıttan vazgeç." });
      return;
    }
    if (price > 0 && wordCount < minPaidWords) {
      toast({ title: "Ücretli bölüm çok kısa", description: `Ücretli bölüm en az ${minPaidWords} kelime olmalı.` });
      return;
    }
    // Auto-save timer'ı hemen iptal et — "draft" override'ı engelle
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    publishedRef.current = true;
    setSaving(true);
    setModerationStatus("checking");
    setModerationReason(null);

    try {
      // A draft write already sent to Firestore must finish before the server publishes.
      await autoSaveInFlight.current?.catch(() => {});
      const result = await publishChapterContent({
        storyId, chapterId: chapterId === "new" ? undefined : chapterId,
        title: data.title, content: data.content, order: nextOrder,
        isPaid: price > 0, price,
      });

      if (result.action === "rejected") {
        publishedRef.current = false;
        setModerationStatus("rejected");
        setModerationReason(result.reason);
        toast({ title: "Yayınlanamadı", description: result.reason || "İçerik uyumsuz bulundu.", variant: "destructive" });
        return;
      }

      const chapterStatus: Chapter["status"] =
        result.action === "approved" ? "published" : "pending_review";

      setModerationStatus(chapterStatus === "published" ? "approved" : "pending_review");
      setModerationReason(result.reason);

      if (chapterStatus === "published") {
        toast({ title: "Bölüm yayınlandı! 🎉", description: "İçerik onaylandı ve okuyucularla paylaşıldı." });
      } else {
        toast({ title: "Moderatör incelemesine gönderildi", description: "Bölüm onaylanınca yayınlanacak." });
      }
      setTimeout(() => setLocation(`/write/${storyId}`), 1500);
    } catch (error) {
      publishedRef.current = false;
      toast({ title: "Hata", description: error instanceof Error ? error.message : "Yayınlama sırasında bir sorun oluştu.", variant: "destructive" });
      setModerationStatus("idle");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <AppLayout>
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-4">
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)}
      </div>
    </AppLayout>
  );

  if (loadError) return (
    <AppLayout>
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-3">
        <p>Bölümün tam metni yüklenemedi. Metnini korumak için düzenleme açılmadı.</p>
        <button className="text-primary underline" onClick={() => window.location.reload()}>Tekrar dene</button>
      </div>
    </AppLayout>
  );

  if (profile?.banned) {
    return (
      <AppLayout>
        <div className="container mx-auto px-4 py-20 flex items-center justify-center">
          <div className="max-w-md w-full p-8 rounded-2xl border border-red-500/30 bg-red-500/5 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto">
              <ShieldOff className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-xl font-bold">Hesabın Askıya Alındı</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {profile.banReason || "Topluluk kurallarını ihlal ettiğin için hesabın geçici olarak askıya alındı."}
            </p>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Link href={`/write/${storyId}`}>
          <span className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary transition-colors cursor-pointer mb-6">
            <ChevronLeft className="w-4 h-4" /> Hikayeye Dön
          </span>
        </Link>

        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-2xl font-bold font-serif mb-6">
            {chapterId === "new" ? "Yeni Bölüm" : "Bölümü Düzenle"}
          </h1>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(publishChapter)} className="space-y-6">
              <FormField control={form.control} name="title" render={({ field }) => (
                <FormItem>
                  <FormLabel>Bölüm Başlığı</FormLabel>
                  <FormControl>
                    <Input placeholder="Bu bölümün adı..." {...field} data-testid="input-chapter-title" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              <FormField control={form.control} name="content" render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between mb-1">
                    <FormLabel>İçerik</FormLabel>
                    <div className="flex items-center gap-3">
                      {autoSaveLabel === "saving" && (
                        <span className="text-xs text-muted-foreground animate-pulse">kaydediliyor…</span>
                      )}
                      {autoSaveLabel === "saved" && (
                        <span className="text-xs text-green-500 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" /> otomatik kaydedildi
                        </span>
                      )}
                      <span className="text-xs text-muted-foreground">{wordCount} kelime</span>
                    </div>
                  </div>

                  <div className="mb-3">
                    <AIToolbar
                      content={field.value}
                      onContentChange={field.onChange}
                    />
                  </div>

                  <FormControl>
                    <textarea
                      {...field}
                      ref={element => { field.ref(element); textRef.current = element; }}
                      rows={22}
                      placeholder="Hikayeni buraya yaz... Sesli yazmak için mikrofon butonuna bas."
                      className="w-full bg-background border border-border rounded-xl px-5 py-4 text-base leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary resize-none font-serif"
                      data-testid="input-chapter-content"
                    />
                  </FormControl>
                  <FormMessage />
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-primary text-primary text-sm cursor-pointer">
                    <ImagePlus className="w-4 h-4" /> {addingImage ? "Yükleniyor..." : "İmlecin olduğu yere görsel ekle"}
                    <input type="file" accept="image/*" className="sr-only" disabled={addingImage || saving}
                      onChange={e => { void addImage(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  {imageKeys(field.value).map((key, index) => (
                    <div key={`${key}-${index}`} className="space-y-1">
                      <img src={chapterImageUrl(key)} alt={`${index + 1}. görsel`} className="max-h-60 rounded-xl" />
                      <button type="button" className="text-sm text-red-400" onClick={() => field.onChange(removeImage(field.value, key))}>{index + 1}. görseli kaldır</button>
                    </div>
                  ))}
                  {isLive && <p className="text-xs text-muted-foreground">Bu bölüm yayında veya incelemede. Değişiklikler yalnızca "Yayınla" ile kaydedilir.</p>}
                </FormItem>
              )} />

              {/* Moderasyon sonucu */}
              <AnimatePresence>
                {moderationStatus !== "idle" && moderationStatus !== "checking" && (
                  <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className={`flex items-start gap-3 p-4 rounded-xl border ${
                      moderationStatus === "approved"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : moderationStatus === "pending_review"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                        : "border-red-500/30 bg-red-500/10 text-red-400"
                    }`}>
                    {moderationStatus === "approved" ? <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />
                      : moderationStatus === "pending_review" ? <Clock className="w-5 h-5 shrink-0 mt-0.5" />
                      : <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />}
                    <div>
                      <p className="font-semibold text-sm">
                        {moderationStatus === "approved" ? "Bölüm yayınlandı!"
                          : moderationStatus === "pending_review" ? "Moderatör incelemesine alındı"
                          : "Bölüm yayınlanamadı"}
                      </p>
                      {moderationReason && <p className="text-xs mt-0.5 opacity-80">{moderationReason}</p>}
                    </div>
                  </motion.div>
                )}
                {moderationStatus === "checking" && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                    className="flex items-center gap-3 p-4 rounded-xl border border-primary/30 bg-primary/10 text-primary">
                    <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm">İçerik denetleniyor...</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="rounded-xl border border-border p-4 space-y-2">
                <p className="text-sm font-semibold">Bölüm erişimi</p>
                {prices.length > 0 || price > 0 ? (
                  <>
                    <select value={price} onChange={e => setPrice(Number(e.target.value))} aria-label="Bölüm fiyatı"
                      className="bg-background border border-border rounded-lg px-3 py-2 text-sm">
                      <option value={0}>Ücretsiz</option>
                      {prices.map(value => <option key={value} value={value}>{value} jeton</option>)}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      {price > 0 ? "İlk kısım ücretsiz önizleme olur. Açılışların %80'i senin. Değişiklik \"Yayınla\" ile geçerli olur." : "Bu bölümü herkes ücretsiz okur."}
                    </p>
                  </>
                ) : (
                  <Link href="/yazar-paneli" className="text-sm text-primary underline">Ücretli bölüm açmak için yazar onayı gerekir. Başvur →</Link>
                )}
              </div>

              {/* Sesli bölüm */}
              <ChapterAudioSection
                chapterId={chapterId !== "new" && chapter ? chapter.id : undefined}
                canManage
                onPendingChange={setAudioPending}
              />
              {audioPending && <p role="status" className="text-sm text-primary">Yayınlamadan önce ses kaydını bitirip yükle veya seçimden vazgeç.</p>}

              {/* Aksiyon butonları */}
              <div className="flex items-center gap-3 pt-2">
                <button type="button" onClick={saveDraft} disabled={saving || audioPending}
                  className="px-5 py-2.5 rounded-xl border border-border hover:border-primary/50 text-sm transition-colors disabled:opacity-60"
                  data-testid="button-save-draft">
                  Taslak Kaydet
                </button>
                <button type="submit" disabled={saving || audioPending}
                  className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-all hover:shadow-[0_0_16px_hsl(var(--primary)/0.35)] disabled:opacity-60"
                  data-testid="button-publish-chapter">
                  {saving ? "İşleniyor..." : "Yayınla"}
                </button>
              </div>
            </form>
          </Form>
        </motion.div>
      </div>
    </AppLayout>
  );
}
