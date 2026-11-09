import { requireSession } from '../../../lib/auth.js';
import { PREF_KEYS, getPrefs } from '../../../lib/push.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Turn individual notification types on or off: { messages?, todos?, shopping? }.
export async function onRequestPatch({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  const current = await getPrefs(env, auth.s.user.id);
  for (const k of PREF_KEYS) {
    if (k in body) {
      if (typeof body[k] !== 'boolean') return error('資料格式不正確', 400, auth.headers);
      current[k] = body[k];
    }
  }
  await env.DB.prepare(
    `INSERT INTO push_prefs (user_id, messages, todos, shopping) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET messages = excluded.messages, todos = excluded.todos, shopping = excluded.shopping`
  )
    .bind(auth.s.user.id, current.messages ? 1 : 0, current.todos ? 1 : 0, current.shopping ? 1 : 0)
    .run();
  return json({ ok: true, prefs: current }, 200, auth.headers);
}
