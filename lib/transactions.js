// Validation and shaping for income/expense records.

const TYPES = new Set(['expense', 'income']);
export const MAX_AMOUNT = 100_000_000;

export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidMonth(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export const MEALS = ['breakfast', 'lunch', 'dinner', 'supper', 'drink'];
export const FOOD_CATEGORY_ID = 1; // 餐飲
export const CARD_CATEGORY_ID = 11; // 信用卡: must be paid by one of your cards
// Columns every record query returns (keep in sync with toJson).
export const TXN_COLS = 'id, user_id, type, amount, category_id, date, note, shared, card_id, meal, unnecessary, recurring_id';

// Returns { value } with a clean record, or { error } with a message for the user.
// `ownerId` is whose record this is; a card must belong to that person.
export async function validateTransaction(env, body, ownerId) {
  if (!body || typeof body !== 'object') return { error: '資料格式不正確' };
  const { type, amount, category_id, date, note = '', shared = false, card_id = null, meal = null } = body;

  if (!TYPES.has(type)) return { error: '請選擇支出或收入' };
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) return { error: '金額要是 1 到 1 億之間的整數' };
  if (!isValidDate(date)) return { error: '日期不正確' };
  if (typeof note !== 'string' || note.length > 100) return { error: '備註最多 100 個字' };
  if (typeof shared !== 'boolean') return { error: '資料格式不正確' };

  const cat = Number.isInteger(category_id)
    ? await env.DB.prepare('SELECT type FROM categories WHERE id = ?').bind(category_id).first()
    : null;
  if (!cat || cat.type !== type) return { error: '請選擇分類' };

  // Only expenses can be paid by card, and only with your own card.
  let cardId = null;
  if (card_id !== null && type === 'expense') {
    const card = Number.isInteger(card_id)
      ? await env.DB.prepare('SELECT user_id FROM cards WHERE id = ?').bind(card_id).first()
      : null;
    if (!card || card.user_id !== ownerId) return { error: '請選擇你自己的信用卡' };
    cardId = card_id;
  }
  if (category_id === CARD_CATEGORY_ID && cardId === null) return { error: '「信用卡」分類要選一張信用卡' };

  // 餐別 only applies to 餐飲.
  if (meal !== null && !MEALS.includes(meal)) return { error: '餐別不正確' };
  const mealValue = category_id === FOOD_CATEGORY_ID ? meal : null;

  return {
    value: { type, amount, category_id, date, note: note.trim(), shared: shared ? 1 : 0, card_id: cardId, meal: mealValue },
  };
}

export function toJson(row, myId) {
  return {
    id: row.id,
    user_id: row.user_id,
    type: row.type,
    amount: row.amount,
    category_id: row.category_id,
    date: row.date,
    note: row.note,
    shared: row.shared === 1,
    card_id: row.card_id ?? null,
    meal: row.meal ?? null,
    unnecessary: row.unnecessary === 1,
    recurring: row.recurring_id != null,
    mine: row.user_id === myId,
  };
}
