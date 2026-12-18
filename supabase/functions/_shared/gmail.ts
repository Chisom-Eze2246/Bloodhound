// A thin, read-only Gmail API client. Bodies are decoded in memory for parsing and never returned
// to callers outside the scan, never logged and never stored.

import { fromBase64Url } from './crypto.ts';
import { htmlToText } from './scan/email.ts';
import type { EmailHeaders, EmailWithText } from './scan/types.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
/** Longest text we parse from one email. Receipts are short; this keeps CPU in check. */
const MAX_TEXT = 40_000;

type Fetch = typeof fetch;

export class GmailError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Part {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: Part[];
}

interface Message {
  id: string;
  internalDate?: string;
  payload?: Part;
}

export interface GmailReader {
  profileEmail(): Promise<string>;
  listIds(query: string, pageToken?: string | null): Promise<{ ids: string[]; nextPageToken: string | null }>;
  headers(id: string): Promise<EmailHeaders>;
  withText(h: EmailHeaders): Promise<EmailWithText>;
}

function header(p: Part | undefined, name: string): string {
  return p?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
}

function decode(data: string): string {
  return new TextDecoder().decode(fromBase64Url(data));
}

/** Plain text if the email has it, otherwise its HTML turned into text. Attachments are skipped. */
export function extractText(payload: Part | undefined): string {
  let plain = '';
  let html = '';
  const walk = (p: Part | undefined) => {
    if (!p || p.filename) return;
    const type = (p.mimeType ?? '').toLowerCase();
    if (p.body?.data && type === 'text/plain' && !plain) plain = decode(p.body.data);
    if (p.body?.data && type === 'text/html' && !html) html = decode(p.body.data);
    p.parts?.forEach(walk);
  };
  walk(payload);
  const text = plain.trim() ? plain : htmlToText(html);
  return text.slice(0, MAX_TEXT);
}

export function toHeaders(m: Message): EmailHeaders {
  const ms = Number(m.internalDate);
  const date = Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date(header(m.payload, 'Date'));
  return {
    id: m.id,
    from: header(m.payload, 'From'),
    subject: header(m.payload, 'Subject'),
    date: Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString(),
  };
}

export function gmailReader(accessToken: string, f: Fetch = fetch): GmailReader {
  async function get<T>(path: string, params?: URLSearchParams): Promise<T> {
    const res = await f(`${API}${path}${params ? `?${params}` : ''}`, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw new GmailError(res.status, `Gmail API ${res.status} on ${path.split('?')[0].replace(/\/messages\/.+/, '/messages/:id')}`);
    return res.json() as Promise<T>;
  }

  return {
    async profileEmail() {
      return (await get<{ emailAddress: string }>('/profile')).emailAddress;
    },
    async listIds(query, pageToken) {
      const p = new URLSearchParams({ q: query, maxResults: '100' });
      if (pageToken) p.set('pageToken', pageToken);
      const r = await get<{ messages?: { id: string }[]; nextPageToken?: string }>('/messages', p);
      return { ids: (r.messages ?? []).map((m) => m.id), nextPageToken: r.nextPageToken ?? null };
    },
    async headers(id) {
      const p = new URLSearchParams({ format: 'metadata' });
      for (const h of ['From', 'Subject', 'Date']) p.append('metadataHeaders', h);
      return toHeaders(await get<Message>(`/messages/${encodeURIComponent(id)}`, p));
    },
    async withText(h) {
      const m = await get<Message>(`/messages/${encodeURIComponent(h.id)}`, new URLSearchParams({ format: 'full' }));
      return { ...h, text: extractText(m.payload) };
    },
  };
}
