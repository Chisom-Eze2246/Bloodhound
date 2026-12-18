import { money } from './format';
import { computeFlags } from './flags';
import type { CancelGuide, Subscription } from './types';

export interface Draft {
  subject: string;
  body: string;
}

export function cancellationDraft(s: Subscription, guide: CancelGuide): Draft {
  const subject = `Cancel my ${s.name} subscription`;
  const lines = [
    `Hi ${s.name} team,`,
    '',
    `Please cancel my ${s.name} ${s.plan} subscription on the account linked to this email address, effective at the end of the current billing period. Please do not renew it or charge me again.`,
  ];
  if (computeFlags(s).includes('priceup') && s.avgAmount != null) {
    lines.push('', `I noticed my price went from ${money(s.avgAmount, s.currency)} to ${money(s.amount, s.currency)}, and I'm not willing to pay the higher rate.`);
  }
  if (guide.writtenNotice) {
    lines.push('', 'I am sending this cancellation in writing as required by my agreement. Please keep it on file.');
  }
  lines.push('', 'Please reply to confirm the cancellation and the date of my final charge.', '', 'Thanks,', '[Your name]');
  return { subject, body: lines.join('\n') };
}

export function mailtoLink(d: Draft, to?: string): string {
  return `mailto:${to ?? ''}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`;
}
