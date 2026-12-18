// The Gmail search string. Gmail does the first round of filtering, so we fetch as few
// message ids as possible; classifyHeaders then decides per email.

import { KNOWN_MERCHANTS, STORES } from './merchants.ts';

/** First scan looks back this far: a full year of annual renewals plus a month of slack. */
export const LOOKBACK_MONTHS = 13;

const SUBJECT_TERMS = [
  'receipt', 'invoice', 'subscription', 'membership', 'renewal', 'renewed',
  '"your payment"', '"payment received"', '"order confirmation"', '"automatic payment"',
  'cancelled', 'canceled', '"new sign-in"', '"new device"',
];

export function senderDomains(): string[] {
  const ds = KNOWN_MERCHANTS.flatMap((m) => m.domains).concat(STORES.appStore, STORES.processors);
  return [...new Set(ds)];
}

/**
 * `after` set: an incremental rescan from that moment (minus a day of overlap; message ids dedupe).
 * Otherwise the first scan, LOOKBACK_MONTHS back.
 * Google Play receipts come from google.com, which is too broad a sender, so they're found by subject.
 */
export function buildGmailQuery(after?: Date): string {
  const when = after
    ? `after:${Math.floor(after.getTime() / 1000) - 86_400}`
    : `newer_than:${LOOKBACK_MONTHS}m`;
  const from = senderDomains().join(' OR ');
  return `${when} (subject:(${SUBJECT_TERMS.join(' OR ')}) OR from:(${from})) -in:chats`;
}
