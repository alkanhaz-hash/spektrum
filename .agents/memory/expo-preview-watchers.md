---
name: Expo önizleme izleyicisi
description: Metro'nun kısa ömürlü dizinlerde ENOENT ile çökmesi, önizlemeyi ve /api vekilini birlikte düşürür.
---
Metro tüm çalışma alanı kökünü izlememeli; Expo'nun varsayılan watchFolders listesi yeterli. Kısa ömürlü test kanıtları da izleme dışında kalmalı.

**Why:** Hem `.copy-*` görsel dizinleri hem `.local` altındaki geçici klasörler tarama ile izleme arasında silinip sunucuyu kapattı. Sunucu /api vekilliği de yaptığı için uygulamada "servis geçerli yanıt vermedi" benzeri hatalar görülebilir.

**How to apply:** Önizlemede API hatası raporlanırsa önce Metro iş akışının ayakta olup olmadığını ve günlükteki `watch` ENOENT izini kontrol et.
