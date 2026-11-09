import { requireSession } from '../../../lib/auth.js';
import { error, json, sameOrigin } from '../../../lib/util.js';

// Remove everything already bought.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const r = await env.DB.prepare('DELETE FROM shopping_items WHERE done = 1').run();
  return json({ ok: true, count: r.meta?.changes ?? 0 }, 200, auth.headers);
}
