// Credit cards: validation and billing-cycle dates.
import { cleanText } from './extras.js';
import { MAX_AMOUNT } from './transactions.js';

export const CARD_COLORS = ['brown', 'coral', 'mint', 'blue', 'purple', 'yuzu', 'pink', 'gray'];
export const CARD_COLS = 'id, user_id, name, last4, color, statement_day, due_day, budget, archived';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const parts = (s) => s.split('-').map(Number);
const shiftMonth = (y, m, delta) => {
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1];
};
export function addDays(date, n) {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
// Day `day` of a month, or its last day when the month is shorter.
const dayIn = (y, m, day) => ymd(y, m, Math.min(day, dim(y, m)));

// The billing cycle containing `date`: ends on the statement day (inclusive) and starts the day
// after the previous one. Without a statement day the cycle is the calendar month.
export function cycleFor(date, statementDay) {
  const [y, m, d] = parts(date);
  if (!statementDay) return { start: ymd(y, m, 1), end: ymd(y, m, dim(y, m)) };
  const thisEnd = dayIn(y, m, statementDay);
  if (d <= Number(thisEnd.slice(8))) {
    const [py, pm] = shiftMonth(y, m, -1);
    return { start: addDays(dayIn(py, pm, statementDay), 1), end: thisEnd };
  }
  const [ny, nm] = shiftMonth(y, m, 1);
  return { start: addDays(thisEnd, 1), end: dayIn(ny, nm, statementDay) };
}

export const previousCycle = (cycle, statementDay) => cycleFor(addDays(cycle.start, -1), statementDay);

// When the bill for a cycle ending on `end` is due: the first `dueDay` after the statement date.
export function dueDateFor(end, dueDay) {
  if (!dueDay) return null;
  const [y, m, d] = parts(end);
  if (dueDay > d) {
    const same = dayIn(y, m, dueDay);
    if (same > end) return same;
  }
  const [ny, nm] = shiftMonth(y, m, 1);
  return dayIn(ny, nm, dueDay);
}

export const cardJson = (c, myId) => ({
  id: c.id, user_id: c.user_id, name: c.name, last4: c.last4, color: c.color,
  statement_day: c.statement_day, due_day: c.due_day, budget: c.budget,
  archived: c.archived === 1, mine: c.user_id === myId,
});

// Returns { value } or { error }. `partial` allows changing only some fields.
export function validateCard(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') return { error: '資料格式不正確' };
  const v = {};
  const optDay = (x) => x === null || (Number.isInteger(x) && x >= 1 && x <= 31);
  if (!partial || 'name' in body) {
    const name = cleanText(body.name, 20);
    if (name === null) return { error: '卡片名稱要是 1 到 20 個字' };
    v.name = name;
  }
  if (!partial || 'last4' in body) {
    const last4 = body.last4 ?? '';
    if (typeof last4 !== 'string' || !/^(\d{4})?$/.test(last4)) return { error: '末四碼要是 4 個數字，或留空' };
    v.last4 = last4;
  }
  if (!partial || 'color' in body) {
    const color = body.color ?? 'brown';
    if (!CARD_COLORS.includes(color)) return { error: '顏色不正確' };
    v.color = color;
  }
  if (!partial || 'statement_day' in body) {
    const s = body.statement_day ?? null;
    if (!optDay(s)) return { error: '結帳日不正確' };
    v.statement_day = s;
  }
  if (!partial || 'due_day' in body) {
    const d = body.due_day ?? null;
    if (!optDay(d)) return { error: '繳款日不正確' };
    v.due_day = d;
  }
  if (!partial || 'budget' in body) {
    const b = body.budget ?? null;
    if (b !== null && (!Number.isInteger(b) || b <= 0 || b > MAX_AMOUNT)) return { error: '預算要是 1 到 1 億之間的整數，或留空' };
    v.budget = b;
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return { error: '資料格式不正確' };
    v.archived = body.archived ? 1 : 0;
  }
  if (partial && !Object.keys(v).length) return { error: '沒有要修改的內容' };
  return { value: v };
}
