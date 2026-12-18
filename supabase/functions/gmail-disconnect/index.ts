// POST, signed in. Revokes Bloodhound's Gmail access at Google and deletes the stored token.
// Subscriptions already found stay (deleting all data is a separate step, M5).

import { allGmail, disconnect } from '../_shared/connection.ts';
import { admin, requireUser, serveJson } from '../_shared/runtime.ts';

serveJson(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const conns = (await allGmail(db, user.id)).filter((c) => c.status !== 'revoked');
  for (const c of conns) await disconnect(db, c);
  return { disconnected: conns.length };
});
