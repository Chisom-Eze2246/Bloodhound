import { describe, expect, it } from 'vitest';
import { connectErrorMessage, GmailApiError, readCallbackParams, runScan, timeAgo, type ScanProgress } from './gmail';
import { readDemoStatuses } from './store';

const now = new Date('2026-12-18T12:00:00Z');

describe('timeAgo', () => {
  it('reads like a person would say it', () => {
    expect(timeAgo(null, now)).toBe('never');
    expect(timeAgo('2026-12-18T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-18T11:59:00Z', now)).toBe('1 minute ago');
    expect(timeAgo('2026-12-18T09:00:00Z', now)).toBe('3 hours ago');
    expect(timeAgo('2026-12-17T08:00:00Z', now)).toBe('yesterday');
    expect(timeAgo('2026-12-10T12:00:00Z', now)).toBe('8 days ago');
  });
});

describe('readCallbackParams', () => {
  it('turns the round trip from Google into something to do', () => {
    expect(readCallbackParams(new URLSearchParams('gmail=connected'))).toEqual({ kind: 'connected' });
    expect(readCallbackParams(new URLSearchParams('gmail=error&reason=scope_denied'))).toEqual({
      kind: 'error', message: connectErrorMessage('scope_denied'),
    });
    expect(readCallbackParams(new URLSearchParams(''))).toBeNull();
  });

  it('never uses em dashes in its copy', () => {
    for (const r of ['denied', 'scope_denied', 'expired', 'google_error', null]) expect(connectErrorMessage(r)).not.toContain('—');
  });
});

describe('runScan', () => {
  const chunk = (runId: string, done: boolean, seen: number): ScanProgress => ({ runId, done, seen, found: seen / 10 });

  it('calls until done, passing the run id along', async () => {
    const calls: (string | undefined)[] = [];
    const replies = [chunk('r1', false, 100), chunk('r1', false, 200), { ...chunk('r1', true, 250), subscriptions: 4 }];
    const seen: number[] = [];
    const last = await runScan((p) => seen.push(p.seen), undefined, async (id) => {
      calls.push(id);
      return replies.shift()!;
    });
    expect(calls).toEqual([undefined, 'r1', 'r1']);
    expect(seen).toEqual([100, 200, 250]);
    expect(last?.subscriptions).toBe(4);
  });

  it('stops quietly when aborted', async () => {
    const ctrl = new AbortController();
    const last = await runScan(() => ctrl.abort(), ctrl.signal, async () => chunk('r1', false, 100));
    expect(last).toBeNull();
  });

  it('passes errors other than rate limits straight up', async () => {
    await expect(runScan(() => {}, undefined, async () => { throw new GmailApiError('reconnect_gmail'); })).rejects.toMatchObject({
      code: 'reconnect_gmail',
    });
  });
});

describe('readDemoStatuses', () => {
  const store = (items: Record<string, string>) => ({ getItem: (k: string) => items[k] ?? null });

  it('reads the current format and drops junk', () => {
    expect(readDemoStatuses(store({ 'bloodhound-demo-v3': '{"adobe":"cancelled","gym":"dismissed","x":"active","y":3}' }))).toEqual({
      adobe: 'cancelled', gym: 'dismissed',
    });
  });

  it('upgrades the old list of cancelled ids', () => {
    expect(readDemoStatuses(store({ 'bloodhound-demo-v2': '["adobe"]' }))).toEqual({ adobe: 'cancelled' });
  });

  it('survives corrupt storage', () => {
    expect(readDemoStatuses(store({ 'bloodhound-demo-v3': '{oops' }))).toEqual({});
  });
});
