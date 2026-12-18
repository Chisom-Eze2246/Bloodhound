import { DEMO_SUBSCRIPTIONS } from '../data/demo';
import { daysFromNow } from './format';
import { supabase } from './supabase';
import type { Cycle, SubStatus, Subscription } from './types';

/** Where subscriptions come from: the demo (this browser) or the user's account (Supabase). */
export interface SubscriptionStore {
  load(): Promise<Subscription[]>;
  setStatus(id: string, status: SubStatus): Promise<void>;
}

// ---------- Demo: sample data, status changes remembered in localStorage ----------
const DEMO_KEY = 'bloodhound-demo-v3';
/** v2 stored only a list of cancelled ids. */
const DEMO_KEY_V2 = 'bloodhound-demo-v2';

/** id -> status, for demo subscriptions that aren't active. */
export function readDemoStatuses(storage: Pick<Storage, 'getItem'> = localStorage): Record<string, SubStatus> {
  const out: Record<string, SubStatus> = {};
  try {
    const raw = JSON.parse(storage.getItem(DEMO_KEY) || 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [id, st] of Object.entries(raw)) if (st === 'cancelled' || st === 'dismissed') out[id] = st;
      return out;
    }
    const old = JSON.parse(storage.getItem(DEMO_KEY_V2) || '[]');
    if (Array.isArray(old)) for (const id of old) if (typeof id === 'string') out[id] = 'cancelled';
  } catch {
    /* corrupt or blocked storage: start fresh */
  }
  return out;
}

export const demoStore: SubscriptionStore = {
  async load() {
    const statuses = readDemoStatuses();
    return DEMO_SUBSCRIPTIONS.map((s) => ({ ...s, status: statuses[s.id] ?? 'active' }));
  },
  async setStatus(id, status) {
    const statuses = readDemoStatuses();
    if (status === 'active') delete statuses[id];
    else statuses[id] = status;
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(statuses));
    } catch {
      /* private mode: the demo just won't remember */
    }
  },
};

// ---------- Live: the signed-in user's rows (RLS limits them to their own) ----------
interface SubscriptionRow {
  id: string;
  name: string;
  plan: string | null;
  category: string | null;
  amount: number | string;
  currency: string;
  cycle: Cycle;
  avg_amount: number | string | null;
  next_renewal: string | null;
  last_used_at: string | null;
  status: SubStatus;
  merchants: { slug: string; color: string | null } | null;
}

const num = (v: number | string | null) => (v == null ? null : Number(v));

export function rowToSubscription(r: SubscriptionRow, now = new Date()): Subscription {
  const lastUsed = daysFromNow(r.last_used_at, now);
  return {
    id: r.id,
    merchantSlug: r.merchants?.slug ?? null,
    name: r.name,
    plan: r.plan ?? '',
    category: r.category ?? 'Other',
    amount: Number(r.amount),
    currency: r.currency || 'USD',
    cycle: r.cycle,
    avgAmount: num(r.avg_amount),
    lastUsedDays: lastUsed == null ? null : Math.max(0, -lastUsed),
    renewsInDays: daysFromNow(r.next_renewal, now),
    status: r.status,
    color: r.merchants?.color ?? '#3a4656',
  };
}

export const liveStore: SubscriptionStore = {
  async load() {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('subscriptions')
      .select('id,name,plan,category,amount,currency,cycle,avg_amount,next_renewal,last_used_at,status,merchants(slug,color)')
      .order('amount', { ascending: false });
    if (error) throw error;
    return (data as unknown as SubscriptionRow[]).map((r) => rowToSubscription(r));
  },
  async setStatus(id, status) {
    if (!supabase) return;
    const { error } = await supabase
      .from('subscriptions')
      // Dismissing keeps cancelled_at as it was; cancelling stamps it; reactivating clears it.
      .update(status === 'dismissed' ? { status } : { status, cancelled_at: status === 'cancelled' ? new Date().toISOString() : null })
      .eq('id', id);
    if (error) throw error;
  },
};
