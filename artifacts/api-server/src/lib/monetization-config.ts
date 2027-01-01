export const AGREEMENT_VERSION = "2026-12-yazar-2";
export const CHAPTER_PRICES = [5, 10, 15, 20, 30, 50] as const;
/** Every price is a multiple of 5, so the 80% author share is always a whole number. */
export const AUTHOR_SHARE_PERCENT = 80;
export const ROYALTY_PLATFORM_PERCENT = 30;
export const BOOST_COST = 200;
export const BOOST_DAYS = 7;
export const MIN_PAYOUT_JETONS = 500;
export const MIN_PAID_WORDS = 100;
export const MIN_PAYOUT_AGE = 18;
export const AUTHOR_REFERRAL_COMMISSION_PERCENT = 5;

/** Google Play product id -> jetons credited. Prices live in Play / RevenueCat. */
export const JETON_PRODUCTS: Record<string, number> = {
  spektrum_jeton_starter: 300,
  spektrum_jeton_popular: 575,
  spektrum_jeton_super: 1200,
  spektrum_jeton_mega: 2500,
};

/**
 * TRY paid per earned jeton. The default is the lowest net revenue per jeton
 * (2500 jetons at TRY 719.99, after 20% VAT and a 15% store fee = 0.204), so a payout never exceeds
 * what was actually collected.
 */
export function payoutRate() {
  const value = Number(process.env.PAYOUT_TRY_PER_JETON);
  return Number.isFinite(value) && value > 0 ? value : 0.2;
}

export const AUTHOR_AGREEMENT = [
  {
    title: "1. Yazarlık başvurusu",
    content: "Yazar Paneli, ücretli bölüm, kazanç ve öne çıkarma özellikleri yalnızca bu sözleşmeyi kabul edip başvurusu SPEKTRUM tarafından onaylanan yazarlara açılır. SPEKTRUM başvuruyu reddedebilir; kuralların ihlali halinde onayı kaldırabilir.",
  },
  {
    title: "2. Okunma kazancı: %80 yazar, %20 SPEKTRUM",
    content: "Okuyucuların ücretli bölüm açmak için harcadığı jetonların mevcut paylaşımı %80 yazar, %20 platform masrafları için SPEKTRUM şeklindedir. Ücretsiz okumalar jeton kazandırmaz. SPEKTRUM, bu jeton paylaşım oranlarını dilediği zaman değiştirebilir. Yeni oranlar ve yürürlük tarihi uygulama içinde duyurulur; yalnızca yürürlük tarihinden sonra yapılan ücretli bölüm açılışlarına uygulanır. Önceki açılışlardan yazara tahakkuk etmiş jetonlar geriye dönük değiştirilmez.",
  },
  {
    title: "3. Telif gelirleri: %70 yazar, %30 SPEKTRUM",
    content: "Eserin telif hakkı yazarda kalır. SPEKTRUM aracılığıyla eserden doğan telif gelirlerinde (basılı yayın, dizi/film uyarlaması, sesli yayın ve benzeri lisanslar) SPEKTRUM'un payı %30, yazarın payı %70'tir. Her lisans veya hak devri için yazardan ayrıca yazılı onay ve sözleşme alınır; bu metin tek başına hak devri değildir.",
  },
  {
    title: "4. Jeton bozdurma",
    content: `Yalnızca okuyuculardan kazanılan jetonlar paraya çevrilebilir; satın alınan jetonlar iade veya nakde çevrilmez. En az ${MIN_PAYOUT_JETONS} kazanılmış jetonla talep açılır. Jetonun Türk lirası karşılığı, mağaza komisyonu ve vergiler sonrası net gelire göre belirlenir, panelde gösterilir ve talep anındaki tutar geçerlidir. Talepler incelenerek banka havalesiyle ödenir. Yasal kesintiler (stopaj vb.) ödemeden düşülebilir; kendi vergi yükümlülüklerin sana aittir. Ödeme için 18 yaşını doldurmuş olmak ve kendi adına IBAN vermek gerekir. Sahte okuma, iade edilen satın alma veya kural ihlalinden doğan kazançlar iptal edilebilir.`,
  },
  {
    title: "5. İçerik ve öne çıkarma",
    content: `Ücretli bölümler de moderasyon kurallarına tabidir ve yalnızca kendi özgün eserini satışa sunabilirsin. Öne çıkarma ${BOOST_COST} jetondur, ${BOOST_DAYS} gün sürer, belirli bir okunma sayısı garanti etmez ve iade edilmez.`,
  },
  {
    title: "6. Hesap silme",
    content: "Hesabını silersen kullanılmamış ve ödemesi talep edilmemiş jetonların silinir. Silmeden önce kazancını bozdurmalısın.",
  },
];
