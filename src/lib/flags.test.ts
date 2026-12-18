import { describe, expect, it } from 'vitest';
import { DEMO_SUBSCRIPTIONS } from '../data/demo';
import { computeFlags, monthlyCost, priceChangePct, totals, yearlyWaste } from './flags';
import type { Subscription } from './types';

const base: Subscription = {
  id: 'x', merchantSlug: null, name: 'Test', plan: '', category: 'Other',
  amount: 10, currency: 'USD', cycle: 'monthly', avgAmount: 10,
  lastUsedDays: 5, renewsInDays: 20, status: 'active', color: '#000',
};
const sub = (o: Partial<Subscription>): Subscription => ({ ...base, ...o });

describe('computeFlags', () => {
  it('flags nothing for an active, fairly priced subscription', () => {
    expect(computeFlags(base)).toEqual([]);
  });

  it('flags unused at exactly 60 days, not 59', () => {
    expect(computeFlags(sub({ lastUsedDays: 60 }))).toEqual(['unused']);
    expect(computeFlags(sub({ lastUsedDays: 59 }))).toEqual([]);
  });

  it('flags forgotten when it renews within 7 days and has been idle 30+ days', () => {
    expect(computeFlags(sub({ lastUsedDays: 30, renewsInDays: 7 }))).toEqual(['forgotten']);
    expect(computeFlags(sub({ lastUsedDays: 30, renewsInDays: 8 }))).toEqual([]);
    expect(computeFlags(sub({ lastUsedDays: 29, renewsInDays: 2 }))).toEqual([]);
  });

  it('does not stack forgotten on top of unused', () => {
    expect(computeFlags(sub({ lastUsedDays: 90, renewsInDays: 2 }))).toEqual(['unused']);
  });

  it('never accuses without a usage signal', () => {
    expect(computeFlags(sub({ lastUsedDays: null, renewsInDays: 1 }))).toEqual([]);
  });

  it('flags price up only above 10%', () => {
    expect(computeFlags(sub({ amount: 11, avgAmount: 10 }))).toEqual([]);
    expect(computeFlags(sub({ amount: 11.01, avgAmount: 10 }))).toEqual(['priceup']);
    expect(computeFlags(sub({ amount: 50, avgAmount: null }))).toEqual([]);
  });

  it('can be both unused and price up', () => {
    expect(computeFlags(sub({ lastUsedDays: 100, amount: 20, avgAmount: 10 }))).toEqual(['unused', 'priceup']);
  });
});

describe('money maths', () => {
  it('normalizes cycles to monthly', () => {
    expect(monthlyCost(sub({ amount: 120, cycle: 'yearly' }))).toBe(10);
    expect(monthlyCost(sub({ amount: 12, cycle: 'weekly' }))).toBe(52);
  });

  it('counts the whole cost of unused, and only the increase for price up', () => {
    expect(yearlyWaste(sub({ lastUsedDays: 100 }))).toBe(120);
    expect(yearlyWaste(sub({ amount: 12, avgAmount: 10 }))).toBeCloseTo(24);
    expect(yearlyWaste(sub({ lastUsedDays: 100, status: 'cancelled' }))).toBe(0);
  });

  it('rounds the price change', () => {
    expect(priceChangePct({ amount: 89.99, avgAmount: 76.91 })).toBe(17);
  });

  it('matches the demo numbers shown on the landing page', () => {
    const t = totals(DEMO_SUBSCRIPTIONS);
    expect(t.monthly).toBeCloseTo(285.26, 2);
    expect(Math.round(t.waste)).toBe(1825);
    expect(t.flagged).toBe(5);
    expect(t.saved).toBe(0);
  });

  it('moves a cancelled subscription from spending to saved', () => {
    const subs = [sub({ id: 'a', lastUsedDays: 100 }), sub({ id: 'b', status: 'cancelled', amount: 5 })];
    const t = totals(subs);
    expect(t.monthly).toBe(10);
    expect(t.saved).toBe(60);
    expect(t.active).toBe(1);
  });
});
