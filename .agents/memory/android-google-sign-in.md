---
name: Android Google girişini doğrulama
description: Sessiz Google dönüşlerini yorumlama ve Android girişinin gerçek doğrulama sınırı.
---
Google Android SDK'sının `cancelled` sonucu her zaman kullanıcının iptal ettiğini kanıtlamaz; yapılandırma uyuşmazlığı da böyle dönebilir.

**Why:** Kullanıcı hesap seçtiği hâlde kayıt ekranına sessizce döndüğünü bildirdi. Google Sign-In kütüphanesinin resmî sorun giderme belgesi de bu Android davranışını doğruluyor: https://react-native-google-signin.github.io/docs/troubleshooting#unexpected_cancelled

**How to apply:** Sessiz dönüşte girişin başarılı olduğunu varsayma ve önceki Google hesabının anahtarlarını kullanarak otomatik giriş yaptırma. Başarılı hesap seçimi ile iptali ayır. Firebase'de bir SHA kaydının bulunması tek başına yeterli değildir; telefona yüklenen dağıtımın sertifikasıyla eşleşmesi gerekir. Web Google girişinin çalışması veya önizlemenin açılması, Play'den indirilen uygulamadaki Google girişini doğrulamaz. Android doğrulaması yapılmadığında bu sınırı açıkça belirt.

## Kayıt deneyimi

Google ile kimlik doğrulaması, SPEKTRUM profil kaydının tamamlandığı anlamına gelmez. Kullanıcı Google düğmesine açıkça bastığında hesap seçebilmeli; yeni hesapta takma ad, doğum tarihi ve gerekli onaylar atlanmamalı. Normal uygulama açılışında mevcut oturumun korunması ayrı bir beklentidir.

**Why:** Kullanıcı, yayımlanmış güncellemeyi silip yeniden yükleyerek denedi; hesap seçim ekranının atlandığını ve Google kaydından sonra kullanıcı adı/yaş ekranlarının hiç gelmediğini bildirdi. Google hesabı bilgilerinin otomatik kullanılması, beklediği profil oluşturma deneyimi değil.

**How to apply:** Kimlik sağlayıcısı başarısını ve profil kurulumu başarısını ayrı doğrula. Yeni kayıt yanında, daha önce eksik kalmış Google hesabıyla tekrar girişi ve uygulama yeniden açılışını da kapsa. Mevcut kullanıcıların seçtiği profil adı veya fotoğrafını sağlayıcı verileriyle değiştirme.
