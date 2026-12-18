// Services the scanner recognises. Keep slugs in step with the merchants seed in
// supabase/migrations/20261219000000_m2_gmail.sql (merchants.test.ts checks this).
//
// Sender domains and subject patterns are best guesses until checked against real receipts.
// When a real email doesn't match, add an anonymised fixture to parse.test.ts and fix it here.

export interface KnownMerchant {
  slug: string;
  name: string;
  category: string;
  /** Sender domains. Subdomains match too (account.netflix.com counts as netflix.com). */
  domains: string[];
  /** Names that identify the service inside App Store / Google Play / Stripe / PayPal receipts. */
  aliases: string[];
  /** Plan names to look for in the receipt text, most specific first. */
  plans?: RegExp[];
}

export const KNOWN_MERCHANTS: KnownMerchant[] = [
  {
    slug: 'netflix', name: 'Netflix', category: 'Streaming',
    domains: ['netflix.com'], aliases: ['Netflix'],
    plans: [/Standard with ads/i, /\bPremium\b/i, /\bStandard\b/i, /\bBasic\b/i],
  },
  {
    slug: 'spotify', name: 'Spotify', category: 'Music',
    domains: ['spotify.com'], aliases: ['Spotify'],
    plans: [/Premium (Individual|Duo|Family|Student)/i, /\bPremium\b/i],
  },
  {
    slug: 'adobe', name: 'Adobe Creative Cloud', category: 'Software',
    domains: ['adobe.com'], aliases: ['Adobe'],
    plans: [/Creative Cloud All Apps/i, /Photography/i, /Acrobat (Pro|Standard)/i],
  },
  {
    slug: 'hbomax', name: 'HBO Max', category: 'Streaming',
    domains: ['hbomax.com', 'max.com'], aliases: ['HBO Max'],
    plans: [/Basic with ads/i, /\bWith Ads\b/i, /\bAd-Free\b/i, /\bUltimate\b/i, /\bStandard\b/i, /\bPremium\b/i],
  },
  {
    slug: 'duolingo', name: 'Duolingo', category: 'Learning',
    domains: ['duolingo.com'], aliases: ['Duolingo'],
    plans: [/Duolingo Max/i, /Super Duolingo/i, /\bSuper\b/i],
  },
  {
    slug: 'hellofresh', name: 'HelloFresh', category: 'Food',
    domains: ['hellofresh.com'], aliases: ['HelloFresh'],
  },
  {
    slug: 'icloud', name: 'iCloud+', category: 'Storage',
    // Apple's own emails are handled as an app store receipt (see STORES), so no direct domain here.
    domains: [], aliases: ['iCloud+', 'iCloud'],
    plans: [/\b(50 ?GB|200 ?GB|2 ?TB|6 ?TB|12 ?TB)\b/i],
  },
  {
    slug: 'chatgpt', name: 'ChatGPT', category: 'Software',
    domains: ['openai.com'], aliases: ['ChatGPT', 'OpenAI'],
    plans: [/ChatGPT Pro/i, /ChatGPT Plus/i, /\bPlus\b/i, /\bPro\b/i],
  },
  {
    slug: 'headspace', name: 'Headspace', category: 'Wellness',
    domains: ['headspace.com'], aliases: ['Headspace'],
  },
];

/**
 * Senders that bill on behalf of other services. Their receipts name the real service,
 * so we look it up by alias instead of trusting the sender.
 */
export const STORES = {
  /** One receipt can list several subscriptions. */
  appStore: ['apple.com'],
  googlePlay: ['google.com'],
  /** Payment processors: the service is named in the subject. */
  processors: ['stripe.com', 'paypal.com', 'paddle.com'],
} as const;

/** Personal mailbox domains: an email from here is a person, not a service. */
export const PERSONAL_DOMAINS = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com',
];

export function merchantBySlug(slug: string): KnownMerchant | undefined {
  return KNOWN_MERCHANTS.find((m) => m.slug === slug);
}

/** True when `domain` is `base` or a subdomain of it. */
export function domainMatches(domain: string, base: string): boolean {
  return domain === base || domain.endsWith('.' + base);
}

export function merchantByDomain(domain: string): KnownMerchant | undefined {
  return KNOWN_MERCHANTS.find((m) => m.domains.some((d) => domainMatches(domain, d)));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aliasRes = KNOWN_MERCHANTS.flatMap((m) =>
  // Word-ish boundaries that also skip email addresses and domains ("you@icloud.com" is not iCloud+).
  m.aliases.map((a) => ({ m, re: new RegExp(`(^|[^\\w@.])${escapeRe(a)}(?![\\w+@]|\\.\\w)`, 'i'), len: a.length })),
).sort((a, b) => b.len - a.len); // longest alias first, so "iCloud+" wins over "iCloud"

/** The known merchant a piece of text names, if any. */
export function merchantByAlias(text: string): KnownMerchant | undefined {
  return aliasRes.find((a) => a.re.test(text))?.m;
}

/** The plan name a receipt mentions, if the merchant has known plans. */
export function findPlan(m: KnownMerchant | undefined, text: string): string | null {
  for (const re of m?.plans ?? []) {
    const hit = text.match(re);
    if (hit) return hit[0].trim();
  }
  return null;
}
