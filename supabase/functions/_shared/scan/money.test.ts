import { describe, expect, it } from 'vitest';
import { findAmounts, parseNumber, pickTotal } from './money.ts';

describe('parseNumber', () => {
  it('reads dot and comma decimals and thousands', () => {
    expect(parseNumber('15.49')).toBe(15.49);
    expect(parseNumber('12,99')).toBe(12.99);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('1,234')).toBe(1234);
    expect(parseNumber('20')).toBe(20);
  });
});

describe('findAmounts', () => {
  it('finds symbols and codes on either side', () => {
    expect(findAmounts('Total $15.49').map((m) => [m.amount, m.currency])).toEqual([[15.49, 'USD']]);
    expect(findAmounts('Total: 12,99 €').map((m) => [m.amount, m.currency])).toEqual([[12.99, 'EUR']]);
    expect(findAmounts('£5.99 then USD 20.00 and 9.99 GBP').map((m) => [m.amount, m.currency])).toEqual([
      [5.99, 'GBP'], [20, 'USD'], [9.99, 'GBP'],
    ]);
    expect(findAmounts('CA$16.99').map((m) => m.currency)).toEqual(['CAD']);
  });

  it('ignores bare numbers, dates and order numbers', () => {
    expect(findAmounts('Order 123456 on 12/18/2026, 2 items')).toEqual([]);
  });
});

describe('pickTotal', () => {
  it('prefers the amount after the last total label', () => {
    const t = pickTotal('Subtotal $13.99\nTax $1.50\nTotal $15.49\nNext bill $15.49');
    expect(t?.amount).toBe(15.49);
  });

  it('falls back to the largest amount', () => {
    expect(pickTotal('Premium $10.99\nTax $0.99\n$11.98')?.amount).toBe(11.98);
  });

  it('returns null without amounts', () => {
    expect(pickTotal('Thanks for being a member')).toBeNull();
  });
});
