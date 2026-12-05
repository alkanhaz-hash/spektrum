---
name: Ücretsiz mobil yayın kapsamı
description: Jetonların gizli kalması ve yeniden istenen sesli kitabın ücretsiz, depolama doğrulamasına bağlı açılması.
---
Jeton, satın alma ve ücretli bölüm akışları gizli ve ücretsiz model dışında kalmalı. Kullanıcı sesli kitap özelliğini yeniden istedi; ses akışı ücretsiz kalmalı ve gerçek depolama erişimi doğrulanmadan açılmamalı.

**Why:** Kullanıcı daha önce jeton ve sesli kitap özelliklerini ertelemişti; 2026-12-01 tarihinde sesli kitap özelliğini yeniden eklemeyi istedi. Firebase Spark erişimi ses dosyası yüklemeyi engelleyebildiği için kodun hazır olması tek başına çalışır yayın anlamına gelmez.

**How to apply:** Ses özelliğini ücretli/jetonlu yapma. Firebase Storage için Blaze'e geçişi veya başka depolama sağlayıcısına geçişi ayrıca onay almadan yapma. Yükleme, oynatma, erişim kuralları ve gerçek Android arka plan davranışı doğrulanmadan kullanıcıya açma.

Kullanıcı Cloudflare R2'yi yalnızca ses dosyaları için onayladı; Firebase kimlik doğrulaması ve diğer veriler korunmalı.

**Why:** Kullanıcı R2 seçiminin Firebase altyapısını tamamen bırakmak anlamına gelmesinden endişe etti; tercih yalnızca ses depolamasını kapsıyor.

**How to apply:** R2 onayını fotoğrafları, kullanıcı kayıtlarını veya kitap metinlerini başka sağlayıcıya taşıma izni olarak yorumlama.
