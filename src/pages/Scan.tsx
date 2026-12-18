import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEMO_SUBSCRIPTIONS } from '../data/demo';
import { SearchMark } from '../components/Logo';
import { Pill } from '../components/Pill';
import { computeFlags } from '../lib/flags';
import { money } from '../lib/format';

const PHASES = [
  'Connecting to Gmail (read-only)',
  'Searching for receipts and renewal emails',
  'Matching charges to services',
  'Checking for price increases',
  'Looking for signs of life (logins, activity)',
];

/** Simulated scan for the demo. M2 replaces this with a real Gmail scan for signed-in users. */
export function Scan() {
  const navigate = useNavigate();
  const [found, setFound] = useState(0);
  const [order] = useState(() => [...DEMO_SUBSCRIPTIONS].sort(() => Math.random() - 0.5));
  const total = order.length;
  const done = found >= total;

  useEffect(() => {
    const fast = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (done) {
      const t = window.setTimeout(() => navigate('/demo', { replace: true }), fast ? 100 : 700);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setFound((n) => n + 1), fast ? 60 : 380);
    return () => window.clearTimeout(t);
  }, [found, done, navigate]);

  const pct = Math.round((found / total) * 100);
  const status = done ? 'Done. Brace yourself.' : PHASES[Math.min(PHASES.length - 1, Math.floor((found / total) * PHASES.length))];
  const feed = order.slice(0, found).reverse().slice(0, 4);

  return (
    <div className="view">
      <section className="wrap scan">
        <div className="scan-radar" aria-hidden="true">
          <div className="radar-ring" />
          <div className="radar-ring r2" />
          <div className="radar-sweep" />
          <div className="radar-core">
            <SearchMark size={34} />
          </div>
        </div>
        <h1 className="scan-title">Sniffing your inbox…</h1>
        <p className="muted" aria-live="polite">
          {status}
        </p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="scan-found">
          <span className="scan-found-num">{found}</span>
          <span className="muted">subscriptions found</span>
        </div>
        <ul className="scan-feed">
          {feed.map((s) => {
            const flag = computeFlags(s)[0];
            return (
              <li key={s.id}>
                <span>
                  <strong>{s.name}</strong> {flag && <Pill flag={flag} />}
                </span>
                <span className="feed-amt">
                  {money(s.amount)}
                  {s.cycle === 'yearly' ? '/yr' : '/mo'}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="hint scan-note">Demo scan with sample data. Nothing is read from your inbox.</p>
      </section>
    </div>
  );
}
