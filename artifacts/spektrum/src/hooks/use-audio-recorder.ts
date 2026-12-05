import { useEffect, useRef, useState } from "react";
import { MAX_AUDIO_FILE_BYTES } from "@/lib/audio-file";

export function useAudioRecorder(onFile: (file: File) => void, onError: (message: string) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  const start = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Bu tarayıcı doğrudan ses kaydını desteklemiyor. MP3 veya M4A dosyası seçebilirsin.");
      }
      const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error("Tarayıcının kayıt biçimi desteklenmiyor. MP3 veya M4A dosyası seçebilirsin.");
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { input.getTracks().forEach(track => track.stop()); return; }
      stream.current = input;
      const instance = new MediaRecorder(input, { mimeType: mime });
      recorder.current = instance;
      const chunks: Blob[] = [];
      let bytes = 0, failed = false;
      instance.ondataavailable = event => {
        bytes += event.data.size;
        if (bytes > MAX_AUDIO_FILE_BYTES) {
          failed = true;
          onError("Ses kaydı 100 MB sınırını aştı. Daha kısa bir kayıt oluştur.");
          if (instance.state === "recording") instance.stop();
        } else if (event.data.size) chunks.push(event.data);
      };
      instance.onerror = () => { failed = true; onError("Ses kaydı tamamlanamadı. Tekrar dene."); input.getTracks().forEach(track => track.stop()); setRecording(false); };
      instance.onstop = () => {
        input.getTracks().forEach(track => track.stop());
        if (!alive.current) return;
        setRecording(false);
        if (failed) return;
        const type = mime.startsWith("audio/mp4") ? "audio/mp4" : "audio/webm";
        const blob = new Blob(chunks, { type });
        if (!blob.size) { onError("Ses kaydı boş. Mikrofona izin verip tekrar dene."); return; }
        onFile(new File([blob], `Ses-kaydi-${Date.now()}.${type === "audio/mp4" ? "m4a" : "webm"}`, { type }));
      };
      instance.start(1000);
      setRecording(true);
    } catch (error) {
      stream.current?.getTracks().forEach(track => track.stop());
      onError(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Mikrofon izni verilmedi. Tarayıcı ayarlarından izin verip tekrar dene."
        : error instanceof Error ? error.message : "Ses kaydı başlatılamadı.");
    }
  };
  return { recording, start, stop: () => { if (recorder.current?.state === "recording") recorder.current.stop(); } };
}
