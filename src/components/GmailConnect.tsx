import { useState } from 'react';
import { GmailApiError, scanErrorMessage, startConnect } from '../lib/gmail';

/** Sends the user to Google's consent screen for read-only Gmail. */
export function ConnectButton({ label = 'Connect Gmail', className = 'btn' }: { label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await startConnect(); // navigates away on success
          } catch (e) {
            setError(scanErrorMessage(e instanceof GmailApiError ? e.code : 'network'));
            setBusy(false);
          }
        }}
      >
        {busy ? 'Opening Google…' : label}
      </button>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** What connecting Gmail means, in plain words. Shown before anyone clicks Connect. */
export function GmailPromise() {
  return (
    <div className="card promise">
      <ul className="checks">
        <li>Read-only. Bloodhound can't send, delete or change a single email.</li>
        <li>We keep the facts (service, amount, dates, message ids), never the emails themselves.</li>
        <li>Disconnect any time, here or in your Google account.</li>
      </ul>
      <p className="hint">
        Heads up: until Google finishes reviewing Bloodhound, Google shows an "unverified app" screen. Choose Advanced,
        then continue.
      </p>
    </div>
  );
}
