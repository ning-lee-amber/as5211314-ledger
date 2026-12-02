// Daily budget: (monthly budget − this month's fixed expenses) ÷ days in the month, the same
// every day (nothing carries over). Only 日常 categories count; records that came from
// 固定支出, and anything paid by credit card (tracked only on the card's own budget), never do.
import { notify, othersThan } from './push.js';
import { addDays } from './cards.js';

const daysIn = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

// Returns the person's daily budget for `month` (YYYY-MM), or null without a monthly budget.
export async function dailyBudget(env, userId, month) {
  const [budget, fixed] = await env.DB.batch([
    env.DB.prepare('SELECT amount FROM budgets WHERE user_id = ? AND category_id = 0').bind(userId),
    // Rent (category 12) is outside the budget, so it is not taken off it either.
    env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM recurring WHERE user_id = ? AND active = 1 AND category_id != 12').bind(userId),
  ]);
  const total = budget.results[0]?.amount;
  if (!total) return null;
  return Math.floor(Math.max(total - fixed.results[0].total, 0) / daysIn(month));
}

export async function dailySpent(env, userId, date) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(t.amount), 0) AS total FROM transactions t JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ? AND t.date = ? AND t.type = 'expense' AND c.daily = 1 AND t.recurring_id IS NULL
        AND t.card_id IS NULL`
  )
    .bind(userId, date)
    .first();
  return row.total;
}

// After someone records or edits spending on `date`: the first time that day goes over the daily
// budget, tell the other person (once per person per day). Old dates are ignored so that
// back-filling last week never sends alerts.
export async function checkOverspend(env, user, date) {
  const serverToday = new Date().toISOString().slice(0, 10);
  if (date < addDays(serverToday, -1) || date > addDays(serverToday, 1)) return;
  const budget = await dailyBudget(env, user.id, date.slice(0, 7));
  if (budget === null) return;
  const spent = await dailySpent(env, user.id, date);
  if (spent <= budget) return;
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO daily_alerts (user_id, date) VALUES (?, ?)').bind(user.id, date).run();
  if (!claim.meta?.changes) return;
  await notify(env, await othersThan(env, user.id), 'daily_over', {
    title: '記帳本 🎯',
    body: `${user.name} 今天的日常花費超過每日預算了（${spent.toLocaleString('en-US')}／${budget.toLocaleString('en-US')}）`,
    url: '/#home',
    tag: `daily-${user.id}-${date}`,
  });
}
