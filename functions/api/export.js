import { requireSession } from '../../lib/auth.js';
import { isValidMonth, nextMonth } from '../../lib/transactions.js';
import { error } from '../../lib/util.js';

// One CSV cell. Text that a spreadsheet could treat as a formula (= + - @) gets a leading
// apostrophe, so opening the file in Excel never runs anything.
function cell(value, { text = true } = {}) {
  let s = String(value ?? '');
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// GET /api/export?range=month|year|all&who=mine|all&month=YYYY-MM
// Downloads records as CSV with a UTF-8 BOM so Excel shows Chinese correctly.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const range = url.searchParams.get('range');
  const who = url.searchParams.get('who');
  const month = url.searchParams.get('month');
  if (!['month', 'year', 'all'].includes(range) || !['mine', 'all'].includes(who)) return error('匯出條件不正確', 400, auth.headers);
  if (range !== 'all' && !isValidMonth(month)) return error('月份格式不正確', 400, auth.headers);

  const where = [];
  const binds = [];
  if (range === 'month') {
    where.push('t.date >= ? AND t.date < ?');
    binds.push(`${month}-01`, `${nextMonth(month)}-01`);
  } else if (range === 'year') {
    const y = Number(month.slice(0, 4));
    where.push('t.date >= ? AND t.date < ?');
    binds.push(`${y}-01-01`, `${y + 1}-01-01`);
  }
  if (who === 'mine') {
    where.push('t.user_id = ?');
    binds.push(auth.s.user.id);
  }

  const rows = await env.DB.prepare(
    `SELECT t.date, t.type, c.name AS category, t.amount, t.note, u.name AS person, t.shared,
            k.name AS card, k.last4, t.meal, t.unnecessary
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN cards k ON k.id = t.card_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY t.date, t.id`
  )
    .bind(...binds)
    .all();

  const MEAL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', supper: '消夜', drink: '飲料' };
  const lines = [['日期', '收入或支出', '分類', '金額', '備註', '誰記的', '是否共同', '付款方式', '餐別', '非必要'].join(',')];
  for (const r of rows.results) {
    lines.push(
      [
        cell(r.date),
        cell(r.type === 'income' ? '收入' : '支出'),
        cell(r.category ?? '未分類'),
        cell(r.amount, { text: false }),
        cell(r.note),
        cell(r.person),
        cell(r.shared ? '是' : '否'),
        cell(r.card ? `${r.card}${r.last4 ? ` (${r.last4})` : ''}` : r.type === 'expense' ? '現金或其他' : ''),
        cell(MEAL[r.meal] ?? ''),
        cell(r.type === 'expense' ? (r.unnecessary ? '是' : '否') : ''),
      ].join(',')
    );
  }

  const label = range === 'all' ? 'all' : range === 'year' ? month.slice(0, 4) : month;
  const filename = `ledger-${label}-${who === 'mine' ? 'mine' : 'both'}.csv`;
  return new Response(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
      ...auth.headers,
    },
  });
}
