// Bottom sheet for managing the shared categories: add, rename, change icon, hide/show.
import { api } from './passkey.js';
import { esc } from './format.js';

const ICONS = [
  '🍜', '🍱', '🍔', '☕', '🧋', '🍰', '🍺', '🛒', '🚌', '🚕', '⛽', '🅿️', '🚄', '✈️',
  '🛍️', '👕', '💄', '🏠', '💡', '💧', '📱', '🌐', '🎮', '🎬', '🎤', '🏋️', '💊', '🏥',
  '📚', '✏️', '🎁', '💐', '🐾', '👶', '💇', '🧾', '🛡️', '📦', '💰', '🎉', '📈', '💵',
  '🏦', '🧧', '💼', '🪙',
];

const sheet = () => document.getElementById('sheet');

export function openCategories({ categories, onChange }) {
  const s = { type: 'expense', cats: categories, editing: null, busy: false, error: '' };

  function close() {
    sheet().hidden = true;
    sheet().innerHTML = '';
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  function listView() {
    const list = s.cats.filter((c) => c.type === s.type);
    return `
      <div class="sheet-head"><h2>管理分類</h2><button class="icon-btn" data-c="close" aria-label="關閉">✕</button></div>
      <div class="segmented">
        <button data-c="type" data-v="expense" aria-pressed="${s.type === 'expense'}">支出</button>
        <button data-c="type" data-v="income" aria-pressed="${s.type === 'income'}">收入</button>
      </div>
      <div class="records">
        ${list
          .map(
            (c) => `<button class="record" data-c="edit" data-id="${c.id}">
              <span class="ico" aria-hidden="true">${esc(c.icon)}</span>
              <span class="body"><span class="title">${esc(c.name)}${c.archived ? '<span class="tag">已隱藏</span>' : ''}</span></span>
              <span class="muted" aria-hidden="true">›</span></button>`
          )
          .join('')}
      </div>
      <button class="btn primary" data-c="new">＋ 新增${s.type === 'expense' ? '支出' : '收入'}分類</button>
      <p class="hint">隱藏的分類不會出現在記帳選單裡，但以前的紀錄會保留。</p>`;
  }

  function editView() {
    const c = s.editing;
    const isNew = !c.id;
    return `
      <div class="sheet-head"><h2>${isNew ? '新增分類' : '編輯分類'}</h2><button class="icon-btn" data-c="back" aria-label="返回">‹</button></div>
      <label class="field flush"><span>名稱（最多 8 個字）</span>
        <input class="input" id="c-name" maxlength="8" value="${esc(c.name)}" placeholder="例如：寵物"></label>
      <div class="field"><span>圖示</span>
        <div class="icon-grid">
          ${ICONS.map((i) => `<button class="icon-pick" data-c="icon" data-v="${i}" aria-pressed="${i === c.icon}" aria-label="${i}">${i}</button>`).join('')}
        </div>
      </div>
      <label class="field"><span>或輸入其他表情符號</span>
        <input class="input" id="c-icon" maxlength="8" value="${esc(c.icon)}"></label>
      ${c.type === 'expense' ? `
      <label class="toggle-row">
        <div>算進每日預算<small>吃飯、交通這類日常花費要打開；房租、醫療這類不是每天都有的建議關掉</small></div>
        <span class="switch"><input type="checkbox" id="c-daily" ${c.daily ? 'checked' : ''}><span></span></span>
      </label>` : ''}
      <p class="form-error">${esc(s.error)}</p>
      <button class="btn primary" data-c="save" ${s.busy ? 'disabled' : ''}>${isNew ? '新增' : '儲存'}</button>
      ${isNew ? '' : `<button class="btn ${c.archived ? '' : 'danger'}" data-c="toggle" ${s.busy ? 'disabled' : ''}>${c.archived ? '重新顯示這個分類' : '隱藏這個分類'}</button>`}`;
  }

  function render() {
    sheet().innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="管理分類">${s.editing ? editView() : listView()}</div>`;
  }

  function readEdit() {
    if (!s.editing) return;
    s.editing.name = sheet().querySelector('#c-name')?.value ?? s.editing.name;
    s.editing.icon = sheet().querySelector('#c-icon')?.value ?? s.editing.icon;
    s.editing.daily = sheet().querySelector('#c-daily')?.checked ?? s.editing.daily;
  }

  async function submit(body, method, url) {
    s.busy = true;
    s.error = '';
    render();
    try {
      await api(url, { method, body });
      s.cats = await onChange();
      s.editing = null;
    } catch (e) {
      s.error = e.message;
    }
    s.busy = false;
    render();
  }

  const root = sheet();
  root.onclick = (e) => {
    if (e.target === root) return close();
    const el = e.target.closest('[data-c]');
    if (!el) return;
    const act = el.dataset.c;
    if (act === 'close') return close();
    readEdit();
    if (act === 'type') { s.type = el.dataset.v; render(); }
    else if (act === 'edit') { s.editing = { ...s.cats.find((c) => c.id === Number(el.dataset.id)) }; s.error = ''; render(); }
    else if (act === 'new') { s.editing = { id: null, type: s.type, name: '', icon: s.type === 'expense' ? '📦' : '💵', archived: false, daily: s.type === 'expense' }; s.error = ''; render(); }
    else if (act === 'back') { s.editing = null; render(); }
    else if (act === 'icon') { s.editing.icon = el.dataset.v; render(); }
    else if (act === 'save') {
      const { id, type, name, icon, daily } = s.editing;
      if (!name.trim()) { s.error = '請輸入名稱'; return render(); }
      if (!icon.trim()) { s.error = '請選一個圖示'; return render(); }
      const extra = type === 'expense' ? { daily: !!daily } : {};
      if (id) submit({ name, icon, ...extra }, 'PATCH', `/api/categories/${id}`);
      else submit({ type, name, icon, ...extra }, 'POST', '/api/categories');
    } else if (act === 'toggle') {
      submit({ archived: !s.editing.archived }, 'PATCH', `/api/categories/${s.editing.id}`);
    }
  };

  render();
  root.hidden = false;
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKey);
}
