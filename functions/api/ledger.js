import { requireSession } from '../../lib/auth.js';
import { categoryJson } from '../../lib/categories.js';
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

  const [txns, people, categories, budgets, counts] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, user_id, type, amount, category_id, date, note, shared
         FROM transactions WHERE date >= ? AND date < ?
        ORDER BY date DESC, id DESC`
    ).bind(`${month}-01`, `${nextMonth(month)}-01`),
    env.DB.prepare('SELECT id, name FROM users ORDER BY id'),
    // Hidden categories are included so old records still show their name; the page hides them in pickers.
    env.DB.prepare('SELECT id, type, name, icon, archived FROM categories ORDER BY type, sort_order, id'),
    env.DB.prepare('SELECT user_id, category_id, amount FROM budgets'),
    // Counts for the home-screen tiles.
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM shopping_items WHERE done = 0) AS shopping,
              (SELECT COUNT(*) FROM todos WHERE done = 0) AS todos,
              (SELECT COUNT(*) FROM messages
                WHERE user_id != ?1
                  AND id > COALESCE((SELECT last_read_id FROM message_reads WHERE user_id = ?1), 0)) AS unread`
    ).bind(me.id),
  ]);

  return json(
    {
      month,
      me: { id: me.id, name: me.name },
      people: people.results.map((p) => ({ id: p.id, name: p.name, me: p.id === me.id })),
      categories: categories.results.map(categoryJson),
      budgets: budgets.results,
      counts: counts.results[0],
      transactions: txns.results.map((r) => toJson(r, me.id)),
    },
    200,
    auth.headers
  );
}
