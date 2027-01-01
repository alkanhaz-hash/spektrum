---
name: Expo güvenli bağımlılık güncellemeleri
description: Expo SDK 54 ve Metro 0.83 uyumluluğunu bozan güvenlik override'ları.
---
Expo SDK 54 / Metro 0.83 şu anda görsel dosya yollarını `image-size` 1.x davranışıyla işler; otomatik olarak 2.x'e yükseltmek web paketlemesini bozabilir. Metro davranışı uyumlu hale gelene veya Metro yaması eklenene kadar 1.2.1 sürümünü kullan.

`@babel/core` sürümünü 7.x aralığında tut. Açık üst sınırı olmayan `>=7.29.6` override'ı Babel 8'e geçip Expo'nun Babel presetini çalıştırmayabilir.

**Why:** Güvenlik otomatik düzeltmesi Metro'nun asset dönüştürmesini ve Expo production transform testini bozdu.

**How to apply:** Expo bağımlılık override'larından sonra hem Metro web paketlemesini hem de production i18n dönüşüm testini çalıştır.
