import { requireSession } from '../../../lib/auth.js';
import { cleanText, routeId, todoJson } from '../../../lib/extras.js';
import { isValidDate } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

const COLS = 'id, text, assignee_id, due_date, done, done_at, created_by, created_at';

async function guard({ request, env, params }) {
  if (!sameOrigin(request)) return { response: error('來源不正確', 403) };
  const auth = await requireSession(env, request);
  if (auth.response) return auth;
  const id = routeId(params);
  const row = id ? await env.DB.prepare('SELECT id FROM todos WHERE id = ?').bind(id).first() : null;
  if (!row) return { response: error('找不到這個待辦', 404, auth.headers) };
  return { ...auth, id };
}

// Check/uncheck or edit. To-dos are shared, so either person can change any of them.
export async function onRequestPatch(context) {
  const g = await guard(context);
  if (g.response) return g.response;
  const { env } = context;
  const body = (await readJson(context.request)) || {};

  const sets = [];
  const vals = [];
  if ('done' in body) {
    if (typeof body.done !== 'boolean') return error('資料格式不正確', 400, g.headers);
    sets.push('done = ?', 'done_at = ?');
    vals.push(body.done ? 1 : 0, body.done ? now() : null);
  }
  if ('text' in body) {
    const text = cleanText(body.text, 60);
    if (text === null) return error('請輸入待辦內容（最多 60 個字）', 400, g.headers);
    sets.push('text = ?');
    vals.push(text);
  }
  if ('due_date' in body) {
    if (!isValidDate(body.due_date)) return error('請選擇日期', 400, g.headers);
    sets.push('due_date = ?');
    vals.push(body.due_date);
  }
  if ('assignee_id' in body) {
    const a = Number.isInteger(body.assignee_id)
      ? await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(body.assignee_id).first()
      : null;
    if (!a) return error('請選擇負責人', 400, g.headers);
    sets.push('assignee_id = ?');
    vals.push(a.id);
  }
  if (!sets.length) return error('沒有要修改的內容', 400, g.headers);

  const row = await env.DB.prepare(`UPDATE todos SET ${sets.join(', ')} WHERE id = ? RETURNING ${COLS}`)
    .bind(...vals, g.id)
    .first();
  return json(todoJson(row), 200, g.headers);
}

export async function onRequestDelete(context) {
  const g = await guard(context);
  if (g.response) return g.response;
  await context.env.DB.prepare('DELETE FROM todos WHERE id = ?').bind(g.id).run();
  return json({ ok: true }, 200, g.headers);
}
