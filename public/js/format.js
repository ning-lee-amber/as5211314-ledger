// Small display helpers shared by the screens.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const money = (n) => Math.round(n).toLocaleString('zh-TW');

const pad = (n) => String(n).padStart(2, '0');

// Today's date in the phone's own time zone, as YYYY-MM-DD.
export function todayStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const monthOf = (date) => date.slice(0, 7);

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${y} 年 ${m} 月`;
}

const WEEKDAYS = '日一二三四五六';

// "今天", "昨天", or "11/7".
export function shortDay(date) {
  if (date === todayStr()) return '今天';
  if (date === todayStr(-1)) return '昨天';
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}`;
}

// "11/9（日）", with 今天 / 昨天 in front when it applies.
export function dayHeading(date) {
  const [y, m, d] = date.split('-').map(Number);
  const w = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  const base = `${m}/${d}（${w}）`;
  if (date === todayStr()) return `今天 · ${base}`;
  if (date === todayStr(-1)) return `昨天 · ${base}`;
  return base;
}
