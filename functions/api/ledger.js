import { requireSession } from '../../lib/auth.js';
import { isValidMonth, nextMonth, toJson } from '../../lib/transactions.js';
import { error, json } from '../../lib/util.js';

// Everything one month's screens need: both people's records, the people, and the categories.
// The page filters by "mine / partner / together" itself, since a month is small.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const me = auth.s.user;

  const month = new URL(request.url).searchParams.get('month');
  if (!isValidMonth(month)) return error('月份格式不正確', 400, auth.headers);

  const [txns, people, categories] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, user_id, type, amount, category_id, date, note, shared
         FROM transactions WHERE date >= ? AND date < ?
        ORDER BY date DESC, id DESC`
    ).bind(`${month}-01`, `${nextMonth(month)}-01`),
    env.DB.prepare('SELECT id, name FROM users ORDER BY id'),
    env.DB.prepare('SELECT id, type, name, icon FROM categories WHERE archived = 0 ORDER BY type, sort_order, id'),
  ]);

  return json(
    {
      month,
      me: { id: me.id, name: me.name },
      people: people.results.map((p) => ({ id: p.id, name: p.name, me: p.id === me.id })),
      categories: categories.results,
      transactions: txns.results.map((r) => toJson(r, me.id)),
    },
    200,
    auth.headers
  );
}
