---
name: Başlangıç kitaplarının kapak teslimi
description: İzinli Türkçe ve İngilizce başlangıç kitaplarındaki küçük gömülü kapakların neden dış bağlantı kullanmadığı.
---

İzinli Türkçe ve İngilizce başlangıç kitaplarının küçük WebP kapakları, dış depolama adresi yerine veri URL'si olarak teslim edilir. Bu kapakları yalnızca HTTP adresi olmadıkları için bozuk sayma.

**Why:** Firebase Storage yazmaları `accountDisabled`, eski Türkçe kapak okumaları HTTP 402 ile reddedildi. Kullanıcının ücretsiz devam etme isteği doğrultusunda yeni ücretli servis açılmadan, web ve mobilde desteklenen küçük gömülü kapaklar seçildi. Kullanıcı Türkçe kapakların da onarılmasını açıkça istedi.

**How to apply:** Kapakları işlerken veri URL'lerini koru; bunlara Storage silme işlemi uygulama. Bu, küçük başlangıç kapaklarına özel bir istisnadır, genel kullanıcı yüklemelerini Firestore'a taşıma kararı değildir. Storage'a taşımadan önce erişimi doğrula ve kullanıcı kapsamını koru.

Kullanıcı geometrik İngilizce kapakları açıkça reddetti; başlığa ve konuya uygun güzel, gerçekçi kapaklar istiyor. Gömülü teslim yöntemi görsel tasarım tercihi değildir; soyut desenleri gerçekçi kapak yerine kullanma.

**Why:** Kullanıcı mevcut İngilizce kapakların kitap isimlerine uygun olmadığını özellikle belirtti. Görsel erişimin çalışması tasarım talebinin karşılandığı anlamına gelmez.

**How to apply:** Başlık ve hikâye içeriğini dikkate al, her kitabın görselini ayrı tasarla; nesne, sahne ve anatomi tutarlılığını kontrol et.
