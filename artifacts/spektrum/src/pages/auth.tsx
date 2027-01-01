import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginUser, registerUser, loginWithGoogle, getGoogleRedirectResult, resetPassword, resendVerificationEmail, logoutUser } from "@/lib/auth-service";
import { attributeReferralCode } from "@/lib/monetization";
import { useState, useEffect, useRef } from "react";
import { useLocation, Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { isNicknameTaken } from "@/lib/auth-service";
import { useLocale } from "@/contexts/LocaleContext";
import { formatBirthDateInput, isBirthDateUnder13, parseBirthDateInput } from "@/lib/birth-date";
import { SiGoogle } from "react-icons/si";
import { Mail, CheckCircle, ArrowLeft, Check, X, Loader2 } from "lucide-react";

type View = "auth" | "forgot" | "verify-email";

function googleErrorMsg(code: string, fallback: string): string {
  if (code === "auth/account-exists-with-different-credential")
    return "Bu e-posta başka bir yöntemle (e-posta/şifre) kayıtlı. O yöntemle giriş yap.";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request")
    return "Google girişi iptal edildi.";
  if (code === "auth/network-request-failed")
    return "Bağlantı hatası. İnternet bağlantını kontrol et.";
  return fallback;
}

export default function AuthPage() {
  const [, setLocation] = useLocation();
  const { locale, t } = useLocale();
  const { toast } = useToast();
  const { user, loading: authLoading } = useAuth();
  const referralCode = new URLSearchParams(window.location.search).get("ref");
  const referralHandled = useRef(false);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>("auth");

  // Zaten giriş yapmış kullanıcıyı ana sayfaya yönlendir
  // E-posta kullanıcısı ama henüz doğrulanmamışsa yönlendirme yapma
  useEffect(() => {
    if (!authLoading && user) {
      const isEmailUser = user.providerData.some(p => p.providerId === "password");
      if (isEmailUser && !user.emailVerified) return;
      if (referralCode && !referralHandled.current) {
        referralHandled.current = true;
        void attributeReferralCode(referralCode).catch(() => {
          toast({
            title: "Davet kaydı tamamlanamadı",
            description: "Hesabın açıldı. Referans kodunun bağlanması için yazarla iletişime geç.",
            variant: "destructive",
          });
        });
      }
      setLocation("/");
    }
  }, [user, authLoading, referralCode, setLocation, toast]);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regBirthDate, setRegBirthDate] = useState("");
  const [regGender, setRegGender] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [kvkkAccepted, setKvkkAccepted] = useState(false);

  // Nickname müsaitlik kontrolü
  const [nicknameStatus, setNicknameStatus] = useState<"idle" | "checking" | "available" | "taken">("idle");
  const nicknameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const trimmed = regName.trim();
    if (trimmed.length < 3) { setNicknameStatus("idle"); return; }
    setNicknameStatus("checking");
    if (nicknameTimerRef.current) clearTimeout(nicknameTimerRef.current);
    nicknameTimerRef.current = setTimeout(async () => {
      try {
        const taken = await isNicknameTaken(trimmed);
        setNicknameStatus(taken ? "taken" : "available");
      } catch { setNicknameStatus("idle"); }
    }, 600);
    return () => { if (nicknameTimerRef.current) clearTimeout(nicknameTimerRef.current); };
  }, [regName]);

  // Şifre güç hesabı
  const passwordStrength = (() => {
    const p = regPassword;
    if (!p) return 0;
    let score = 0;
    if (p.length >= 6) score++;
    if (p.length >= 10) score++;
    if (/[A-Z]/.test(p)) score++;
    if (/[0-9]/.test(p)) score++;
    if (/[^A-Za-z0-9]/.test(p)) score++;
    return score;
  })();

  const passwordStrengthLabel = ["", "Çok Zayıf", "Zayıf", "Orta", "Güçlü", "Çok Güçlü"][passwordStrength];
  const passwordStrengthColor = ["", "bg-red-500", "bg-orange-500", "bg-yellow-500", "bg-green-500", "bg-emerald-500"][passwordStrength];

  // Yaş kontrolü
  const birthDateIso = parseBirthDateInput(regBirthDate);
  const isTooYoung = regBirthDate ? isBirthDateUnder13(regBirthDate) : false;

  const [resetEmail, setResetEmail] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await loginUser(loginEmail, loginPassword);
      setLocation("/");
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/email-not-verified") {
        setRegEmail(loginEmail);
        setView("verify-email");
      } else {
        const msg = code === "auth/invalid-credential"
          ? "E-posta veya şifre hatalı."
          : code === "auth/user-not-found" || code === "auth/invalid-email"
          ? "Bu e-posta ile kayıtlı hesap bulunamadı."
          : code === "auth/too-many-requests"
          ? "Çok fazla deneme. Lütfen bekleyin veya şifrenizi sıfırlayın."
          : (err as { message?: string })?.message ?? "Bilinmeyen bir hata oluştu.";
        toast({ title: "Giriş başarısız", description: msg, variant: "destructive" });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!birthDateIso) {
      toast({ title: "Doğum tarihi", description: "Tarihi GG.AA.YYYY biçiminde gir.", variant: "destructive" });
      return;
    }
    if (nicknameStatus === "taken") {
      toast({ title: "Takma ad alınmış", description: "Farklı bir takma ad seç.", variant: "destructive" });
      return;
    }
    if (isTooYoung) {
      toast({ title: "Yaş sınırı", description: "Kayıt olabilmek için en az 13 yaşında olmalısın.", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      await registerUser(regEmail, regPassword, regName, birthDateIso, regGender, {
        termsAccepted,
        kvkkAcknowledged: kvkkAccepted,
      });
      if (referralCode) {
        try {
          await attributeReferralCode(referralCode);
        } catch {
          toast({
            title: "Kayıt başarılı, davet kaydı tamamlanamadı",
            description: "Hesabın açıldı. Referans kodunun bağlanması için yazarla iletişime geç.",
            variant: "destructive",
          });
        }
      }
      setView("verify-email");
    } catch (err: any) {
      const msg = err.code === "auth/email-already-in-use"
        ? "Bu e-posta zaten kayıtlı."
        : err.code === "auth/weak-password"
        ? "Şifre en az 6 karakter olmalı."
        : err.code === "auth/nickname-taken"
        ? "Bu takma ad zaten kullanılıyor. Farklı bir isim dene."
        : err.code === "auth/underage"
        ? "Kayıt olabilmek için en az 13 yaşında olmalısın."
        : err.message;
      toast({ title: "Kayıt başarısız", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setLoading(true);
    try {
      const u = await loginWithGoogle();
      // Masaüstü: user döner → yönlendir
      // Mobil: null döner (sayfa redirect oluyor) → bekle, useEffect yakalar
      if (u) setLocation("/");
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? "";
      const msg = (err as { message?: string })?.message ?? "Google ile giriş başarısız.";
      toast({ title: "Google ile giriş başarısız", description: googleErrorMsg(code, msg), variant: "destructive" });
      setLoading(false);
    }
    // Mobil redirect durumunda setLoading(false) çağrılmaz — sayfa zaten yenilenir
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await resetPassword(resetEmail);
      toast({ title: "Şifre sıfırlama e-postası gönderildi!", description: `${resetEmail} adresine bakın.` });
      setView("auth");
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? "";
      const msg = code === "auth/user-not-found" || code === "auth/invalid-email"
        ? "Bu e-posta ile kayıtlı hesap bulunamadı."
        : (err as { message?: string })?.message ?? "Bilinmeyen bir hata oluştu.";
      toast({ title: "Hata", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppLayout>
      <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-background to-secondary/5 pointer-events-none" />
        <div className="absolute inset-0 opacity-20 mix-blend-overlay pointer-events-none" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}noise.svg)` }} />

        {/* Email Verification */}
        {view === "verify-email" && (
          <Card className="w-full max-w-md relative z-10 border-border/50 bg-card/50 backdrop-blur-xl shadow-2xl">
            <CardHeader className="text-center space-y-3">
              <div className="flex justify-center">
                <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                  <Mail className="w-8 h-8 text-primary" />
                </div>
              </div>
              <CardTitle className="text-2xl font-serif">E-postanı Doğrula</CardTitle>
              <CardDescription>
                <span className="font-medium text-foreground">{regEmail}</span> adresine doğrulama linki gönderdik. Linke tıklayarak hesabını aktif et.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-primary/5 border border-primary/20 text-sm text-muted-foreground">
                <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>E-postayı göremiyorsan spam/junk klasörüne bak. Doğrulamadan giriş yapılamaz.</span>
              </div>
              <Button
                className="w-full"
                variant="outline"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    await resendVerificationEmail();
                    toast({ title: "Mail tekrar gönderildi!", description: "Gelen kutunu kontrol et." });
                  } catch (err: any) {
                    toast({ title: "Gönderilemedi", description: err.message, variant: "destructive" });
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                {loading ? "Gönderiliyor..." : "Doğrulama Mailini Tekrar Gönder"}
              </Button>
              <Button
                className="w-full"
                variant="ghost"
                onClick={async () => {
                  try { await logoutUser(); } catch { /* zaten çıkış yapılmış */ }
                  setView("auth");
                }}
              >
                Giriş Sayfasına Dön
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Forgot Password */}
        {view === "forgot" && (
          <Card className="w-full max-w-md relative z-10 border-border/50 bg-card/50 backdrop-blur-xl shadow-2xl">
            <CardHeader className="text-center space-y-2">
              <button onClick={() => setView("auth")} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary transition-colors mb-2">
                <ArrowLeft className="w-4 h-4" /> Geri
              </button>
              <CardTitle className="text-2xl font-serif">{t("Şifreni Sıfırla")}</CardTitle>
              <CardDescription>{t("E-postana şifre sıfırlama linki göndereceğiz.")}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleReset} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="reset-email">{t("E-posta")}</Label>
                  <Input
                    id="reset-email"
                    type="email"
                    value={resetEmail}
                    onChange={e => setResetEmail(e.target.value)}
                    required
                    placeholder="ornek@mail.com"
                    className="bg-background/50"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? t("Gönderiliyor...") : t("Sıfırlama Linki Gönder")}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Main Auth */}
        {view === "auth" && (
          <Card className="w-full max-w-md relative z-10 border-border/50 bg-card/50 backdrop-blur-xl shadow-2xl max-h-[92vh] flex flex-col">
            <CardHeader className="text-center space-y-2 flex-shrink-0">
              <CardTitle className="text-3xl font-serif tracking-tight">SPEKTRUM</CardTitle>
              <CardDescription>{t("Sözcüklerin neon ışığında parladığı yer.")}</CardDescription>
            </CardHeader>
            <CardContent className="overflow-y-auto flex-1">
              <Tabs defaultValue="login" className="w-full">
                <TabsList className="grid w-full grid-cols-2 mb-6">
                  <TabsTrigger value="login">{t("Giriş Yap")}</TabsTrigger>
                  <TabsTrigger value="register">{t("Kayıt Ol")}</TabsTrigger>
                </TabsList>

                <TabsContent value="login">
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="login-email">{t("E-posta")}</Label>
                      <Input id="login-email" type="email" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} required placeholder="ornek@mail.com" className="bg-background/50" />
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="login-password">{t("Şifre")}</Label>
                        <button
                          type="button"
                          onClick={() => { setResetEmail(loginEmail); setView("forgot"); }}
                          className="text-xs text-primary hover:underline"
                        >
                          {t("Şifremi Unuttum")}
                        </button>
                      </div>
                      <Input id="login-password" type="password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required className="bg-background/50" />
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>
                      {loading ? t("Giriş yapılıyor...") : t("Giriş Yap")}
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="register">
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-name">{t("Takma Ad")} <span className="text-muted-foreground font-normal">(Nickname)</span></Label>
                      <div className="relative">
                        <Input
                          id="reg-name"
                          type="text"
                          value={regName}
                          onChange={e => setRegName(e.target.value)}
                          required
                          minLength={3}
                          maxLength={30}
                          placeholder="takma_adın"
                          className="bg-background/50 pr-9"
                        />
                        <div className="absolute right-3 top-1/2 -translate-y-1/2">
                          {nicknameStatus === "checking" && <Loader2 className="w-4 h-4 text-muted-foreground animate-spin" />}
                          {nicknameStatus === "available" && <Check className="w-4 h-4 text-emerald-500" />}
                          {nicknameStatus === "taken" && <X className="w-4 h-4 text-red-500" />}
                        </div>
                      </div>
                      {nicknameStatus === "taken" && <p className="text-xs text-red-400">{t("Bu takma ad alınmış. Farklı bir isim dene.")}</p>}
                      {nicknameStatus === "available" && <p className="text-xs text-emerald-500">{t("Bu takma ad kullanılabilir!")}</p>}
                      {nicknameStatus === "idle" && <p className="text-xs text-muted-foreground">{t("Diğer kullanıcılar seni bu isimle arayacak ve profilinde görünecek.")}</p>}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="reg-email">{t("E-posta")}</Label>
                      <Input id="reg-email" type="email" value={regEmail} onChange={e => setRegEmail(e.target.value)} required placeholder="ornek@mail.com" className="bg-background/50" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="reg-password">{t("Şifre")}</Label>
                      <Input id="reg-password" type="password" value={regPassword} onChange={e => setRegPassword(e.target.value)} required minLength={6} className="bg-background/50" />
                      {regPassword.length > 0 && (
                        <div className="space-y-1">
                          <div className="flex gap-1 h-1">
                            {[1, 2, 3, 4, 5].map(i => (
                              <div key={i} className={`flex-1 rounded-full transition-all ${i <= passwordStrength ? passwordStrengthColor : "bg-muted"}`} />
                            ))}
                          </div>
                          <p className={`text-xs ${passwordStrength <= 2 ? "text-red-400" : passwordStrength === 3 ? "text-yellow-400" : "text-emerald-500"}`}>
                            {passwordStrengthLabel}
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="reg-birth">{t("Doğum Tarihi")}</Label>
                      <Input
                        id="reg-birth"
                        type="text"
                        inputMode="numeric"
                        value={regBirthDate}
                        onChange={e => setRegBirthDate(formatBirthDateInput(e.target.value))}
                        required
                        maxLength={10}
                        placeholder={locale === "en" ? "DD.MM.YYYY" : "GG.AA.YYYY"}
                        className="bg-background/50"
                      />
                      {isTooYoung
                        ? <p className="text-xs text-red-400">{t("Kayıt olabilmek için en az 13 yaşında olmalısın.")}</p>
                        : <p className="text-xs text-muted-foreground">{t("En az 13 yaşında olmalısın.")}</p>
                      }
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="reg-gender">{t("Cinsiyet")}</Label>
                      <select
                        id="reg-gender"
                        value={regGender}
                        onChange={e => setRegGender(e.target.value)}
                        required
                        className="w-full bg-background/50 border border-input rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <option value="">{t("Seç...")}</option>
                        <option value="kadin">{t("Kadın")}</option>
                        <option value="erkek">{t("Erkek")}</option>
                        <option value="belirtmiyorum">{t("Belirtmek istemiyorum")}</option>
                      </select>
                    </div>
                    {/* Onay kutuları */}
                    <div className="space-y-3 pt-1">
                      <label className="flex items-start gap-3 cursor-pointer group">
                        <div className="relative mt-0.5 flex-shrink-0">
                          <input
                            type="checkbox"
                            checked={termsAccepted}
                            onChange={e => setTermsAccepted(e.target.checked)}
                            className="sr-only"
                          />
                          <div className={`w-4 h-4 rounded border transition-colors ${termsAccepted ? "bg-primary border-primary" : "border-border bg-background/50 group-hover:border-primary/50"}`}>
                            {termsAccepted && <svg viewBox="0 0 10 8" className="w-full p-0.5 text-primary-foreground fill-none stroke-current stroke-2"><polyline points="1,4 4,7 9,1" /></svg>}
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground leading-relaxed">
                          <Link href="/terms" className="text-primary hover:underline font-medium" target="_blank">{t("Kullanıcı Sözleşmesi")}</Link>'ni okudum ve onaylıyorum.
                        </span>
                      </label>

                      <label className="flex items-start gap-3 cursor-pointer group">
                        <div className="relative mt-0.5 flex-shrink-0">
                          <input
                            type="checkbox"
                            checked={kvkkAccepted}
                            onChange={e => setKvkkAccepted(e.target.checked)}
                            className="sr-only"
                          />
                          <div className={`w-4 h-4 rounded border transition-colors ${kvkkAccepted ? "bg-primary border-primary" : "border-border bg-background/50 group-hover:border-primary/50"}`}>
                            {kvkkAccepted && <svg viewBox="0 0 10 8" className="w-full p-0.5 text-primary-foreground fill-none stroke-current stroke-2"><polyline points="1,4 4,7 9,1" /></svg>}
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground leading-relaxed">
                          <Link href="/kvkk" className="text-primary hover:underline font-medium" target="_blank">{t("KVKK Aydınlatma Metni")}</Link>'ni okudum ve bilgilendirildim.
                        </span>
                      </label>
                    </div>

                    <Button type="submit" className="w-full" disabled={loading || !termsAccepted || !kvkkAccepted}>
                      {loading ? t("Kayıt olunuyor...") : t("Kayıt Ol")}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>

              <div className="mt-6 flex flex-col gap-4">
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border/50" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-card px-2 text-muted-foreground">{t("Veya")}</span>
                  </div>
                </div>
                <Button variant="outline" type="button" disabled={loading} onClick={handleGoogle} className="w-full bg-background/50 hover:bg-background">
                  <SiGoogle className="mr-2 h-4 w-4" />
                  {t("Google ile devam et")}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
