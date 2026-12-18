import type { Flag, Subscription } from './types';

/** The core product rules. Change thresholds here only. */
export const RULES = {
  /** No usage signal for this many days = unused. */
  UNUSED_DAYS: 60,
  /** Renews within this many days... */
  FORGOTTEN_RENEW_DAYS: 7,
  /** ...and no usage for this many days = forgotten. */
  FORGOTTEN_IDLE_DAYS: 30,
  /** Current charge more than this much above the average = price up. */
  PRICEUP_RATIO: 0.1,
} as const;

type FlagInput = Pick<Subscription, 'amount' | 'avgAmount' | 'lastUsedDays' | 'renewsInDays'>;

export function computeFlags(s: FlagInput): Flag[] {
  const flags: Flag[] = [];
  const idle = s.lastUsedDays;
  if (idle != null && idle >= RULES.UNUSED_DAYS) {
    flags.push('unused');
  } else if (
    idle != null &&
    idle >= RULES.FORGOTTEN_IDLE_DAYS &&
    s.renewsInDays != null &&
    s.renewsInDays >= 0 &&
    s.renewsInDays <= RULES.FORGOTTEN_RENEW_DAYS
  ) {
    flags.push('forgotten');
  }
  if (s.avgAmount != null && s.avgAmount > 0 && s.amount > s.avgAmount * (1 + RULES.PRICEUP_RATIO)) {
    flags.push('priceup');
  }
  return flags;
}

/** What one subscription costs per month, whatever its cycle. */
export function monthlyCost(s: Pick<Subscription, 'amount' | 'cycle'>): number {
  if (s.cycle === 'yearly') return s.amount / 12;
  if (s.cycle === 'weekly') return (s.amount * 52) / 12;
  return s.amount;
}

/** Charges per year for a cycle. */
const perYear = { weekly: 52, monthly: 12, yearly: 1 } as const;

/**
 * Money lost per year to this subscription's flags.
 * Unused or forgotten: the whole cost. Price up only: just the increase.
 */
export function yearlyWaste(s: Subscription, flags = computeFlags(s)): number {
  if (s.status === 'cancelled') return 0;
  if (flags.includes('unused') || flags.includes('forgotten')) return monthlyCost(s) * 12;
  if (flags.includes('priceup') && s.avgAmount != null) return (s.amount - s.avgAmount) * perYear[s.cycle];
  return 0;
}

/** Price change as a whole percent, e.g. 17. Null without history. */
export function priceChangePct(s: Pick<Subscription, 'amount' | 'avgAmount'>): number | null {
  if (s.avgAmount == null || s.avgAmount <= 0) return null;
  return Math.round((s.amount / s.avgAmount - 1) * 100);
}

export interface Totals {
  monthly: number;
  yearly: number;
  waste: number;
  saved: number;
  flagged: number;
  active: number;
}

export function totals(subs: Subscription[]): Totals {
  const active = subs.filter((s) => s.status === 'active');
  const monthly = active.reduce((a, s) => a + monthlyCost(s), 0);
  return {
    monthly,
    yearly: monthly * 12,
    waste: active.reduce((a, s) => a + yearlyWaste(s), 0),
    saved: subs.filter((s) => s.status === 'cancelled').reduce((a, s) => a + monthlyCost(s) * 12, 0),
    flagged: active.filter((s) => computeFlags(s).length > 0).length,
    active: active.length,
  };
}
