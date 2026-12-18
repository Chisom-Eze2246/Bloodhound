import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CancelSheet } from '../components/CancelSheet';
import { ConnectButton, GmailPromise } from '../components/GmailConnect';
import { SubRow } from '../components/SubRow';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { computeFlags, monthlyCost, totals, yearlyWaste } from '../lib/flags';
import { money, money0 } from '../lib/format';
import { disconnectGmail, loadConnection, readCallbackParams, timeAgo, type GmailConnection } from '../lib/gmail';
import { demoStore, liveStore } from '../lib/store';
import { hasBackend } from '../lib/supabase';
import type { Flag, Subscription } from '../lib/types';

type Filter = 'all' | 'flagged' | Flag | 'cancelled' | 'hidden';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'flagged', label: 'Flagged' },
  { id: 'unused', label: 'Unused' },
  { id: 'forgotten', label: 'Forgotten' },
  { id: 'priceup', label: 'Price ↑' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'hidden', label: 'Hidden' },
];

function matches(s: Subscription, filter: Filter, query: string): boolean {
  const cancelled = s.status === 'cancelled';
  // Hidden ones only ever show under their own filter.
  if ((s.status === 'dismissed') !== (filter === 'hidden')) return false;
  if (filter === 'cancelled') {
    if (!cancelled) return false;
  } else if (filter !== 'all' && filter !== 'hidden') {
    if (cancelled) return false;
    const flags = computeFlags(s);
    if (filter === 'flagged' ? flags.length === 0 : !flags.includes(filter)) return false;
  }
  const q = query.trim().toLowerCase();
  return !q || `${s.name} ${s.category} ${s.plan}`.toLowerCase().includes(q);
}

function counts(subs: Subscription[]): Record<Filter, number> {
  const c: Record<Filter, number> = { all: 0, flagged: 0, unused: 0, forgotten: 0, priceup: 0, cancelled: 0, hidden: 0 };
  for (const s of subs) {
    if (s.status === 'dismissed') {
      c.hidden++;
      continue;
    }
    c.all++;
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
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const store = mode === 'demo' ? demoStore : liveStore;
  const live = mode === 'live';

  /** undefined while loading; null when Gmail was never connected. Live mode only. */
  const [conn, setConn] = useState<GmailConnection | null | undefined>(live ? undefined : null);
  const [connectError, setConnectError] = useState<string | null>(null);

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
    Promise.all([store.load(), live ? loadConnection() : Promise.resolve(null)])
      .then(([rows, c]) => {
        if (!alive) return;
        setSubs(rows);
        setConn(c);
      })
      .catch((e: Error) => alive && setError(e.message || 'Could not load your subscriptions.'));
    return () => {
      alive = false;
    };
  }, [canLoad, store, live]);

  // Back from Google's consent screen: ?gmail=connected starts the scan, ?gmail=error explains.
  useEffect(() => {
    if (!live || !user) return;
    const result = readCallbackParams(params);
    if (!result) return;
    if (result.kind === 'connected') {
      navigate('/scan', { replace: true });
    } else {
      setConnectError(result.message);
      setParams({}, { replace: true });
    }
  }, [live, user, params, setParams, navigate]);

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
        } else if (status === 'dismissed') {
          toast(`Hidden. ${s.name} won't come back on rescans.`);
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
  if (!subs || conn === undefined) return <Loading />;
  if (live && subs.length === 0) return <EmptyLive conn={conn} connectError={connectError} onDisconnected={setConn} />;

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
        {live && <InboxBar conn={conn} connectError={connectError} onDisconnected={setConn} />}

        <div className="dash-head">
          <div>
            <p className="eyebrow">{mode === 'demo' ? 'Demo scan results' : 'Your scan results'}</p>
            <h1 className="dash-title">
              You're spending <span className="accent">{money0(t.monthly)}</span> a month on subscriptions.
            </h1>
            <p className="muted">
              {t.flagged
                ? `${t.active} active subscriptions. ${t.flagged} of them ${t.flagged === 1 ? 'looks' : 'look'} like a waste of ${money0(t.waste)} a year.`
                : `${t.active} active subscriptions, and nothing flagged. Clean.`}
            </p>
          </div>
          {(!live || conn?.status === 'active') && (
            <Link className="btn btn-ghost btn-sm" to={live ? '/scan' : '/demo/scan'}>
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
            {FILTERS.filter((f) => f.id !== 'hidden' || c.hidden > 0 || filter === 'hidden').map((f) => (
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
            <SubRow key={s.id} sub={s} onCancel={setOpen} onUndo={(x) => setStatus(x, 'active')} onHide={(x) => setStatus(x, 'dismissed')} />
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

interface ConnProps {
  conn: GmailConnection | null;
  connectError: string | null;
  onDisconnected: (c: GmailConnection | null) => void;
}

/** Disconnect with a second click to confirm. Found subscriptions stay. */
function DisconnectButton({ conn, onDisconnected }: Pick<ConnProps, 'onDisconnected'> & { conn: GmailConnection }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirming) {
    return (
      <button className="link link-sm" onClick={() => setConfirming(true)}>
        Disconnect
      </button>
    );
  }
  return (
    <span className="inbox-confirm">
      <span>Stop reading this inbox? What we found stays.</span>
      <button
        className="btn btn-danger btn-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await disconnectGmail();
            onDisconnected({ ...conn, status: 'revoked', lastError: null });
            toast("Disconnected. Bloodhound can't read your Gmail anymore.");
          } catch {
            toast("Couldn't disconnect. Try again in a minute.");
            setBusy(false);
          }
        }}
      >
        {busy ? 'Disconnecting…' : 'Yes, disconnect'}
      </button>
      <button className="link link-sm" disabled={busy} onClick={() => setConfirming(false)}>
        Keep it
      </button>
    </span>
  );
}

/** The live dashboard's strip about the connected inbox. */
function InboxBar({ conn, connectError, onDisconnected }: ConnProps) {
  if (!conn || conn.status !== 'active') {
    return (
      <div className="demo-banner inbox-bar is-warn" role={connectError ? 'alert' : undefined}>
        <span>
          {connectError ??
            conn?.lastError ??
            (conn ? 'Gmail is disconnected, so these results stop updating.' : 'Gmail isn\'t connected.')}
        </span>
        <ConnectButton label={conn ? 'Reconnect Gmail' : 'Connect Gmail'} className="btn btn-sm" />
      </div>
    );
  }
  return (
    <div className="demo-banner inbox-bar">
      <span>
        Sniffing <strong>{conn.email ?? 'your Gmail'}</strong> · last scan {timeAgo(conn.lastScanAt)}
      </span>
      <DisconnectButton conn={conn} onDisconnected={onDisconnected} />
    </div>
  );
}

/** Signed in, nothing found (yet). Which screen depends on the Gmail connection. */
function EmptyLive({ conn, connectError, onDisconnected }: ConnProps) {
  if (conn?.status === 'active' && !conn.lastScanAt) {
    return (
      <div className="view">
        <div className="wrap center-page">
          <p className="eyebrow">Gmail connected</p>
          <h1 className="dash-title">Ready to sniff {conn.email ?? 'your inbox'}.</h1>
          <p className="muted narrow">The first scan looks back 13 months of receipts. Takes a minute or two.</p>
          <div className="hero-buttons">
            <Link className="btn" to="/scan">
              Start the scan
            </Link>
          </div>
          <div className="inbox-foot">
            <DisconnectButton conn={conn} onDisconnected={onDisconnected} />
          </div>
        </div>
      </div>
    );
  }
  if (conn?.status === 'active') {
    return (
      <div className="view">
        <div className="wrap center-page">
          <p className="eyebrow">Scan done</p>
          <h1 className="dash-title">Clean inbox. Nothing recurring found.</h1>
          <p className="muted narrow">
            We sniffed {conn.email ?? 'your Gmail'} ({timeAgo(conn.lastScanAt)}) and found no subscriptions. Charges that
            only show up on your bank statement aren't covered yet.
          </p>
          <div className="hero-buttons">
            <Link className="btn btn-ghost" to="/scan">
              Scan again
            </Link>
          </div>
          <div className="inbox-foot">
            <DisconnectButton conn={conn} onDisconnected={onDisconnected} />
          </div>
        </div>
      </div>
    );
  }
  const reconnect = conn != null;
  return (
    <div className="view">
      <div className="wrap center-page">
        <p className="eyebrow">{reconnect ? 'Gmail disconnected' : "You're in"}</p>
        <h1 className="dash-title">{reconnect ? 'Reconnect Gmail to keep sniffing.' : 'Next step: point Bloodhound at your inbox.'}</h1>
        <p className="muted narrow">
          {reconnect && conn.lastError
            ? conn.lastError
            : 'Bloodhound reads your receipts and renewal emails to find every subscription, then shows what each one really costs you.'}
        </p>
        {connectError && (
          <p className="auth-error narrow" role="alert">
            {connectError}
          </p>
        )}
        <div className="hero-buttons">
          <ConnectButton label={reconnect ? 'Reconnect Gmail' : 'Connect Gmail'} />
          {!reconnect && (
            <Link className="btn btn-ghost" to="/demo/scan">
              Try the demo first
            </Link>
          )}
        </div>
        <GmailPromise />
      </div>
    </div>
  );
}
