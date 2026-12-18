// Turns stored charges, usage signals and cancellations into subscriptions.
// Runs over everything stored for a user (not just the latest scan chunk), so it's safe to re-run.

import { KNOWN_MERCHANTS } from './merchants.ts';
import type { Cycle, SubscriptionDraft } from './types.ts';

/** The thresholds for recurrence. Change them here only, and update recurrence.test.ts. */
export const RECURRENCE = {
  /** Median gap between charges, in days, for each cycle. */
  GAPS: { weekly: [6, 8], monthly: [26, 35], yearly: [350, 380] } as Record<Cycle, [number, number]>,
  /** Charges of the same amount this close together are one charge sent twice (receipt + invoice). */
  DUPLICATE_WITHIN_DAYS: 2,
  /** Overdue by this share of a cycle with no new charge = lapsed. */
  LAPSED_AFTER: 0.5,
} as const;

export interface ChargeRecord {
  merchantKey: string;
  merchantSlug: string | null;
  label: string | null;
  amount: number;
  currency: string;
  chargedAt: string;
  plan: string | null;
  cycleHint: Cycle | null;
}

export interface UsageRecord {
  merchantKey: string;
  seenAt: string;
}

export interface CancelRecord {
  merchantKey: string;
  seenAt: string;
}

const DAY = 86_400_000;
const ms = (iso: string) => new Date(iso).getTime();
const round2 = (n: number) => Math.round(n * 100) / 100;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function cycleFromGap(days: number): Cycle | null {
  for (const [cycle, [lo, hi]] of Object.entries(RECURRENCE.GAPS) as [Cycle, [number, number]][]) {
    if (days >= lo && days <= hi) return cycle;
  }
  return null;
}

/** Adds one cycle to a date, calendar-aware: Jan 31 + 1 month = Feb 28. Returns YYYY-MM-DD (UTC). */
export function addCycle(iso: string, cycle: Cycle): string {
  const d = new Date(iso);
  if (cycle === 'weekly') return new Date(d.getTime() + 7 * DAY).toISOString().slice(0, 10);
  const months = cycle === 'monthly' ? 1 : 12;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay))).toISOString().slice(0, 10);
}

const cycleDays: Record<Cycle, number> = { weekly: 7, monthly: 30.44, yearly: 365.25 };

/** Drops the second copy of a charge sent twice (same amount within a couple of days). */
function dedupe(charges: ChargeRecord[]): ChargeRecord[] {
  const out: ChargeRecord[] = [];
  for (const c of charges) {
    const prev = out[out.length - 1];
    if (prev && prev.amount === c.amount && ms(c.chargedAt) - ms(prev.chargedAt) <= RECURRENCE.DUPLICATE_WITHIN_DAYS * DAY) continue;
    out.push(c);
  }
  return out;
}

function latest<T extends { merchantKey: string; seenAt: string }>(rows: T[], key: string): string | null {
  let best: string | null = null;
  for (const r of rows) if (r.merchantKey === key && (best == null || ms(r.seenAt) > ms(best))) best = r.seenAt;
  return best;
}

/**
 * One draft per service that charges on a regular cycle.
 * A service needs two or more charges with a weekly/monthly/yearly gap, or a single charge whose
 * receipt states the cycle. One stray receipt with no stated cycle is never a subscription.
 */
export function buildSubscriptions(
  charges: ChargeRecord[],
  usage: UsageRecord[],
  cancels: CancelRecord[],
  now = new Date(),
): SubscriptionDraft[] {
  const byKey = new Map<string, ChargeRecord[]>();
  for (const c of charges) {
    const list = byKey.get(c.merchantKey) ?? [];
    list.push(c);
    byKey.set(c.merchantKey, list);
  }

  const drafts: SubscriptionDraft[] = [];
  for (const [key, all] of byKey) {
    const sorted = [...all].sort((a, b) => ms(a.chargedAt) - ms(b.chargedAt));
    // Compare like with like: only charges in the latest currency.
    const currency = sorted[sorted.length - 1].currency;
    const list = dedupe(sorted.filter((c) => c.currency === currency));
    const last = list[list.length - 1];

    const hint = [...list].reverse().find((c) => c.cycleHint)?.cycleHint ?? null;
    let cycle: Cycle | null = null;
    if (list.length >= 2) {
      const gaps = list.slice(1).map((c, i) => (ms(c.chargedAt) - ms(list[i].chargedAt)) / DAY);
      cycle = cycleFromGap(median(gaps));
      // Irregular gaps but the receipts say what cycle it is: trust the receipts.
      if (!cycle) cycle = hint;
    } else {
      cycle = hint;
    }
    if (!cycle) continue;

    const earlier = list.slice(0, -1);
    const avgAmount = earlier.length ? round2(earlier.reduce((a, c) => a + c.amount, 0) / earlier.length) : null;
    const known = KNOWN_MERCHANTS.find((m) => m.slug === last.merchantSlug);
    const nextRenewal = addCycle(last.chargedAt, cycle);
    const overdueDays = (now.getTime() - ms(nextRenewal)) / DAY;

    const cancelAt = latest(cancels, key);
    const cancelledAt = cancelAt && ms(cancelAt) >= ms(last.chargedAt) ? cancelAt : null;
    const chargedAfterCancel = cancelAt != null && cancelledAt == null;

    drafts.push({
      merchantKey: key,
      merchantSlug: last.merchantSlug,
      name: known?.name ?? last.label ?? key,
      plan: [...list].reverse().find((c) => c.plan)?.plan ?? null,
      category: known?.category ?? null,
      amount: last.amount,
      currency: last.currency,
      cycle,
      avgAmount,
      firstSeenAt: list[0].chargedAt,
      lastChargeAt: last.chargedAt,
      nextRenewal,
      lastUsedAt: latest(usage, key),
      cancelledAt,
      chargedAfterCancel,
      lapsed: overdueDays > cycleDays[cycle] * RECURRENCE.LAPSED_AFTER,
    });
  }
  return drafts.sort((a, b) => a.merchantKey.localeCompare(b.merchantKey));
}
