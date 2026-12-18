import { Link } from 'react-router-dom';
import { DEMO_SUBSCRIPTIONS } from '../data/demo';
import { Pill } from '../components/Pill';
import { totals } from '../lib/flags';
import { money0 } from '../lib/format';
import { useAuth } from '../lib/auth';
import { hasBackend } from '../lib/supabase';

const demoWaste = money0(totals(DEMO_SUBSCRIPTIONS).waste);

export function Landing() {
  const { user } = useAuth();
  // Real scanning needs an account; without a backend everything goes to the demo.
  const scanTo = user ? '/dashboard' : hasBackend ? '/signin' : '/demo/scan';

  return (
    <div className="view">
      <section className="wrap hero">
        <p className="eyebrow">Subscription finder</p>
        <h1>
          Sniff out the subscriptions quietly <span className="accent">draining your bank account.</span>
        </h1>
        <p className="lede">
          Most people pay 2 to 3 times more for subscriptions than they think. Bloodhound reads your receipts, finds the
          ones you forgot, stopped using or got quietly upcharged for, and writes the cancellation email for you.
        </p>
        <div className="hero-cta">
          <div className="hero-buttons">
            <Link className="btn btn-lg" to={scanTo}>
              {user ? 'Go to your dashboard' : 'Run a free scan'}
            </Link>
            {!user && (
              <Link className="btn btn-lg btn-ghost" to="/demo/scan">
                Try the demo
              </Link>
            )}
          </div>
          <span className="hint">Read-only Gmail access · takes about 30 seconds</span>
        </div>

        <div className="hero-card" aria-hidden="true">
          <div className="hero-card-row">
            <span className="hc-name">Adobe Creative Cloud</span>
            <Pill flag="unused" />
            <span className="hc-amt">$59.99/mo</span>
          </div>
          <div className="hero-card-row">
            <span className="hc-name">HelloFresh</span>
            <Pill flag="priceup" extra="17%" />
            <span className="hc-amt">$89.99/mo</span>
          </div>
          <div className="hero-card-row">
            <span className="hc-name">HBO Max</span>
            <Pill flag="forgotten" />
            <span className="hc-amt">$16.99/mo</span>
          </div>
          <div className="hero-card-total">
            You could keep <strong>{demoWaste}/yr</strong>
          </div>
        </div>
      </section>

      <section className="wrap section">
        <h2>How it works</h2>
        <div className="grid-3">
          <div className="card step">
            <span className="step-num">1</span>
            <h3>Connect Gmail</h3>
            <p>Read-only. Bloodhound looks for receipts and renewal emails, nothing else. It can never send, delete or change anything.</p>
          </div>
          <div className="card step">
            <span className="step-num">2</span>
            <h3>We sniff it out</h3>
            <p>Every recurring charge gets found, totaled and flagged: forgotten, unused, or quietly more expensive than last time.</p>
          </div>
          <div className="card step">
            <span className="step-num">3</span>
            <h3>Cancel in one click</h3>
            <p>Get a ready-to-send cancellation email for each service. Copy, send, done. Watch your savings add up.</p>
          </div>
        </div>
      </section>

      <section className="wrap section">
        <h2>What we flag</h2>
        <div className="grid-3">
          <div className="card">
            <Pill flag="forgotten" />
            <p>Renewing in the next 7 days, and it looks like you stopped caring.</p>
          </div>
          <div className="card">
            <Pill flag="unused" />
            <p>Still charging you, but no sign you've used it in 60+ days.</p>
          </div>
          <div className="card">
            <Pill flag="priceup" />
            <p>The price jumped more than 10% and nobody told you loudly.</p>
          </div>
        </div>
      </section>

      <section className="wrap section">
        <div className="card privacy">
          <div>
            <h2>Privacy first. Actually.</h2>
            <ul className="checks">
              <li>Read-only Gmail access. We can't send or delete anything.</li>
              <li>We keep the service, amount and date. Never your email bodies.</li>
              <li>No affiliate deals. We never get paid to push you into another subscription.</li>
              <li>Delete everything with one button, any time.</li>
            </ul>
          </div>
          <Link className="btn" to={scanTo}>
            See what you're wasting
          </Link>
        </div>
      </section>

      <footer className="wrap footer">
        <span>Bloodhound</span>
        <span>No affiliate deals. No selling your data. Ever.</span>
      </footer>
    </div>
  );
}
