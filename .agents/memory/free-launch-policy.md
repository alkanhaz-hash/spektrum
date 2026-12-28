---
name: Jeton, ücretli bölüm ve ses kapsamı
description: Ücretli bölüm ve ses kuralları, erken yazar payları, RevenueCat ve cüzdan güvenliği.
---
Kullanıcı 2026-12-26'da ücretli bölüm, jeton, yazar paneli ve öne çıkarmayı istedi; eski "jetonlar gizli kalsın" kararı geçersiz.

Kurallar: ücretli bölüm en az 1.500 kelime olmalı. İlk 30 onaylanan yazarın bölüm açılışı jeton payı %80, telif geliri payı %70 olarak sabit; sonraki yazarlar her iki oranda da daha düşük pay alır; kesin yüzdeleri ayrıca belirlenmeli ve değişiklik geçmişte kazanılmış jetonu etkilemez. Telif/lisans kullanımında yazar onayı korunur.

Yazar bölüm sesini ücretsiz veya metinden ayrı jeton fiyatıyla sunabilir; ücretli metnin sesi daha pahalı olabilir. Okurlar ve yazarlar jetonla kitabı öne çıkarabilir; okur jetonu doğrudan yazara bağışlamaz. Haftalık oylar jetonla alınır; 1, 3, 5 ve 6 oy seçenekleri istenmiştir. Kelime başına jeton oranı rakip araştırmasına göre belirlenecek, kamuya açık fiyat yoksa varsayım yapılmayacak.

**Why:** Kullanıcı erken yazarların oran korumasını ve ses, oy, kitap tanıtımı için gelir kurallarını açıkça belirledi.

**How to apply:** Cüzdan/harcama doğrulamasını sunucu tarafında tut; istemci bakiyesine güvenme. Paid metin ve ses için ayrı yetki kayıtları kullan. Rakip fiyatlarını kaynak ve tarih ile belirt. RevenueCat satın alımları, Play kurulumu tamamlandıktan sonra gerçek cihazda doğrulanmalı.

Ses dosyaları Cloudflare R2 kullanabilir; bu onay fotoğraf, kullanıcı kaydı veya kitap metni taşıma izni değildir.
