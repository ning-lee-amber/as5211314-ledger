import { requireSession } from '../../../lib/auth.js';
import { isValidDate } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Mark a bill (the cycle ending on cycle_end) as paid or unpaid: { card_id, cycle_end, paid }.
// Paying the bill is not recorded as an expense, because each purchase already was.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const body = (await readJson(request)) || {};
  if (!Number.isInteger(body.card_id) || !isValidDate(body.cycle_end) || typeof body.paid !== 'boolean') {
    return error('資料格式不正確', 400, auth.headers);
  }
  const card = await env.DB.prepare('SELECT user_id FROM cards WHERE id = ?').bind(body.card_id).first();
  if (!card) return error('找不到這張卡', 404, auth.headers);
  if (card.user_id !== auth.s.user.id) return error('只能修改自己的信用卡', 403, auth.headers);

  if (body.paid) {
    await env.DB.prepare('INSERT OR IGNORE INTO card_paid (card_id, cycle_end, paid_at) VALUES (?, ?, ?)')
      .bind(body.card_id, body.cycle_end, now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM card_paid WHERE card_id = ? AND cycle_end = ?').bind(body.card_id, body.cycle_end).run();
  }
  return json({ ok: true }, 200, auth.headers);
}
