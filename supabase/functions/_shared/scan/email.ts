// Small helpers for reading email headers and text.

export interface Sender {
  name: string;
  address: string;
  domain: string;
}

/** Parses a From header: `"Netflix" <info@account.netflix.com>` or a bare address. */
export function parseFrom(header: string): Sender {
  const angle = header.match(/<([^>]+)>/);
  const address = (angle ? angle[1] : header).trim().toLowerCase();
  const name = (angle ? header.slice(0, angle.index) : '').replace(/["']/g, '').trim();
  const domain = address.includes('@') ? address.split('@').pop()! : '';
  return { name, address, domain };
}

const TWO_PART_TLDS = new Set(['co.uk', 'org.uk', 'com.au', 'co.nz', 'com.br', 'co.jp', 'com.ng', 'co.za', 'co.in']);

/** `mail.billing.acme.co.uk` -> `acme.co.uk`. Good enough for grouping, not a full public suffix list. */
export function registrableDomain(domain: string): string {
  const parts = domain.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return TWO_PART_TLDS.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

/** Turns HTML into plain text with line breaks where blocks end. In memory only. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&pound;/gi, '£')
    .replace(/&euro;/gi, '€')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Lowercase, dash-separated, for keys built from names. */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}
