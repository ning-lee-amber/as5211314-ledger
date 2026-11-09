import { requireSession } from '../../../lib/auth.js';
import { STICKERS, cleanText, messageJson } from '../../../lib/extras.js';
import { notify, othersThan } from '../../../lib/push.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// The newest 200 messages, newest first, plus where this person stopped reading.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const me = auth.s.user.id;
  const [msgs, read] = await env.DB.batch([
    env.DB.prepare('SELECT id, user_id, kind, body, created_at FROM messages ORDER BY id DESC LIMIT 200'),
    env.DB.prepare('SELECT last_read_id FROM message_reads WHERE user_id = ?').bind(me),
  ]);
  return json(
    { messages: msgs.results.map((r) => messageJson(r, me)), last_read_id: read.results[0]?.last_read_id ?? 0 },
    200,
    auth.headers
  );
}

// Post a text message or a capybara sticker.
export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  let content;
  if (body.kind === 'sticker') {
    if (!STICKERS.includes(body.body)) return error('找不到這張貼圖', 400, auth.headers);
    content = body.body;
  } else if (body.kind === 'text') {
    content = cleanText(body.body, 500);
    if (content === null) return error('留言要是 1 到 500 個字', 400, auth.headers);
  } else {
    return error('資料格式不正確', 400, auth.headers);
  }

  const me = auth.s.user.id;
  const row = await env.DB.prepare(
    'INSERT INTO messages (user_id, kind, body, created_at) VALUES (?, ?, ?, ?) RETURNING id, user_id, kind, body, created_at'
  )
    .bind(me, body.kind, content, now())
    .first();
  // Your own message counts as read.
  await env.DB.prepare(
    `INSERT INTO message_reads (user_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`
  )
    .bind(me, row.id)
    .run();
  // Notify the other person. The lock screen never shows the message itself.
  waitUntil(
    othersThan(env, me).then((ids) =>
      notify(env, ids, 'messages', {
        title: '記帳本 💬',
        body: `${auth.s.user.name} 傳了新${body.kind === 'sticker' ? '貼圖' : '留言'}`,
        url: '/#board',
        tag: 'messages',
      })
    )
  );
  return json(messageJson(row, me), 201, auth.headers);
}
