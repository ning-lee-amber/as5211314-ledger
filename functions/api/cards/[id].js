import { requireSession } from '../../../lib/auth.js';
import { CARD_COLS, cardJson, validateCard } from '../../../lib/cards.js';
import { routeId } from '../../../lib/extras.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

async function ownCard({ request, env, params }) {
  if (!sameOrigin(request)) return { response: error('來源不正確', 403) };
  const auth = await requireSession(env, request);
  if (auth.response) return auth;
  const id = routeId(params);
  const row = id ? await env.DB.prepare('SELECT id, user_id FROM cards WHERE id = ?').bind(id).first() : null;
  if (!row) return { response: error('找不到這張卡', 404, auth.headers) };
  if (row.user_id !== auth.s.user.id) return { response: error('只能修改自己的信用卡', 403, auth.headers) };
  return { ...auth, id };
}

// Edit, or stop using ({ archived: true }) / start using again.
export async function onRequestPatch(context) {
  const g = await ownCard(context);
  if (g.response) return g.response;
  const { value, error: message } = validateCard(await readJson(context.request), { partial: true });
  if (message) return error(message, 400, g.headers);
  const cols = Object.keys(value);
  const row = await context.env.DB.prepare(`UPDATE cards SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING ${CARD_COLS}`)
    .bind(...cols.map((c) => value[c]), g.id)
    .first();
  return json(cardJson(row, g.s.user.id), 200, g.headers);
}

// Delete only a card that was never used; a used card can be stopped instead, keeping its history.
export async function onRequestDelete(context) {
  const g = await ownCard(context);
  if (g.response) return g.response;
  const used = await context.env.DB.prepare('SELECT 1 FROM transactions WHERE card_id = ? LIMIT 1').bind(g.id).first();
  if (used) return error('這張卡已經有消費紀錄，可以改成「停用」', 400, g.headers);
  await context.env.DB.prepare('DELETE FROM cards WHERE id = ?').bind(g.id).run();
  return json({ ok: true }, 200, g.headers);
}
