import { requireSession } from '../../lib/auth.js';
import { TXN_COLS, isValidMonth, nextMonth, toJson } from '../../lib/transactions.js';
import { error, json } from '../../lib/util.js';

// 非必要支出 page: this month's records marked 非必要 (both people) and last month's total for comparison.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const month = new URL(request.url).searchParams.get('month');
  if (!isValidMonth(month)) return error('月份格式不正確', 400, auth.headers);

  const [y, m] = month.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const [list, prevTotals] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${TXN_COLS} FROM transactions
        WHERE unnecessary = 1 AND type = 'expense' AND date >= ? AND date < ? ORDER BY date DESC, id DESC`
    ).bind(`${month}-01`, `${nextMonth(month)}-01`),
    env.DB.prepare(
      `SELECT user_id, SUM(amount) AS total FROM transactions
        WHERE unnecessary = 1 AND type = 'expense' AND date >= ? AND date < ? GROUP BY user_id`
    ).bind(`${prev}-01`, `${month}-01`),
  ]);
  return json(
    { month, transactions: list.results.map((r) => toJson(r, auth.s.user.id)), previous: prevTotals.results },
    200,
    auth.headers
  );
}
