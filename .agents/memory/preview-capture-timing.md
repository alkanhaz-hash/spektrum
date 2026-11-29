---
name: Önizleme görüntüsünde erken yüklenme anı
description: SPEKTRUM Firebase sayfalarında kısa ekran görüntüsünün gerçek içerik erişimini tek başına doğrulamaması.
---

Önizlemenin ilk otomatik ekran görüntüsü, çalışan bir kitap veya okuma ekranını da yüklenme iskeleti ya da dönen gösterge halinde yakalayabiliyor. Bu görüntü tek başına bölümün bulunmadığını veya sayfanın takıldığını göstermez.

**Why:** Misafir Firebase okumaları ve yüklenmesini bekleyen gerçek tarayıcı kontrolü başarılıyken, aynı sayfaların kısa görüntüleri yalnız başlangıç durumunu gösterdi.

**How to apply:** Önce misafir erişimiyle gerçek kayıtları doğrula. Kritik bir okuma akışının ekranda görünmesini doğrulamak gerekiyorsa ve kısa görüntü yeterli olmuyorsa, ardışık görüntü denemeleri yerine yüklenmesini bekleyen tek odaklı tarayıcı kontrolü kullan. Görmediğin ekranı başarılı diye sunma.
