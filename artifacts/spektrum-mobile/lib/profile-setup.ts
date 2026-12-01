type SetupProfile = {
  nicknameSet?: boolean;
  birthDate?: string;
  termsAcceptedAt?: unknown;
  kvkkNoticeAcknowledgedAt?: unknown;
};

export function needsProfileSetup(profile: SetupProfile | null, isGoogleUser: boolean): boolean {
  if (!profile) return false;
  return profile.nicknameSet === false || (isGoogleUser && (
    profile.nicknameSet !== true || !profile.birthDate ||
    !profile.termsAcceptedAt || !profile.kvkkNoticeAcknowledgedAt
  ));
}

export function validateProfileSetup(details: {
  displayName: string; birthDate: string; gender: string; termsAccepted: boolean; kvkkAcknowledged: boolean;
}, today = new Date()): void {
  const name = details.displayName.trim();
  if (name.length < 3 || name.length > 30) throw new Error("Takma ad 3–30 karakter olmalı.");
  const birth = new Date(`${details.birthDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(details.birthDate) || !Number.isFinite(birth.getTime())
    || birth.toISOString().slice(0, 10) !== details.birthDate || birth.getUTCFullYear() < 1900) {
    throw new Error("Geçerli bir doğum tarihi gir (YYYY-AA-GG).");
  }
  const cutoff = new Date(Date.UTC(today.getFullYear() - 13, today.getMonth(), today.getDate()));
  if (birth > cutoff) throw new Error("En az 13 yaşında olmalısın.");
  if (!["kadin", "erkek", "belirtmiyorum"].includes(details.gender)) throw new Error("Cinsiyet seçimini yap.");
  if (!details.termsAccepted || !details.kvkkAcknowledged) {
    throw new Error("Kullanıcı Sözleşmesi ve KVKK Aydınlatma Metni onayı gereklidir.");
  }
}
