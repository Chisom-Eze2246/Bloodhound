// POST, signed in. Runs one chunk of a Gmail scan (one page of up to 100 messages) and returns
// progress. The browser calls it again with the runId until done is true. A closed tab just
// pauses the scan: the next call picks up the same run.
//
// Body: { runId?: string }
// Returns: { runId, done, seen, found, subscriptions? }
// Errors: 400 not_connected, 409 reconnect_gmail, 429 gmail_busy (wait a few seconds and call again)

import { accessTokenFor, activeGmail, type Connection } from '../_shared/connection.ts';
import { GmailError, gmailReader } from '../_shared/gmail.ts';
import { admin, HttpError, requireUser, serveJson, type SupabaseClient } from '../_shared/runtime.ts';
import { buildGmailQuery } from '../_shared/scan/query.ts';
import { buildSubscriptions, type CancelRecord, type ChargeRecord, type UsageRecord } from '../_shared/scan/recurrence.ts';
import { chargeRow, eventRow, processPage, subscriptionRows, usageRow, type MerchantIds } from '../_shared/scanner.ts';

/** A running scan untouched for this long is treated as abandoned and a new one starts. */
const STALE_MINUTES = 30;
const PAGE = 1000;

interface Run {
  id: string;
  query: string;
  page_token: string | null;
  messages_seen: number;
  receipts_found: number;
  started_at: string;
}
const RUN_COLS = 'id,query,page_token,messages_seen,receipts_found,started_at';

function check<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data;
}

/** PostgREST caps rows per request, so read in pages. */
async function selectAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check(await query(from, from + PAGE - 1)) ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function findOrStartRun(db: SupabaseClient, userId: string, conn: Connection, runId?: string): Promise<Run> {
  if (runId) {
    const run = check(
      await db.from('scan_runs').select(RUN_COLS).eq('id', runId).eq('user_id', userId).eq('status', 'running').maybeSingle(),
    );
    if (run) return run as Run;
  }
  const running = check(
    await db.from('scan_runs').select(RUN_COLS).eq('connection_id', conn.id).eq('status', 'running').order('started_at', { ascending: false }),
  ) as Run[];
  const cutoff = Date.now() - STALE_MINUTES * 60_000;
  const fresh = running.find((r) => Date.parse(r.started_at) > cutoff);
  if (fresh) return fresh;
  if (running.length) {
    await db.from('scan_runs').update({ status: 'error', error: 'abandoned', finished_at: new Date().toISOString() })
      .in('id', running.map((r) => r.id));
  }
  const query = buildGmailQuery(conn.last_scan_at ? new Date(conn.last_scan_at) : undefined);
  return check(
    await db.from('scan_runs').insert({ user_id: userId, connection_id: conn.id, query }).select(RUN_COLS).single(),
  ) as Run;
}

async function merchantIds(db: SupabaseClient): Promise<MerchantIds> {
  const rows = check(await db.from('merchants').select('id,slug')) as { id: string; slug: string }[];
  return new Map(rows.map((r) => [r.slug, r.id]));
}

/** Last page done: rebuild subscriptions from everything stored for this user. */
async function finish(db: SupabaseClient, userId: string, conn: Connection, run: Run, ids: MerchantIds): Promise<number> {
  const charges = await selectAll<{
    merchant_key: string; label: string | null; amount: number | string; currency: string; charged_at: string;
    plan: string | null; cycle_hint: ChargeRecord['cycleHint']; merchants: { slug: string } | null;
  }>((a, b) =>
    db.from('charges')
      .select('merchant_key,label,amount,currency,charged_at,plan,cycle_hint,merchants(slug)')
      .eq('user_id', userId).eq('source', 'email').not('merchant_key', 'is', null)
      .order('charged_at').range(a, b) as never,
  );
  const usage = await selectAll<{ merchant_key: string; seen_at: string }>((a, b) =>
    db.from('usage_signals').select('merchant_key,seen_at').eq('user_id', userId).not('merchant_key', 'is', null)
      .order('seen_at').range(a, b) as never,
  );
  const cancels = await selectAll<{ merchant_key: string; seen_at: string }>((a, b) =>
    db.from('account_events').select('merchant_key,seen_at').eq('user_id', userId).eq('kind', 'cancel_confirm')
      .order('seen_at').range(a, b) as never,
  );

  const drafts = buildSubscriptions(
    charges.map((c): ChargeRecord => ({
      merchantKey: c.merchant_key, merchantSlug: c.merchants?.slug ?? null, label: c.label, amount: Number(c.amount),
      currency: c.currency, chargedAt: c.charged_at, plan: c.plan, cycleHint: c.cycle_hint,
    })),
    usage.map((u): UsageRecord => ({ merchantKey: u.merchant_key, seenAt: u.seen_at })),
    cancels.map((e): CancelRecord => ({ merchantKey: e.merchant_key, seenAt: e.seen_at })),
  );

  const existing = check(await db.from('subscriptions').select('merchant_key,status,cancelled_at').eq('user_id', userId));
  const rows = subscriptionRows(userId, drafts, existing ?? [], ids);
  if (rows.length) {
    const saved = check(
      await db.from('subscriptions').upsert(rows, { onConflict: 'user_id,merchant_key' }).select('id,merchant_key'),
    ) as { id: string; merchant_key: string }[];
    // Link the evidence to its subscription, for the detail views later.
    for (const s of saved) {
      check(await db.from('charges').update({ subscription_id: s.id }).eq('user_id', userId).eq('merchant_key', s.merchant_key));
      check(await db.from('usage_signals').update({ subscription_id: s.id }).eq('user_id', userId).eq('merchant_key', s.merchant_key));
    }
  }

  // The next rescan starts from when this one started, so mail that arrived meanwhile isn't missed.
  check(await db.from('connections').update({ last_scan_at: run.started_at, last_error: null }).eq('id', conn.id));
  check(await db.from('scan_runs').update({ status: 'done', page_token: null, finished_at: new Date().toISOString() }).eq('id', run.id));
  return rows.length;
}

serveJson(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const body = (await req.json().catch(() => ({}))) as { runId?: unknown };
  const conn = await activeGmail(db, user.id);
  if (!conn) throw new HttpError(400, 'not_connected');

  const run = await findOrStartRun(db, user.id, conn, typeof body.runId === 'string' ? body.runId : undefined);
  const fail = async (code: string) => {
    await db.from('scan_runs').update({ status: 'error', error: code, finished_at: new Date().toISOString() }).eq('id', run.id);
  };

  try {
    const gmail = gmailReader(await accessTokenFor(db, conn));
    const page = await gmail.listIds(run.query, run.page_token);
    const found = await processPage(page.ids, gmail);

    const ids = await merchantIds(db);
    if (found.charges.length) {
      check(await db.from('charges').upsert(found.charges.map((c) => chargeRow(user.id, c, ids)), { onConflict: 'user_id,source,source_ref' }));
    }
    if (found.usage.length) {
      check(await db.from('usage_signals').upsert(found.usage.map((u) => usageRow(user.id, u, ids)), { onConflict: 'user_id,signal_type,source_ref' }));
    }
    if (found.cancels.length) {
      check(await db.from('account_events').upsert(found.cancels.map((c) => eventRow(user.id, c)), { onConflict: 'user_id,kind,source_ref' }));
    }

    const progress = {
      page_token: page.nextPageToken,
      messages_seen: run.messages_seen + found.seen,
      receipts_found: run.receipts_found + found.charges.length,
    };
    check(await db.from('scan_runs').update(progress).eq('id', run.id));

    const base = { runId: run.id, seen: progress.messages_seen, found: progress.receipts_found };
    if (page.nextPageToken) return { ...base, done: false };
    return { ...base, done: true, subscriptions: await finish(db, user.id, conn, run, ids) };
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.code === 'reconnect_gmail') await fail(e.code);
      throw e;
    }
    if (e instanceof GmailError) {
      // Rate limited: leave the run running so the next call resumes it.
      if (e.status === 429) throw new HttpError(429, 'gmail_busy');
      if (e.status === 401 || e.status === 403) {
        await fail('reconnect_gmail');
        throw new HttpError(409, 'reconnect_gmail');
      }
    }
    await fail('scan_failed');
    throw e;
  }
});
