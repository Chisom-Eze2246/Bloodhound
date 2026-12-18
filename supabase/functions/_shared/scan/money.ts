// Finding amounts in receipt text.

export interface Money {
  amount: number;
  currency: string;
  /** Where in the text it was found. */
  index: number;
}

const SYMBOLS: Record<string, string> = {
  US$: 'USD', CA$: 'CAD', C$: 'CAD', A$: 'AUD', AU$: 'AUD', NZ$: 'NZD',
  $: 'USD', '€': 'EUR', '£': 'GBP', '₦': 'NGN', '₹': 'INR',
};
const CODES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'NGN', 'INR'];

const NUM = String.raw`\d{1,3}(?:[,.\u00a0\u202f]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const SYM = String.raw`US\$|CA\$|AU\$|NZ\$|C\$|A\$|\$|€|£|₦|₹`;
const CODE = CODES.join('|');
// symbol/code before the number, or a code/€ after it ("12,99 €", "15.49 USD")
const MONEY_RE = new RegExp(
  String.raw`(?:(${SYM})\s?|\b(${CODE})\s?)(${NUM})|(${NUM})\s?(€|\b(?:${CODE})\b)`,
  'g',
);

/** Parses "1,234.56", "1.234,56", "12,99", "15" into a number. */
export function parseNumber(raw: string): number {
  const s = raw.replace(/[\s\u00a0\u202f]/g, '');
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const decimals = lastSep >= 0 ? s.length - lastSep - 1 : 0;
  if (lastSep >= 0 && decimals > 0 && decimals <= 2) {
    const whole = s.slice(0, lastSep).replace(/[.,]/g, '');
    return Number(`${whole}.${s.slice(lastSep + 1)}`);
  }
  return Number(s.replace(/[.,]/g, ''));
}

/** Every amount in the text, in order. */
export function findAmounts(text: string): Money[] {
  const out: Money[] = [];
  for (const m of text.matchAll(MONEY_RE)) {
    const [, sym, codeBefore, numBefore, numAfter, after] = m;
    const raw = numBefore ?? numAfter;
    const cur = sym ? SYMBOLS[sym] : (codeBefore ?? (after === '€' ? 'EUR' : after));
    const amount = parseNumber(raw);
    if (cur && Number.isFinite(amount) && amount > 0) {
      out.push({ amount: Math.round(amount * 100) / 100, currency: cur.toUpperCase(), index: m.index ?? 0 });
    }
  }
  return out;
}

const TOTAL_LABEL = /\b(total|amount (paid|charged|due)|you paid|charged|billed|payment of)\b/gi;

/**
 * The amount a receipt charged. Prefers an amount right after a "Total" / "Amount paid" label
 * (the last such label wins, since totals come after subtotals). Otherwise the largest amount,
 * because line items and tax are smaller than the total.
 */
export function pickTotal(text: string): Money | null {
  const all = findAmounts(text);
  if (all.length === 0) return null;
  let labelled: Money | null = null;
  for (const label of text.matchAll(TOTAL_LABEL)) {
    const start = (label.index ?? 0) + label[0].length;
    const next = all.find((a) => a.index >= start && a.index - start <= 40);
    if (next) labelled = next;
  }
  return labelled ?? all.reduce((a, b) => (b.amount > a.amount ? b : a));
}
