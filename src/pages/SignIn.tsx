import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from '../lib/auth';
import { hasBackend } from '../lib/supabase';

export function SignIn() {
  const { user, signInWithGoogle, signInWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasBackend) return <Navigate to="/demo" replace />;
  if (user) return <Navigate to="/dashboard" replace />;

  const onEmail = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await signInWithEmail(email.trim());
    setBusy(false);
    if (err) setError(err);
    else setSent(true);
  };

  const onGoogle = async () => {
    setError(null);
    const err = await signInWithGoogle();
    if (err) setError(err);
  };

  return (
    <div className="view">
      <div className="wrap auth">
        <div className="card auth-card">
          <div className="auth-logo">
            <Logo />
          </div>
          {sent ? (
            <>
              <h1 className="auth-title">Check your email</h1>
              <p className="muted">
                We sent a sign-in link to <strong className="text">{email}</strong>. Open it on this device.
              </p>
              <button className="btn btn-ghost" onClick={() => setSent(false)}>
                Use a different email
              </button>
            </>
          ) : (
            <>
              <h1 className="auth-title">Find your forgotten subscriptions</h1>
              <p className="muted">Make a free account. Connecting your inbox is a separate step, and it's read-only.</p>
              <button className="btn btn-google" onClick={onGoogle}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
                  <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1z" />
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
                </svg>
                Continue with Google
              </button>
              <div className="divider">
                <span>or</span>
              </div>
              <form onSubmit={onEmail} className="auth-form">
                <label className="sr-only" htmlFor="email">
                  Email
                </label>
                <input id="email" className="input" type="email" required placeholder="you@example.com" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <button className="btn" type="submit" disabled={busy}>
                  {busy ? 'Sending…' : 'Email me a sign-in link'}
                </button>
              </form>
            </>
          )}
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
