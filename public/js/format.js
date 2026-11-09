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

// Message time: "20:15", "昨天 20:15", or "11/7 20:15".
export function timeLabel(unix) {
  const d = new Date(unix * 1000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (day === todayStr()) return hm;
  if (day === todayStr(-1)) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

// To-do due date: "今天", "明天", "已過期 · 11/7", or "11/12（四）". Returns [text, isOverdue].
export function dueLabel(date) {
  const today = todayStr();
  if (date === today) return ['今天', false];
  if (date === todayStr(1)) return ['明天', false];
  const [y, m, d] = date.split('-').map(Number);
  if (date < today) return [`已過期 · ${m}/${d}`, true];
  return [`${m}/${d}（${WEEKDAYS[new Date(y, m - 1, d).getDay()]}）`, false];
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
