import { requireSession } from '../../../lib/auth.js';
import { notify } from '../../../lib/push.js';
import { TXN_COLS, toJson } from '../../../lib/transactions.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Mark or unmark a record as 非必要支出: { id, unnecessary }.
// Unlike other edits, either person may do this on any expense (the users asked for that).
// When someone marks the other person's record, the owner is notified.
export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  if (!Number.isInteger(body.id) || typeof body.unnecessary !== 'boolean') return error('資料格式不正確', 400, auth.headers);

  const before = await env.DB.prepare('SELECT user_id, type, unnecessary FROM transactions WHERE id = ?').bind(body.id).first();
  if (!before) return error('找不到這筆紀錄', 404, auth.headers);
  if (before.type !== 'expense') return error('只有支出可以標成非必要', 400, auth.headers);

  const row = await env.DB.prepare(`UPDATE transactions SET unnecessary = ? WHERE id = ? RETURNING ${TXN_COLS}`)
    .bind(body.unnecessary ? 1 : 0, body.id)
    .first();

  const me = auth.s.user;
  if (body.unnecessary && before.unnecessary !== 1 && row.user_id !== me.id) {
    const what = row.note || '一筆支出';
    waitUntil(
      notify(env, [row.user_id], 'unnecessary', {
        title: '記帳本 🙈',
        body: `${me.name} 把你的「${what}」（${row.amount.toLocaleString('en-US')} 元）標成非必要支出`,
        url: '/#waste',
        tag: `unnecessary-${row.id}`,
      })
    );
  }
  return json(toJson(row, me.id), 200, auth.headers);
}
