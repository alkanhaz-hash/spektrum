export function formatBirthDateInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

export function parseBirthDateInput(value: string): string | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function isBirthDateUnder13(value: string, today = new Date()): boolean {
  const isoDate = parseBirthDateInput(value);
  if (!isoDate) return false;
  const cutoff = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  cutoff.setFullYear(cutoff.getFullYear() - 13);
  const cutoffIso = [
    cutoff.getFullYear().toString().padStart(4, "0"),
    (cutoff.getMonth() + 1).toString().padStart(2, "0"),
    cutoff.getDate().toString().padStart(2, "0"),
  ].join("-");
  return isoDate > cutoffIso;
}
