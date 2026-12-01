---
name: Expo önizleme izleyicisi
description: Metro'nun geçici test görselleri kopyalanırken oluşabilen dosya izleme yarışını ayırt etme.
---
Test kanıtı görsellerinin geçici kopya dizinleri uygulama kaynakları gibi izlenmemeli.

**Why:** Tarayıcı testleri başarıyla bitmesine rağmen, ekran görüntüsü aktarımının kısa ömürlü `.copy-*` dizini Metro'nun dizin taraması ile izleme başlangıcı arasında silindi; `ENOENT` hatası geliştirme sunucusunu kapattı. Bu bir uygulama ekranı veya Android yayın hatası değildi.

**How to apply:** Önizleme testi sonunda sunucu düşerse dosya izleyicisinin hata yolunu kontrol et. Geçici test kanıtlarını izleme dışında bırak; gerçek görsel veya paylaşılan kaynak dizinlerinin tamamını dışlama.
