export function money(n: number, currency = 'USD', digits = 2): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** Whole dollars, for headline numbers. */
export const money0 = (n: number, currency = 'USD') => money(Math.round(n), currency, 0);

export function inDays(days: number | null): string {
  if (days == null) return 'date unknown';
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** Whole days between now and an ISO date or timestamp. Positive = in the future. */
export function daysFromNow(iso: string | null, now = new Date()): number | null {
  if (!iso) return null;
  const then = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(then.getTime())) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOf(then) - startOf(now)) / 86_400_000);
}
