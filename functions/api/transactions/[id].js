import { requireSession } from '../../../lib/auth.js';
import { checkOverspend } from '../../../lib/daily.js';
import { TXN_COLS, toJson, validateTransaction } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Loads a record and checks it belongs to the logged-in person: each person edits only their own.
async function ownRecord(context) {
  const { request, env, params } = context;
  if (!sameOrigin(request)) return { response: error('來源不正確', 403) };
  const auth = await requireSession(env, request);
  if (auth.response) return auth;

  const id = Number(params.id);
  const row = Number.isInteger(id)
    ? await env.DB.prepare('SELECT id, user_id FROM transactions WHERE id = ?').bind(id).first()
    : null;
  if (!row) return { response: error('找不到這筆紀錄', 404, auth.headers) };
  if (row.user_id !== auth.s.user.id) return { response: error('只能修改自己的帳', 403, auth.headers) };
  return { ...auth, id };
}

export async function onRequestPatch(context) {
  const r = await ownRecord(context);
  if (r.response) return r.response;

  const { value, error: message } = await validateTransaction(context.env, await readJson(context.request), r.s.user.id);
  if (message) return error(message, 400, r.headers);

  const row = await context.env.DB.prepare(
    `UPDATE transactions SET type = ?, amount = ?, category_id = ?, date = ?, note = ?, shared = ?, card_id = ?, meal = ?,
            unnecessary = CASE WHEN ? = 'expense' THEN unnecessary ELSE 0 END, updated_at = ?
      WHERE id = ?
     RETURNING ${TXN_COLS}`
  )
    .bind(value.type, value.amount, value.category_id, value.date, value.note, value.shared, value.card_id, value.meal, value.type, now(), r.id)
    .first();

  if (value.type === 'expense') {
    context.waitUntil(checkOverspend(context.env, r.s.user, value.date).catch((e) => console.warn('daily check', e)));
  }
  return json(toJson(row, r.s.user.id), 200, r.headers);
}

export async function onRequestDelete(context) {
  const r = await ownRecord(context);
  if (r.response) return r.response;
  await context.env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(r.id).run();
  return json({ ok: true }, 200, r.headers);
}
