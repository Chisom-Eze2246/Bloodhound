import { describe, expect, it } from 'vitest';
import { rowToSubscription } from './store';
import { cancellationDraft } from './draft';
import { guideFor } from '../data/guides';
import { daysFromNow } from './format';

const now = new Date(2026, 11, 18, 15, 30); // 18 Dec 2026, afternoon, local time

describe('daysFromNow', () => {
  it('counts calendar days in local time', () => {
    expect(daysFromNow('2026-12-18', now)).toBe(0);
    expect(daysFromNow('2026-12-21', now)).toBe(3);
    expect(daysFromNow('2026-10-19T08:00:00', now)).toBe(-60);
    expect(daysFromNow(null, now)).toBeNull();
    expect(daysFromNow('nonsense', now)).toBeNull();
  });
});

describe('rowToSubscription', () => {
  it('maps a database row, including numeric strings and the merchant join', () => {
    const s = rowToSubscription(
      {
        id: 'r1', name: 'Adobe Creative Cloud', plan: 'All Apps', category: 'Software',
        amount: '59.99', currency: 'USD', cycle: 'monthly', avg_amount: '59.99',
        next_renewal: '2026-12-21', last_used_at: '2026-08-01T10:00:00', status: 'active',
        merchants: { slug: 'adobe', color: '#c4210f' },
      },
      now,
    );
    expect(s).toMatchObject({ amount: 59.99, avgAmount: 59.99, renewsInDays: 3, merchantSlug: 'adobe', color: '#c4210f' });
    expect(s.lastUsedDays).toBe(139);
  });

  it('keeps unknowns as null instead of guessing', () => {
    const s = rowToSubscription(
      { id: 'r2', name: 'Mystery', plan: null, category: null, amount: 3, currency: '', cycle: 'monthly', avg_amount: null, next_renewal: null, last_used_at: null, status: 'active', merchants: null },
      now,
    );
    expect(s).toMatchObject({ avgAmount: null, lastUsedDays: null, renewsInDays: null, merchantSlug: null, category: 'Other', currency: 'USD' });
  });
});

describe('cancellationDraft', () => {
  const base = { id: 'h', merchantSlug: 'hellofresh', name: 'HelloFresh', plan: 'Weekly', category: 'Food', amount: 89.99, currency: 'USD', cycle: 'monthly' as const, avgAmount: 76.91, lastUsedDays: 6, renewsInDays: 14, status: 'active' as const, color: '#000' };

  it('mentions the price jump when the price went up', () => {
    const d = cancellationDraft(base, guideFor('hellofresh'));
    expect(d.subject).toBe('Cancel my HelloFresh subscription');
    expect(d.body).toContain('went from $76.91 to $89.99');
  });

  it('adds the written-notice line for gyms, and falls back to a generic guide', () => {
    expect(cancellationDraft({ ...base, avgAmount: 89.99 }, guideFor('pulsefit')).body).toContain('in writing');
    expect(guideFor('unknown-service').contact).toMatch(/receipt/);
  });
});
