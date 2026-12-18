import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** The user's Gmail connection, as the browser may see it (no tokens, ever). */
export interface GmailConnection {
  email: string | null;
  status: 'active' | 'revoked' | 'error';
  lastScanAt: string | null;
  lastError: string | null;
}

export interface ScanProgress {
  runId: string;
  done: boolean;
  /** Emails looked at so far. */
  seen: number;
  /** Receipts found so far. */
  found: number;
  /** Subscriptions saved, on the last chunk only. */
  subscriptions?: number;
}

/** Error codes from the Edge Functions, plus `network` when we couldn't reach them. */
export class GmailApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// ---------- copy ----------

/** What went wrong connecting, for ?gmail=error&reason=... */
export function connectErrorMessage(reason: string | null): string {
  switch (reason) {
    case 'denied':
      return 'No worries. You said no, so nothing was connected.';
    case 'scope_denied':
      return "Google connected, but the Gmail box was unticked. Try again and tick it, or we can't see any receipts.";
    case 'expired':
    case 'bad_state':
    case 'bad_request':
      return 'That link went stale. Try connecting again.';
    case 'google_error':
      return 'Google had a hiccup. Try again in a minute.';
    default:
      return 'Something broke on our side. Try again in a minute.';
  }
}

export function scanErrorMessage(code: string): string {
  switch (code) {
    case 'reconnect_gmail':
      return 'Bloodhound lost access to your Gmail. Reconnect it to keep sniffing.';
    case 'not_connected':
      return "Gmail isn't connected yet.";
    case 'gmail_busy':
      return 'Gmail asked us to slow down. Give it a minute and try again.';
    case 'network':
      return "Couldn't reach Bloodhound. Check your connection and try again.";
    default:
      return 'The scan tripped over something. Try again in a minute. It picks up where it stopped.';
  }
}

/** What the dashboard should do with the ?gmail= params Google's round trip leaves behind. */
export function readCallbackParams(params: URLSearchParams): { kind: 'connected' } | { kind: 'error'; message: string } | null {
  const g = params.get('gmail');
  if (g === 'connected') return { kind: 'connected' };
  if (g === 'error') return { kind: 'error', message: connectErrorMessage(params.get('reason')) };
  return null;
}

/** "just now", "5 minutes ago", "yesterday", "3 days ago". */
export function timeAgo(iso: string | null, now = new Date()): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'never';
  const mins = Math.floor((now.getTime() - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// ---------- calls ----------

async function call<T>(name: string, body?: unknown): Promise<T> {
  if (!supabase) throw new GmailApiError('not_configured');
  const { data, error } = await supabase.functions.invoke(name, { body: body ?? {} });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    const payload = await (error.context as Response).json().catch(() => ({}));
    throw new GmailApiError(typeof payload.error === 'string' ? payload.error : 'server_error');
  }
  throw new GmailApiError('network');
}

export async function loadConnection(): Promise<GmailConnection | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('connections')
    .select('account_label,status,last_scan_at,last_error')
    .eq('provider', 'gmail')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return { email: row.account_label, status: row.status, lastScanAt: row.last_scan_at, lastError: row.last_error };
}

/** Sends the browser to Google's consent screen. Resolves only if it fails. */
export async function startConnect(): Promise<void> {
  const { url } = await call<{ url: string }>('gmail-connect-start');
  window.location.assign(url);
}

export const disconnectGmail = () => call<{ disconnected: number }>('gmail-disconnect');

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    });
  });

/**
 * Runs a scan to the end, one chunk per call. Stops quietly when `signal` aborts (the server
 * keeps the run, so the next scan resumes it). Waits and retries when Gmail rate-limits us.
 */
export async function runScan(
  onProgress: (p: ScanProgress) => void,
  signal?: AbortSignal,
  scanChunk: (runId?: string) => Promise<ScanProgress> = (runId) => call<ScanProgress>('gmail-scan', runId ? { runId } : {}),
): Promise<ScanProgress | null> {
  let runId: string | undefined;
  let busy = 0;
  while (!signal?.aborted) {
    let p: ScanProgress;
    try {
      p = await scanChunk(runId);
    } catch (e) {
      if (e instanceof GmailApiError && e.code === 'gmail_busy' && busy < 5) {
        busy++;
        await sleep(5_000 * busy, signal);
        continue;
      }
      throw e;
    }
    busy = 0;
    runId = p.runId;
    if (signal?.aborted) return null;
    onProgress(p);
    if (p.done) return p;
  }
  return null;
}
