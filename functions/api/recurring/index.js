import { requireSession } from '../../../lib/auth.js';
import { COLS, dueDate, recurringJson, validToday, validateRecurring } from '../../../lib/recurring.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Both people's recurring expenses (each person can only change their own).
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const rows = await env.DB.prepare(`SELECT ${COLS} FROM recurring ORDER BY user_id, day_of_month, id`).all();
  return json({ items: rows.results.map((r) => recurringJson(r, auth.s.user.id)) }, 200, auth.headers);
}

// Create one. Body also carries `today` (the phone's date): if this month's day has already
// passed, this month counts as handled and the first reminder comes next month.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  const { value, error: message } = await validateRecurring(env, body);
  if (message) return error(message, 400, auth.headers);
  if (!validToday(body.today)) return error('日期不正確', 400, auth.headers);

  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM recurring WHERE user_id = ?').bind(auth.s.user.id).first()).n;
  if (count >= 30) return error('固定支出太多了', 400, auth.headers);

  const month = body.today.slice(0, 7);
  const lastDone = body.today > dueDate(month, value.day_of_month) ? month : null;
  const row = await env.DB.prepare(
    `INSERT INTO recurring (user_id, name, amount, category_id, day_of_month, shared, last_done_month, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLS}`
  )
    .bind(auth.s.user.id, value.name, value.amount, value.category_id, value.day_of_month, value.shared, lastDone, now())
    .first();
  return json(recurringJson(row, auth.s.user.id), 201, auth.headers);
}
