import type { CancelGuide } from '../lib/types';

/**
 * Cancellation guides, keyed by merchant slug.
 * DEMO TEXT: these steps are best-effort and NOT verified against each service's current flow.
 * Verify each one (and add a real `email` only when confirmed) before showing to real users.
 * In M4 these move to the `cancellation_guides` table and public /cancel/<slug> pages.
 */
export const GUIDES: Record<string, CancelGuide> = {
  netflix: { contact: 'Netflix (cancel online, no email needed)', steps: ['Sign in at netflix.com and open Account.', 'Choose "Cancel membership".', 'Confirm. You keep access until the end of the billing period.'] },
  spotify: { contact: 'Spotify Support', steps: ['Sign in at spotify.com and open your Account page.', 'Go to "Manage your plan".', 'Choose "Cancel Premium" and confirm.'] },
  adobe: { contact: 'Adobe Customer Care', steps: ['Sign in to your Adobe account and open "Plans".', 'Choose "Manage plan", then "Cancel your plan".', 'Heads up: annual plans paid monthly can charge an early cancellation fee. Ask about it in your email.'] },
  pulsefit: { contact: 'PulseFit Gym membership desk', writtenNotice: true, steps: ['Check your membership agreement for the notice period (often 30 days).', 'Send the cancellation in writing (email counts at most gyms) and keep a copy.', 'If they insist on in-person cancellation, ask for written confirmation at the desk.'] },
  hbomax: { contact: 'HBO Max (cancel online)', steps: ['Sign in and open your profile, then "Subscription".', 'Choose "Cancel subscription" and confirm.', 'Signed up through an app store or your cable provider? Cancel there instead.'] },
  duolingo: { contact: 'Duolingo Support', steps: ['Bought on iPhone? Settings > your name > Subscriptions > Duolingo > Cancel.', 'Bought on Android? Play Store > Payments & subscriptions > Subscriptions > Duolingo > Cancel.', 'Bought on the web? Settings > Super > Cancel subscription.'] },
  hellofresh: { contact: 'HelloFresh Customer Care', steps: ['Sign in and open Account settings, then Plan settings.', 'Choose "Cancel plan" (it may be at the bottom of the page).', 'Cancel before the weekly cutoff, or the next box still ships.'] },
  icloud: { contact: 'Apple (change plan in Settings)', steps: ['On iPhone: Settings > your name > iCloud > Manage storage.', 'Choose "Change storage plan", then "Downgrade options".', 'Pick Free. Make sure your photos and backups fit in 5 GB first.'] },
  chatgpt: { contact: 'OpenAI Support', steps: ['Open Settings, then your plan or subscription page.', 'Choose "Cancel subscription" and confirm.', 'Subscribed through the iPhone app? Cancel in your App Store subscriptions.'] },
  headspace: { contact: 'Headspace Support', steps: ['Sign in on the web and open Account, then Subscription.', 'Choose "Cancel subscription" to turn off auto-renew.', 'You keep access until the year runs out.'] },
};

const GENERIC: CancelGuide = {
  contact: 'Customer support (address on your latest receipt)',
  steps: [
    'Find the latest receipt email from this service and reply to it, or use the address in its footer.',
    'Look for "Account", "Billing" or "Subscription" in their app or website settings.',
    'Bought through the App Store or Google Play? Cancel it there.',
  ],
};

export function guideFor(slug: string | null): CancelGuide {
  return (slug && GUIDES[slug]) || GENERIC;
}
