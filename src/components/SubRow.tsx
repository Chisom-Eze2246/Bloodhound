import { computeFlags, monthlyCost, priceChangePct } from '../lib/flags';
import { inDays, money } from '../lib/format';
import type { Subscription } from '../lib/types';
import { Pill } from './Pill';

function reason(s: Subscription): string {
  const flags = computeFlags(s);
  if (flags.includes('unused') && s.lastUsedDays != null) {
    return `No sign you've used it in ${Math.floor(s.lastUsedDays / 30)} months.`;
  }
  if (flags.includes('forgotten') && s.lastUsedDays != null) {
    return `Renews ${inDays(s.renewsInDays)}. Last used ${Math.max(1, Math.floor(s.lastUsedDays / 7))} weeks ago.`;
  }
  if (flags.includes('priceup') && s.avgAmount != null) {
    return `Went from ${money(s.avgAmount, s.currency)} to ${money(s.amount, s.currency)}. Nobody asked you.`;
  }
  return '';
}

const cycleLabel = (s: Subscription) =>
  s.cycle === 'yearly'
    ? `per year (${money(monthlyCost(s), s.currency)}/mo)`
    : s.cycle === 'weekly'
      ? 'per week'
      : 'per month';

interface Props {
  sub: Subscription;
  onCancel: (s: Subscription) => void;
  onUndo: (s: Subscription) => void;
  /** Hide a subscription for good ("not a subscription"). Omit to hide the button. */
  onHide?: (s: Subscription) => void;
}

export function SubRow({ sub: s, onCancel, onUndo, onHide }: Props) {
  const cancelled = s.status === 'cancelled';
  const hidden = s.status === 'dismissed';
  const flags = hidden ? [] : computeFlags(s);
  const flagged = flags.length > 0 && !cancelled;
  const pct = priceChangePct(s);
  const why = cancelled || hidden ? '' : reason(s);
  const state = hidden ? 'Hidden' : cancelled ? 'Cancelled' : `Renews ${inDays(s.renewsInDays)}`;

  return (
    <li className={`sub${flagged ? ' is-flagged' : ''}${cancelled ? ' is-cancelled' : ''}${hidden ? ' is-hidden' : ''}`}>
      <div className="sub-logo" style={{ background: s.color }} aria-hidden="true">
        {s.name.charAt(0)}
      </div>
      <div className="sub-main">
        <div className="sub-top">
          <span className="sub-name">{s.name}</span>
          {cancelled ? <Pill flag="cancelled" /> : flags.map((f) => <Pill key={f} flag={f} extra={f === 'priceup' && pct != null ? `${pct}%` : undefined} />)}
        </div>
        <div className="sub-meta">
          {[s.plan, s.category, state].filter(Boolean).join(' · ')}
        </div>
        {why && <div className="sub-reason">{why}</div>}
      </div>
      <div className="sub-price">
        {flags.includes('priceup') && s.avgAmount != null && <div className="sub-old">{money(s.avgAmount, s.currency)}</div>}
        <div className="sub-amt">{money(s.amount, s.currency)}</div>
        <div className="sub-cycle">{cycleLabel(s)}</div>
      </div>
      <div className="sub-action">
        {hidden ? (
          <button className="btn btn-ghost btn-sm" aria-label={`Show ${s.name} again`} onClick={() => onUndo(s)}>
            Unhide
          </button>
        ) : cancelled ? (
          <button className="btn btn-ghost btn-sm" onClick={() => onUndo(s)}>
            Undo
          </button>
        ) : (
          <>
            <button className={`btn btn-sm${flagged ? '' : ' btn-ghost'}`} aria-label={`Draft cancellation for ${s.name}`} onClick={() => onCancel(s)}>
              Cancel it
            </button>
            {onHide && (
              <button className="link link-sm" aria-label={`Hide ${s.name}, it's not a subscription`} onClick={() => onHide(s)}>
                Not a sub?
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
