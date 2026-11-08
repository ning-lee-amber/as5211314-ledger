import { requireSession } from '../../../lib/auth.js';
import { toJson, validateTransaction } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Add a record for the logged-in person.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const { value, error: message } = await validateTransaction(env, await readJson(request));
  if (message) return error(message, 400, auth.headers);

  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO transactions (user_id, type, amount, category_id, date, note, shared, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, user_id, type, amount, category_id, date, note, shared`
  )
    .bind(auth.s.user.id, value.type, value.amount, value.category_id, value.date, value.note, value.shared, t, t)
    .first();

  return json(toJson(row, auth.s.user.id), 201, auth.headers);
}
