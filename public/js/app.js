import { api, getPasskey, isStandalone, passkeyErrorMessage, passkeysSupported } from './passkey.js';
import { capybara } from './capybara.js';
import { openEntry } from './entry.js';
import { dayHeading, esc, money, monthLabel, monthOf, shiftMonth, shortDay, todayStr } from './format.js';

const $ = (id) => document.getElementById(id);
const TABS = ['home', 'list', 'stats', 'budget', 'settings'];

const state = {
  me: null,            // { name, email, expiresAt }
  month: monthOf(todayStr()),
  view: 'mine',        // 'mine' | 'partner' | 'all'
  sharedOnly: false,
  data: null,          // /api/ledger response for state.month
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
  state.data = await api(`/api/ledger?month=${state.month}`);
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
  return all;
}

function totals(txns) {
  let income = 0, expense = 0;
  for (const t of txns) t.type === 'income' ? (income += t.amount) : (expense += t.amount);
  return { income, expense, balance: income - expense };
}

// Phase 2: the capybara follows the month's balance. Phase 3 switches it to the budget.
function mood(txns, { income, expense, balance }) {
  if (txns.length === 0) return ['sleeping', '這個月還沒有紀錄，水豚在睡午覺'];
  if (balance < 0) return ['worried', '花得比賺的多，水豚坐在岸邊發呆'];
  if (income > 0 && expense > income * 0.8) return ['ok', '溫泉水變少了，花費快追上收入'];
  return ['relaxed', '悠哉泡溫泉中，結餘很充足'];
}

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
  return `<div class="segmented">${b('mine', '我的')}${b('partner', p ? p.name : '對方', !p)}${b('all', '兩人合計')}</div>`;
}

function recordRow(t, cats) {
  const c = cats[t.category_id] ?? { icon: '❔', name: '未分類' };
  const sign = t.type === 'expense' ? '-' : '+';
  const who = state.view === 'mine' ? '' : ` · ${esc(nameOf(t.user_id))}`;
  return `
    <button class="record" data-action="open-record" data-id="${t.id}">
      <span class="ico" aria-hidden="true">${esc(c.icon)}</span>
      <span class="body">
        <span class="title">${esc(t.note || c.name)}</span>
        <span class="meta">${esc(c.name)} · ${shortDay(t.date)}${who}${t.shared ? '<span class="tag">共同</span>' : ''}</span>
      </span>
      <span class="amt ${t.type}">${sign}${money(t.amount)}</span>
    </button>`;
}

const emptyState = (text) => `<div class="empty">${capybara('sleeping', { size: 120 })}<p>${text}</p></div>`;

// ---------- screens ----------
function homeScreen() {
  const txns = visible();
  const sum = totals(txns);
  const [m, moodText] = mood(txns, sum);
  const cats = catMap();
  const recent = txns.slice(0, 5);
  return `
    ${monthBar()}
    ${viewToggle()}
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
    </section>
    <div class="add-row">
      <button class="add-btn expense" data-action="add" data-type="expense">－ 支出</button>
      <button class="add-btn income" data-action="add" data-type="income">＋ 收入</button>
    </div>
    <div class="section-head"><h2>最近紀錄</h2>${txns.length > 5 ? '<button class="link-btn" data-action="go" data-tab="list">看全部 ›</button>' : ''}</div>
    ${recent.length ? `<div class="records">${recent.map((t) => recordRow(t, cats)).join('')}</div>` : `<div class="records">${emptyState('按上面的按鈕記第一筆帳吧')}</div>`}`;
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
  const groups = [...byDay.entries()]
    .map(([date, list]) => {
      const s = totals(list);
      const parts = [s.expense && `支出 ${money(s.expense)}`, s.income && `收入 ${money(s.income)}`].filter(Boolean).join(' · ');
      return `<div class="day-head"><span>${dayHeading(date)}</span><span>${parts}</span></div>
              <div class="records">${list.map((t) => recordRow(t, cats)).join('')}</div>`;
    })
    .join('');
  return `
    ${monthBar()}
    ${viewToggle()}
    <div class="chips"><button class="chip" data-action="shared-only" aria-pressed="${state.sharedOnly}">只看共同支出</button></div>
    ${groups || `<div class="records">${emptyState(state.sharedOnly ? '這個月沒有共同支出' : '這個月還沒有紀錄')}</div>`}`;
}

const soonScreen = (title, text) => `
  <div class="month-bar"><div class="month">${title}</div></div>
  <section class="card soon">${capybara('sleeping', { size: 150 })}<h2>即將推出</h2><p class="muted">${text}</p></section>`;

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
      <h2>登入</h2>
      <button class="btn" data-action="logout">登出這支裝置</button>
      <button class="btn danger" data-action="logout-all">登出所有裝置</button>
      <p class="hint">手機遺失時，可以用另一支手機按「登出所有裝置」，或在電腦開啟 <a href="/setup">設定頁</a>。</p>
    </section>
    <p class="foot">目前開啟方式：${isStandalone() ? '主畫面 App' : '瀏覽器'} · 第二階段</p>`;
}

function render() {
  const tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  const html = {
    home: homeScreen,
    list: listScreen,
    stats: () => soonScreen('統計', '支出趨勢和分類圓餅圖，會在下一階段推出。'),
    budget: () => soonScreen('預算', '每月預算和分類預算，會在下一階段推出。到時候水豚會跟著預算泡溫泉。'),
    settings: settingsScreen,
  }[tab]();
  $('screen').innerHTML = html;
}

// ---------- actions ----------
async function changeMonth(delta) {
  state.month = shiftMonth(state.month, delta);
  try {
    await loadLedger();
    render();
  } catch (e) {
    handleError(e);
  }
}

function openRecord(id) {
  const t = state.data.transactions.find((x) => x.id === id);
  if (!t) return;
  if (!t.mine) return toast('對方的帳只能看，不能修改');
  openEntry({ txn: t, categories: state.data.categories, onDone: afterEntry });
}

async function afterEntry({ action, txn }) {
  if (action === 'logged-out') return showLogin();
  if (txn && action !== 'deleted') state.month = monthOf(txn.date);
  if (action !== 'deleted' && state.view === 'partner') state.view = 'mine';
  try {
    await loadLedger();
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
  else if (a === 'add') openEntry({ type: el.dataset.type, categories: state.data.categories, onDone: afterEntry });
  else if (a === 'open-record') openRecord(Number(el.dataset.id));
  else if (a === 'go') location.hash = el.dataset.tab;
  else if (a === 'save-name') saveName();
  else if (a === 'logout') logout(false);
  else if (a === 'logout-all') logout(true);
});

window.addEventListener('hashchange', () => {
  if (!$('app-view').hidden) {
    render();
    window.scrollTo(0, 0);
  }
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
  render();
}

start();
