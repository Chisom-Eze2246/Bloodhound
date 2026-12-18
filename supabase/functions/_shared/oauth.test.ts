import { describe, expect, it } from 'vitest';
import { decryptToken, encryptToken, fromBase64Url, importTokenKey, pkcePair, toBase64, toBase64Url } from './crypto.ts';
import { buildAuthUrl, exchangeCode, GMAIL_SCOPE, GoogleAuthError, refreshAccessToken, revokeToken } from './google.ts';

const KEY = toBase64(new Uint8Array(32).fill(7));
const client = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'https://ref.supabase.co/functions/v1/gmail-connect-callback' };

/** A fetch that records requests and answers from a list. */
function fakeFetch(...responses: { status?: number; body: unknown }[]) {
  const calls: { url: string; body: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: String(init?.body ?? '') });
    const r = responses.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('token encryption', () => {
  it('round-trips and binds the ciphertext to its connection', async () => {
    const key = await importTokenKey(KEY);
    const sealed = await encryptToken(key, '1//refresh-token', 'conn-a');
    expect(sealed.ciphertext).not.toContain('refresh');
    expect(await decryptToken(key, sealed.ciphertext, sealed.iv, 'conn-a')).toBe('1//refresh-token');
    await expect(decryptToken(key, sealed.ciphertext, sealed.iv, 'conn-b')).rejects.toThrow();
  });

  it('uses a fresh nonce every time', async () => {
    const key = await importTokenKey(KEY);
    const a = await encryptToken(key, 't', 'c');
    const b = await encryptToken(key, 't', 'c');
    expect(a.iv).not.toBe(b.iv);
  });

  it('rejects keys that are not 32 bytes', async () => {
    await expect(importTokenKey(toBase64(new Uint8Array(16)))).rejects.toThrow(/32 bytes/);
  });
});

describe('PKCE', () => {
  it('makes an S256 challenge of the verifier', async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[\w-]{43,128}$/);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    expect(challenge).toBe(toBase64Url(digest));
    expect(fromBase64Url(challenge)).toEqual(digest);
  });
});

describe('Google OAuth', () => {
  it('asks for read-only Gmail, offline, with PKCE', () => {
    const url = new URL(buildAuthUrl(client, 'st', 'ch', 'me@example.com'));
    const p = url.searchParams;
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(p.get('scope')).toBe(GMAIL_SCOPE);
    expect(GMAIL_SCOPE.endsWith('gmail.readonly')).toBe(true);
    expect(Object.fromEntries(p)).toMatchObject({
      access_type: 'offline', prompt: 'consent', state: 'st', code_challenge: 'ch', code_challenge_method: 'S256', login_hint: 'me@example.com',
    });
  });

  it('exchanges a code and sends the verifier', async () => {
    const { f, calls } = fakeFetch({ body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: GMAIL_SCOPE } });
    expect(await exchangeCode(client, 'code1', 'ver1', f)).toEqual({ accessToken: 'at', refreshToken: 'rt', scope: GMAIL_SCOPE });
    const sent = new URLSearchParams(calls[0].body);
    expect(Object.fromEntries(sent)).toMatchObject({ code: 'code1', code_verifier: 'ver1', grant_type: 'authorization_code' });
  });

  it('fails when the user unticked Gmail access', async () => {
    const { f } = fakeFetch({ body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: 'openid email' } });
    await expect(exchangeCode(client, 'c', 'v', f)).rejects.toMatchObject({ code: 'scope_denied' });
  });

  it('fails without a refresh token', async () => {
    const { f } = fakeFetch({ body: { access_token: 'at', expires_in: 3600, scope: GMAIL_SCOPE } });
    await expect(exchangeCode(client, 'c', 'v', f)).rejects.toMatchObject({ code: 'no_refresh_token' });
  });

  it('reports invalid_grant when access was revoked', async () => {
    const { f } = fakeFetch({ status: 400, body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } });
    const err = await refreshAccessToken(client, 'rt', f).catch((e) => e);
    expect(err).toBeInstanceOf(GoogleAuthError);
    expect(err.code).toBe('invalid_grant');
  });

  it('revokes best effort', async () => {
    expect(await revokeToken('rt', fakeFetch({ body: {} }).f)).toBe(true);
    expect(await revokeToken('rt', fakeFetch({ status: 400, body: {} }).f)).toBe(false);
    const broken = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await revokeToken('rt', broken)).toBe(false);
  });
});
