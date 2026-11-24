// Credit card screen (#cards) and the card manager sheet.
import { api } from './passkey.js';
import { esc, money, shortDay, todayStr } from './format.js';

const $ = (id) => document.getElementById(id);
const md = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const COLORS = [
  ['brown', '咖啡'], ['coral', '珊瑚'], ['mint', '薄荷'], ['blue', '藍'],
  ['purple', '紫'], ['yuzu', '柚子'], ['pink', '粉'], ['gray', '灰'],
];

function bar(ratio) {
  const pct = Math.min(Math.max(ratio, 0), 1) * 100;
  const state = ratio > 1 ? ' over' : ratio >= 0.8 ? ' warn' : '';
  const x = Math.min(Math.max(pct, 3), 97);
  return `<svg class="bbar${state}" width="100%" height="24" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ratio * 100)}">
      <rect class="bbar-track" x="0" y="7" width="100%" height="10" rx="5"/>
      <rect class="bbar-fill" x="0" y="7" width="${pct.toFixed(1)}%" height="10" rx="5"/>
      <circle class="bbar-yuzu" cx="${x.toFixed(1)}%" cy="12" r="8"/>
      <circle class="bbar-leaf" cx="${(x + 1.2).toFixed(1)}%" cy="4.5" r="2.6"/></svg>`;
}

// ctx: { data(), toast(msg), rerender(), onAuthError(), openRecord(txn) }
export function createCards(ctx) {
  const s = { cards: null, who: 'mine', expanded: new Set() };
  const people = () => ctx.data()?.people ?? [];
  const partner = () => people().find((p) => !p.me);

  async function load() {
    try {
      s.cards = (await api(`/api/cards?today=${todayStr()}`)).cards;
    } catch (e) {
      if (e.status === 401) return ctx.onAuthError();
      ctx.toast(e.message);
      s.cards = s.cards ?? [];
    }
  }

  function recordRows(list) {
    const cats = Object.fromEntries((ctx.data()?.categories ?? []).map((c) => [c.id, c]));
    if (!list.length) return '<p class="muted small center">這期還沒有消費</p>';
    return `<div class="records">${list
      .map((t) => {
        const c = cats[t.category_id] ?? { icon: '❔', name: '未分類' };
        return `<button class="record" data-action="card-record" data-id="${t.id}">
          <span class="ico" aria-hidden="true">${esc(c.icon)}</span>
          <span class="body"><span class="title">${esc(t.note || c.name)}</span>
            <span class="meta">${esc(c.name)} · ${shortDay(t.date)}</span></span>
          <span class="amt ${t.type}">${t.type === 'expense' ? '-' : '+'}${money(t.amount)}</span></button>`;
      })
      .join('')}</div>`;
  }

  function cardBlock(c) {
    const cur = c.current;
    const prev = c.previous;
    const open = s.expanded.has(c.id);
    const over = c.budget && cur.spent > c.budget;
    return `
      <section class="card-wrap">
        <div class="ccard card-${esc(c.color)}">
          <div class="ccard-top"><span class="ccard-name">${esc(c.name)}</span><span class="ccard-num">${c.last4 ? `•••• ${esc(c.last4)}` : ''}</span></div>
          <div class="ccard-label">本期 ${md(cur.start)} – ${md(cur.end)}${c.statement_day ? '' : '（整個月）'}</div>
          <div class="ccard-amt">${money(cur.spent)}<small> 元${c.budget ? ` / 預算 ${money(c.budget)}` : ''}</small></div>
        </div>
        ${c.budget ? `${bar(cur.spent / c.budget)}<p class="small center ${over ? 'over-text' : 'muted'}">${over ? `超過預算 ${money(cur.spent - c.budget)} 元` : `還剩 ${money(c.budget - cur.spent)} 元`}</p>` : ''}
        <div class="bill-row">
          <div>
            <div class="small muted">上期帳單（${md(prev.start)} – ${md(prev.end)}）</div>
            <div><strong>${money(prev.spent)}</strong> 元${prev.due ? ` · 繳款日 ${md(prev.due)}` : ''}</div>
          </div>
          ${prev.spent
            ? c.mine
              ? `<button class="chip" data-action="card-paid" data-id="${c.id}" data-end="${prev.end}" aria-pressed="${prev.paid}">${prev.paid ? '已繳款 ✓' : '標記已繳款'}</button>`
              : `<span class="small ${prev.paid ? 'ok-text' : 'muted'}">${prev.paid ? '已繳款 ✓' : '尚未標記繳款'}</span>`
            : ''}
        </div>
        <button class="link-btn" data-action="card-expand" data-id="${c.id}">${open ? '收起' : `看本期消費（${cur.transactions.length} 筆）`}</button>
        ${open ? recordRows(cur.transactions) : ''}
      </section>`;
  }

  function screen() {
    const header = `
      <div class="month-bar">
        <button class="icon-btn" data-action="go" data-tab="home" aria-label="回首頁">‹</button>
        <div class="month">信用卡</div>
        <span class="icon-spacer"></span>
      </div>`;
    if (!s.cards) return `${header}<p class="muted center">載入中…</p>`;
    const p = partner();
    const toggle = `<div class="segmented">
        <button data-action="card-who" data-v="mine" aria-pressed="${s.who === 'mine'}">我的</button>
        <button data-action="card-who" data-v="partner" aria-pressed="${s.who === 'partner'}" ${p ? '' : 'disabled'}>${esc(p?.name ?? '對方')}</button>
      </div>`;
    const list = s.cards.filter((c) => !c.archived && (s.who === 'mine' ? c.mine : !c.mine));
    const body = list.length
      ? list.map(cardBlock).join('')
      : `<section class="card soon"><p class="muted">${s.who === 'mine' ? '還沒有信用卡，新增一張吧' : `${esc(p?.name ?? '對方')}還沒有新增信用卡`}</p></section>`;
    return `
      ${header}${toggle}
      ${s.who === 'partner' ? `<p class="muted small center">${esc(p?.name ?? '對方')}的信用卡，只能看</p>` : ''}
      ${body}
      ${s.who === 'mine' ? '<button class="btn primary" data-action="card-manage">管理信用卡</button>' : ''}
      <p class="hint">記帳時選「付款方式」就會算進這張卡。繳卡費時按「標記已繳款」就好，不用再記一筆支出，以免重複計算。</p>`;
  }

  // ---------- manager sheet ----------
  function openManager() {
    const m = { editing: null, error: '', busy: false };
    const sheet = $('sheet');
    const mine = () => (s.cards ?? []).filter((c) => c.mine);
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    const dayOptions = (v) => `<option value="">未設定</option>${Array.from({ length: 31 }, (_, i) => i + 1)
      .map((d) => `<option value="${d}" ${d === v ? 'selected' : ''}>每月 ${d} 號</option>`).join('')}`;

    function listView() {
      return `
        <div class="sheet-head"><h2>管理信用卡</h2><button class="icon-btn" data-m="close" aria-label="關閉">✕</button></div>
        ${mine().length ? `<div class="records">${mine().map((c) => `
          <button class="record" data-m="edit" data-id="${c.id}">
            <span class="ico swatch card-${esc(c.color)}" aria-hidden="true"></span>
            <span class="body"><span class="title">${esc(c.name)}${c.last4 ? ` · ${esc(c.last4)}` : ''}${c.archived ? '<span class="tag">已停用</span>' : ''}</span>
              <span class="meta">${c.statement_day ? `結帳日 ${c.statement_day} 號` : '照整個月計算'}${c.budget ? ` · 預算 ${money(c.budget)}` : ''}</span></span>
            <span class="muted" aria-hidden="true">›</span></button>`).join('')}</div>` : '<p class="muted center">還沒有信用卡</p>'}
        <button class="btn primary" data-m="new">＋ 新增信用卡</button>
        <p class="hint">只會記你取的名字和末四碼，不會存完整卡號。</p>`;
    }

    function editView() {
      const c = m.editing;
      return `
        <div class="sheet-head"><h2>${c.id ? '編輯信用卡' : '新增信用卡'}</h2><button class="icon-btn" data-m="back" aria-label="返回">‹</button></div>
        <div class="form-row">
          <label class="field flush"><span>名稱</span><input class="input" id="c-name" maxlength="20" placeholder="例如：國泰 CUBE" value="${esc(c.name)}"></label>
          <label class="field flush narrow-field"><span>末四碼（可不填）</span><input class="input" id="c-last4" inputmode="numeric" maxlength="4" placeholder="1234" value="${esc(c.last4)}"></label>
        </div>
        <div class="field"><span>顏色</span><div class="swatches">${COLORS.map(([k, label]) =>
          `<button class="swatch-btn card-${k}" data-m="color" data-v="${k}" aria-pressed="${c.color === k}" aria-label="${label}"></button>`).join('')}</div></div>
        <div class="form-row">
          <label class="field"><span>結帳日</span><select class="input" id="c-stmt">${dayOptions(c.statement_day)}</select></label>
          <label class="field"><span>繳款日</span><select class="input" id="c-due">${dayOptions(c.due_day)}</select></label>
        </div>
        <label class="field"><span>每期預算（可不填）</span><input class="input" id="c-budget" inputmode="numeric" placeholder="例如：15000" value="${c.budget ?? ''}"></label>
        <p class="hint">有填結帳日，預算就照帳單週期算（例如 15 號結帳：上月 16 號到本月 15 號）；沒填就照每月 1 號到月底。</p>
        <p class="form-error">${esc(m.error)}</p>
        <button class="btn primary" data-m="save" ${m.busy ? 'disabled' : ''}>${c.id ? '儲存' : '新增'}</button>
        ${c.id ? `<button class="btn" data-m="archive" ${m.busy ? 'disabled' : ''}>${c.archived ? '重新啟用' : '停用這張卡'}</button>
        <button class="btn danger" data-m="delete" ${m.busy ? 'disabled' : ''}>刪除</button>` : ''}`;
    }

    const render = () => {
      sheet.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="管理信用卡">${m.editing ? editView() : listView()}</div>`;
    };

    function readForm() {
      const c = m.editing;
      c.name = $('c-name')?.value ?? c.name;
      c.last4 = $('c-last4')?.value ?? c.last4;
      const num = (v) => (v === '' || v === undefined ? null : Number(v));
      c.statement_day = $('c-stmt') ? num($('c-stmt').value) : c.statement_day;
      c.due_day = $('c-due') ? num($('c-due').value) : c.due_day;
      c.budget = $('c-budget') ? num($('c-budget').value.replace(/\D/g, '')) : c.budget;
    }

    async function submit(fn) {
      m.busy = true; m.error = ''; render();
      try {
        await fn();
        await load();
        m.editing = null;
        ctx.onCardsChanged();
      } catch (e) {
        m.error = e.message;
      }
      m.busy = false; render();
    }

    sheet.onclick = (e) => {
      if (e.target === sheet) return close();
      const el = e.target.closest('[data-m]');
      if (!el) return;
      const act = el.dataset.m;
      if (act === 'close') return close();
      if (m.editing) readForm();
      if (act === 'new') { m.editing = { id: null, name: '', last4: '', color: 'brown', statement_day: null, due_day: null, budget: null, archived: false }; m.error = ''; render(); }
      else if (act === 'edit') { m.editing = { ...mine().find((c) => c.id === Number(el.dataset.id)) }; m.error = ''; render(); }
      else if (act === 'back') { m.editing = null; render(); }
      else if (act === 'color') { m.editing.color = el.dataset.v; render(); }
      else if (act === 'save') {
        const c = m.editing;
        if (!c.name.trim()) { m.error = '請輸入卡片名稱'; return render(); }
        if (c.last4 && !/^\d{4}$/.test(c.last4)) { m.error = '末四碼要是 4 個數字，或留空'; return render(); }
        const body = { name: c.name.trim(), last4: c.last4, color: c.color, statement_day: c.statement_day, due_day: c.due_day, budget: c.budget || null };
        submit(() => (c.id ? api(`/api/cards/${c.id}`, { method: 'PATCH', body }) : api('/api/cards', { method: 'POST', body })));
      } else if (act === 'archive') {
        submit(() => api(`/api/cards/${m.editing.id}`, { method: 'PATCH', body: { archived: !m.editing.archived } }));
      } else if (act === 'delete') {
        if (!confirm(`要刪除「${m.editing.name}」嗎？`)) return;
        submit(() => api(`/api/cards/${m.editing.id}`, { method: 'DELETE' }));
      }
    };
    sheet.oninput = (e) => {
      if (e.target.id === 'c-last4' || e.target.id === 'c-budget') {
        const digits = e.target.value.replace(/\D/g, '');
        if (digits !== e.target.value) e.target.value = digits;
      }
    };
    render();
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  // ---------- actions ----------
  async function act(action, el) {
    const id = Number(el.dataset.id);
    if (action === 'card-who') { s.who = el.dataset.v; ctx.rerender(); }
    else if (action === 'card-expand') { s.expanded.has(id) ? s.expanded.delete(id) : s.expanded.add(id); ctx.rerender(); }
    else if (action === 'card-manage') openManager();
    else if (action === 'card-record') {
      const t = s.cards.flatMap((c) => [...(c.current?.transactions ?? []), ...(c.previous?.transactions ?? [])]).find((x) => x.id === id);
      if (t) ctx.openRecord(t);
    } else if (action === 'card-paid') {
      try {
        await api('/api/cards/paid', { method: 'POST', body: { card_id: id, cycle_end: el.dataset.end, paid: el.getAttribute('aria-pressed') !== 'true' } });
        await load();
        ctx.rerender();
      } catch (e) {
        if (e.status === 401) return ctx.onAuthError();
        ctx.toast(e.message);
      }
    }
  }

  return { load, screen, act };
}
