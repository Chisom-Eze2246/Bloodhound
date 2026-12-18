// Pure types for the Gmail scan. Nothing in scan/ talks to the network or to Deno APIs,
// so the same code runs in Edge Functions and in Vitest.

export type Cycle = 'weekly' | 'monthly' | 'yearly';

/** What we read in the first pass: headers only. */
export interface EmailHeaders {
  /** Gmail message id. The only thing about an email we ever store. */
  id: string;
  /** Raw From header, e.g. `Netflix <info@account.netflix.com>`. */
  from: string;
  subject: string;
  /** When the email arrived (ISO string). */
  date: string;
}

/** Second pass, only for likely receipts. The text lives in memory and is never stored. */
export interface EmailWithText extends EmailHeaders {
  text: string;
}

/** A charge pulled out of a receipt. One email can hold several (App Store receipts). */
export interface ParsedCharge {
  /** Gmail message id, plus `#n` when one email holds several charges. */
  sourceRef: string;
  merchantKey: string;
  /** Set when the service is one we know (merchants.slug). */
  merchantSlug: string | null;
  /** Service name to show, e.g. "Netflix" or the sender's display name. */
  label: string;
  amount: number;
  currency: string;
  chargedAt: string;
  plan: string | null;
  /** Only when the email says so ("annual plan", "/month"). */
  cycleHint: Cycle | null;
}

/** Header-only evidence that someone uses a service. */
export interface ParsedUsage {
  sourceRef: string;
  merchantKey: string;
  merchantSlug: string;
  signalType: 'signin_alert';
  seenAt: string;
}

/** Header-only cancellation confirmation. */
export interface ParsedCancel {
  sourceRef: string;
  merchantKey: string;
  merchantSlug: string | null;
  seenAt: string;
}

/** What to do with an email after reading its headers. */
export type HeaderDecision =
  | { action: 'skip' }
  | { action: 'usage'; usage: ParsedUsage }
  | { action: 'cancel'; cancel: ParsedCancel }
  | { action: 'fetch_body' };

/** A subscription as the scanner wants it saved. Never carries status; users own that. */
export interface SubscriptionDraft {
  merchantKey: string;
  merchantSlug: string | null;
  name: string;
  plan: string | null;
  category: string | null;
  amount: number;
  currency: string;
  cycle: Cycle;
  /** Average of earlier charges, null with only one charge. Feeds the price-up flag. */
  avgAmount: number | null;
  firstSeenAt: string;
  lastChargeAt: string;
  /** YYYY-MM-DD. */
  nextRenewal: string;
  /** Newest usage signal. Null means no evidence either way, so no unused/forgotten flag. */
  lastUsedAt: string | null;
  /** Latest cancellation confirmation with no charge after it. */
  cancelledAt: string | null;
  /** A charge arrived after a cancellation confirmation. */
  chargedAfterCancel: boolean;
  /** The expected next charge is well overdue: probably ended some other way. */
  lapsed: boolean;
}
