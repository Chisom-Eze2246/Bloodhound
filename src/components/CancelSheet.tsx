import { useEffect, useRef } from 'react';
import { guideFor } from '../data/guides';
import { cancellationDraft, mailtoLink } from '../lib/draft';
import { monthlyCost } from '../lib/flags';
import { money0 } from '../lib/format';
import type { Subscription } from '../lib/types';
import { useToast } from './Toast';

interface Props {
  sub: Subscription;
  onClose: () => void;
  onMarkCancelled: (s: Subscription) => void;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      ta.remove();
    }
  }
}

export function CancelSheet({ sub, onClose, onMarkCancelled }: Props) {
  const toast = useToast();
  const guide = guideFor(sub.merchantSlug);
  const draft = cancellationDraft(sub, guide);
  const dialog = useRef<HTMLDivElement>(null);
  const firstButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    firstButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && dialog.current) {
        const f = Array.from(dialog.current.querySelectorAll<HTMLElement>('button, a[href], summary'));
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      previous?.focus();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cancel-title" ref={dialog}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">Cancellation draft</p>
            <h2 id="cancel-title">Cancel {sub.name}</h2>
          </div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <p className="modal-save">Cancelling saves you {money0(monthlyCost(sub) * 12, sub.currency)} a year.</p>

        <div className="draft">
          <div className="draft-row">
            <span className="draft-label">To</span>
            <span>{guide.email ?? guide.contact}</span>
          </div>
          <div className="draft-row">
            <span className="draft-label">Subject</span>
            <span>{draft.subject}</span>
          </div>
          <pre className="draft-body">{draft.body}</pre>
        </div>

        <details className="guide">
          <summary>Rather do it yourself? How to cancel</summary>
          <ol>
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </details>

        <div className="modal-actions">
          <button
            ref={firstButton}
            className="btn btn-ghost"
            onClick={async () => {
              await copyText(`Subject: ${draft.subject}\n\n${draft.body}`);
              toast('Copied. Paste it, send it, done.');
            }}
          >
            Copy email
          </button>
          <a className="btn btn-ghost" href={mailtoLink(draft, guide.email)}>
            Open in mail app
          </a>
          <button className="btn" onClick={() => onMarkCancelled(sub)}>
            Mark as cancelled
          </button>
        </div>
      </div>
    </div>
  );
}
