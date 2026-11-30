import { requireSession } from '../../../lib/auth.js';
import { categoryJson, validateCategory } from '../../../lib/categories.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Rename, change the icon, or hide/show a category. Hiding keeps old records intact.
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const id = Number(params.id);
  const existing = Number.isInteger(id)
    ? await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(id).first()
    : null;
  if (!existing) return error('找不到這個分類', 404, auth.headers);

  const body = await readJson(request);
  if (body && 'type' in body) return error('分類的支出或收入不能更改', 400, auth.headers);
  const { value, error: message } = validateCategory(body, { partial: true });
  if (message) return error(message, 400, auth.headers);

  const cols = Object.keys(value);
  const row = await env.DB.prepare(
    `UPDATE categories SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?
     RETURNING id, type, name, icon, archived, daily`
  )
    .bind(...cols.map((c) => value[c]), id)
    .first();

  return json(categoryJson(row), 200, auth.headers);
}
