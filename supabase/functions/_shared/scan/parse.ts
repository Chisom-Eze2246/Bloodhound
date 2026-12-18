// Turning emails into facts. Two passes:
//   1. classifyHeaders: From + Subject + Date only. Usage and cancellations are decided here,
//      so we never open those emails. Everything else is skipped unless it looks like a receipt.
//   2. parseReceipt: reads the text of a likely receipt (in memory) and returns charges.

import { parseFrom, registrableDomain, slugify } from './email.ts';
import {
  domainMatches,
  findPlan,
  merchantByAlias,
  merchantByDomain,
  PERSONAL_DOMAINS,
  STORES,
  type KnownMerchant,
} from './merchants.ts';
import { findAmounts, pickTotal } from './money.ts';
import type { Cycle, EmailHeaders, EmailWithText, HeaderDecision, ParsedCharge } from './types.ts';

const RECEIPT_SUBJECT =
  /\b(receipt|invoice|payment (received|confirmation|confirmed|successful)|thanks for your (payment|purchase|order)|your (order|payment|bill)\b|billing statement|order confirmation|(subscription|membership|plan) (renewed|has renewed|confirmation)|renewal (receipt|confirmation)|automatic payment)\b/i;

/** Not a completed charge: failed payments, refunds, reminders about future charges, trials. */
const NOT_A_CHARGE =
  /\b(failed|declined|unsuccessful|problem with your payment|update your payment|payment method|refund(ed)?|will renew|renews soon|upcoming (payment|renewal|charge)|trial (ends|ending|is ending)|reminder)\b/i;

/** Past-tense cancellation confirmations only. "Will be cancelled" warnings don't count. */
const CANCEL_SUBJECT =
  /\b((subscription|membership|plan|account)( has been| was| is)? (cancel+ed|ended)|cancel+ation (confirmed|confirmation)|you('ve| have) cancel+ed|sorry to see you go)\b/i;

/**
 * Evidence of use from headers alone: sign-in and new-device alerts.
 * Kept strict on purpose. Marketing ("we miss you", streak reminders) is not evidence of use,
 * and some of it is evidence of the opposite.
 */
const SIGNIN_SUBJECT = /\b(new sign[- ]?in|new login|signed in|new device|sign-in (alert|attempt)|login (alert|from))\b/i;

/** Words a receipt from an unknown sender must contain before we call it a subscription. */
const SUBSCRIPTION_WORDS = /\b(subscription|membership|renews?|renewal|recurring|monthly plan|annual plan|billing period|next (billing|payment) date)\b/i;

/** Recurring bills that aren't subscriptions in our sense. */
const NOT_A_SUBSCRIPTION = /\b(statement balance|minimum payment|credit card|loan|mortgage|rent|utility|electricity|insurance premium)\b/i;

const isStore = (domain: string, list: readonly string[]) => list.some((d) => domainMatches(domain, d));

export function classifyHeaders(email: EmailHeaders): HeaderDecision {
  const sender = parseFrom(email.from);
  const known = merchantByDomain(sender.domain);
  const subject = email.subject;

  if (known && SIGNIN_SUBJECT.test(subject)) {
    return {
      action: 'usage',
      usage: { sourceRef: email.id, merchantKey: known.slug, merchantSlug: known.slug, signalType: 'signin_alert', seenAt: email.date },
    };
  }

  if (CANCEL_SUBJECT.test(subject)) {
    // App Store cancellation emails name the service in the subject.
    const m = known ?? merchantByAlias(subject);
    if (m) return { action: 'cancel', cancel: { sourceRef: email.id, merchantKey: m.slug, merchantSlug: m.slug, seenAt: email.date } };
    if (sender.domain && !PERSONAL_DOMAINS.includes(sender.domain) && !isAnyStore(sender.domain)) {
      const key = registrableDomain(sender.domain);
      return { action: 'cancel', cancel: { sourceRef: email.id, merchantKey: key, merchantSlug: null, seenAt: email.date } };
    }
    return { action: 'skip' };
  }

  if (!RECEIPT_SUBJECT.test(subject) || NOT_A_CHARGE.test(subject)) return { action: 'skip' };
  if (!sender.domain || PERSONAL_DOMAINS.includes(sender.domain)) return { action: 'skip' };
  return { action: 'fetch_body' };
}

const isAnyStore = (domain: string) =>
  isStore(domain, STORES.appStore) || isStore(domain, STORES.googlePlay) || isStore(domain, STORES.processors);

export function cycleHint(text: string): Cycle | null {
  if (/\b(annual(ly)?|yearly|per year|a year|\/ ?(yr|year)|12[- ]months?)\b/i.test(text)) return 'yearly';
  if (/\b(weekly|per week|a week|\/ ?(wk|week)|every week)\b/i.test(text)) return 'weekly';
  if (/\b(monthly|per month|a month|\/ ?(mo|month)|every month)\b/i.test(text)) return 'monthly';
  return null;
}

function charge(
  email: EmailWithText,
  sourceRef: string,
  m: KnownMerchant | undefined,
  fallback: { key: string; label: string },
  money: { amount: number; currency: string },
  context: string,
): ParsedCharge {
  return {
    sourceRef,
    merchantKey: m?.slug ?? fallback.key,
    merchantSlug: m?.slug ?? null,
    label: m?.name ?? fallback.label,
    amount: money.amount,
    currency: money.currency,
    chargedAt: email.date,
    plan: findPlan(m, context),
    cycleHint: cycleHint(context),
  };
}

/**
 * App Store / Google Play receipts list one subscription per block. We look for lines naming
 * a known service and take the first amount within the next few lines.
 * Services we don't know are skipped: a store receipt is mostly one-off app purchases.
 */
function parseStoreReceipt(email: EmailWithText): ParsedCharge[] {
  const lines = email.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const out: ParsedCharge[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const m = merchantByAlias(lines[i]);
    if (!m || seen.has(m.slug)) continue;
    const window = lines.slice(i, i + 4).join('\n');
    const money = findAmounts(window)[0];
    if (!money) continue;
    seen.add(m.slug);
    out.push(charge(email, `${email.id}#${out.length}`, m, { key: m.slug, label: m.name }, money, window));
  }
  return out;
}

/** "Your receipt from Acme Inc #1234" / "You sent an automatic payment to Acme" -> "Acme Inc". */
function processorMerchantName(subject: string): string | null {
  const hit =
    subject.match(/receipt from (.+?)(?:\s+#[\w-]+)?\s*$/i) ??
    subject.match(/(?:automatic )?payment to (.+?)\s*$/i) ??
    subject.match(/invoice from (.+?)(?:\s+#[\w-]+)?\s*$/i);
  return hit ? hit[1].replace(/[,.]?\s*(inc|llc|ltd|gmbh|limited)\.?$/i, '').trim() : null;
}

/**
 * Reads a likely receipt and returns the charges in it (usually one, several for App Store receipts).
 * Returns [] when it isn't a subscription charge we can stand behind.
 */
export function parseReceipt(email: EmailWithText): ParsedCharge[] {
  const sender = parseFrom(email.from);
  const text = email.text;
  if (NOT_A_CHARGE.test(email.subject)) return [];

  if (isStore(sender.domain, STORES.appStore) || isStore(sender.domain, STORES.googlePlay)) {
    return parseStoreReceipt(email);
  }

  const total = pickTotal(text);
  if (!total) return [];

  if (isStore(sender.domain, STORES.processors)) {
    const name = processorMerchantName(email.subject);
    if (!name) return [];
    const m = merchantByAlias(name);
    if (!m && (!SUBSCRIPTION_WORDS.test(text) || NOT_A_SUBSCRIPTION.test(text))) return [];
    return [charge(email, email.id, m, { key: `name:${slugify(name)}`, label: name }, total, text)];
  }

  const known = merchantByDomain(sender.domain);
  if (known) return [charge(email, email.id, known, { key: known.slug, label: known.name }, total, text)];

  // Unknown sender: only when the email itself talks like a subscription.
  if (!SUBSCRIPTION_WORDS.test(text) || NOT_A_SUBSCRIPTION.test(`${email.subject}\n${text}`)) return [];
  const key = registrableDomain(sender.domain);
  const label = sender.name.replace(/\b(billing|payments?|receipts?|no-?reply|team|support)\b/gi, '').trim() || key;
  return [charge(email, email.id, undefined, { key, label }, total, text)];
}
