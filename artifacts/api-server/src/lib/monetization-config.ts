export const AGREEMENT_VERSION = "2027-01-yazar-3";
export const CHAPTER_PRICES = [5, 10, 15, 20, 30, 50] as const;
export const EARLY_AUTHOR_COHORT_SIZE = 40;
export const EARLY_AUTHOR_SHARE_PERCENT = 50;
export const STANDARD_AUTHOR_SHARE_PERCENT = 40;
/** Compatibility default; an author's actual rate comes from their cohort/terms. */
export const AUTHOR_SHARE_PERCENT = STANDARD_AUTHOR_SHARE_PERCENT;
export const ROYALTY_PLATFORM_PERCENT = 30;
export const BOOST_COST = 200;
export const BOOST_DAYS = 7;
export const MIN_PAYOUT_JETONS = 500;
export const MIN_PAID_WORDS = 100;
export const MIN_PAYOUT_AGE = 18;
export const AUTHOR_REFERRAL_COMMISSION_PERCENT = 5;
export const WEEKLY_EXTRA_VOTE_COST = 34;
export const WEEKLY_AUTHOR_POOL_PERCENT = 50;
export const WEEKLY_RANK_REWARD_SPLIT = [50, 30, 20] as const;

/** Google Play product id -> jetons credited. Prices live in Play / RevenueCat. */
export const JETON_PRODUCTS: Record<string, number> = {
  spektrum_jeton_starter: 300,
  spektrum_jeton_popular: 575,
  spektrum_jeton_super: 1200,
  spektrum_jeton_mega: 2500,
};

/**
 * TRY paid per earned jeton. Based on the current Turkey price of 2500 jetons
 * at TRY 650, net after 20% VAT and a 15% store fee is about TRY 0.184 per
 * jeton. The TRY 0.18 default is rounded down to keep payouts within proceeds.
 */
export function payoutRate() {
  const value = Number(process.env.PAYOUT_TRY_PER_JETON);
  return Number.isFinite(value) && value > 0 ? value : 0.18;
}

export const AUTHOR_AGREEMENT = [
  {
    title: "1. Yazarlık başvurusu",
    content: "Yazar Paneli, ücretli bölüm, kazanç ve öne çıkarma özellikleri yalnızca bu sözleşmeyi kabul edip başvurusu SPEKTRUM tarafından onaylanan yazarlara açılır. SPEKTRUM başvuruyu reddedebilir; kuralların ihlali halinde onayı kaldırabilir.",
  },
  {
    title: "2. Ücretli bölüm gelir paylaşımı",
    content: "Google Play mağaza kesintileri ve yürürlükteki vergiler sonrası net gelir esas alınır. İlk ücretli bölümünü yayımlayan ilk 40 yazara, sözleşmenin yürürlük tarihinden itibaren bir yıl boyunca net gelirin %50'si; 41. yazar ve sonrakilere %40'ı yazar kazancı olarak tahakkuk eder. İlk 40 sırası, ilk ücretli bölümün yayımlanma sırasına göre belirlenir. İlk yılın sonunda oran ayrıca belirlenir ve yürürlüğe alınana kadar son geçerli oran kullanılır. Özel yazılı anlaşmalar bu genel oranların önüne geçebilir. Ücretsiz okumalar kazanç oluşturmaz. Oran değişiklikleri yalnızca yürürlük tarihinden sonraki açılışlara uygulanır; önce tahakkuk etmiş kazanç geriye dönük değiştirilmez.",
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
