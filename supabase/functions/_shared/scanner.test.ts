import { describe, expect, it } from 'vitest';
import { toBase64Url } from './crypto.ts';
import { extractText, GmailError, gmailReader, toHeaders, type GmailReader } from './gmail.ts';
import { mapLimit, processPage, subscriptionRows, type ExistingSubscription } from './scanner.ts';
import type { EmailHeaders, SubscriptionDraft } from './scan/types.ts';

const b64 = (s: string) => toBase64Url(new TextEncoder().encode(s));

describe('Gmail message decoding', () => {
  it('prefers plain text, skips attachments, falls back to HTML', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'multipart/alternative', parts: [
          { mimeType: 'text/html', body: { data: b64('<p>Total</p><p>$9.99</p>') } },
          { mimeType: 'text/plain', body: { data: b64('Total $9.99 – thanks') } },
        ] },
        { mimeType: 'text/plain', filename: 'invoice.txt', body: { data: b64('attachment text') } },
      ],
    };
    expect(extractText(payload)).toBe('Total $9.99 – thanks');
    expect(extractText({ mimeType: 'text/html', body: { data: b64('<p>Total</p><p>$9.99</p>') } })).toBe('Total\n$9.99');
    expect(extractText(undefined)).toBe('');
  });

  it('takes the date from internalDate, falling back to the Date header', () => {
    const headers = [{ name: 'From', value: 'A <a@x.io>' }, { name: 'subject', value: 'Hi' }, { name: 'Date', value: 'Tue, 01 Dec 2026 10:00:00 +0000' }];
    expect(toHeaders({ id: 'm', internalDate: '1797552000000', payload: { headers } })).toEqual({
      id: 'm', from: 'A <a@x.io>', subject: 'Hi', date: '2026-12-18T00:00:00.000Z',
    });
    expect(toHeaders({ id: 'm', payload: { headers } }).date).toBe('2026-12-01T10:00:00.000Z');
  });

  it('reads pages with the query and only the headers it needs', async () => {
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(url.includes('/messages?') ? { messages: [{ id: 'a' }], nextPageToken: 'p2' } : { id: 'a', payload: {} }));
    }) as unknown as typeof fetch;
    const g = gmailReader('token', f);
    expect(await g.listIds('newer_than:13m', 'p1')).toEqual({ ids: ['a'], nextPageToken: 'p2' });
    await g.headers('a');
    expect(new URL(urls[0]).searchParams.get('q')).toBe('newer_than:13m');
    expect(new URL(urls[0]).searchParams.get('pageToken')).toBe('p1');
    expect(new URL(urls[1]).searchParams.getAll('metadataHeaders')).toEqual(['From', 'Subject', 'Date']);
    expect(new URL(urls[1]).searchParams.get('format')).toBe('metadata');
  });

  it('turns HTTP errors into GmailError without leaking message ids', async () => {
    const f = (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch;
    const err = await gmailReader('t', f).headers('secret-id').catch((e) => e);
    expect(err).toBeInstanceOf(GmailError);
    expect(err.status).toBe(429);
    expect(err.message).not.toContain('secret-id');
  });
});

describe('mapLimit', () => {
  it('keeps order and never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 5 * (8 - n)));
      running--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });
});

describe('processPage', () => {
  const D = '2026-12-01T10:00:00.000Z';
  const inbox: Record<string, { from: string; subject: string; text?: string }> = {
    r1: { from: 'Spotify <no-reply@spotify.com>', subject: 'Your Spotify Premium receipt', text: 'Premium Individual\nTotal $11.99\nmonthly' },
    u1: { from: 'Netflix <info@account.netflix.com>', subject: 'New sign-in to your account' },
    c1: { from: 'Headspace <hello@headspace.com>', subject: 'Your subscription has been cancelled' },
    m1: { from: 'Duolingo <hello@duolingo.com>', subject: 'Keep your streak going!' },
    gone: { from: 'Adobe <mail@adobe.com>', subject: 'Your invoice' },
  };

  function fakeReader() {
    const opened: string[] = [];
    const reader: GmailReader = {
      profileEmail: async () => 'me@example.com',
      listIds: async () => ({ ids: [], nextPageToken: null }),
      headers: async (id): Promise<EmailHeaders> => {
        if (id === 'deleted') throw new GmailError(404, 'gone');
        return { id, from: inbox[id].from, subject: inbox[id].subject, date: D };
      },
      withText: async (h) => {
        if (h.id === 'gone') throw new GmailError(404, 'gone');
        opened.push(h.id);
        return { ...h, text: inbox[h.id].text ?? '' };
      },
    };
    return { reader, opened };
  }

  it('sorts a page into charges, usage and cancellations, opening only receipts', async () => {
    const { reader, opened } = fakeReader();
    const r = await processPage(['r1', 'u1', 'c1', 'm1', 'gone', 'deleted'], reader, 2);
    expect(opened).toEqual(['r1']);
    expect(r.seen).toBe(6);
    expect(r.charges.map((c) => [c.sourceRef, c.merchantKey, c.amount])).toEqual([['r1', 'spotify', 11.99]]);
    expect(r.usage.map((u) => u.merchantKey)).toEqual(['netflix']);
    expect(r.cancels.map((c) => c.merchantKey)).toEqual(['headspace']);
  });

  it('stops on errors other than a missing message', async () => {
    const { reader } = fakeReader();
    reader.headers = async () => { throw new GmailError(429, 'busy'); };
    await expect(processPage(['r1'], reader)).rejects.toMatchObject({ status: 429 });
  });
});

describe('subscriptionRows', () => {
  const draft = (o: Partial<SubscriptionDraft> = {}): SubscriptionDraft => ({
    merchantKey: 'spotify', merchantSlug: 'spotify', name: 'Spotify', plan: null, category: 'Music', amount: 11.99, currency: 'USD',
    cycle: 'monthly', avgAmount: 11.99, firstSeenAt: '2026-09-05T10:00:00Z', lastChargeAt: '2026-12-05T10:00:00Z',
    nextRenewal: '2027-01-05', lastUsedAt: null, cancelledAt: null, chargedAfterCancel: false, lapsed: false, ...o,
  });
  const ids = new Map([['spotify', 'm-spotify']]);
  const rows = (d: SubscriptionDraft, prev?: ExistingSubscription) => subscriptionRows('u1', [d], prev ? [prev] : [], ids);
  const prev = (status: ExistingSubscription['status'], cancelled_at: string | null = null): ExistingSubscription =>
    ({ merchant_key: 'spotify', status, cancelled_at });

  it('adds new subscriptions as active, with the merchant id', () => {
    expect(rows(draft())[0]).toMatchObject({ user_id: 'u1', merchant_key: 'spotify', merchant_id: 'm-spotify', status: 'active', cancelled_at: null });
  });

  it('does not add services that already look ended', () => {
    expect(rows(draft({ lapsed: true }))).toEqual([]);
    expect(rows(draft({ cancelledAt: '2026-12-10T00:00:00Z' }))).toEqual([]);
  });

  it('keeps the user status but refreshes the facts', () => {
    const [r] = rows(draft({ amount: 12.99 }), prev('cancelled', '2026-12-10T00:00:00+00:00'));
    expect(r).toMatchObject({ amount: 12.99, status: 'cancelled', cancelled_at: '2026-12-10T00:00:00+00:00' });
  });

  it('marks active ones cancelled when the inbox has a confirmation', () => {
    expect(rows(draft({ cancelledAt: '2026-12-10T00:00:00Z' }), prev('active'))[0]).toMatchObject({ status: 'cancelled', cancelled_at: '2026-12-10T00:00:00Z' });
  });

  it('reactivates a "cancelled" one that is still charging', () => {
    expect(rows(draft(), prev('cancelled', '2026-11-20T00:00:00+00:00'))[0]).toMatchObject({ status: 'active', cancelled_at: null });
    expect(rows(draft({ chargedAfterCancel: true }), prev('cancelled', '2026-12-20T00:00:00+00:00'))[0]).toMatchObject({ status: 'active' });
  });

  it('never touches dismissed', () => {
    expect(rows(draft({ cancelledAt: '2026-12-10T00:00:00Z' }), prev('dismissed'))[0].status).toBe('dismissed');
    expect(rows(draft({ chargedAfterCancel: true }), prev('dismissed'))[0].status).toBe('dismissed');
  });
});
