---
name: Mevcut Play uygulamasına gönderim
description: EAS submit sırasında doğru Android hedefinin ayrıca seçilmesi gerektiği.
---
EAS submit, seçilen build profilinin ortam değerlerini otomatik devralmaz. Mevcut Play uygulamasına gönderirken dinamik config'in hedef seçimini submit işlemine de sağla.

**Why:** Doğru uygulama için üretilmiş bir AAB'nin kimlik bilgisi araması, submit varsayılan config ile çalışırsa farklı paket kimliğine gidebilir.

**How to apply:** Submit öncesi çözümlenen paket kimliğini doğrula; build sırasında kullanılan mevcut Play hedefini submit ortamında da seç. Firebase servis hesabını Google Play gönderim anahtarı olarak varsayma.

SPEKTRUM artık Play üretimindedir. Kullanıcının yeni mağaza sürümleri için istediği hedef test kanalları değil doğrudan üretim kanalıdır.

**Why:** Kullanıcı, “Artık test olayı bitti direk yayınlanacak güncelleme” diyerek yayın hedefini açıkça belirledi.

**How to apply:** Yapım, paket, imza ve güvenlik doğrulamalarını koru; bunlar yeni bir test kanalı sürümü çıkarmak değildir. Kullanıcı ayrıca istemedikçe dahili/açık test sürümü gönderme. Yalnız AAB hazırlama görevinde otomatik mağaza gönderimini kapalı tut; üretime gönderimi ilgili yayın adımında yap.
