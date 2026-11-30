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
    `INSERT INTO push_prefs (user_id, ${PREF_KEYS.join(', ')}) VALUES (?, ${PREF_KEYS.map(() => '?').join(', ')})
     ON CONFLICT(user_id) DO UPDATE SET ${PREF_KEYS.map((k) => `${k} = excluded.${k}`).join(', ')}`
  )
    .bind(auth.s.user.id, ...PREF_KEYS.map((k) => (current[k] ? 1 : 0)))
    .run();
  return json({ ok: true, prefs: current }, 200, auth.headers);
}
