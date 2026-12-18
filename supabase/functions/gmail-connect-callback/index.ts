// GET, called by Google (no Supabase session here; verify_jwt is off in config.toml).
// The one-time state from gmail-connect-start says which user this is.
// Always ends with a redirect to /dashboard?gmail=connected or ?gmail=error&reason=...

import { allGmail, disconnect } from '../_shared/connection.ts';
import { encryptToken } from '../_shared/crypto.ts';
import { exchangeCode, GoogleAuthError } from '../_shared/google.ts';
import { gmailReader } from '../_shared/gmail.ts';
import { admin, appUrl, googleClient, tokenKey } from '../_shared/runtime.ts';

function back(result: 'connected' | 'error', reason?: string): Response {
  const url = new URL(`${appUrl()}/dashboard`);
  url.searchParams.set('gmail', result);
  if (reason) url.searchParams.set('reason', reason);
  return new Response(null, { status: 302, headers: { location: url.toString(), 'cache-control': 'no-store' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const params = new URL(req.url).searchParams;
  const state = params.get('state');
  if (!state) return back('error', 'bad_state');

  try {
    const db = admin();
    // One use only: take the state out as we read it.
    const { data: saved, error } = await db.from('oauth_states').delete().eq('state', state).select().maybeSingle();
    if (error) throw error;
    if (!saved || new Date(saved.expires_at) < new Date()) return back('error', 'expired');

    if (params.get('error')) return back('error', 'denied');
    const code = params.get('code');
    if (!code) return back('error', 'bad_request');

    const tokens = await exchangeCode(googleClient(), code, saved.code_verifier);
    const email = (await gmailReader(tokens.accessToken).profileEmail()).toLowerCase();

    // One inbox per account for now: connecting a different one replaces the old one.
    for (const old of await allGmail(db, saved.user_id)) {
      if (old.account_label !== email && old.status === 'active') await disconnect(db, old);
    }

    const { data: conn, error: connErr } = await db
      .from('connections')
      .upsert(
        { user_id: saved.user_id, provider: 'gmail', account_label: email, scope: tokens.scope, status: 'active', last_error: null },
        { onConflict: 'user_id,provider,account_label' },
      )
      .select('id')
      .single();
    if (connErr) throw connErr;

    const sealed = await encryptToken(await tokenKey(), tokens.refreshToken, conn.id);
    const { error: tokErr } = await db.from('gmail_tokens').upsert(
      {
        connection_id: conn.id,
        user_id: saved.user_id,
        refresh_token_enc: sealed.ciphertext,
        iv: sealed.iv,
        scope: tokens.scope,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'connection_id' },
    );
    if (tokErr) throw tokErr;

    return back('connected');
  } catch (e) {
    if (e instanceof GoogleAuthError && e.code === 'scope_denied') return back('error', 'scope_denied');
    console.error('connect callback failed', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error');
    return back('error', e instanceof GoogleAuthError ? 'google_error' : 'server_error');
  }
});
