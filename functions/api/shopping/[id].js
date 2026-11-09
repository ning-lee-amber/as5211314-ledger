import { requireSession } from '../../../lib/auth.js';
import { cleanText, routeId, shoppingJson } from '../../../lib/extras.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

const COLS = 'id, text, note, added_by, done, done_at, created_at';

async function guard({ request, env, params }) {
  if (!sameOrigin(request)) return { response: error('來源不正確', 403) };
  const auth = await requireSession(env, request);
  if (auth.response) return auth;
  const id = routeId(params);
  const row = id ? await env.DB.prepare('SELECT id FROM shopping_items WHERE id = ?').bind(id).first() : null;
  if (!row) return { response: error('找不到這個項目', 404, auth.headers) };
  return { ...auth, id };
}

// Check/uncheck, or edit the text and note. Either person can change any item.
export async function onRequestPatch(context) {
  const g = await guard(context);
  if (g.response) return g.response;
  const body = (await readJson(context.request)) || {};

  const sets = [];
  const vals = [];
  if ('done' in body) {
    if (typeof body.done !== 'boolean') return error('資料格式不正確', 400, g.headers);
    sets.push('done = ?', 'done_at = ?');
    vals.push(body.done ? 1 : 0, body.done ? now() : null);
  }
  if ('text' in body) {
    const text = cleanText(body.text, 40);
    if (text === null) return error('請輸入要買的東西（最多 40 個字）', 400, g.headers);
    sets.push('text = ?');
    vals.push(text);
  }
  if ('note' in body) {
    const note = cleanText(body.note, 40, { allowEmpty: true });
    if (note === null) return error('備註最多 40 個字', 400, g.headers);
    sets.push('note = ?');
    vals.push(note);
  }
  if (!sets.length) return error('沒有要修改的內容', 400, g.headers);

  const row = await context.env.DB.prepare(`UPDATE shopping_items SET ${sets.join(', ')} WHERE id = ? RETURNING ${COLS}`)
    .bind(...vals, g.id)
    .first();
  return json(shoppingJson(row), 200, g.headers);
}

export async function onRequestDelete(context) {
  const g = await guard(context);
  if (g.response) return g.response;
  await context.env.DB.prepare('DELETE FROM shopping_items WHERE id = ?').bind(g.id).run();
  return json({ ok: true }, 200, g.headers);
}
