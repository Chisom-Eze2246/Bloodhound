// POST, signed in. Starts the separate "Connect Gmail" step and returns Google's consent URL.
// The browser goes there; Google sends the user back to gmail-connect-callback.

import { pkcePair, randomToken } from '../_shared/crypto.ts';
import { buildAuthUrl } from '../_shared/google.ts';
import { admin, googleClient, requireUser, serveJson } from '../_shared/runtime.ts';

serveJson(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);

  // Housekeeping: expired states, and any earlier attempt by this user.
  await db.from('oauth_states').delete().lt('expires_at', new Date().toISOString());
  await db.from('oauth_states').delete().eq('user_id', user.id);

  const state = randomToken();
  const { verifier, challenge } = await pkcePair();
  const { error } = await db.from('oauth_states').insert({ state, user_id: user.id, code_verifier: verifier });
  if (error) throw error;

  return { url: buildAuthUrl(googleClient(), state, challenge, user.email ?? undefined) };
});
