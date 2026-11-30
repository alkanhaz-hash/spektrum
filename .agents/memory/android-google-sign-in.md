---
name: Android Google girişini doğrulama
description: Sessiz Google dönüşlerini yorumlama ve Android girişinin gerçek doğrulama sınırı.
---
Google Android SDK'sının `cancelled` sonucu her zaman kullanıcının iptal ettiğini kanıtlamaz; yapılandırma uyuşmazlığı da böyle dönebilir.

**Why:** Kullanıcı hesap seçtiği hâlde kayıt ekranına sessizce döndüğünü bildirdi. Google Sign-In kütüphanesinin resmî sorun giderme belgesi de bu Android davranışını doğruluyor: https://react-native-google-signin.github.io/docs/troubleshooting#unexpected_cancelled

**How to apply:** Sessiz dönüşte girişin başarılı olduğunu varsayma ve önceki Google hesabının anahtarlarını kullanarak otomatik giriş yaptırma. Başarılı hesap seçimi ile iptali ayır. Firebase'de bir SHA kaydının bulunması tek başına yeterli değildir; telefona yüklenen dağıtımın sertifikasıyla eşleşmesi gerekir. Web Google girişinin çalışması veya önizlemenin açılması, Play'den indirilen uygulamadaki Google girişini doğrulamaz. Android doğrulaması yapılmadığında bu sınırı açıkça belirt.
