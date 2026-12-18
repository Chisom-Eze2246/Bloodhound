// Deno-only glue shared by the Gmail functions: config, CORS, the service-role client, auth.
// Kept out of the Vitest/tsc build (it uses Deno globals and npm: imports).

import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';
import { importTokenKey } from './crypto.ts';
import type { GoogleClient } from './google.ts';

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
}

/** Where the app lives, e.g. https://bloodhound.example. No trailing slash. */
export const appUrl = () => env('APP_URL').replace(/\/+$/, '');

export function googleClient(): GoogleClient {
  return {
    clientId: env('GOOGLE_CLIENT_ID'),
    clientSecret: env('GOOGLE_CLIENT_SECRET'),
    redirectUri: `${env('SUPABASE_URL')}/functions/v1/gmail-connect-callback`,
  };
}

let keyPromise: Promise<CryptoKey> | null = null;
export const tokenKey = () => (keyPromise ??= importTokenKey(env('TOKEN_ENC_KEY')));

/** Service role: bypasses RLS. Only ever used inside these functions. */
export function admin(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ---------- HTTP ----------

function allowedOrigins(): string[] {
  const extra = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return [new URL(appUrl()).origin, ...extra];
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = {
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin',
  };
  if (allowedOrigins().includes(origin)) headers['access-control-allow-origin'] = origin;
  return headers;
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'content-type': 'application/json' } });
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message = code) {
    super(message);
  }
}

/** The signed-in Supabase user behind the request's bearer token. */
export async function requireUser(req: Request, db: SupabaseClient): Promise<User> {
  const jwt = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!jwt) throw new HttpError(401, 'not_signed_in');
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, 'not_signed_in');
  return data.user;
}

/** POST handler wrapper: CORS preflight, errors as JSON, no internals leaked. */
export function serveJson(handler: (req: Request) => Promise<unknown>) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
    if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405);
    try {
      return json(req, await handler(req));
    } catch (e) {
      if (e instanceof HttpError) return json(req, { error: e.code, message: e.message }, e.status);
      // Log the error class and message only: never request bodies or email content.
      console.error('unhandled', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error');
      return json(req, { error: 'server_error' }, 500);
    }
  });
}

export type { SupabaseClient };
