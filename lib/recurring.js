// Recurring expenses: validation and "is it due?" logic.
import { cleanText } from './extras.js';
import { MAX_AMOUNT, isValidDate } from './transactions.js';

export const COLS = 'id, user_id, name, amount, category_id, day_of_month, shared, active, last_done_month';

export const daysIn = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

// The actual due date in `month` (a day past the month's end falls on its last day).
export const dueDate = (month, day) => `${month}-${String(Math.min(day, daysIn(month))).padStart(2, '0')}`;

// Due when: active, not yet handled this month, and today is on or after this month's due day.
export function isDue(r, today) {
  const month = today.slice(0, 7);
  return r.active === 1 && (!r.last_done_month || r.last_done_month < month) && today >= dueDate(month, r.day_of_month);
}

export const recurringJson = (r, myId) => ({
  id: r.id, user_id: r.user_id, name: r.name, amount: r.amount, category_id: r.category_id,
  day: r.day_of_month, shared: r.shared === 1, active: r.active === 1, last_done_month: r.last_done_month,
  mine: r.user_id === myId,
});

// Returns { value } or { error }. `partial` allows changing only some fields.
export async function validateRecurring(env, body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') return { error: '資料格式不正確' };
  const v = {};
  if (!partial || 'name' in body) {
    const name = cleanText(body.name, 20);
    if (name === null) return { error: '名稱要是 1 到 20 個字' };
    v.name = name;
  }
  if (!partial || 'amount' in body) {
    if (!Number.isInteger(body.amount) || body.amount <= 0 || body.amount > MAX_AMOUNT) return { error: '金額要是 1 到 1 億之間的整數' };
    v.amount = body.amount;
  }
  if (!partial || 'category_id' in body) {
    const c = Number.isInteger(body.category_id)
      ? await env.DB.prepare("SELECT id FROM categories WHERE id = ? AND type = 'expense'").bind(body.category_id).first()
      : null;
    if (!c) return { error: '請選擇分類' };
    v.category_id = c.id;
  }
  if (!partial || 'day' in body) {
    if (!Number.isInteger(body.day) || body.day < 1 || body.day > 31) return { error: '請選擇每月幾號' };
    v.day_of_month = body.day;
  }
  if (!partial || 'shared' in body) {
    if (body.shared !== undefined && typeof body.shared !== 'boolean') return { error: '資料格式不正確' };
    v.shared = body.shared ? 1 : 0;
  }
  if ('active' in body) {
    if (typeof body.active !== 'boolean') return { error: '資料格式不正確' };
    v.active = body.active ? 1 : 0;
  }
  if (partial && !Object.keys(v).length) return { error: '沒有要修改的內容' };
  return { value: v };
}

export const validToday = (s) => isValidDate(s);
