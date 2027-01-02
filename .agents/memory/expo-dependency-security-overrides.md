---
name: Expo güvenli bağımlılık güncellemeleri
description: Expo SDK 54 ve Metro 0.83 uyumluluğunu bozan güvenlik override'ları.
---
Expo SDK 54 / Metro 0.83 şu anda görsel dosya yollarını `image-size` 1.x davranışıyla işler; otomatik olarak 2.x'e yükseltmek web paketlemesini bozabilir. Metro davranışı uyumlu hale gelene veya Metro yaması eklenene kadar 1.2.1 sürümünü kullan.

`@babel/core` sürümünü 7.x aralığında tut. Açık üst sınırı olmayan `>=7.29.6` override'ı Babel 8'e geçip Expo'nun Babel presetini çalıştırmayabilir.

Expo SDK 54'un `@expo/cli` Android şablonunu çözerken kullandığı `tar` bağımlılığını 7.x ana sürümünde tut; `tar` 7'yi 8'e taşıyan geniş güvenlik override'ı EAS prebuild'i `extract needs input or file` hatasıyla durdurabiliyor. Güvenlik düzeltmesini 7.x içinde (şu an `7.5.24`) tut.

**Why:** Güvenlik otomatik düzeltmesi Metro'nun asset dönüştürmesini ve Expo production transform testini bozdu; EAS Android prebuild'i de başarılı sürüm `tar` 7.x iken 8.x'e geçince düştü.

**How to apply:** Expo bağımlılık override'larından sonra hem Metro web paketlemesini hem production i18n dönüşüm testini çalıştır; EAS prebuild için `tar` ana sürümünü koru.
