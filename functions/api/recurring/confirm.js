import { requireSession } from '../../../lib/auth.js';
import { dueDate, isDue, validToday } from '../../../lib/recurring.js';
import { toJson } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Answer the reminder: { id, today, record: true } records it this month; record: false skips it.
// Each month is handled once, so pressing twice (or on two phones) never records twice.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  if (!Number.isInteger(body.id) || !validToday(body.today) || typeof body.record !== 'boolean') {
    return error('資料格式不正確', 400, auth.headers);
  }
  const r = await env.DB.prepare(
    'SELECT id, user_id, name, amount, category_id, day_of_month, shared, active, last_done_month FROM recurring WHERE id = ?'
  )
    .bind(body.id)
    .first();
  if (!r) return error('找不到這筆固定支出', 404, auth.headers);
  if (r.user_id !== auth.s.user.id) return error('只能處理自己的固定支出', 403, auth.headers);
  if (!isDue(r, body.today)) return json({ ok: true, already: true }, 200, auth.headers);

  const month = body.today.slice(0, 7);
  // Claim this month first; only the request that actually changes the row goes on to record.
  const claim = await env.DB.prepare(
    'UPDATE recurring SET last_done_month = ? WHERE id = ? AND (last_done_month IS NULL OR last_done_month < ?)'
  )
    .bind(month, r.id, month)
    .run();
  if (!claim.meta?.changes) return json({ ok: true, already: true }, 200, auth.headers);

  if (!body.record) return json({ ok: true, skipped: true }, 200, auth.headers);
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO transactions (user_id, type, amount, category_id, date, note, shared, created_at, updated_at)
     VALUES (?, 'expense', ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, user_id, type, amount, category_id, date, note, shared, card_id`
  )
    .bind(r.user_id, r.amount, r.category_id, dueDate(month, r.day_of_month), r.name, r.shared, t, t)
    .first();
  return json({ ok: true, txn: toJson(row, auth.s.user.id) }, 201, auth.headers);
}
