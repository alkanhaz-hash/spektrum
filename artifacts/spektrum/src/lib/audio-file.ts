export const MAX_AUDIO_FILE_BYTES = 100 * 1024 * 1024;

/** Wrap the Blob without loading up to 100 MB into JavaScript memory on phones. */
export async function copyAudioFile(file: File): Promise<File> {
  const extension = /\.(mp3|m4a|webm)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!extension) throw new Error("Bu kayıt biçimi desteklenmiyor. MP3, M4A veya WebM seçebilir ya da buradaki Ses kaydet düğmesini kullanabilirsin.");
  if (!file.size) throw new Error("Seçilen ses dosyası boş. Kaydı dosyaya kaydedip tekrar seç.");
  if (file.size > MAX_AUDIO_FILE_BYTES) throw new Error("Dosya 100 MB sınırını aşıyor.");
  return new File([file], file.name, {
    type: extension === "mp3" ? "audio/mpeg" : extension === "webm" ? "audio/webm" : "audio/mp4",
    lastModified: file.lastModified,
  });
}
