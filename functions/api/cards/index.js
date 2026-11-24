import { requireSession } from '../../../lib/auth.js';
import { CARD_COLS, cardJson, cycleFor, dueDateFor, previousCycle, validateCard } from '../../../lib/cards.js';
import { isValidDate, toJson } from '../../../lib/transactions.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Both people's cards with this cycle and last cycle (spending, records, bill paid or not).
// `today` is the phone's date, so cycles follow the user's own calendar.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const me = auth.s.user.id;
  const today = new URL(request.url).searchParams.get('today');
  if (!isValidDate(today)) return error('日期不正確', 400, auth.headers);

  const cards = (await env.DB.prepare(`SELECT ${CARD_COLS} FROM cards ORDER BY user_id, archived, id`).all()).results;
  const active = cards.filter((c) => !c.archived);
  const cycles = new Map(
    active.map((c) => {
      const current = cycleFor(today, c.statement_day);
      return [c.id, { current, previous: previousCycle(current, c.statement_day) }];
    })
  );

  let txns = [];
  let paid = [];
  if (active.length) {
    const ids = active.map((c) => c.id);
    const from = [...cycles.values()].map((x) => x.previous.start).sort()[0];
    const to = [...cycles.values()].map((x) => x.current.end).sort().at(-1);
    const marks = ids.map(() => '?').join(',');
    [txns, paid] = (
      await env.DB.batch([
        env.DB.prepare(
          `SELECT id, user_id, type, amount, category_id, date, note, shared, card_id FROM transactions
            WHERE card_id IN (${marks}) AND date >= ? AND date <= ? ORDER BY date DESC, id DESC`
        ).bind(...ids, from, to),
        env.DB.prepare(`SELECT card_id, cycle_end FROM card_paid WHERE card_id IN (${marks})`).bind(...ids),
      ])
    ).map((r) => r.results);
  }

  const summarize = (card, cycle) => {
    const list = txns.filter((t) => t.card_id === card.id && t.date >= cycle.start && t.date <= cycle.end);
    return {
      ...cycle,
      spent: list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
      transactions: list.map((t) => toJson(t, me)),
    };
  };

  return json(
    {
      cards: cards.map((c) => {
        const base = cardJson(c, me);
        if (c.archived) return base;
        const { current, previous } = cycles.get(c.id);
        return {
          ...base,
          current: summarize(c, current),
          previous: {
            ...summarize(c, previous),
            due: dueDateFor(previous.end, c.due_day),
            paid: paid.some((p) => p.card_id === c.id && p.cycle_end === previous.end),
          },
        };
      }),
    },
    200,
    auth.headers
  );
}

// Add a card for the logged-in person.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const { value, error: message } = validateCard(await readJson(request));
  if (message) return error(message, 400, auth.headers);
  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM cards WHERE user_id = ?').bind(auth.s.user.id).first()).n;
  if (count >= 20) return error('信用卡太多了', 400, auth.headers);
  const row = await env.DB.prepare(
    `INSERT INTO cards (user_id, name, last4, color, statement_day, due_day, budget, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${CARD_COLS}`
  )
    .bind(auth.s.user.id, value.name, value.last4, value.color, value.statement_day, value.due_day, value.budget, now())
    .first();
  return json(cardJson(row, auth.s.user.id), 201, auth.headers);
}
