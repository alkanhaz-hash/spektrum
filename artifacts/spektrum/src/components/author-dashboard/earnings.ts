export type EarningsTransaction = {
  id: string;
  type: string;
  amount: number;
  title?: string;
  createdAt: number;
  storyId?: string;
  chapterId?: string;
  weekId?: string;
};

export function transactionSource(type: string, _title?: string): string {
  const normalized = type.toLocaleLowerCase("tr-TR").replace(/[_\s-]/g, "");
  if (normalized === "earn" || normalized.includes("chapter") || normalized.includes("sale") || normalized.includes("unlock") || normalized.includes("bölüm")) {
    return "Bölüm satışı kazancı";
  }
  if (normalized.includes("weekly") || normalized.includes("prize") || normalized.includes("vote") || normalized.includes("hafta")) {
    return "Haftalık oy ödülü";
  }
  if (normalized.includes("referral") || normalized.includes("commission") || normalized.includes("davet")) {
    return "Davet komisyonu";
  }
  return "Diğer kredi";
}

export function newestTransactions<T extends { createdAt: number }>(transactions: T[]): T[] {
  return [...transactions].sort((a, b) => b.createdAt - a.createdAt);
}

export function transactionDate(timestamp: number, locale = "tr-TR"): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Tarih yok";
  return new Date(timestamp).toLocaleString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
