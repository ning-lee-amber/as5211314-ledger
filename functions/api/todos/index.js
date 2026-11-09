import { requireSession } from '../../../lib/auth.js';
import { cleanText, todoJson } from '../../../lib/extras.js';
import { notify } from '../../../lib/push.js';
import { isValidDate } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

const COLS = 'id, text, assignee_id, due_date, done, done_at, created_by, created_at';

// Open to-dos by due date, then the 30 most recently finished.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const [open, done] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLS} FROM todos WHERE done = 0 ORDER BY due_date, id`),
    env.DB.prepare(`SELECT ${COLS} FROM todos WHERE done = 1 ORDER BY done_at DESC, id DESC LIMIT 30`),
  ]);
  return json({ todos: [...open.results, ...done.results].map(todoJson) }, 200, auth.headers);
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  const text = cleanText(body.text, 60);
  if (text === null) return error('請輸入待辦內容（最多 60 個字）', 400, auth.headers);
  if (!isValidDate(body.due_date)) return error('請選擇日期', 400, auth.headers);
  const assignee = Number.isInteger(body.assignee_id)
    ? await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(body.assignee_id).first()
    : null;
  if (!assignee) return error('請選擇負責人', 400, auth.headers);

  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM todos WHERE done = 0').first()).n;
  if (count >= 200) return error('待辦太多了，先完成一些吧', 400, auth.headers);

  const row = await env.DB.prepare(
    `INSERT INTO todos (text, assignee_id, due_date, created_by, created_at) VALUES (?, ?, ?, ?, ?) RETURNING ${COLS}`
  )
    .bind(text, assignee.id, body.due_date, auth.s.user.id, now())
    .first();
  // Tell the assignee when someone else gives them a to-do.
  if (assignee.id !== auth.s.user.id) {
    const [, m, d] = body.due_date.split('-').map(Number);
    waitUntil(
      notify(env, [assignee.id], 'todos', {
        title: '記帳本 📋',
        body: `${auth.s.user.name} 交代你：${text}（${m}/${d}）`,
        url: '/#todos',
        tag: `todo-${row.id}`,
      })
    );
  }
  return json(todoJson(row), 201, auth.headers);
}
