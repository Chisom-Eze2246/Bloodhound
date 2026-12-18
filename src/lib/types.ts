export type Cycle = 'weekly' | 'monthly' | 'yearly';
export type Flag = 'unused' | 'forgotten' | 'priceup';
/** dismissed = the user hid it ("not a subscription"). Rescans never bring it back. */
export type SubStatus = 'active' | 'cancelled' | 'dismissed';

/** One recurring charge, as the app works with it (DB rows are mapped into this). */
export interface Subscription {
  id: string;
  /** Matches a cancellation guide in data/guides.ts and merchants.slug in the database. */
  merchantSlug: string | null;
  name: string;
  plan: string;
  category: string;
  amount: number;
  currency: string;
  cycle: Cycle;
  /** Average of earlier charges. Null when there is no history yet. */
  avgAmount: number | null;
  /** Days since the last usage signal. Null means we have no signal either way. */
  lastUsedDays: number | null;
  /** Days until the next charge. Null when unknown. */
  renewsInDays: number | null;
  status: SubStatus;
  color: string;
}

export interface CancelGuide {
  /** Who the draft is addressed to, shown in the "To" line. */
  contact: string;
  /** Real address, only once verified. Without it, "Open in mail app" opens a blank recipient. */
  email?: string;
  steps: string[];
  /** Adds a "sent in writing" paragraph to the draft (gyms and contracts). */
  writtenNotice?: boolean;
}
