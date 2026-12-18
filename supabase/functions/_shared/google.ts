// Google OAuth for the separate "Connect Gmail" step. Sign-in itself never asks for Gmail.

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

type Fetch = typeof fetch;

export class GoogleAuthError extends Error {
  constructor(
    /** Google's error code, e.g. invalid_grant when the user revoked access. */
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function buildAuthUrl(c: GoogleClient, state: string, codeChallenge: string, loginHint?: string): string {
  const p = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: 'code',
    scope: GMAIL_SCOPE,
    access_type: 'offline', // we need a refresh token to rescan later
    prompt: 'consent', // always return a refresh token, even on reconnect
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  if (loginHint) p.set('login_hint', loginHint);
  return `${AUTH_URL}?${p}`;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
}

async function tokenRequest(body: Record<string, string>, f: Fetch): Promise<TokenResponse> {
  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GoogleAuthError(data.error ?? `http_${res.status}`, data.error_description ?? 'Google token request failed');
  return data as TokenResponse;
}

/** Swaps the callback's code for tokens. Fails unless Google returned a refresh token and the Gmail scope. */
export async function exchangeCode(c: GoogleClient, code: string, verifier: string, f: Fetch = fetch) {
  const t = await tokenRequest(
    { code, code_verifier: verifier, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: c.redirectUri, grant_type: 'authorization_code' },
    f,
  );
  // With granular consent people can untick the Gmail box. Then there's nothing to scan.
  if (!t.scope.split(' ').includes(GMAIL_SCOPE)) throw new GoogleAuthError('scope_denied', 'Gmail read access was not granted');
  if (!t.refresh_token) throw new GoogleAuthError('no_refresh_token', 'Google did not return a refresh token');
  return { accessToken: t.access_token, refreshToken: t.refresh_token, scope: t.scope };
}

export async function refreshAccessToken(c: GoogleClient, refreshToken: string, f: Fetch = fetch): Promise<string> {
  const t = await tokenRequest(
    { refresh_token: refreshToken, client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token' },
    f,
  );
  return t.access_token;
}

/** Best effort: a token that's already revoked or expired is fine. */
export async function revokeToken(token: string, f: Fetch = fetch): Promise<boolean> {
  const res = await f(REVOKE_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
  }).catch(() => null);
  return res?.ok ?? false;
}
