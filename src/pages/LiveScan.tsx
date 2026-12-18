import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ConnectButton } from '../components/GmailConnect';
import { SearchMark } from '../components/Logo';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { GmailApiError, runScan, scanErrorMessage, type ScanProgress } from '../lib/gmail';
import { hasBackend } from '../lib/supabase';

const PHASES = [
  'Connecting to Gmail (read-only)',
  'Searching for receipts and renewal emails',
  'Matching charges to services',
  'Checking for price increases',
  'Looking for signs of life (logins)',
];

/** The real Gmail scan, for signed-in users. The server does the work in chunks; this page drives it. */
export function LiveScan() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [progress, setProgress] = useState<Pick<ScanProgress, 'seen' | 'found'>>({ seen: 0, found: 0 });
  const [chunks, setChunks] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    const ctrl = new AbortController();
    // Start on the next tick, so React's dev-mode double mount doesn't fire two scans.
    const start = window.setTimeout(() => {
      runScan((p) => {
        setProgress({ seen: p.seen, found: p.found });
        setChunks((n) => n + 1);
      }, ctrl.signal)
        .then((last) => {
          if (!last) return; // left the page: the scan resumes next time
          const n = last.subscriptions ?? 0;
          toast(n ? `Done. ${n} subscription${n === 1 ? '' : 's'} sniffed out.` : 'Done. No subscriptions found.');
          navigate('/dashboard', { replace: true });
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(e instanceof GmailApiError ? e.code : 'network');
        });
    }, 0);
    return () => {
      window.clearTimeout(start);
      ctrl.abort();
    };
  }, [user, attempt, navigate, toast]);

  if (!hasBackend) return <Navigate to="/demo/scan" replace />;
  if (loading) return null;
  if (!user) return <Navigate to="/signin" replace />;
  if (error === 'not_connected') return <Navigate to="/dashboard" replace />;

  if (error) {
    return (
      <div className="view">
        <div className="wrap center-page">
          <h1 className="dash-title">The trail went cold.</h1>
          <p className="muted narrow">{scanErrorMessage(error)}</p>
          <div className="hero-buttons">
            {error === 'reconnect_gmail' ? (
              <ConnectButton label="Reconnect Gmail" />
            ) : (
              <button className="btn" onClick={() => { setError(null); setAttempt((n) => n + 1); }}>
                Try again
              </button>
            )}
            <Link className="btn btn-ghost" to="/dashboard">
              Back to dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const phase = PHASES[Math.min(PHASES.length - 1, chunks)];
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
          {phase}
        </p>
        <div className="progress progress-indeterminate" role="progressbar" aria-label="Scanning">
          <div className="progress-fill" />
        </div>
        <div className="scan-found">
          <span className="scan-found-num">{progress.found}</span>
          <span className="muted">receipts found</span>
        </div>
        <p className="muted">{progress.seen.toLocaleString('en-US')} emails checked</p>
        <p className="hint scan-note">
          Takes a minute or two. Leaving this page pauses the scan, and it picks up where it stopped.
        </p>
      </section>
    </div>
  );
}
