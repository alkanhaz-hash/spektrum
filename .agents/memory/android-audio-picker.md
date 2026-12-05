---
name: Android tarayıcıda ses seçimi
description: Dahili mikrofon kaydı ile Android sistem dosya seçicisinin ayrı doğrulanması.
---
Tarayıcı içindeki mikrofon kaydını, Android sistem seçicisinin sunduğu harici kayıt seçeneğiyle aynı akış sayma; dahili kayıt seçeneğini koru.

**Why:** Kullanıcı 2026-12-05 tarihinde dahili Ses kaydet ile kaydını sorunsuz yayınladığını doğruladı. Aynı telefonda dosya seçimi sonrasında sayfanın yenilendiğini ve seçimin kaybolduğunu bildirdi. Bu yüzden dahili kaydın başarısı, sistem seçicisinin güvenilirliğini kanıtlamıyor.

**How to apply:** Dosya seçicisi değişikliklerini gerçek Android belge sağlayıcısıyla ayrıca doğrula. Tam dosyayı JavaScript belleğine alma gereksinimine dikkat et; yenilenmenin kesin nedeni cihazda yeniden üretilmeden bellek hatası olarak ilan edilmemeli.

Süre ve Cues bilgisi olmayan Android MediaRecorder WebM kaydında HTTP 200/206 yanıtı gelmesi, tarayıcıda oynatmanın çalıştığını kanıtlamaz.

**Why:** Gerçek telefon kaydı Opus olarak çözümlenebildi ve sunucu bütün dosyayı doğru sundu; buna rağmen Chromium oynatmada demuxer seek hatası verdi. Tam dosyayı Blob URL'ye almak bir ayrı kontrolde çalışsa da gerçek oynatıcıda, yeni medya elemanı oluşturulduğunda bile tutarlı çalışmadı. Bu yöntem doğrulanmış çözüm değildir.

**How to apply:** Aynı Blob/yeni eleman denemesini kanıtsız tekrarlama. Süre ve arama indeksini normalleştiren sunucu tarafı remux/dönüşüm yaklaşımını değerlendir; mevcut kullanıcı kayıtlarını silmeden ve oynatma zamanının ilerlediğini doğrulayarak ilerle.
