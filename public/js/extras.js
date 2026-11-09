// Shopping list, to-dos and message board screens.
import { api } from './passkey.js';
import { capybara } from './capybara.js';
import { dueLabel, esc, timeLabel, todayStr } from './format.js';
import { STICKERS, sticker } from './stickers.js';

export const EXTRA_ROUTES = ['shopping', 'todos', 'board'];

const $ = (id) => document.getElementById(id);

// ctx: { data(), toast(msg), rerender(), onAuthError(), recordExpense({ note }) }
export function createExtras(ctx) {
  const s = {
    shopping: null,
    todos: null,
    messages: null,
    newSince: 0,          // messages after this id are marked 新 on this visit
    assignee: null,
    busy: false,
  };

  const people = () => ctx.data()?.people ?? [];
  const nameOf = (id) => people().find((p) => p.id === id)?.name ?? '';
  const meId = () => people().find((p) => p.me)?.id;

  async function call(fn) {
    try {
      return await fn();
    } catch (e) {
      if (e.status === 401) ctx.onAuthError();
      else ctx.toast(e.message);
      throw e;
    }
  }

  // ---------- loading ----------
  async function load(route) {
    if (route === 'shopping') s.shopping = (await call(() => api('/api/shopping'))).items;
    if (route === 'todos') s.todos = (await call(() => api('/api/todos'))).todos;
    if (route === 'board') {
      const r = await call(() => api('/api/messages'));
      s.messages = r.messages;
      s.newSince = r.last_read_id;
      const newest = r.messages[0]?.id ?? 0;
      if (newest > r.last_read_id) {
        await call(() => api('/api/messages/read', { method: 'POST', body: { last_id: newest } }));
        const counts = ctx.data()?.counts;
        if (counts) counts.unread = 0;
      }
    }
  }

  const header = (title) => `
    <div class="month-bar">
      <button class="icon-btn" data-action="go" data-tab="home" aria-label="回首頁">‹</button>
      <div class="month">${title}</div>
      <span class="icon-spacer"></span>
    </div>`;

  const check = (done, action, id, label) =>
    `<button class="check" data-action="${action}" data-id="${id}" aria-pressed="${done}" aria-label="${label}"></button>`;

  // ---------- shopping ----------
  function shoppingScreen() {
    if (!s.shopping) return `${header('購物清單')}<p class="muted center">載入中…</p>`;
    const open = s.shopping.filter((i) => !i.done);
    const done = s.shopping.filter((i) => i.done);
    const row = (i) => `
      <div class="item${i.done ? ' done' : ''}">
        ${check(i.done, 'shop-toggle', i.id, i.done ? '改回還沒買' : '標記為買好了')}
        <div class="body"><div class="title">${esc(i.text)}</div>
          <div class="meta">${i.note ? `${esc(i.note)} · ` : ''}${esc(nameOf(i.added_by))} 加的</div></div>
        <button class="del" data-action="shop-del" data-id="${i.id}" aria-label="刪除 ${esc(i.text)}">✕</button>
      </div>`;
    return `
      ${header('購物清單')}
      <section class="card add-form">
        <input class="input" id="sh-text" maxlength="40" placeholder="要買什麼？" data-enter="shop-add" enterkeyhint="done">
        <div class="add-line">
          <input class="input" id="sh-note" maxlength="40" placeholder="數量或備註（可不填）" data-enter="shop-add" enterkeyhint="done">
          <button class="btn primary inline" data-action="shop-add">加入</button>
        </div>
      </section>
      ${open.length
        ? `<div class="records">${open.map(row).join('')}</div>`
        : `<div class="records">${empty('都買齊了！')}</div>`}
      ${done.length
        ? `<div class="section-head"><h2>已買（${done.length}）</h2><button class="link-btn" data-action="shop-clear">清除已買</button></div>
           <div class="records">${done.map(row).join('')}</div>`
        : ''}
      <p class="hint center">打勾時可以順便記成一筆支出。</p>`;
  }

  // ---------- to-dos ----------
  function todosScreen() {
    if (!s.todos) return `${header('待辦事項')}<p class="muted center">載入中…</p>`;
    if (!s.assignee || !people().some((p) => p.id === s.assignee)) s.assignee = meId();
    const open = s.todos.filter((t) => !t.done);
    const done = s.todos.filter((t) => t.done);
    const row = (t) => {
      const [due, overdue] = t.done ? [t.due_date.slice(5).replace('-', '/').replace(/^0/, ''), false] : dueLabel(t.due_date);
      return `
      <div class="item${t.done ? ' done' : ''}">
        ${check(t.done, 'todo-toggle', t.id, t.done ? '改回未完成' : '標記為完成')}
        <div class="body"><div class="title">${esc(t.text)}</div>
          <div class="meta"><span class="who">${esc(nameOf(t.assignee_id))}</span> · <span class="${overdue && !t.done ? 'over-text' : ''}">${due}</span></div></div>
        <button class="del" data-action="todo-del" data-id="${t.id}" aria-label="刪除 ${esc(t.text)}">✕</button>
      </div>`;
    };
    const me = people().find((p) => p.me);
    const partner = people().find((p) => !p.me);
    const who = (p) => p ? `<button data-action="todo-assignee" data-v="${p.id}" aria-pressed="${s.assignee === p.id}">${esc(p.me ? `我（${p.name}）` : p.name)}</button>` : '';
    return `
      ${header('待辦事項')}
      <section class="card add-form">
        <input class="input" id="td-text" maxlength="60" placeholder="要做什麼？" data-enter="todo-add" enterkeyhint="done">
        <div class="field"><span>負責人</span><div class="segmented flush">${who(me)}${who(partner)}</div></div>
        <div class="add-line">
          <label class="date-wrap"><span class="sr-only">日期</span><input class="input" id="td-date" type="date" value="${todayStr()}"></label>
          <button class="btn primary inline" data-action="todo-add">新增</button>
        </div>
      </section>
      ${open.length ? `<div class="records">${open.map(row).join('')}</div>` : `<div class="records">${empty('沒有待辦，水豚可以去泡溫泉了')}</div>`}
      ${done.length ? `<div class="section-head"><h2>已完成（${done.length}）</h2></div><div class="records">${done.map(row).join('')}</div>` : ''}`;
  }

  // ---------- message board ----------
  function boardScreen() {
    if (!s.messages) return `${header('留言板')}<p class="muted center">載入中…</p>`;
    const msg = (m) => `
      <div class="msg ${m.mine ? 'mine' : 'theirs'}">
        <div class="msg-meta">${esc(nameOf(m.user_id))} · ${timeLabel(m.created_at)}${!m.mine && m.id > s.newSince ? '<span class="tag new">新</span>' : ''}</div>
        <div class="msg-bubble${m.kind === 'sticker' ? ' is-sticker' : ''}">${m.kind === 'sticker' ? sticker(m.body, { size: 110 }) : esc(m.body)}</div>
        <button class="msg-del" data-action="msg-del" data-id="${m.id}">刪除</button>
      </div>`;
    return `
      ${header('留言板')}
      <section class="card add-form">
        <textarea class="input" id="m-text" maxlength="500" rows="2" placeholder="想說什麼？"></textarea>
        <button class="btn primary" data-action="msg-send">送出</button>
        <div class="sticker-strip" aria-label="水豚貼圖">
          ${Object.keys(STICKERS).map((k) => `<button class="sticker-btn" data-action="msg-sticker" data-v="${k}">${sticker(k, { size: 64 })}</button>`).join('')}
        </div>
      </section>
      ${s.messages.length ? s.messages.map(msg).join('') : `<div class="records">${empty('還沒有留言，先貼一張水豚吧')}</div>`}`;
  }

  const empty = (text) => `<div class="empty">${capybara('relaxed', { size: 110 })}<p>${text}</p></div>`;

  function screen(route) {
    if (route === 'shopping') return shoppingScreen();
    if (route === 'todos') return todosScreen();
    return boardScreen();
  }

  // ---------- actions ----------
  async function act(action, el) {
    if (s.busy) return;
    s.busy = true;
    try {
      await doAct(action, el);
    } catch {
      // already reported by call()
    } finally {
      s.busy = false;
    }
  }

  async function doAct(action, el) {
    const id = Number(el.dataset.id);
    if (action === 'shop-add') {
      const text = $('sh-text').value.trim();
      if (!text) return ctx.toast('請輸入要買的東西');
      await call(() => api('/api/shopping', { method: 'POST', body: { text, note: $('sh-note').value.trim() } }));
      await load('shopping');
      ctx.rerender();
      $('sh-text')?.focus();
    } else if (action === 'shop-toggle') {
      const item = s.shopping.find((i) => i.id === id);
      const done = !item.done;
      await call(() => api(`/api/shopping/${id}`, { method: 'PATCH', body: { done } }));
      await load('shopping');
      ctx.rerender();
      if (done) askRecord(item);
    } else if (action === 'shop-del') {
      await call(() => api(`/api/shopping/${id}`, { method: 'DELETE' }));
      await load('shopping');
      ctx.rerender();
    } else if (action === 'shop-clear') {
      if (!confirm('要清除所有已買的項目嗎？')) return;
      await call(() => api('/api/shopping/clear', { method: 'POST' }));
      await load('shopping');
      ctx.rerender();
    } else if (action === 'todo-assignee') {
      s.assignee = Number(el.dataset.v);
      const text = $('td-text').value;
      const date = $('td-date').value;
      ctx.rerender();
      $('td-text').value = text;
      $('td-date').value = date;
    } else if (action === 'todo-add') {
      const text = $('td-text').value.trim();
      const due = $('td-date').value;
      if (!text) return ctx.toast('請輸入待辦內容');
      if (!due) return ctx.toast('請選擇日期');
      await call(() => api('/api/todos', { method: 'POST', body: { text, assignee_id: s.assignee, due_date: due } }));
      await load('todos');
      ctx.rerender();
      ctx.toast('已新增待辦');
    } else if (action === 'todo-toggle') {
      const t = s.todos.find((x) => x.id === id);
      await call(() => api(`/api/todos/${id}`, { method: 'PATCH', body: { done: !t.done } }));
      await load('todos');
      ctx.rerender();
      if (!t.done) ctx.toast('完成了，辛苦了！');
    } else if (action === 'todo-del') {
      if (!confirm('要刪除這個待辦嗎？')) return;
      await call(() => api(`/api/todos/${id}`, { method: 'DELETE' }));
      await load('todos');
      ctx.rerender();
    } else if (action === 'msg-send') {
      const text = $('m-text').value.trim();
      if (!text) return ctx.toast('請輸入留言');
      await call(() => api('/api/messages', { method: 'POST', body: { kind: 'text', body: text } }));
      await load('board');
      ctx.rerender();
    } else if (action === 'msg-sticker') {
      await call(() => api('/api/messages', { method: 'POST', body: { kind: 'sticker', body: el.dataset.v } }));
      await load('board');
      ctx.rerender();
    } else if (action === 'msg-del') {
      if (!confirm('要刪除這則留言嗎？刪除後兩個人都看不到。')) return;
      await call(() => api(`/api/messages/${id}`, { method: 'DELETE' }));
      await load('board');
      ctx.rerender();
    }
  }

  // After checking off an item: offer to record it as an expense.
  function askRecord(item) {
    const sheet = $('sheet');
    sheet.innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="要記成支出嗎">
        <div class="ask">
          ${capybara('ok', { size: 110 })}
          <h2>買好了「${esc(item.text)}」</h2>
          <p class="muted">要順便記成一筆支出嗎？</p>
          <button class="btn primary" data-ask="yes">記成支出</button>
          <button class="btn" data-ask="no">不用</button>
        </div>
      </div>`;
    const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; };
    sheet.onclick = (e) => {
      const b = e.target.closest('[data-ask]');
      if (e.target === sheet || b?.dataset.ask === 'no') return close();
      if (b?.dataset.ask === 'yes') {
        close();
        ctx.recordExpense({ note: item.note ? `${item.text} ${item.note}` : item.text });
      }
    };
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  return { load, screen, act };
}
