import { requireSession } from '../../../lib/auth.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Mark messages up to last_id as read (clears the red dot).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const body = (await readJson(request)) || {};
  if (!Number.isInteger(body.last_id) || body.last_id < 0) return error('資料格式不正確', 400, auth.headers);
  await env.DB.prepare(
    `INSERT INTO message_reads (user_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`
  )
    .bind(auth.s.user.id, body.last_id)
    .run();
  return json({ ok: true }, 200, auth.headers);
}
