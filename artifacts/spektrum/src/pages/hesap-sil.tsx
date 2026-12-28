import { useState } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { motion } from "framer-motion";
import { Trash2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { deleteAccount } from "@/lib/auth-service";
import { useLocation } from "wouter";

export default function HesapSilPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const needsPassword = user?.providerData.some(provider => provider.providerId === "password") ?? false;

  const handleDelete = async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      await deleteAccount(password);
      setLocation("/auth");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Bir hata oluştu.";
      if (msg.includes("wrong-password") || msg.includes("invalid-credential")) {
        setError("Şifre hatalı. Lütfen tekrar dene.");
      } else if (msg.includes("requires-recent-login")) {
        setError("Güvenlik nedeniyle lütfen çıkış yapıp tekrar giriş yap, ardından hesabını sil.");
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    return (
      <AppLayout>
        <div className="container mx-auto max-w-2xl px-4 py-12">
          <div className="mb-8">
            <div className="flex items-center gap-3 mb-4">
              <Trash2 className="w-7 h-7 text-destructive" />
              <h1 className="text-3xl font-bold font-serif">SPEKTRUM Hesap Silme Talebi</h1>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Bu sayfa, SPEKTRUM uygulamasında oluşturulan hesabın ve ilişkili verilerin silinmesini istemek içindir.
            </p>
          </div>

          <div className="space-y-6">
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-lg mb-2">Hesabına giriş yapabiliyorsan</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                SPEKTRUM web sitesinde oturum aç, Hesap Ayarları bölümüne git ve “Hesabı Kalıcı Olarak Sil” seçeneğini kullan.
                Hesabını silmeden önce işlem için son onay istenir.
              </p>
              <Button className="mt-4" onClick={() => setLocation("/auth")}>SPEKTRUM’a Giriş Yap</Button>
            </section>

            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-lg mb-2">Hesabına giriş yapamıyorsan</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Uygulamaya giriş yapmadan silme talebi göndermek için, hesabında kayıtlı e-posta adresinden destek ekibine yaz.
                E-postaya kullanıcı adını veya hesabında kayıtlı e-posta adresini ekle. Şifreni gönderme; hesap sahipliği
                doğrulaması gerekebilir.
              </p>
              <a
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
                href={`mailto:destek@spektrum.com.tr?subject=${encodeURIComponent("SPEKTRUM hesap silme talebi")}&body=${encodeURIComponent("Merhaba,\n\nSPEKTRUM hesabımın ve ilişkili verilerimin silinmesini talep ediyorum.\n\nKullanıcı adım veya hesabımda kayıtlı e-posta adresi:\n")}`}
              >
                E-posta ile silme talebi gönder
              </a>
              <p className="mt-3 text-xs text-muted-foreground">
                Talep, hesap sahipliği doğrulandıktan sonra değerlendirilir.
              </p>
            </section>

            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-lg mb-2">Silinecek veriler</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Hesap silindiğinde profil bilgileri, yayımladığın hikâyeler ve bölümler, yorumların, mesajlaşma geçmişin
                ve jeton bakiyen silinir.
              </p>
            </section>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="container mx-auto max-w-lg px-4 py-12">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
              <Trash2 className="w-5 h-5 text-destructive" />
            </div>
            <h1 className="text-2xl font-bold font-serif">SPEKTRUM Hesabını Sil</h1>
          </div>

          <div className="bg-destructive/5 border border-destructive/20 rounded-xl p-4 mb-8 flex gap-3">
            <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            <div className="text-sm text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground">Bu işlem geri alınamaz.</p>
              <p>Hesabını sildiğinde şunlar kalıcı olarak silinir:</p>
              <ul className="list-disc list-inside space-y-0.5 mt-1">
                <li>Profil bilgilerin (kullanıcı adı, biyografi, avatar)</li>
                <li>Yazdığın hikayeler ve bölümler</li>
                <li>Yorumların ve mesajlaşma geçmişin</li>
                <li>Jeton bakiyen</li>
              </ul>
            </div>
          </div>

          {!confirmed ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Hesabını silmek istediğinden emin misin? Devam etmek için aşağıdaki butona bas.
              </p>
              <Button variant="destructive" className="w-full" onClick={() => setConfirmed(true)}>
                Evet, hesabımı kalıcı olarak silmek istiyorum
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {needsPassword
                  ? "Kimliğini doğrulamak için şifreni gir."
                  : "Devam ettiğinde Google hesabınla kimliğini doğrulaman istenecek."}
              </p>
              {needsPassword && <div className="space-y-2">
                <Label htmlFor="password">Şifre</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="Şifreni gir"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleDelete()}
                />
              </div>}
              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={() => setConfirmed(false)} disabled={loading}>
                  Vazgeç
                </Button>
                <Button variant="destructive" className="flex-1" onClick={handleDelete} disabled={loading || (needsPassword && !password)}>
                  {loading ? "Siliniyor..." : "Hesabı Sil"}
                </Button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AppLayout>
  );
}
