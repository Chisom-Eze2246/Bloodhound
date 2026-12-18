// Scan orchestration that doesn't touch the database: reading a page of Gmail messages,
// and deciding what to write. The gmail-scan function does the database calls around it.

import { GmailError, type GmailReader } from './gmail.ts';
import { classifyHeaders, parseReceipt } from './scan/parse.ts';
import type { ParsedCancel, ParsedCharge, ParsedUsage, SubscriptionDraft } from './scan/types.ts';

/** Messages read in parallel. Gmail allows 250 quota units per user per second; a get costs 5. */
export const CONCURRENCY = 10;

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export interface PageResult {
  seen: number;
  charges: ParsedCharge[];
  usage: ParsedUsage[];
  cancels: ParsedCancel[];
}

/** A message deleted between listing and reading is skipped; anything else stops the chunk. */
async function skipMissing<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof GmailError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Headers for every id; the full email only for likely receipts.
 * Text is parsed and dropped inside this function.
 */
export async function processPage(ids: string[], gmail: GmailReader, limit = CONCURRENCY): Promise<PageResult> {
  const result: PageResult = { seen: ids.length, charges: [], usage: [], cancels: [] };
  const headers = (await mapLimit(ids, limit, (id) => skipMissing(gmail.headers(id)))).filter((h) => h != null);
  const toOpen = [];
  for (const h of headers) {
    const d = classifyHeaders(h);
    if (d.action === 'usage') result.usage.push(d.usage);
    else if (d.action === 'cancel') result.cancels.push(d.cancel);
    else if (d.action === 'fetch_body') toOpen.push(h);
  }
  const opened = await mapLimit(toOpen, limit, (h) => skipMissing(gmail.withText(h)));
  for (const email of opened) if (email) result.charges.push(...parseReceipt(email));
  return result;
}

// ---------- rows to write ----------

export type MerchantIds = Map<string, string>;
const merchantId = (ids: MerchantIds, slug: string | null) => (slug ? (ids.get(slug) ?? null) : null);

export function chargeRow(userId: string, c: ParsedCharge, ids: MerchantIds) {
  return {
    user_id: userId,
    merchant_key: c.merchantKey,
    merchant_id: merchantId(ids, c.merchantSlug),
    label: c.label,
    plan: c.plan,
    cycle_hint: c.cycleHint,
    amount: c.amount,
    currency: c.currency,
    charged_at: c.chargedAt,
    source: 'email' as const,
    source_ref: c.sourceRef,
  };
}

export function usageRow(userId: string, u: ParsedUsage, ids: MerchantIds) {
  return {
    user_id: userId,
    merchant_key: u.merchantKey,
    merchant_id: merchantId(ids, u.merchantSlug),
    signal_type: u.signalType,
    seen_at: u.seenAt,
    source_ref: u.sourceRef,
  };
}

export function eventRow(userId: string, c: ParsedCancel) {
  return { user_id: userId, merchant_key: c.merchantKey, kind: 'cancel_confirm' as const, seen_at: c.seenAt, source_ref: c.sourceRef };
}

export interface ExistingSubscription {
  merchant_key: string;
  status: 'active' | 'cancelled' | 'dismissed';
  cancelled_at: string | null;
}

/**
 * Subscription rows to upsert. The facts (amounts, dates, usage) always come from the scan.
 * Status belongs to the user, with three exceptions the inbox can prove:
 *   - a cancellation email after the last charge turns an active one cancelled;
 *   - a charge after the cancel date turns a cancelled one active again (it's still charging you);
 *   - dismissed stays dismissed, whatever happens.
 * New services that already look ended (lapsed or cancelled) aren't added at all: they'd
 * only clutter the list and inflate "saved".
 */
export function subscriptionRows(userId: string, drafts: SubscriptionDraft[], existing: ExistingSubscription[], ids: MerchantIds) {
  const byKey = new Map(existing.map((e) => [e.merchant_key, e]));
  const rows = [];
  for (const d of drafts) {
    const prev = byKey.get(d.merchantKey);
    if (!prev && (d.lapsed || d.cancelledAt)) continue;

    let status: ExistingSubscription['status'] = prev?.status ?? 'active';
    let cancelledAt = prev?.cancelled_at ?? null;
    if (status === 'active' && d.cancelledAt) {
      status = 'cancelled';
      cancelledAt = d.cancelledAt;
    } else if (status === 'cancelled' && (d.chargedAfterCancel || (cancelledAt && Date.parse(d.lastChargeAt) > Date.parse(cancelledAt)))) {
      status = 'active';
      cancelledAt = null;
    }

    rows.push({
      user_id: userId,
      merchant_key: d.merchantKey,
      merchant_id: merchantId(ids, d.merchantSlug),
      name: d.name,
      plan: d.plan,
      category: d.category,
      amount: d.amount,
      currency: d.currency,
      cycle: d.cycle,
      avg_amount: d.avgAmount,
      first_seen_at: d.firstSeenAt,
      last_charge_at: d.lastChargeAt,
      next_renewal: d.nextRenewal,
      last_used_at: d.lastUsedAt,
      status,
      cancelled_at: cancelledAt,
    });
  }
  return rows;
}
