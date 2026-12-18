// Deno-only: Gmail connections and their tokens.

import { decryptToken } from './crypto.ts';
import { GoogleAuthError, refreshAccessToken, revokeToken } from './google.ts';
import { googleClient, HttpError, tokenKey, type SupabaseClient } from './runtime.ts';

export interface Connection {
  id: string;
  user_id: string;
  account_label: string | null;
  status: 'active' | 'revoked' | 'error';
  last_scan_at: string | null;
}

const COLS = 'id,user_id,account_label,status,last_scan_at';

/** The user's connected Gmail inbox. M2 supports one per account. */
export async function activeGmail(db: SupabaseClient, userId: string): Promise<Connection | null> {
  const { data, error } = await db
    .from('connections')
    .select(COLS)
    .eq('user_id', userId)
    .eq('provider', 'gmail')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as Connection | null;
}

export async function allGmail(db: SupabaseClient, userId: string): Promise<Connection[]> {
  const { data, error } = await db.from('connections').select(COLS).eq('user_id', userId).eq('provider', 'gmail');
  if (error) throw error;
  return (data ?? []) as Connection[];
}

async function refreshTokenFor(db: SupabaseClient, conn: Connection): Promise<string | null> {
  const { data, error } = await db
    .from('gmail_tokens')
    .select('refresh_token_enc,iv')
    .eq('connection_id', conn.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return decryptToken(await tokenKey(), data.refresh_token_enc, data.iv, conn.id);
}

/** A fresh access token, or HttpError 409 reconnect_gmail when Google access is gone. */
export async function accessTokenFor(db: SupabaseClient, conn: Connection): Promise<string> {
  const refresh = await refreshTokenFor(db, conn);
  if (!refresh) {
    await markNeedsReconnect(db, conn, 'Gmail access is missing. Connect Gmail again.');
    throw new HttpError(409, 'reconnect_gmail');
  }
  try {
    return await refreshAccessToken(googleClient(), refresh);
  } catch (e) {
    if (e instanceof GoogleAuthError && e.code === 'invalid_grant') {
      await markNeedsReconnect(db, conn, 'Access was removed in your Google account. Connect Gmail again.');
      throw new HttpError(409, 'reconnect_gmail');
    }
    throw e;
  }
}

export async function markNeedsReconnect(db: SupabaseClient, conn: Connection, message: string): Promise<void> {
  await db.from('gmail_tokens').delete().eq('connection_id', conn.id);
  await db.from('connections').update({ status: 'revoked', last_error: message }).eq('id', conn.id);
}

/** Revokes at Google (best effort), deletes the token and stops any running scan. Data stays. */
export async function disconnect(db: SupabaseClient, conn: Connection): Promise<void> {
  const refresh = await refreshTokenFor(db, conn).catch(() => null);
  if (refresh) await revokeToken(refresh);
  await db.from('gmail_tokens').delete().eq('connection_id', conn.id);
  await db.from('connections').update({ status: 'revoked', last_error: null }).eq('id', conn.id);
  await db
    .from('scan_runs')
    .update({ status: 'error', error: 'disconnected', finished_at: new Date().toISOString() })
    .eq('connection_id', conn.id)
    .eq('status', 'running');
}
