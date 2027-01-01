---
name: Jeton, ücretli bölüm ve ses kapsamı
description: Ücretli bölüm ve ses kuralları, erken yazar payları, RevenueCat ve cüzdan güvenliği.
---
Kullanıcı 2026-12-26'da ücretli bölüm, jeton, yazar paneli ve öne çıkarmayı istedi; eski "jetonlar gizli kalsın" kararı geçersiz.

Kurallar: ücretli bölüm en az 1.500 kelime olmalı. 2026-12-31'de kullanıcı yeni bir yazar gelir modeli planı belirtti: Google Play komisyonları ve vergiler çıktıktan sonra ilk 40 yazara bir yıl boyunca kalan net gelirin %50'si, sonraki yazarlara %40 verilecek; özel anlaşmalarla daha yüksek oranlar mümkün. İlk 40, ilk ücretli yayın sırasına göre sayılacak; her yazarın bir yılı sözleşmesinin yürürlük tarihinde başlayacak. Yıl sonundaki oran o zaman belirlenecek; son geçerli oran yeni karar çıkana kadar korunacak. 2027-01-01 itibarıyla henüz ücretli yayın yapan yazar yok; sıra ilk gerçek ücretli yayınla başlayacak. Kullanıcı ayrıca referans sahibine, davet ettiği yazar kazandıkça süre sınırı olmadan %5 komisyon verilmesini onayladı; bu komisyon SPEKTRUM tarafından karşılanır, davet edilen yazarın payından kesilmez. Uygulamadaki matrah, yazara gerçekten kredilenen jeton kazancıdır; yeni gelir türleri eklenirse komisyon kapsamı ayrıca korunmalıdır. Bu yeni plan, önceki ilk 30 yazar için %80 jeton payı/%70 telif payı notunu geçersiz kılar.

Yazar bölüm sesini ücretsiz veya metinden ayrı jeton fiyatıyla sunabilir; ücretli metnin sesi daha pahalı olabilir. Okurlar ve yazarlar jetonla kitabı öne çıkarabilir; okur jetonu doğrudan yazara bağışlamaz. Haftalık oylar jetonla alınır; 1, 3, 5 ve 6 oy seçenekleri istenmiştir. Kelime başına jeton oranı rakip araştırmasına göre belirlenecek, kamuya açık fiyat yoksa varsayım yapılmayacak.

**Why:** Kullanıcı ilk yazar grubuna süreli, daha yüksek net gelir payı vermek ve referansla yeni yazar kazanımını ödüllendirmek istiyor.

**How to apply:** İlk 40/yeni yazar paylarını, sözleşme başlangıcını, yıl sonu oranı belirleme sürecini ve özel anlaşmaları sözleşmede netleştir. Referans için tekil atıf kullan; %5'i platform tarafından, davet edilen yazarın gerçek jeton kazancına göre ve kazandığı sürece hesapla; yazar payını azaltma. Yeni gelir türleri eklenirse yönlendirme komisyonunu da o kazançlara uygula. Cüzdan/harcama doğrulamasını sunucu tarafında tut; RevenueCat satın alımlarını Play kurulumu tamamlandıktan sonra gerçek cihazda doğrula.

Ses dosyaları Cloudflare R2 kullanabilir; bu onay fotoğraf, kullanıcı kaydı veya kitap metni taşıma izni değildir.
