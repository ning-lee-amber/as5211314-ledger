import { requireSession } from '../../../lib/auth.js';
import { cleanText, shoppingJson } from '../../../lib/extras.js';
import { notify, othersThan } from '../../../lib/push.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

const COLS = 'id, text, note, added_by, done, done_at, created_at';

// The shared shopping list: everything still to buy, plus the 30 most recently bought.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const [open, done] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLS} FROM shopping_items WHERE done = 0 ORDER BY id`),
    env.DB.prepare(`SELECT ${COLS} FROM shopping_items WHERE done = 1 ORDER BY done_at DESC, id DESC LIMIT 30`),
  ]);
  return json({ items: [...open.results, ...done.results].map(shoppingJson) }, 200, auth.headers);
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  const text = cleanText(body.text, 40);
  const note = cleanText(body.note, 40, { allowEmpty: true });
  if (text === null) return error('請輸入要買的東西（最多 40 個字）', 400, auth.headers);
  if (note === null) return error('備註最多 40 個字', 400, auth.headers);

  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM shopping_items WHERE done = 0').first()).n;
  if (count >= 200) return error('清單太長了，先整理一下吧', 400, auth.headers);

  const row = await env.DB.prepare(
    `INSERT INTO shopping_items (text, note, added_by, created_at) VALUES (?, ?, ?, ?) RETURNING ${COLS}`
  )
    .bind(text, note, auth.s.user.id, now())
    .first();
  waitUntil(
    othersThan(env, auth.s.user.id).then((ids) =>
      notify(env, ids, 'shopping', {
        title: '記帳本 🛒',
        body: `${auth.s.user.name} 加了：${text}${note ? `（${note}）` : ''}`,
        url: '/#shopping',
        tag: 'shopping',
      })
    )
  );
  return json(shoppingJson(row), 201, auth.headers);
}
