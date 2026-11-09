import { requireSession } from '../../../lib/auth.js';
import { routeId } from '../../../lib/extras.js';
import { COLS, recurringJson, validateRecurring } from '../../../lib/recurring.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

async function ownItem({ request, env, params }) {
  if (!sameOrigin(request)) return { response: error('來源不正確', 403) };
  const auth = await requireSession(env, request);
  if (auth.response) return auth;
  const id = routeId(params);
  const row = id ? await env.DB.prepare('SELECT id, user_id FROM recurring WHERE id = ?').bind(id).first() : null;
  if (!row) return { response: error('找不到這筆固定支出', 404, auth.headers) };
  if (row.user_id !== auth.s.user.id) return { response: error('只能修改自己的固定支出', 403, auth.headers) };
  return { ...auth, id };
}

// Edit, pause ({ active: false }) or resume.
export async function onRequestPatch(context) {
  const g = await ownItem(context);
  if (g.response) return g.response;
  const { value, error: message } = await validateRecurring(context.env, await readJson(context.request), { partial: true });
  if (message) return error(message, 400, g.headers);
  const cols = Object.keys(value);
  const row = await context.env.DB.prepare(`UPDATE recurring SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING ${COLS}`)
    .bind(...cols.map((c) => value[c]), g.id)
    .first();
  return json(recurringJson(row, g.s.user.id), 200, g.headers);
}

export async function onRequestDelete(context) {
  const g = await ownItem(context);
  if (g.response) return g.response;
  await context.env.DB.prepare('DELETE FROM recurring WHERE id = ?').bind(g.id).run();
  return json({ ok: true }, 200, g.headers);
}
