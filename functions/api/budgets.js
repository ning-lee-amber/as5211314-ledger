import { requireSession } from '../../lib/auth.js';
import { MAX_AMOUNT } from '../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../lib/util.js';

// Replace the logged-in person's budgets. Body: { total: number|null, categories: { [id]: number } }.
// Budgets carry over to every month until changed.
export async function onRequestPut({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const userId = auth.s.user.id;

  const body = await readJson(request);
  if (!body || typeof body !== 'object') return error('資料格式不正確', 400, auth.headers);

  const okAmount = (n) => Number.isInteger(n) && n > 0 && n <= MAX_AMOUNT;
  const items = [];
  if (body.total !== null && body.total !== undefined) {
    if (!okAmount(body.total)) return error('總預算要是 1 到 1 億之間的整數', 400, auth.headers);
    items.push([0, body.total]);
  }

  const cats = body.categories ?? {};
  if (typeof cats !== 'object' || Array.isArray(cats)) return error('資料格式不正確', 400, auth.headers);
  const ids = Object.keys(cats).map(Number);
  if (ids.length) {
    const valid = await env.DB.prepare(
      `SELECT id FROM categories WHERE type = 'expense' AND id IN (${ids.map(() => '?').join(',')})`
    )
      .bind(...ids)
      .all();
    const validIds = new Set(valid.results.map((r) => r.id));
    for (const id of ids) {
      if (!validIds.has(id)) return error('分類不正確', 400, auth.headers);
      if (!okAmount(cats[id])) return error('分類預算要是 1 到 1 億之間的整數', 400, auth.headers);
      items.push([id, cats[id]]);
    }
  }

  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM budgets WHERE user_id = ?').bind(userId),
    ...items.map(([categoryId, amount]) =>
      env.DB.prepare('INSERT INTO budgets (user_id, category_id, amount, updated_at) VALUES (?, ?, ?, ?)').bind(
        userId,
        categoryId,
        amount,
        t
      )
    ),
  ]);

  return json({ ok: true, budgets: items.map(([category_id, amount]) => ({ user_id: userId, category_id, amount })) }, 200, auth.headers);
}
