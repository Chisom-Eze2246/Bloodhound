import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { CancelSheet } from '../components/CancelSheet';
import { SubRow } from '../components/SubRow';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { computeFlags, monthlyCost, totals, yearlyWaste } from '../lib/flags';
import { money, money0 } from '../lib/format';
import { demoStore, liveStore } from '../lib/store';
import { hasBackend } from '../lib/supabase';
import type { Flag, Subscription } from '../lib/types';

type Filter = 'all' | 'flagged' | Flag | 'cancelled';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'flagged', label: 'Flagged' },
  { id: 'unused', label: 'Unused' },
  { id: 'forgotten', label: 'Forgotten' },
  { id: 'priceup', label: 'Price ↑' },
  { id: 'cancelled', label: 'Cancelled' },
];

function matches(s: Subscription, filter: Filter, query: string): boolean {
  const cancelled = s.status === 'cancelled';
  if (filter === 'cancelled') {
    if (!cancelled) return false;
  } else if (filter !== 'all') {
    if (cancelled) return false;
    const flags = computeFlags(s);
    if (filter === 'flagged' ? flags.length === 0 : !flags.includes(filter)) return false;
  }
  const q = query.trim().toLowerCase();
  return !q || `${s.name} ${s.category} ${s.plan}`.toLowerCase().includes(q);
}

function counts(subs: Subscription[]): Record<Filter, number> {
  const c: Record<Filter, number> = { all: subs.length, flagged: 0, unused: 0, forgotten: 0, priceup: 0, cancelled: 0 };
  for (const s of subs) {
    if (s.status === 'cancelled') {
      c.cancelled++;
      continue;
    }
    const flags = computeFlags(s);
    if (flags.length) c.flagged++;
    flags.forEach((f) => c[f]++);
  }
  return c;
}

const sortKey = (a: Subscription, b: Subscription) =>
  Number(a.status === 'cancelled') - Number(b.status === 'cancelled') ||
  Number(computeFlags(b).length > 0) - Number(computeFlags(a).length > 0) ||
  yearlyWaste(b) - yearlyWaste(a) ||
  monthlyCost(b) - monthlyCost(a);

export function Dashboard({ mode }: { mode: 'demo' | 'live' }) {
  const { user, loading: authLoading } = useAuth();
  const toast = useToast();
  const store = mode === 'demo' ? demoStore : liveStore;

  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Subscription | null>(null);
  const [bump, setBump] = useState(0);
  const savedRef = useRef<HTMLDivElement>(null);

  const canLoad = mode === 'demo' || (!!user && !authLoading);
  useEffect(() => {
    if (!canLoad) return;
    let alive = true;
    store
      .load()
      .then((rows) => alive && setSubs(rows))
      .catch((e: Error) => alive && setError(e.message || 'Could not load your subscriptions.'));
    return () => {
      alive = false;
    };
  }, [canLoad, store]);

  useEffect(() => {
    if (!bump || !savedRef.current) return;
    const el = savedRef.current;
    el.classList.remove('stat-bump');
    void el.offsetWidth; // restart the animation
    el.classList.add('stat-bump');
  }, [bump]);

  const setStatus = useCallback(
    async (s: Subscription, status: Subscription['status']) => {
      const prev = subs;
      setSubs((cur) => cur && cur.map((x) => (x.id === s.id ? { ...x, status } : x)));
      try {
        await store.setStatus(s.id, status);
        if (status === 'cancelled') {
          setBump((n) => n + 1);
          toast(`Nice. ${money0(monthlyCost(s) * 12, s.currency)} a year back in your pocket.`);
        }
      } catch {
        setSubs(prev);
        toast("Couldn't save that. Check your connection and try again.");
      }
    },
    [store, subs, toast],
  );
  const closeSheet = useCallback(() => setOpen(null), []);

  const t = useMemo(() => totals(subs ?? []), [subs]);
  const c = useMemo(() => counts(subs ?? []), [subs]);
  const visible = useMemo(() => (subs ?? []).filter((s) => matches(s, filter, query)).sort(sortKey), [subs, filter, query]);

  // ----- Guards for the real dashboard -----
  if (mode === 'live') {
    if (!hasBackend) return <Navigate to="/demo" replace />;
    if (authLoading) return <Loading />;
    if (!user) return <Navigate to="/signin" replace />;
  }
  if (error) {
    return (
      <div className="wrap center-page">
        <h1 className="dash-title">That didn't work.</h1>
        <p className="muted">{error}</p>
        <button className="btn" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }
  if (!subs) return <Loading />;
  if (mode === 'live' && subs.length === 0) return <ConnectGmail />;

  return (
    <div className="view">
      <div className="wrap">
        {mode === 'demo' && (
          <div className="demo-banner">
            <span>
              <strong>Demo.</strong> Sample data, saved only in this browser.
            </span>
            {hasBackend && !user && (
              <Link className="btn btn-sm" to="/signin">
                Scan my real inbox
              </Link>
            )}
          </div>
        )}

        <div className="dash-head">
          <div>
            <p className="eyebrow">{mode === 'demo' ? 'Demo scan results' : 'Your scan results'}</p>
            <h1 className="dash-title">
              You're spending <span className="accent">{money0(t.monthly)}</span> a month on subscriptions.
            </h1>
            <p className="muted">
              {t.flagged
                ? `${t.active} active subscriptions. ${t.flagged} of them look like a waste of ${money0(t.waste)} a year.`
                : `${t.active} active subscriptions, and nothing flagged. Clean.`}
            </p>
          </div>
          {mode === 'demo' && (
            <Link className="btn btn-ghost btn-sm" to="/demo/scan">
              Scan again
            </Link>
          )}
        </div>

        <div className="stats">
          <div className="card stat">
            <span className="stat-label">Monthly total</span>
            <span className="stat-value">{money(t.monthly)}</span>
          </div>
          <div className="card stat">
            <span className="stat-label">Per year</span>
            <span className="stat-value">{money0(t.yearly)}</span>
          </div>
          <div className="card stat stat-warn">
            <span className="stat-label">Wasted on flagged</span>
            <span className="stat-value">{money0(t.waste)}</span>
            <span className="stat-foot">per year</span>
          </div>
          <div className="card stat stat-good" ref={savedRef}>
            <span className="stat-label">Saved so far</span>
            <span className="stat-value">{money0(t.saved)}</span>
            <span className="stat-foot">per year</span>
          </div>
        </div>

        <div className="toolbar">
          <div className="filters" role="group" aria-label="Filter subscriptions">
            {FILTERS.map((f) => (
              <button key={f.id} className={`chip${filter === f.id ? ' active' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label} <span className="chip-count">{c[f.id]}</span>
              </button>
            ))}
          </div>
          <label className="search">
            <span className="sr-only">Search subscriptions</span>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M15 15l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input type="search" placeholder="Search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>

        <ul className="sub-list">
          {visible.map((s) => (
            <SubRow key={s.id} sub={s} onCancel={setOpen} onUndo={(x) => setStatus(x, 'active')} />
          ))}
        </ul>
        {visible.length === 0 && <p className="empty muted">Nothing here. Your wallet thanks you.</p>}
      </div>

      {open && (
        <CancelSheet
          sub={open}
          onClose={closeSheet}
          onMarkCancelled={(s) => {
            setOpen(null);
            setStatus(s, 'cancelled');
          }}
        />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="wrap center-page" aria-busy="true">
      <p className="muted">Loading…</p>
    </div>
  );
}

/** A signed-in user with no subscriptions yet. The Gmail scan arrives in M2. */
function ConnectGmail() {
  return (
    <div className="view">
      <div className="wrap center-page">
        <p className="eyebrow">You're in</p>
        <h1 className="dash-title">Next step: point Bloodhound at your inbox.</h1>
        <p className="muted narrow">
          Connecting Gmail (read-only) is coming very soon. When it's ready, your real subscriptions show up here. Until
          then, the demo shows exactly what you'll get.
        </p>
        <div className="hero-buttons">
          <button className="btn" disabled>
            Connect Gmail (coming soon)
          </button>
          <Link className="btn btn-ghost" to="/demo/scan">
            Try the demo
          </Link>
        </div>
      </div>
    </div>
  );
}
