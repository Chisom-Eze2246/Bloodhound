import { describe, expect, it } from 'vitest';
import { addCycle, buildSubscriptions, cycleFromGap, type ChargeRecord } from './recurrence.ts';

const NOW = new Date('2026-12-18T12:00:00Z');
const c = (o: Partial<ChargeRecord> & { chargedAt: string }): ChargeRecord => ({
  merchantKey: 'spotify', merchantSlug: 'spotify', label: 'Spotify', amount: 11.99, currency: 'USD',
  plan: null, cycleHint: null, ...o,
});
const monthly = (dates: string[], amounts: number[] = []) =>
  dates.map((d, i) => c({ chargedAt: `${d}T10:00:00Z`, amount: amounts[i] ?? 11.99 }));

describe('cycleFromGap', () => {
  it('maps gaps to cycles and rejects the rest', () => {
    expect(cycleFromGap(7)).toBe('weekly');
    expect(cycleFromGap(28)).toBe('monthly');
    expect(cycleFromGap(31)).toBe('monthly');
    expect(cycleFromGap(365)).toBe('yearly');
    expect(cycleFromGap(14)).toBeNull();
    expect(cycleFromGap(90)).toBeNull();
  });
});

describe('addCycle', () => {
  it('adds calendar months and clamps month ends', () => {
    expect(addCycle('2026-01-31T10:00:00Z', 'monthly')).toBe('2026-02-28');
    expect(addCycle('2026-12-05T10:00:00Z', 'monthly')).toBe('2027-01-05');
    expect(addCycle('2024-02-29T10:00:00Z', 'yearly')).toBe('2025-02-28');
    expect(addCycle('2026-12-30T10:00:00Z', 'weekly')).toBe('2027-01-06');
  });
});

describe('buildSubscriptions', () => {
  it('finds a monthly subscription and its next renewal', () => {
    const [s, ...rest] = buildSubscriptions(monthly(['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05']), [], [], NOW);
    expect(rest).toEqual([]);
    expect(s).toMatchObject({
      merchantKey: 'spotify', name: 'Spotify', category: 'Music', cycle: 'monthly', amount: 11.99, avgAmount: 11.99,
      firstSeenAt: '2026-09-05T10:00:00Z', lastChargeAt: '2026-12-05T10:00:00Z', nextRenewal: '2027-01-05',
      lastUsedAt: null, cancelledAt: null, chargedAfterCancel: false, lapsed: false,
    });
  });

  it('survives a missing receipt in the middle', () => {
    const [s] = buildSubscriptions(monthly(['2026-08-05', '2026-09-05', '2026-11-05', '2026-12-05']), [], [], NOW);
    expect(s.cycle).toBe('monthly');
  });

  it('averages earlier charges so a price rise shows up', () => {
    const [s] = buildSubscriptions(monthly(['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'], [9.99, 9.99, 9.99, 11.99]), [], [], NOW);
    expect(s.amount).toBe(11.99);
    expect(s.avgAmount).toBe(9.99);
  });

  it('never makes a subscription from one receipt with no stated cycle', () => {
    expect(buildSubscriptions([c({ chargedAt: '2026-12-01T10:00:00Z' })], [], [], NOW)).toEqual([]);
  });

  it('accepts one charge when the receipt states the cycle (annual plans)', () => {
    const [s] = buildSubscriptions(
      [c({ merchantKey: 'headspace', merchantSlug: 'headspace', label: 'Headspace', amount: 69.99, chargedAt: '2026-05-01T10:00:00Z', cycleHint: 'yearly' })],
      [], [], NOW,
    );
    expect(s).toMatchObject({ cycle: 'yearly', avgAmount: null, nextRenewal: '2027-05-01', lapsed: false });
  });

  it('ignores irregular one-off purchases', () => {
    const odd = ['2026-01-03', '2026-03-20', '2026-04-02', '2026-08-15'].map((d) => c({ chargedAt: `${d}T10:00:00Z` }));
    expect(buildSubscriptions(odd, [], [], NOW)).toEqual([]);
  });

  it('counts a receipt and an invoice for the same charge once', () => {
    const list = monthly(['2026-10-05', '2026-11-05', '2026-12-05']).concat(c({ chargedAt: '2026-12-06T08:00:00Z' }));
    const [s] = buildSubscriptions(list, [], [], NOW);
    expect(s.lastChargeAt).toBe('2026-12-05T10:00:00Z');
    expect(s.cycle).toBe('monthly');
  });

  it('only compares charges in the latest currency', () => {
    const list = [
      c({ chargedAt: '2026-06-05T10:00:00Z', amount: 9.99, currency: 'GBP' }),
      ...monthly(['2026-10-05', '2026-11-05', '2026-12-05']),
    ];
    const [s] = buildSubscriptions(list, [], [], NOW);
    expect(s).toMatchObject({ currency: 'USD', avgAmount: 11.99, firstSeenAt: '2026-10-05T10:00:00Z' });
  });

  it('takes the newest usage signal and leaves it null without one', () => {
    const subs = buildSubscriptions(
      [...monthly(['2026-11-05', '2026-12-05']), ...monthly(['2026-11-10', '2026-12-10']).map((x) => ({ ...x, merchantKey: 'netflix', merchantSlug: 'netflix' }))],
      [{ merchantKey: 'netflix', seenAt: '2026-10-01T00:00:00Z' }, { merchantKey: 'netflix', seenAt: '2026-12-01T00:00:00Z' }],
      [], NOW,
    );
    expect(subs.map((s) => [s.merchantKey, s.lastUsedAt])).toEqual([['netflix', '2026-12-01T00:00:00Z'], ['spotify', null]]);
  });

  it('marks a cancellation with no charge after it', () => {
    const [s] = buildSubscriptions(monthly(['2026-10-05', '2026-11-05']), [], [{ merchantKey: 'spotify', seenAt: '2026-11-20T00:00:00Z' }], NOW);
    expect(s).toMatchObject({ cancelledAt: '2026-11-20T00:00:00Z', chargedAfterCancel: false });
  });

  it('notices when a cancelled service keeps charging', () => {
    const [s] = buildSubscriptions(monthly(['2026-10-05', '2026-11-05', '2026-12-05']), [], [{ merchantKey: 'spotify', seenAt: '2026-11-20T00:00:00Z' }], NOW);
    expect(s).toMatchObject({ cancelledAt: null, chargedAfterCancel: true });
  });

  it('marks a subscription lapsed when the next charge is well overdue', () => {
    const [late] = buildSubscriptions(monthly(['2026-08-05', '2026-09-05', '2026-10-05']), [], [], NOW);
    expect(late.lapsed).toBe(true); // due Nov 5, now Dec 18
    const [onTime] = buildSubscriptions(monthly(['2026-09-20', '2026-10-20', '2026-11-20']), [], [], NOW);
    expect(onTime.lapsed).toBe(false); // due Dec 20
  });

  it('uses the email label for unknown services', () => {
    const list = ['2026-10-14', '2026-11-14', '2026-12-14'].map((d) =>
      c({ merchantKey: 'acmenotes.app', merchantSlug: null, label: 'Acme Notes', amount: 4, chargedAt: `${d}T10:00:00Z` }));
    const [s] = buildSubscriptions(list, [], [], NOW);
    expect(s).toMatchObject({ name: 'Acme Notes', merchantSlug: null, category: null });
  });
});
