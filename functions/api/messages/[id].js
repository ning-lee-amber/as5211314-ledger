import { requireSession } from '../../../lib/auth.js';
import { routeId } from '../../../lib/extras.js';
import { error, json, sameOrigin } from '../../../lib/util.js';

// Delete a message. Either person may delete any message (their choice for this board).
export async function onRequestDelete({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const id = routeId(params);
  const r = id ? await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(id).run() : null;
  if (!r?.meta?.changes) return error('找不到這則留言', 404, auth.headers);
  return json({ ok: true }, 200, auth.headers);
}
