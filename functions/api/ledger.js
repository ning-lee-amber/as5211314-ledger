import { requireSession } from '../../lib/auth.js';
import { CARD_COLS, cardJson } from '../../lib/cards.js';
import { categoryJson } from '../../lib/categories.js';
import { COLS as RECURRING_COLS, isDue, recurringJson } from '../../lib/recurring.js';
import { TXN_COLS, isValidDate, isValidMonth, nextMonth, toJson } from '../../lib/transactions.js';
import { error, json } from '../../lib/util.js';

// Everything one month's screens need: both people's records, the people, and the categories.
// The page filters by "mine / partner / together" itself, since a month is small.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const me = auth.s.user;

  const month = new URL(request.url).searchParams.get('month');
  if (!isValidMonth(month)) return error('月份格式不正確', 400, auth.headers);

  const [txns, people, categories, budgets, counts, recurring, cards, fixed] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${TXN_COLS}
         FROM transactions WHERE date >= ? AND date < ?
        ORDER BY date DESC, id DESC`
    ).bind(`${month}-01`, `${nextMonth(month)}-01`),
    env.DB.prepare('SELECT id, name FROM users ORDER BY id'),
    // Hidden categories are included so old records still show their name; the page hides them in pickers.
    env.DB.prepare('SELECT id, type, name, icon, archived, daily FROM categories ORDER BY type, sort_order, id'),
    env.DB.prepare('SELECT user_id, category_id, amount FROM budgets'),
    // Counts for the home-screen tiles.
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM shopping_items WHERE done = 0) AS shopping,
              (SELECT COUNT(*) FROM todos WHERE done = 0) AS todos,
              (SELECT COUNT(*) FROM messages
                WHERE user_id != ?1
                  AND id > COALESCE((SELECT last_read_id FROM message_reads WHERE user_id = ?1), 0)) AS unread`
    ).bind(me.id),
    env.DB.prepare(`SELECT ${RECURRING_COLS} FROM recurring WHERE user_id = ? AND active = 1`).bind(me.id),
    // Both people's cards: names for record labels, and my active ones for the payment picker.
    env.DB.prepare(`SELECT ${CARD_COLS} FROM cards ORDER BY user_id, id`),
    // Each person's active 固定支出 total: the daily budget is (monthly budget − this) ÷ days.
    env.DB.prepare('SELECT user_id, SUM(amount) AS total FROM recurring WHERE active = 1 AND category_id != 12 GROUP BY user_id'),
  ]);

  // Recurring expenses waiting for "本月要記嗎？" — needs the phone's own date.
  const today = new URL(request.url).searchParams.get('today');
  const due = isValidDate(today)
    ? recurring.results.filter((r) => isDue(r, today)).map((r) => recurringJson(r, me.id))
    : [];

  return json(
    {
      month,
      me: { id: me.id, name: me.name },
      people: people.results.map((p) => ({ id: p.id, name: p.name, me: p.id === me.id })),
      categories: categories.results.map(categoryJson),
      budgets: budgets.results,
      counts: counts.results[0],
      due_recurring: due,
      cards: cards.results.map((c) => cardJson(c, me.id)),
      fixed_totals: fixed.results,
      transactions: txns.results.map((r) => toJson(r, me.id)),
    },
    200,
    auth.headers
  );
}
