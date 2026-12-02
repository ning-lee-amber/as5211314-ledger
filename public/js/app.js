import { api, getPasskey, isStandalone, passkeyErrorMessage, passkeysSupported } from './passkey.js';
import { capybara } from './capybara.js';
import { openCategories } from './categories.js';
import { PALETTE, dailyBars, donut } from './charts.js';
import { MEALS, MEAL_LABEL, openEntry } from './entry.js';
import { EXTRA_ROUTES, createExtras } from './extras.js';
import { createCards } from './cards.js';
import { clearBadge, createNotifyCard, registerServiceWorker } from './notify.js';
import { openRecurringManager, showDueReminder } from './recurring.js';
import { dayHeading, esc, money, monthLabel, monthOf, shiftMonth, shortDay, todayStr } from './format.js';

const $ = (id) => document.getElementById(id);
const TABS = ['home', 'list', 'stats', 'budget', 'settings'];
// Screens opened from the home tiles (not in the tab bar): they load their own data.
const SUB_ROUTES = [...EXTRA_ROUTES, 'cards', 'waste'];
const ROUTES = [...TABS, ...SUB_ROUTES];
const currentRoute = () => (ROUTES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home');

const state = {
  me: null,            // { name, email, expiresAt }
  month: monthOf(todayStr()),
  view: 'mine',        // 'mine' | 'partner' | 'shared' | 'all'
  sharedOnly: false,
  statsType: 'expense',
  editingBudget: false,
  exportRange: 'month',  // 'month' | 'year' | 'all'
  exportWho: 'mine',     // 'mine' | 'all'
  exportFile: null,      // { file, name, count } once prepared
  reminderShown: false,  // the recurring-expense reminder appears once per app opening
  data: null,          // /api/ledger response for state.month
  waste: null,         // /api/unnecessary response for the 非必要支出 page
};

// ---------- screens on/off ----------
function showOnly(id) {
  for (const v of ['loading-view', 'login-view', 'app-view']) $(v).hidden = v !== id;
}

let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2200);
}

// ---------- data ----------
async function loadMe() {
  const me = await api('/api/me');
  state.me = { name: me.user.name, email: me.user.email, expiresAt: me.session.expiresAt };
}

async function loadLedger() {
  state.data = await api(`/api/ledger?month=${state.month}&today=${todayStr()}`);
}

// Ask about recurring expenses due today (once per app opening, never over another open sheet).
function maybeRemind() {
  const due = state.data?.due_recurring ?? [];
  if (!due.length || state.reminderShown || !$('sheet').hidden || $('app-view').hidden) return;
  state.reminderShown = true;
  showDueReminder({
    items: due,
    categories: state.data.categories,
    toast,
    onDone: async (recorded) => {
      if (!recorded) return;
      try {
        await loadLedger();
        render();
      } catch (e) {
        return handleError(e);
      }
      toast(`已記下 ${recorded} 筆固定支出`);
    },
  });
}

async function prepareExport() {
  const q = new URLSearchParams({ range: state.exportRange, who: state.exportWho, month: state.month });
  try {
    const res = await fetch(`/api/export?${q}`, { redirect: 'manual' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw Object.assign(new Error(data.error || '匯出失敗'), { status: res.status });
    }
    // Keep the raw bytes: res.text() would silently drop the UTF-8 BOM that tells Excel the file is UTF-8.
    const bytes = await res.arrayBuffer();
    const text = new TextDecoder().decode(bytes);
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'ledger.csv';
    const count = Math.max(text.trim().split(/\r\n/).length - 1, 0);
    state.exportFile = { file: new File([bytes], name, { type: 'text/csv;charset=utf-8' }), name, count };
    render();
  } catch (e) {
    handleError(e);
  }
}

// Called straight from a tap, so iPhone allows the share sheet (save to Files, LINE, mail…).
function shareExport() {
  const { file, name } = state.exportFile;
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title: '記帳本匯出' }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function handleError(e) {
  if (e.status === 401) return showLogin();
  toast(e.message || '發生錯誤，請稍後再試');
}

const partner = () => state.data?.people.find((p) => !p.me);
const catMap = () => Object.fromEntries((state.data?.categories ?? []).map((c) => [c.id, c]));
const nameOf = (userId) => state.data?.people.find((p) => p.id === userId)?.name ?? '';

function visible() {
  const all = state.data?.transactions ?? [];
  if (state.view === 'mine') return all.filter((t) => t.mine);
  if (state.view === 'partner') return all.filter((t) => !t.mine);
  if (state.view === 'shared') return all.filter((t) => t.shared);
  return all;
}

// Shared view: how much each person paid toward shared spending (listed only, never split).
function paidBy(txns) {
  return (state.data?.people ?? []).map((p) => ({
    name: p.name,
    amount: txns.filter((t) => t.user_id === p.id && t.type === 'expense').reduce((s, t) => s + t.amount, 0),
  }));
}

function totals(txns) {
  let income = 0, expense = 0;
  for (const t of txns) t.type === 'income' ? (income += t.amount) : (expense += t.amount);
  return { income, expense, balance: income - expense };
}

// Whose budgets count in the current view: mine, the partner's, or both added together.
function viewUserIds() {
  const people = state.data?.people ?? [];
  if (state.view === 'mine') return people.filter((p) => p.me).map((p) => p.id);
  if (state.view === 'partner') return people.filter((p) => !p.me).map((p) => p.id);
  return people.map((p) => p.id);
}

// { total: number|null, byCat: Map(categoryId -> amount) } for the current view.
function currentBudget() {
  // Shared spending has no budget of its own (the users chose not to have one).
  if (state.view === 'shared') return { total: null, byCat: new Map() };
  const ids = new Set(viewUserIds());
  const cats = catMap();
  let total = null;
  const byCat = new Map();
  for (const b of state.data?.budgets ?? []) {
    if (!ids.has(b.user_id)) continue;
    if (b.category_id === 0) total = (total ?? 0) + b.amount;
    else if (cats[b.category_id] && !cats[b.category_id].archived) byCat.set(b.category_id, (byCat.get(b.category_id) ?? 0) + b.amount);
  }
  return { total, byCat };
}

function spentByCategory(txns, type = 'expense') {
  const m = new Map();
  for (const t of txns) if (t.type === type) m.set(t.category_id, (m.get(t.category_id) ?? 0) + t.amount);
  return m;
}

// The capybara follows the budget when one is set, otherwise the month's balance.
function mood(txns, { income, expense, balance }, budget) {
  if (txns.length === 0) return ['sleeping', '這個月還沒有紀錄，水豚在睡午覺'];
  if (budget.total) {
    const left = budget.total - expense;
    if (left < 0) return ['worried', `超支 ${money(-left)} 元，水豚坐在岸邊發呆`];
    if (expense >= budget.total * 0.8) return ['ok', `預算只剩 ${money(left)} 元，溫泉水變少了`];
    return ['relaxed', `還剩 ${money(left)} 元預算，悠哉泡溫泉中`];
  }
  if (balance < 0) return ['worried', '花得比賺的多，水豚坐在岸邊發呆'];
  if (income > 0 && expense > income * 0.8) return ['ok', '溫泉水變少了，花費快追上收入'];
  return ['relaxed', '悠哉泡溫泉中，結餘很充足'];
}

// Progress bar with a yuzu riding on the end. ratio may exceed 1 (over budget).
function budgetBar(ratio) {
  const pct = Math.min(Math.max(ratio, 0), 1) * 100;
  const over = ratio > 1 ? ' over' : ratio >= 0.8 ? ' warn' : '';
  const yuzuX = Math.min(Math.max(pct, 3), 97);
  return `<svg class="bbar${over}" width="100%" height="24" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ratio * 100)}">
            <rect class="bbar-track" x="0" y="7" width="100%" height="10" rx="5"/>
            <rect class="bbar-fill" x="0" y="7" width="${pct.toFixed(1)}%" height="10" rx="5"/>
            <circle class="bbar-yuzu" cx="${yuzuX.toFixed(1)}%" cy="12" r="8"/>
            <circle class="bbar-leaf" cx="${(yuzuX + 1.2).toFixed(1)}%" cy="4.5" r="2.6"/>
          </svg>`;
}

const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

// ---------- pieces ----------
function monthBar() {
  return `
    <div class="month-bar">
      <button class="icon-btn" data-action="prev-month" aria-label="上個月">‹</button>
      <div class="month">${monthLabel(state.month)}</div>
      <button class="icon-btn" data-action="next-month" aria-label="下個月">›</button>
    </div>`;
}

function viewToggle() {
  const p = partner();
  const b = (v, label, disabled = false) =>
    `<button data-action="view" data-v="${v}" aria-pressed="${state.view === v}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
  return `<div class="segmented">${b('mine', '我的')}${b('partner', p ? p.name : '對方', !p)}${b('shared', '共同')}${b('all', '兩人合計')}</div>`;
}

function recordRow(t, cats) {
  const c = cats[t.category_id] ?? { icon: '❔', name: '未分類' };
  const sign = t.type === 'expense' ? '-' : '+';
  const who = state.view === 'mine' ? '' : ` · ${esc(nameOf(t.user_id))}`;
  const card = t.card_id ? (state.data?.cards ?? []).find((k) => k.id === t.card_id) : null;
  const cardTag = card ? ` · 💳 ${esc(card.name)}` : '';
  return `
    <button class="record" data-action="open-record" data-id="${t.id}">
      <span class="ico" aria-hidden="true">${esc(c.icon)}</span>
      <span class="body">
        <span class="title">${esc(t.note || c.name)}</span>
        <span class="meta">${esc(c.name)}${t.meal ? `·${MEAL_LABEL[t.meal]}` : ''} · ${shortDay(t.date)}${who}${cardTag}${t.shared ? '<span class="tag">共同</span>' : ''}${t.unnecessary ? '<span class="tag waste">非必要</span>' : ''}</span>
      </span>
      <span class="amt ${t.type}">${sign}${money(t.amount)}</span>
    </button>`;
}

// 明細 row: the record plus a 非必要 switch that either person can flip on any expense.
function listRow(t, cats) {
  const flag = t.type === 'expense'
    ? `<button class="flag" data-action="flag" data-id="${t.id}" aria-pressed="${t.unnecessary}" aria-label="${t.unnecessary ? '取消非必要' : '標成非必要'}">非必要</button>`
    : '<span class="flag-spacer"></span>';
  return `<div class="record-line">${recordRow(t, cats)}${flag}</div>`;
}

// ---------- daily budget ----------
// (monthly budget − this month's 固定支出) ÷ days in the month, the same every day.
// Only 日常 categories count, and records that came from 固定支出 never do.
function dailyBudgetFor(userIds, month) {
  const fixed = Object.fromEntries((state.data?.fixed_totals ?? []).map((f) => [f.user_id, f.total]));
  let sum = null;
  for (const id of userIds) {
    const total = (state.data?.budgets ?? []).find((b) => b.user_id === id && b.category_id === 0)?.amount;
    if (!total) continue;
    sum = (sum ?? 0) + Math.floor(Math.max(total - (fixed[id] ?? 0), 0) / daysInMonth(month));
  }
  return sum;
}

function isDailySpend(t) {
  return t.type === 'expense' && !t.recurring && !t.card_id && catMap()[t.category_id]?.daily;
}

// Card spending is tracked only on the card's own budget, so totals, budgets and stats leave it out.
const counted = (txns) => txns.filter((t) => !t.card_id);

// Rent counts in 本月支出 and 統計 but never against the monthly budget (or the capybara's mood).
const RENT = 12;
const budgetTxns = (txns) => counted(txns).filter((t) => t.category_id !== RENT);

// Daily-budget spending per date (YYYY-MM-DD) for the records given.
function dailySpendByDate(txns) {
  const m = new Map();
  for (const t of txns) if (isDailySpend(t)) m.set(t.date, (m.get(t.date) ?? 0) + t.amount);
  return m;
}

// The budget for the current view (not for 共同, which has no budget).
const viewDailyBudget = () => (state.view === 'shared' ? null : dailyBudgetFor(viewUserIds(), state.month));

function todayCard(txns) {
  if (state.view === 'shared' || state.month !== monthOf(todayStr())) return '';
  const budget = viewDailyBudget();
  if (budget === null) return '';
  const spent = dailySpendByDate(txns).get(todayStr()) ?? 0;
  const left = budget - spent;
  return `<section class="card today-card">
      <div class="budget-head"><span class="strong">今天</span>
        <span class="${left < 0 ? 'over-text' : 'muted'}">日常花費 ${money(spent)} / ${money(budget)}</span></div>
      ${budgetBar(budget ? spent / budget : spent > 0 ? 2 : 0)}
      <p class="small ${left < 0 ? 'over-text' : 'muted'}">${left < 0 ? `今天超過每日預算 ${money(-left)} 元` : `今天還可以花 ${money(left)} 元`}</p>
    </section>`;
}

const emptyState = (text) => `<div class="empty">${capybara('sleeping', { size: 120 })}<p>${text}</p></div>`;

// ---------- screens ----------
function homeScreen() {
  const all = visible();          // every record, for the recent list
  const txns = counted(all);      // without card spending: 本月支出 and 結餘 (rent included)
  const sum = totals(txns);
  const inBudget = budgetTxns(all); // also without rent: what the budget and the capybara follow
  const bsum = totals(inBudget);
  const budget = currentBudget();
  const [m, moodText] = mood(inBudget, bsum, budget);
  const cats = catMap();
  const recent = all.slice(0, 5);
  const cardSpent = all.filter((t) => t.card_id && t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const cardLine = cardSpent
    ? `<button class="card-line" data-action="go" data-tab="cards">💳 這個月刷卡 ${money(cardSpent)} 元（另外計算）<span aria-hidden="true">›</span></button>`
    : '';
  const summary = state.view === 'shared' ? sharedSummary(txns, sum) : `
    <section class="summary" aria-label="本月收支">
      <div class="nums">
        <div class="row"><span>收入</span><span>${money(sum.income)}</span></div>
        <div class="row"><span>支出</span><span>${money(sum.expense)}</span></div>
        <div class="divider"></div>
        <div class="label">本月結餘</div>
        <div class="balance">${money(sum.balance)}<small>元</small></div>
        <div class="mood">${moodText}</div>
      </div>
      ${capybara(m, { size: 128, label: moodText })}
    </section>`;
  return `
    ${monthBar()}
    ${viewToggle()}
    ${summary}
    ${cardLine}
    <div class="add-row">
      <button class="add-btn expense" data-action="add" data-type="expense">－ 支出</button>
      <button class="add-btn income" data-action="add" data-type="income">＋ 收入</button>
    </div>
    ${todayCard(txns)}
    ${homeBudgetCard(bsum, budget, inBudget, cats)}
    <div class="section-head"><h2>最近紀錄</h2>${all.length > 5 ? '<button class="link-btn" data-action="go" data-tab="list">看全部 ›</button>' : ''}</div>
    ${recent.length ? `<div class="records">${recent.map((t) => recordRow(t, cats)).join('')}</div>` : `<div class="records">${emptyState('按上面的按鈕記第一筆帳吧')}</div>`}
    ${homeTiles()}`;
}

// Summary card for the 共同 view: total shared spending and who paid how much.
function sharedSummary(txns, sum) {
  const paid = paidBy(txns);
  const moodText = txns.length ? `兩個人一起花了 ${money(sum.expense)} 元` : '這個月還沒有共同支出，水豚在睡午覺';
  return `
    <section class="summary" aria-label="本月共同支出">
      <div class="nums">
        <div class="label">本月共同支出</div>
        <div class="balance">${money(sum.expense)}<small>元</small></div>
        <div class="divider"></div>
        ${paid.map((p) => `<div class="row"><span>${esc(p.name)} 付了</span><span>${money(p.amount)}</span></div>`).join('')}
        ${sum.income ? `<div class="row"><span>共同收入</span><span>${money(sum.income)}</span></div>` : ''}
        <div class="mood">${moodText}</div>
      </div>
      ${capybara(txns.length ? 'relaxed' : 'sleeping', { size: 128, label: moodText })}
    </section>`;
}

function homeTiles() {
  const c = state.data?.counts ?? { shopping: 0, todos: 0, unread: 0 };
  const tile = (route, icon, name, sub, dot = false) => `
    <button class="tile" data-action="go" data-tab="${route}">
      ${dot ? '<span class="dot-badge" aria-label="有新的"></span>' : ''}
      <span class="tile-ico" aria-hidden="true">${icon}</span>
      <span class="tile-name">${name}</span>
      <span class="tile-sub${dot ? ' hot' : ''}">${sub}</span>
    </button>`;
  // 非必要 this month, both people (it's a shared habit to watch).
  const waste = (state.data?.transactions ?? []).filter((t) => t.unnecessary).reduce((s, t) => s + t.amount, 0);
  return `
    <div class="tiles">
      <button class="tile wide" data-action="go" data-tab="waste">
        <span class="tile-ico" aria-hidden="true">🙈</span>
        <span class="tile-name">非必要支出</span>
        <span class="tile-sub">${monthLabel(state.month).replace(/^\d+ 年 /, '')} ${money(waste)} 元</span>
      </button>
      ${tile('shopping', '🛒', '購物清單', c.shopping ? `${c.shopping} 樣還沒買` : '都買齊了')}
      ${tile('todos', '📋', '待辦事項', c.todos ? `${c.todos} 件待辦` : '沒有待辦')}
      ${tile('board', '💬', '留言板', c.unread ? `${c.unread} 則新留言` : '沒有新留言', c.unread > 0)}
      ${tile('cards', '💳', '信用卡', (() => { const n = myCards().filter((k) => !k.archived).length; return n ? `${n} 張卡` : '新增信用卡'; })())}
    </div>`;
}

function listScreen() {
  let txns = visible();
  if (state.sharedOnly) txns = txns.filter((t) => t.shared);
  const cats = catMap();
  const byDay = new Map();
  for (const t of txns) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date).push(t);
  }
  const dailyBudget = state.sharedOnly ? null : viewDailyBudget();
  const groups = [...byDay.entries()]
    .map(([date, list]) => {
      const s = totals(counted(list));
      const card = list.filter((t) => t.card_id && t.type === 'expense').reduce((sum, t) => sum + t.amount, 0);
      const daily = dailySpendByDate(list).get(date) ?? 0;
      const ok = daily <= dailyBudget;
      const dailyPart = dailyBudget !== null
        ? `<span class="day-daily ${ok ? 'ok' : 'over'}">日常 ${money(daily)}/${money(dailyBudget)} ${ok ? '✓' : '✗'}</span>`
        : '';
      return `<div class="day-head">
                <span>${dayHeading(date)}</span>
                <span class="day-total"><strong>支出 ${money(s.expense)}</strong>${s.income ? ` · 收入 ${money(s.income)}` : ''}${card ? `<span class="day-card">💳 刷卡 ${money(card)}（另計）</span>` : ''}${dailyPart}</span>
              </div>
              <div class="records">${list.map((t) => listRow(t, cats)).join('')}</div>`;
    })
    .join('');
  return `
    ${monthBar()}
    ${viewToggle()}
    ${state.view === 'shared' ? '' : `<div class="chips"><button class="chip" data-action="shared-only" aria-pressed="${state.sharedOnly}">只看共同支出</button></div>`}
    ${groups || `<div class="records">${emptyState(state.sharedOnly || state.view === 'shared' ? '這個月沒有共同支出' : '這個月還沒有紀錄')}</div>`}`;
}

function homeBudgetCard(sum, budget, txns, cats) {
  if (state.view === 'shared') return '';
  if (!budget.total) {
    if (state.view !== 'mine') return '';
    return `<section class="card budget-card">
      <div class="budget-head"><span class="strong">本月預算</span><span class="muted">還沒有設定</span></div>
      <p class="hint">設定每月預算後，水豚會跟著預算泡溫泉。</p>
      <button class="btn" data-action="go" data-tab="budget">設定預算</button></section>`;
  }
  const left = budget.total - sum.expense;
  const spent = spentByCategory(txns);
  const chips = [...budget.byCat.entries()]
    .map(([id, amt]) => {
      const r = (spent.get(id) ?? 0) / amt;
      return `<span class="bchip${r > 1 ? ' over' : ''}">${esc(cats[id]?.name ?? '')} ${Math.round(r * 100)}%</span>`;
    })
    .join('');
  return `<button class="card budget-card tappable" data-action="go" data-tab="budget">
      <span class="budget-head"><span class="strong">本月預算 <small class="muted">不含房租、信用卡</small></span>
        <span class="${left < 0 ? 'over-text' : 'muted'}">${left < 0 ? `超支 ${money(-left)}` : `還剩 ${money(left)}`} / ${money(budget.total)}</span></span>
      ${budgetBar(sum.expense / budget.total)}
      ${chips ? `<span class="bchips">${chips}</span>` : ''}
    </button>`;
}

function budgetScreen() {
  if (state.editingBudget) return budgetEditor();
  const txns = budgetTxns(visible()); // budget leaves out card spending and rent
  const sum = totals(txns);
  const budget = currentBudget();
  const cats = catMap();
  const spent = spentByCategory(txns);
  const p = partner();
  const owner = {
    mine: '',
    partner: `${esc(p?.name ?? '對方')}的預算，只能看`,
    shared: '共同支出不設預算，這裡列出各分類花了多少',
    all: '兩人的預算加總',
  }[state.view];

  let main;
  if (state.view === 'shared') {
    main = `<section class="card">
        <div class="budget-big">
          <div><div class="muted small">本月共同支出</div><div class="big">${money(sum.expense)}</div></div>
          <div class="right">${paidBy(txns).map((x) => `<div class="muted small">${esc(x.name)} 付了 ${money(x.amount)}</div>`).join('')}</div>
        </div>
      </section>`;
  } else if (budget.total) {
    const left = budget.total - sum.expense;
    const isThisMonth = state.month === monthOf(todayStr());
    const daysLeft = isThisMonth ? daysInMonth(state.month) - Number(todayStr().slice(8)) + 1 : 0;
    const perDay = isThisMonth && left > 0 ? `接下來 ${daysLeft} 天，每天可以花約 ${money(Math.floor(left / daysLeft))} 元` : '';
    main = `<section class="card">
        <div class="budget-big">
          <div><div class="muted small">本月已花</div><div class="big">${money(sum.expense)}</div></div>
          <div class="right"><div class="muted small">預算</div><div class="big muted-num">${money(budget.total)}</div></div>
        </div>
        ${budgetBar(sum.expense / budget.total)}
        <p class="${left < 0 ? 'over-text' : 'muted'} small center">${left < 0 ? `已經超支 ${money(-left)} 元` : `還剩 ${money(left)} 元`}${perDay ? `<br>${perDay}` : ''}</p>
      </section>`;
  } else {
    main = `<section class="card soon">${capybara('sleeping', { size: 130 })}
        <p class="muted">${state.view === 'mine' ? '還沒有設定每月預算' : '還沒有設定預算'}</p></section>`;
  }

  const rows = (state.data?.categories ?? [])
    .filter((c) => c.type === 'expense' && (!c.archived || spent.has(c.id)))
    .map((c) => ({ c, b: budget.byCat.get(c.id), s: spent.get(c.id) ?? 0 }))
    .filter((r) => r.b || r.s)
    .sort((a, b) => (b.b ? 1 : 0) - (a.b ? 1 : 0) || b.s - a.s)
    .map(({ c, b, s }) => `
      <div class="cat-budget">
        <span class="ico" aria-hidden="true">${esc(c.icon)}</span>
        <div class="body">
          <div class="cb-top"><span>${esc(c.name)}</span>
            <span class="${b && s > b ? 'over-text' : 'muted'} small">${money(s)}${b ? ` / ${money(b)}` : state.view === 'shared' ? ' 元' : ' · 未設定預算'}</span></div>
          ${b ? budgetBar(s / b) : ''}
        </div>
      </div>`)
    .join('');

  return `
    ${monthBar()}
    ${viewToggle()}
    ${owner ? `<p class="muted small center">${owner}</p>` : ''}
    ${main}
    ${state.view === 'shared' ? '' : '<p class="hint center">預算不含房租和信用卡支出</p>'}
    ${dailyCalendar(txns)}
    ${rows ? `<div class="section-head"><h2>分類</h2></div><div class="records">${rows}</div>` : ''}
    ${state.view === 'mine' ? `<button class="btn primary" data-action="edit-budget">${budget.total || budget.byCat.size ? '修改預算' : '設定預算'}</button>
      <p class="hint center">預算設定一次，之後每個月都會沿用。</p>` : ''}`;
}

// A month of days: ✓ stayed within the daily budget, ✗ went over, · nothing spent.
function dailyCalendar(txns) {
  const budget = viewDailyBudget();
  if (budget === null) return '';
  const [y, m] = state.month.split('-').map(Number);
  const n = daysInMonth(state.month);
  const firstWeekday = new Date(y, m - 1, 1).getDay();
  const today = todayStr();
  const spentBy = dailySpendByDate(txns);
  const fixed = (state.data?.fixed_totals ?? []).filter((f) => viewUserIds().includes(f.user_id)).reduce((s, f) => s + f.total, 0);
  const monthTotal = currentBudget().total ?? 0;
  let kept = 0, over = 0;
  const cells = [];
  for (let i = 0; i < firstWeekday; i++) cells.push('<span class="cal-cell empty"></span>');
  for (let d = 1; d <= n; d++) {
    const date = `${state.month}-${String(d).padStart(2, '0')}`;
    const spent = spentBy.get(date) ?? 0;
    let mark = '', cls = 'future';
    if (date <= today) {
      if (spent > budget) { mark = '✗'; cls = 'over'; over++; }
      else if (spent === 0) { mark = '·'; cls = 'zero'; kept++; }
      else { mark = '✓'; cls = 'ok'; kept++; }
    }
    cells.push(`<span class="cal-cell ${cls}${date === today ? ' today' : ''}" title="${m}/${d}：日常 ${money(spent)} 元"><b>${d}</b><i>${mark}</i></span>`);
  }
  return `
    <section class="card">
      <div class="budget-head"><span class="strong">每日預算 ${money(budget)} 元</span><span class="muted small">守住 ${kept} 天 · 超過 ${over} 天</span></div>
      <p class="hint">（月預算 ${money(monthTotal)} − 固定支出 ${money(fixed)}）÷ ${n} 天，只算日常分類</p>
      <div class="cal">${'日一二三四五六'.split('').map((w) => `<span class="cal-head">${w}</span>`).join('')}${cells.join('')}</div>
    </section>`;
}

function budgetEditor() {
  const me = state.data.people.find((p) => p.me);
  const mine = (state.data.budgets ?? []).filter((b) => b.user_id === me.id);
  const total = mine.find((b) => b.category_id === 0)?.amount ?? '';
  const byCat = new Map(mine.filter((b) => b.category_id !== 0).map((b) => [b.category_id, b.amount]));
  // Rent and 信用卡 are never in the budget, so they get no category budget either.
  const cats = state.data.categories.filter((c) => c.type === 'expense' && !c.archived && c.id !== RENT && c.id !== 11);
  return `
    <div class="month-bar"><div class="month">設定預算</div></div>
    <section class="card">
      <label class="field flush"><span>每月總預算</span>
        <input class="input" id="b-total" inputmode="numeric" pattern="[0-9]*" placeholder="例如：30000" value="${total}"></label>
      <p class="hint">設定一次，之後每個月都會沿用，想改再來改。</p>
    </section>
    <section class="card">
      <h2>分類預算（可不填）</h2>
      <p class="hint">只想控制某些分類就填那幾個，例如餐飲、娛樂。</p>
      ${cats
        .map((c) => `
        <label class="budget-input">
          <span class="ico" aria-hidden="true">${esc(c.icon)}</span><span class="name">${esc(c.name)}</span>
          <input class="input" data-cat="${c.id}" inputmode="numeric" pattern="[0-9]*" placeholder="未設定" value="${byCat.get(c.id) ?? ''}">
        </label>`)
        .join('')}
    </section>
    <p class="form-error" id="b-error"></p>
    <button class="btn primary" data-action="save-budget">儲存預算</button>
    <button class="btn" data-action="cancel-budget">取消</button>`;
}

function statsScreen() {
  const txns = counted(visible()); // card spending is counted only on the card page
  const type = state.statsType;
  const cats = catMap();
  const byCat = [...spentByCategory(txns, type).entries()].sort((a, b) => b[1] - a[1]);
  const total = byCat.reduce((s, [, v]) => s + v, 0);

  // Biggest 8 categories get their own slice; the rest are grouped as 其他.
  const top = byCat.slice(0, 8);
  const rest = byCat.slice(8).reduce((s, [, v]) => s + v, 0);
  const slices = top.map(([id, v], i) => ({ id, value: v, color: PALETTE[i % PALETTE.length] }));
  if (rest) slices.push({ id: null, value: rest, color: PALETTE[9] });

  const legend = slices
    .map((s) => {
      const c = s.id ? cats[s.id] : { icon: '…', name: '其他分類' };
      return `<div class="legend-row">
          <span class="dot" aria-hidden="true"><svg width="12" height="12"><circle cx="6" cy="6" r="6" fill="${s.color}"/></svg></span>
          <span class="name">${esc(c.icon)} ${esc(c.name)}</span>
          <span class="pct">${Math.round((s.value / total) * 100)}%</span>
          <span class="val">${money(s.value)}</span></div>`;
    })
    .join('');

  const typeToggle = `<div class="segmented narrow">
      <button data-action="stats-type" data-v="expense" aria-pressed="${type === 'expense'}">支出</button>
      <button data-action="stats-type" data-v="income" aria-pressed="${type === 'income'}">收入</button></div>`;

  const pie = total
    ? `<section class="card"><div class="donut-wrap">${donut(slices, { centerTop: money(total), centerBottom: type === 'expense' ? '本月支出' : '本月收入' })}</div>
        <div class="legend">${legend}</div></section>`
    : `<section class="card">${emptyState(type === 'expense' ? '這個月還沒有支出' : '這個月還沒有收入')}</section>`;

  // Daily spending (expenses only).
  const n = daysInMonth(state.month);
  const days = Array(n).fill(0);
  for (const t of txns) if (t.type === 'expense') days[Number(t.date.slice(8)) - 1] += t.amount;
  const isThisMonth = state.month === monthOf(todayStr());
  const todayIdx = isThisMonth ? Number(todayStr().slice(8)) - 1 : -1;
  const spentDays = isThisMonth ? todayIdx + 1 : n;
  const monthExpense = days.reduce((a, b) => a + b, 0);
  const peak = days.indexOf(Math.max(...days));
  const [, mm] = state.month.split('-').map(Number);
  const daily = monthExpense
    ? `<section class="card">
        <h2>每日支出</h2>
        ${dailyBars(days, { todayIndex: todayIdx })}
        <div class="daily-facts">
          <div><span class="muted small">花最多</span><strong>${mm}/${peak + 1}</strong><span class="small">${money(days[peak])} 元</span></div>
          <div><span class="muted small">平均每天</span><strong>${money(Math.round(monthExpense / spentDays))}</strong><span class="small">元</span></div>
          <div><span class="muted small">沒花錢</span><strong>${days.slice(0, spentDays).filter((d) => d === 0).length}</strong><span class="small">天</span></div>
        </div>
        <p class="hint">虛線是平均每天的花費${isThisMonth ? '，綠色是今天' : ''}。</p>
      </section>`
    : '';

  return `${monthBar()}${viewToggle()}${typeToggle}${pie}${type === 'expense' ? `${wasteStatsCard(txns)}${mealCard(txns)}` : ''}${daily}`;
}

// 非必要 in 統計: same view, month and card rule as the rest of the page (card spending excluded).
function wasteStatsCard(txns) {
  const expenses = txns.filter((t) => t.type === 'expense');
  const total = expenses.reduce((s, t) => s + t.amount, 0);
  const list = expenses.filter((t) => t.unnecessary);
  const waste = list.reduce((s, t) => s + t.amount, 0);
  const link = '<button class="link-btn" data-action="go" data-tab="waste">看每一筆 ›</button>';
  if (!waste) {
    return `<section class="card">
        <div class="section-head flush-head"><h2>非必要支出</h2>${link}</div>
        <p class="muted small">這個月還沒有標成非必要的支出。在明細按「非必要」就會算進來。</p>
      </section>`;
  }
  const cats = catMap();
  const byCat = [...spentByCategory(list).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = byCat[0][1];
  const people = state.view === 'all' || state.view === 'shared'
    ? paidBy(list).filter((p) => p.amount).map((p) => `<span class="bchip">${esc(p.name)} ${money(p.amount)}</span>`).join('')
    : '';
  const pct = total ? Math.round((waste / total) * 100) : 0;
  return `<section class="card">
      <div class="section-head flush-head"><h2>非必要支出</h2>${link}</div>
      <div class="budget-big">
        <div><div class="muted small">本月非必要</div><div class="big">${money(waste)}</div></div>
        <div class="right"><div class="muted small">佔本月支出</div><div class="big muted-num">${pct}%</div></div>
      </div>
      <svg class="hbar waste-share" width="100%" height="14" aria-hidden="true">
        <rect class="hbar-track" x="0" y="2" width="100%" height="10" rx="5"/>
        <rect class="hbar-fill waste" x="0" y="2" width="${Math.min(pct, 100)}%" height="10" rx="5"/>
      </svg>
      ${people ? `<div class="bchips">${people}</div>` : ''}
      ${byCat.map(([id, v]) => `
        <div class="hbar-row">
          <span class="hbar-label">${esc(cats[id]?.icon ?? '')} ${esc(cats[id]?.name ?? '未分類')}</span>
          <svg class="hbar" width="100%" height="14" aria-hidden="true"><rect class="hbar-fill waste" x="0" y="2" width="${((v / max) * 100).toFixed(1)}%" height="10" rx="5"/></svg>
          <span class="hbar-val">${money(v)}</span>
          <span class="hbar-pct">${Math.round((v / waste) * 100)}%</span>
        </div>`).join('')}
      <p class="hint">不含信用卡支出；刷卡的非必要支出可以在「看每一筆」裡看到。</p>
    </section>`;
}

// 餐飲 broken down by 餐別 (records without one show as 未分).
function mealCard(txns) {
  const food = txns.filter((t) => t.type === 'expense' && t.category_id === 1);
  if (!food.length) return '';
  const total = food.reduce((s, t) => s + t.amount, 0);
  const rows = [...MEALS, [null, '未分']]
    .map(([k, label]) => ({ label, value: food.filter((t) => (t.meal ?? null) === k).reduce((s, t) => s + t.amount, 0) }))
    .filter((r) => r.value > 0);
  const max = Math.max(...rows.map((r) => r.value));
  return `<section class="card">
      <h2>餐飲細分</h2>
      ${rows.map((r) => `
        <div class="hbar-row">
          <span class="hbar-label">${r.label}</span>
          <svg class="hbar" width="100%" height="14" aria-hidden="true"><rect class="hbar-fill" x="0" y="2" width="${((r.value / max) * 100).toFixed(1)}%" height="10" rx="5"/></svg>
          <span class="hbar-val">${money(r.value)}</span>
          <span class="hbar-pct">${Math.round((r.value / total) * 100)}%</span>
        </div>`).join('')}
    </section>`;
}

// ---------- 非必要支出 page ----------
async function loadWaste() {
  state.waste = await api(`/api/unnecessary?month=${state.month}`);
}

function wasteScreen() {
  const head = `
    <div class="month-bar">
      <button class="icon-btn" data-action="go" data-tab="home" aria-label="回首頁">‹</button>
      <div class="month">非必要支出</div>
      <span class="icon-spacer"></span>
    </div>${monthBar()}`;
  if (!state.waste || state.waste.month !== state.month) return `${head}<p class="muted center">載入中…</p>`;
  const list = state.waste.transactions;
  const total = list.reduce((s, t) => s + t.amount, 0);
  const prevTotal = state.waste.previous.reduce((s, p) => s + p.total, 0);
  const diff = total - prevTotal;
  const compare = prevTotal || total
    ? diff === 0 ? '跟上個月一樣' : diff < 0 ? `比上個月少 ${money(-diff)} 元 👍` : `比上個月多 ${money(diff)} 元`
    : '';
  const cats = catMap();
  const byCat = [...spentByCategory(list).entries()].sort((a, b) => b[1] - a[1]);
  const max = byCat.length ? byCat[0][1] : 1;
  return `
    ${head}
    <section class="summary" aria-label="本月非必要支出">
      <div class="nums">
        <div class="label">本月非必要支出</div>
        <div class="balance">${money(total)}<small>元</small></div>
        <div class="divider"></div>
        ${paidBy(list).map((p) => `<div class="row"><span>${esc(p.name)}</span><span>${money(p.amount)}</span></div>`).join('')}
        <div class="mood">${compare}</div>
      </div>
      ${capybara(!list.length ? 'relaxed' : diff > 0 ? 'worried' : 'ok', { size: 120, label: compare || '非必要支出' })}
    </section>
    ${byCat.length ? `<section class="card"><h2>分類</h2>${byCat.map(([id, v]) => `
        <div class="hbar-row">
          <span class="hbar-label">${esc(cats[id]?.icon ?? '')} ${esc(cats[id]?.name ?? '未分類')}</span>
          <svg class="hbar" width="100%" height="14" aria-hidden="true"><rect class="hbar-fill waste" x="0" y="2" width="${((v / max) * 100).toFixed(1)}%" height="10" rx="5"/></svg>
          <span class="hbar-val">${money(v)}</span>
          <span class="hbar-pct">${Math.round((v / total) * 100)}%</span>
        </div>`).join('')}</section>` : ''}
    <div class="section-head"><h2>每一筆</h2></div>
    ${list.length
      ? `<div class="records">${list.map((t) => listRow(t, cats)).join('')}</div>`
      : `<div class="records"><div class="empty">${capybara('relaxed', { size: 110 })}<p>這個月沒有非必要支出，很棒！在明細按「非必要」就會出現在這裡。</p></div></div>`}`;
}

async function toggleFlag(id) {
  const t = state.data?.transactions.find((x) => x.id === id) ?? state.waste?.transactions.find((x) => x.id === id);
  if (!t) return;
  const next = !t.unnecessary;
  try {
    await api('/api/transactions/flag', { method: 'POST', body: { id, unnecessary: next } });
    for (const list of [state.data?.transactions, state.waste?.transactions]) {
      const x = list?.find((r) => r.id === id);
      if (x) x.unnecessary = next;
    }
    if (currentRoute() === 'waste') await loadWaste();
    render();
    toast(next ? '已標成非必要' : '已取消非必要');
  } catch (e) {
    handleError(e);
  }
}

function exportCard() {
  const [y, m] = state.month.split('-').map(Number);
  const opt = (group, v, label, current) =>
    `<button data-action="${group}" data-v="${v}" aria-pressed="${current === v}">${label}</button>`;
  const f = state.exportFile;
  return `
    <section class="card">
      <h2>匯出資料</h2>
      <div class="field flush"><span>範圍</span><div class="segmented flush">
        ${opt('export-range', 'month', `${m} 月`, state.exportRange)}${opt('export-range', 'year', `${y} 年`, state.exportRange)}${opt('export-range', 'all', '全部', state.exportRange)}
      </div></div>
      <div class="field"><span>誰的</span><div class="segmented flush">
        ${opt('export-who', 'mine', '我的', state.exportWho)}${opt('export-who', 'all', '兩人全部', state.exportWho)}
      </div></div>
      ${f
        ? `<p class="ok-line">檔案準備好了：${esc(f.name)}（${f.count} 筆）</p>
           <button class="btn primary" data-action="export-share">儲存或分享檔案</button>`
        : '<button class="btn primary" data-action="export-prepare">匯出 CSV</button>'}
      <p class="hint">可以用 Excel、Numbers 或 Google 試算表打開，中文不會變亂碼。</p>
    </section>`;
}

function settingsScreen() {
  const exp = new Date(state.me.expiresAt * 1000).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });
  return `
    <div class="month-bar"><div class="month">設定</div></div>
    <section class="card">
      <h2>我的資料</h2>
      <label class="field"><span>名字（顯示在紀錄旁邊）</span>
        <input id="s-name" maxlength="20" value="${esc(state.me.name)}"></label>
      <button class="btn" data-action="save-name">儲存名字</button>
      <dl class="info spaced">
        <dt>Google 帳號</dt><dd>${esc(state.me.email)}</dd>
        <dt>登入有效到</dt><dd>${exp}</dd>
      </dl>
      <p class="hint">每次打開記帳本都會自動延長一年。</p>
    </section>
    <section class="card">
      <h2>通知</h2>
      <div id="push-body"><p class="muted small">載入中…</p></div>
    </section>
    <section class="card">
      <h2>固定支出</h2>
      <p class="hint">房租、訂閱這類每月固定的花費。到了日期，打開記帳本時會問你要不要記下來。</p>
      <button class="btn" data-action="manage-recurring">管理固定支出</button>
    </section>
    ${exportCard()}
    <section class="card">
      <h2>分類</h2>
      <p class="hint">新增、改名、換圖示，或隱藏用不到的分類。兩個人共用同一套分類。</p>
      <button class="btn" data-action="manage-categories">管理分類</button>
    </section>
    <section class="card">
      <h2>登入</h2>
      <button class="btn" data-action="logout">登出這支裝置</button>
      <button class="btn danger" data-action="logout-all">登出所有裝置</button>
      <p class="hint">手機遺失時，可以用另一支手機按「登出所有裝置」，或在電腦開啟 <a href="/setup">設定頁</a>。</p>
    </section>
    <p class="foot">目前開啟方式：${isStandalone() ? '主畫面 App' : '瀏覽器'} · 記帳本 1.5</p>`;
}

const extras = createExtras({
  data: () => state.data,
  toast: (m) => toast(m),
  rerender: () => render(),
  onAuthError: () => showLogin(),
  // From the shopping list: open the expense sheet with the item name filled in (category 購物).
  recordExpense: ({ note }) =>
    openEntry({ type: 'expense', preset: { note, category_id: 3 }, categories: state.data.categories, cards: myCards(), onDone: afterEntry }),
});

function render() {
  const route = currentRoute();
  const tab = SUB_ROUTES.includes(route) ? 'home' : route;
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  const html = route === 'cards'
    ? cardsUI.screen()
    : EXTRA_ROUTES.includes(route)
      ? extras.screen(route)
      : { home: homeScreen, list: listScreen, stats: statsScreen, budget: budgetScreen, settings: settingsScreen, waste: wasteScreen }[route]();
  if (route !== 'budget') state.editingBudget = false;
  $('screen').dataset.route = route; // lets the theme style one screen (e.g. hills on home)
  $('screen').innerHTML = html;
  if (route === 'settings') notifyCard.render();
}

const notifyCard = createNotifyCard({ toast: (m) => toast(m) });

// Loads whatever the current screen needs, then draws it.
async function refreshRoute() {
  const route = currentRoute();
  try {
    if (route === 'cards') {
      render(); // shows 載入中 until the cards arrive
      await Promise.all([cardsUI.load(), state.data ? null : loadLedger()]);
    } else if (EXTRA_ROUTES.includes(route)) {
      render(); // shows 載入中 until the list arrives
      await extras.load(route);
    } else if (route === 'waste') {
      render();
      await Promise.all([loadWaste(), loadLedger()]);
    } else {
      await loadLedger();
    }
    render();
    maybeRemind();
  } catch (e) {
    handleError(e);
  }
}

async function saveBudget() {
  const err = (msg) => ($('b-error').textContent = msg);
  const num = (v) => (v.trim() === '' ? null : Number(v.trim()));
  const total = num($('b-total').value);
  if (total !== null && (!Number.isInteger(total) || total <= 0)) return err('總預算要是正整數');
  const categories = {};
  for (const input of document.querySelectorAll('[data-cat]')) {
    const v = num(input.value);
    if (v === null) continue;
    if (!Number.isInteger(v) || v <= 0) return err('分類預算要是正整數');
    categories[input.dataset.cat] = v;
  }
  try {
    await api('/api/budgets', { method: 'PUT', body: { total, categories } });
    state.editingBudget = false;
    await loadLedger();
    render();
    toast('預算已儲存');
  } catch (e) {
    if (e.status === 401) return showLogin();
    err(e.message);
  }
}

// ---------- actions ----------
async function changeMonth(delta) {
  state.month = shiftMonth(state.month, delta);
  try {
    await Promise.all([loadLedger(), currentRoute() === 'waste' ? loadWaste() : null]);
    render();
  } catch (e) {
    handleError(e);
  }
}

const myCards = () => (state.data?.cards ?? []).filter((c) => c.mine);

function openRecord(id) {
  const t = state.data.transactions.find((x) => x.id === id);
  if (t) openTxn(t);
}

function openTxn(t) {
  if (!t.mine) return toast('對方的帳只能看，不能修改');
  openEntry({ txn: t, categories: state.data.categories, cards: myCards(), onDone: afterEntry });
}

const cardsUI = createCards({
  data: () => state.data,
  toast: (m) => toast(m),
  rerender: () => render(),
  onAuthError: () => showLogin(),
  openRecord: (t) => openTxn(t),
  // Cards were added or edited: refresh the names used in the payment picker and record labels.
  onCardsChanged: () => loadLedger().then(render).catch(handleError),
});

async function afterEntry({ action, txn }) {
  if (action === 'logged-out') return showLogin();
  if (txn && action !== 'deleted') state.month = monthOf(txn.date);
  if (action !== 'deleted' && state.view === 'partner') state.view = 'mine';
  // Saved something that isn't shared while looking at 共同: show it where it now lives.
  if (action !== 'deleted' && state.view === 'shared' && txn && !txn.shared) state.view = 'mine';
  try {
    await loadLedger();
    if (currentRoute() === 'cards') await cardsUI.load();
    if (currentRoute() === 'waste') await loadWaste();
    render();
  } catch (e) {
    return handleError(e);
  }
  toast({ created: '記好了！', updated: '已更新', deleted: '已刪除' }[action]);
}

async function saveName() {
  const name = $('s-name').value.trim();
  if (!name) return toast('請輸入名字');
  try {
    const r = await api('/api/me', { method: 'PATCH', body: { name } });
    state.me.name = r.name;
    await loadLedger();
    render();
    toast('名字已更新');
  } catch (e) {
    handleError(e);
  }
}

async function logout(all) {
  if (all && !confirm('確定要登出所有裝置嗎？每支手機都需要重新登入。')) return;
  try {
    const r = await api(all ? '/api/logout-all' : '/api/logout', { method: 'POST' });
    showLogin(all ? `已登出 ${r.count} 個裝置。` : '已登出這支裝置。', 'ok');
  } catch (e) {
    handleError(e);
  }
}

document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.tabbar button');
  if (tabBtn) {
    location.hash = tabBtn.dataset.tab;
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el || !$('app-view').contains(el)) return;
  const a = el.dataset.action;
  if (a === 'prev-month') changeMonth(-1);
  else if (a === 'next-month') changeMonth(1);
  else if (a === 'view') { state.view = el.dataset.v; render(); }
  else if (a === 'shared-only') { state.sharedOnly = !state.sharedOnly; render(); }
  else if (a === 'add')
    openEntry({
      type: el.dataset.type,
      preset: state.view === 'shared' ? { shared: true } : null,
      cards: myCards(),
      categories: state.data.categories,
      onDone: afterEntry,
    });
  else if (a === 'open-record') openRecord(Number(el.dataset.id));
  else if (a === 'go') location.hash = el.dataset.tab;
  else if (/^(shop|todo|msg)-/.test(a)) extras.act(a, el);
  else if (/^card-/.test(a)) cardsUI.act(a, el);
  else if (a === 'flag') toggleFlag(Number(el.dataset.id));
  else if (/^push-/.test(a)) notifyCard.act(a);
  else if (a === 'export-range') { state.exportRange = el.dataset.v; state.exportFile = null; render(); }
  else if (a === 'export-who') { state.exportWho = el.dataset.v; state.exportFile = null; render(); }
  else if (a === 'export-prepare') prepareExport();
  else if (a === 'export-share') shareExport();
  else if (a === 'manage-recurring')
    openRecurringManager({ categories: state.data.categories, people: state.data.people, toast, onChange: () => {} });
  else if (a === 'stats-type') { state.statsType = el.dataset.v; render(); }
  else if (a === 'edit-budget') { state.editingBudget = true; render(); window.scrollTo(0, 0); }
  else if (a === 'cancel-budget') { state.editingBudget = false; render(); }
  else if (a === 'save-budget') saveBudget();
  else if (a === 'manage-categories') openCategories({ categories: state.data.categories, onChange: async () => { await loadLedger(); render(); return state.data.categories; } });
  else if (a === 'save-name') saveName();
  else if (a === 'logout') logout(false);
  else if (a === 'logout-all') logout(true);
});

// Notification type switches in settings.
document.addEventListener('change', (e) => {
  const key = e.target.dataset?.pref;
  if (key) notifyCard.setPref(key, e.target.checked);
});

// Budget inputs accept digits only.
document.addEventListener('input', (e) => {
  if (e.target.id === 'b-total' || e.target.dataset?.cat) {
    const digits = e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
    if (digits !== e.target.value) e.target.value = digits;
  }
});

window.addEventListener('hashchange', () => {
  // Leaving a screen closes any open sheet.
  $('sheet').hidden = true;
  $('sheet').innerHTML = '';
  document.body.style.overflow = '';
  if (!$('app-view').hidden) {
    window.scrollTo(0, 0);
    refreshRoute();
  }
});

// Enter adds an item. Skipped while a Chinese input method is still choosing characters.
document.addEventListener('keydown', (e) => {
  const action = e.target.dataset?.enter;
  if (e.key !== 'Enter' || !action || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  extras.act(action, e.target);
});

// ---------- self-update ----------
// iPhone keeps a home-screen app paused in memory, so returning to it never loads new code.
// Each deploy writes /version.json; if it changed since this page loaded, reload once.
let loadedVersion = null;
async function fetchVersion() {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    return r.ok ? (await r.json()).v : null;
  } catch {
    return null;
  }
}
fetchVersion().then((v) => (loadedVersion = v));

async function reloadIfUpdated() {
  const v = await fetchVersion();
  if (!v || !loadedVersion || v === loadedVersion) return false;
  const busy = !$('sheet').hidden || (document.activeElement?.matches?.('input, textarea') && document.activeElement.value);
  if (busy) return false;
  location.reload();
  return true;
}

// Coming back to the app: pick up what the other person changed, unless you're mid-typing.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && (await reloadIfUpdated())) return;
  if (document.visibilityState === 'visible') {
    clearBadge();
    state.reminderShown = false; // coming back counts as opening the app again
  }
  if (document.visibilityState !== 'visible' || $('app-view').hidden || !$('sheet').hidden) return;
  const typing = document.activeElement?.matches?.('input, textarea') && document.activeElement.value;
  if (!typing) refreshRoute();
});

// ---------- login ----------
function setLoginMessage(text, kind = 'error') {
  const el = $('login-message');
  el.textContent = text || '';
  el.dataset.kind = kind;
  el.hidden = !text;
}

function showLogin(message = '', kind = 'error') {
  state.me = null;
  state.data = null;
  $('login-capy').innerHTML = capybara('relaxed', { size: 170, label: '泡溫泉的水豚' });
  setLoginMessage(message, kind);
  showOnly('login-view');
}

async function login() {
  setLoginMessage('');
  if (!passkeysSupported()) return setLoginMessage('這個瀏覽器不支援 Face ID 登入，請改用 Google 登入。');
  const btn = $('login-btn');
  btn.disabled = true;
  try {
    const options = await api('/api/login/options', { method: 'POST' });
    const credential = await getPasskey(options);
    await api('/api/login/verify', { method: 'POST', body: credential });
    await start();
  } catch (e) {
    setLoginMessage(e instanceof DOMException ? passkeyErrorMessage(e, 'login') : e.message);
  } finally {
    btn.disabled = false;
  }
}
$('login-btn').addEventListener('click', login);

// Tapping a notification opens its screen (e.g. /#board).
registerServiceWorker((url) => {
  const hash = new URL(url, location.origin).hash;
  if (hash && hash !== location.hash) location.hash = hash;
  else refreshRoute();
});
clearBadge();

// ---------- start ----------
async function start() {
  try {
    await loadMe();
    await loadLedger();
  } catch (e) {
    if (e.status === 401) return showLogin();
    showOnly('loading-view');
    $('loading-view').innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    return;
  }
  showOnly('app-view');
  if (SUB_ROUTES.includes(currentRoute())) await refreshRoute();
  else {
    render();
    maybeRemind();
  }
}

start();
