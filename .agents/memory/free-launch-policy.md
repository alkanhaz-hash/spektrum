---
name: Jeton, ücretli bölüm ve ses kapsamı
description: Ücretli bölüm ve ses kuralları, erken yazar payları, RevenueCat ve cüzdan güvenliği.
---
Kullanıcı 2026-12-26'da ücretli bölüm, jeton, yazar paneli ve öne çıkarmayı istedi; eski "jetonlar gizli kalsın" kararı geçersiz.

Kurallar: ücretli bölüm en az 1.500 kelime olmalı. 2026-12-31'de kullanıcı yeni bir yazar gelir modeli planı belirtti: Google Play komisyonları ve vergiler çıktıktan sonra ilk 40 yazara bir yıl boyunca kalan net gelirin %50'si, sonraki yazarlara %40 verilecek; özel anlaşmalarla daha yüksek oranlar mümkün. Referans sahibi, davet ettiği yazarın kazancının %5'ini SPEKTRUM'dan komisyon olarak alabilir. İlk 40'ın nasıl sayılacağı, bir yıllık sürenin başlangıç/bitişi ve özel anlaşmaların kapsamı netleştirilmeden uygulama veya sözleşme metni değiştirilmemeli. Bu yeni plan, önceki ilk 30 yazar için %80 jeton payı/%70 telif payı notunu geçersiz kılar; mevcut kod ve sözleşmeler henüz güncellenmiş değildir.

Yazar bölüm sesini ücretsiz veya metinden ayrı jeton fiyatıyla sunabilir; ücretli metnin sesi daha pahalı olabilir. Okurlar ve yazarlar jetonla kitabı öne çıkarabilir; okur jetonu doğrudan yazara bağışlamaz. Haftalık oylar jetonla alınır; 1, 3, 5 ve 6 oy seçenekleri istenmiştir. Kelime başına jeton oranı rakip araştırmasına göre belirlenecek, kamuya açık fiyat yoksa varsayım yapılmayacak.

**Why:** Kullanıcı ilk yazar grubuna süreli, daha yüksek net gelir payı vermek ve referansla yeni yazar kazanımını ödüllendirmek istiyor.

**How to apply:** Uygulamadan önce net gelir matrahını, ilk 40'ın sıralama ölçütünü, bir yıllık sürenin ne zaman başladığını ve süre bitince oranı tanımla. Özel oranları imzalı sözleşmeye bağla; referans komisyonunu yazar payını düşürmeden platform payından öde, tekil atıf ve denetlenebilir kayıt kullan. Cüzdan/harcama doğrulamasını sunucu tarafında tut; RevenueCat satın alımlarını Play kurulumu tamamlandıktan sonra gerçek cihazda doğrula.

Ses dosyaları Cloudflare R2 kullanabilir; bu onay fotoğraf, kullanıcı kaydı veya kitap metni taşıma izni değildir.
