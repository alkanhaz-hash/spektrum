export function getProfileSaveError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === "profile-photo/rejected" && error instanceof Error) return error.message;
  if (code === "storage/quota-exceeded") {
    return "Fotoğraf hizmeti kota veya faturalandırma sınırı nedeniyle kullanılamıyor. Değişikliklerin kaydedilmedi. Lütfen daha sonra tekrar dene.";
  }
  if (code === "storage/unauthorized" || code === "permission-denied") {
    return "Profil değişikliğini kaydetme izni alınamadı. Değişikliklerin kaydedilmedi.";
  }
  if (code === "storage/unauthenticated") {
    return "Oturumunu yenileyip tekrar dene. Değişikliklerin kaydedilmedi.";
  }
  return "Profil kaydedilemedi. İnternet bağlantını kontrol edip tekrar dene.";
}
