// Fixtures here are SYNTHETIC: written to look like typical receipts, not copied from real ones.
// Replace or extend them with anonymised real samples (sender, subject, date, trimmed text) as
// the parsers get checked against real inboxes.
import { describe, expect, it } from 'vitest';
import { parseFrom, registrableDomain, htmlToText } from './email.ts';
import { classifyHeaders, cycleHint, parseReceipt } from './parse.ts';
import type { EmailWithText } from './types.ts';

const DATE = '2026-11-14T09:30:00.000Z';
const email = (from: string, subject: string, text = ''): EmailWithText => ({ id: 'msg1', from, subject, date: DATE, text });

describe('email helpers', () => {
  it('parses From headers', () => {
    expect(parseFrom('"Netflix" <info@account.netflix.com>')).toEqual({ name: 'Netflix', address: 'info@account.netflix.com', domain: 'account.netflix.com' });
    expect(parseFrom('billing@acme.io').domain).toBe('acme.io');
  });

  it('groups subdomains under the registrable domain', () => {
    expect(registrableDomain('mail.billing.acme.com')).toBe('acme.com');
    expect(registrableDomain('news.gym.co.uk')).toBe('gym.co.uk');
  });

  it('turns HTML into text with line breaks', () => {
    expect(htmlToText('<style>x{}</style><p>Total</p><table><tr><td>Plan</td><td>&pound;5.99</td></tr></table>')).toBe('Total\nPlan £5.99');
  });
});

describe('classifyHeaders', () => {
  it('reads sign-in alerts from known services as usage, without opening them', () => {
    const d = classifyHeaders(email('Netflix <info@account.netflix.com>', 'New sign-in to your account'));
    expect(d).toEqual({
      action: 'usage',
      usage: { sourceRef: 'msg1', merchantKey: 'netflix', merchantSlug: 'netflix', signalType: 'signin_alert', seenAt: DATE },
    });
  });

  it('ignores marketing, which is not evidence of use', () => {
    expect(classifyHeaders(email('Duolingo <hello@duolingo.com>', "Don't lose your 30 day streak!")).action).toBe('skip');
    expect(classifyHeaders(email('Netflix <info@mailer.netflix.com>', 'New on Netflix this week')).action).toBe('skip');
  });

  it('ignores sign-in alerts from services we do not know', () => {
    expect(classifyHeaders(email('Google <no-reply@accounts.google.com>', 'Security alert: new sign-in')).action).toBe('skip');
  });

  it('records past-tense cancellations only', () => {
    expect(classifyHeaders(email('Spotify <no-reply@spotify.com>', 'Your subscription has been cancelled'))).toMatchObject({
      action: 'cancel', cancel: { merchantKey: 'spotify' },
    });
    expect(classifyHeaders(email('Spotify <no-reply@spotify.com>', 'Your subscription will be cancelled')).action).toBe('skip');
  });

  it('finds the service in App Store cancellation subjects', () => {
    expect(classifyHeaders(email('Apple <no_reply@email.apple.com>', 'Your Headspace subscription has been cancelled'))).toMatchObject({
      action: 'cancel', cancel: { merchantKey: 'headspace' },
    });
  });

  it('opens likely receipts and skips failed payments, refunds and reminders', () => {
    expect(classifyHeaders(email('Spotify <no-reply@spotify.com>', 'Your Spotify Premium receipt')).action).toBe('fetch_body');
    expect(classifyHeaders(email('Spotify <no-reply@spotify.com>', 'Your payment failed')).action).toBe('skip');
    expect(classifyHeaders(email('Acme <billing@acme.io>', 'Your refund receipt')).action).toBe('skip');
    expect(classifyHeaders(email('Acme <billing@acme.io>', 'Your plan will renew soon: receipt preview')).action).toBe('skip');
  });

  it('never opens email from people', () => {
    expect(classifyHeaders(email('Sam <sam@gmail.com>', 'Receipt for dinner')).action).toBe('skip');
  });
});

describe('cycleHint', () => {
  it('reads the cycle a receipt states', () => {
    expect(cycleHint('Annual plan, renews Nov 14, 2027')).toBe('yearly');
    expect(cycleHint('$11.99/month')).toBe('monthly');
    expect(cycleHint('Billed weekly')).toBe('weekly');
    expect(cycleHint('Thanks for your purchase')).toBeNull();
  });
});

describe('parseReceipt', () => {
  it('reads a known service receipt with plan and total', () => {
    const [c, ...rest] = parseReceipt(email(
      'Spotify <no-reply@spotify.com>',
      'Your Spotify Premium receipt',
      'Premium Individual\nSubtotal $10.99\nTax $1.00\nTotal $11.99\nYour plan renews monthly.',
    ));
    expect(rest).toEqual([]);
    expect(c).toEqual({
      sourceRef: 'msg1', merchantKey: 'spotify', merchantSlug: 'spotify', label: 'Spotify',
      amount: 11.99, currency: 'USD', chargedAt: DATE, plan: 'Premium Individual', cycleHint: 'monthly',
    });
  });

  it('splits an App Store receipt into one charge per known subscription', () => {
    const out = parseReceipt(email(
      'Apple <no_reply@email.apple.com>',
      'Your receipt from Apple.',
      'Apple Account: someone@icloud.com\niCloud+\niCloud+ with 50 GB (Monthly)\n$0.99\nHeadspace\nHeadspace Annual (Yearly)\n$69.99\nSome Game\nGem Pack\n$4.99\nTotal $75.97',
    ));
    expect(out.map((c) => [c.sourceRef, c.merchantKey, c.amount, c.cycleHint, c.plan])).toEqual([
      ['msg1#0', 'icloud', 0.99, 'monthly', '50 GB'],
      ['msg1#1', 'headspace', 69.99, 'yearly', null],
    ]);
  });

  it('names the service from processor receipts', () => {
    const [c] = parseReceipt(email(
      'OpenAI <invoice+statements@stripe.com>',
      'Your receipt from OpenAI, LLC #2231-4410',
      'ChatGPT Plus Subscription\nAmount paid $20.00',
    ));
    expect(c).toMatchObject({ merchantKey: 'chatgpt', amount: 20, plan: 'ChatGPT Plus' });

    const [u] = parseReceipt(email(
      'service@paypal.com',
      'You sent an automatic payment to Fancy Fonts Ltd',
      'Recurring payment\nAmount: €7,50 EUR\nYour subscription renews every month.',
    ));
    expect(u).toMatchObject({ merchantKey: 'name:fancy-fonts', merchantSlug: null, label: 'Fancy Fonts', amount: 7.5, currency: 'EUR' });
  });

  it('accepts unknown senders only when the email talks like a subscription', () => {
    const [c] = parseReceipt(email(
      'Acme Notes Billing <billing@mail.acmenotes.app>',
      'Your receipt',
      'Acme Notes Pro membership\nTotal $4.00\nRenews Dec 14, 2026',
    ));
    expect(c).toMatchObject({ merchantKey: 'acmenotes.app', merchantSlug: null, label: 'Acme Notes', amount: 4 });

    expect(parseReceipt(email('Shop <orders@shop.example>', 'Your order confirmation', 'Sneakers\nTotal $89.00'))).toEqual([]);
  });

  it('skips credit card and loan payments even though they recur', () => {
    expect(parseReceipt(email(
      'Bank <alerts@bank.example>', 'Payment received',
      'Thanks for your credit card payment of $250.00. Your next payment date is Jan 2.',
    ))).toEqual([]);
  });

  it('returns nothing when there is no amount', () => {
    expect(parseReceipt(email('Spotify <no-reply@spotify.com>', 'Your Spotify Premium receipt', 'Thanks!'))).toEqual([]);
  });
});
