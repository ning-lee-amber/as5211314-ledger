import { requireSession } from '../../lib/auth.js';
import { getSession } from '../../lib/session.js';
import { error, json, readJson, sameOrigin } from '../../lib/util.js';

export async function onRequestGet({ request, env }) {
  const s = await getSession(env, request);
  if (!s) return json({ loggedIn: false }, 401);
  return json(
    { loggedIn: true, user: { name: s.user.name, email: s.user.email }, session: { expiresAt: s.session.expiresAt } },
    200,
    s.setCookie ? { 'set-cookie': s.setCookie } : {}
  );
}

// Change the display name shown next to records.
export async function onRequestPatch({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 20) return error('名字要是 1 到 20 個字', 400, auth.headers);

  await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, auth.s.user.id).run();
  return json({ ok: true, name }, 200, auth.headers);
}
