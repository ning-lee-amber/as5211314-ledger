// Recurring expenses: the "本月要記嗎？" reminder and the manager sheet in settings.
import { api } from './passkey.js';
import { capybara } from './capybara.js';
import { esc, money, todayStr } from './format.js';

const sheet = () => document.getElementById('sheet');

function openSheet(html, onClick) {
  const root = sheet();
  root.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true">${html}</div>`;
  root.onclick = onClick;
  root.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  const root = sheet();
  root.hidden = true;
  root.innerHTML = '';
  document.body.style.overflow = '';
}

// ---------- reminder ----------
// items: due recurring expenses (owner = me). onDone(recordedCount) after the sheet closes.
export function showDueReminder({ items, categories, toast, onDone }) {
  const cats = Object.fromEntries(categories.map((c) => [c.id, c]));
  let left = [...items];
  let recorded = 0;
  let busy = false;

  function render() {
    const month = Number(todayStr().slice(5, 7));
    openSheet(
      `<div class="ask">
        ${capybara('ok', { size: 100 })}
        <h2>${month} 月的固定支出</h2>
        <p class="muted">要記下來嗎？沒按的話，下次打開會再問。</p>
      </div>
      <div class="records">
        ${left
          .map(
            (r) => `<div class="due-row">
              <span class="ico" aria-hidden="true">${esc(cats[r.category_id]?.icon ?? '📦')}</span>
              <div class="body"><div class="title">${esc(r.name)}${r.shared ? '<span class="tag">共同</span>' : ''}</div>
                <div class="meta">${money(r.amount)} 元 · 每月 ${r.day} 號</div></div>
              <div class="due-actions">
                <button class="btn primary inline small-btn" data-r="yes" data-id="${r.id}" ${busy ? 'disabled' : ''}>記下來</button>
                <button class="link-btn" data-r="no" data-id="${r.id}" ${busy ? 'disabled' : ''}>這個月不用</button>
              </div>
            </div>`
          )
          .join('')}
      </div>
      <button class="btn" data-r="later">稍後再說</button>`,
      async (e) => {
        const b = e.target.closest('[data-r]');
        if (e.target === sheet() || b?.dataset.r === 'later') return finish();
        if (!b || busy) return;
        const id = Number(b.dataset.id);
        busy = true;
        render();
        try {
          await api('/api/recurring/confirm', { method: 'POST', body: { id, today: todayStr(), record: b.dataset.r === 'yes' } });
          if (b.dataset.r === 'yes') recorded++;
          left = left.filter((r) => r.id !== id);
        } catch (err) {
          toast(err.message);
        }
        busy = false;
        if (left.length) render();
        else finish();
      }
    );
  }

  function finish() {
    closeSheet();
    onDone(recorded);
  }

  render();
}

// ---------- manager ----------
// ctx: { categories, people, toast, onChange() }
export async function openRecurringManager(ctx) {
  const s = { items: [], editing: null, error: '', busy: false };
  const expenseCats = () => ctx.categories.filter((c) => c.type === 'expense' && (!c.archived || c.id === s.editing?.category_id));
  const nameOf = (id) => ctx.people.find((p) => p.id === id)?.name ?? '';

  async function reload() {
    s.items = (await api('/api/recurring')).items;
  }

  function listView() {
    const mine = s.items.filter((r) => r.mine);
    const theirs = s.items.filter((r) => !r.mine);
    const row = (r, editable) => `
      <${editable ? 'button' : 'div'} class="record" ${editable ? `data-m="edit" data-id="${r.id}"` : ''}>
        <span class="ico" aria-hidden="true">${esc(ctx.categories.find((c) => c.id === r.category_id)?.icon ?? '📦')}</span>
        <span class="body"><span class="title">${esc(r.name)}${r.shared ? '<span class="tag">共同</span>' : ''}${r.active ? '' : '<span class="tag">已暫停</span>'}</span>
          <span class="meta">${money(r.amount)} 元 · 每月 ${r.day} 號</span></span>
        ${editable ? '<span class="muted" aria-hidden="true">›</span>' : ''}
      </${editable ? 'button' : 'div'}>`;
    return `
      <div class="sheet-head"><h2>固定支出</h2><button class="icon-btn" data-m="close" aria-label="關閉">✕</button></div>
      ${mine.length ? `<div class="records">${mine.map((r) => row(r, true)).join('')}</div>` : '<p class="muted center">還沒有固定支出</p>'}
      <button class="btn primary" data-m="new">＋ 新增固定支出</button>
      ${theirs.length ? `<div class="section-head"><h2>${esc(nameOf(theirs[0].user_id))} 的（只能看）</h2></div>
        <div class="records">${theirs.map((r) => row(r, false)).join('')}</div>` : ''}
      <p class="hint">到了每月的日期，打開記帳本時會問你要不要記下來。日期超過當月天數，會在月底提醒。</p>`;
  }

  function editView() {
    const r = s.editing;
    const isNew = !r.id;
    const days = Array.from({ length: 31 }, (_, i) => i + 1)
      .map((d) => `<option value="${d}" ${d === r.day ? 'selected' : ''}>每月 ${d} 號</option>`)
      .join('');
    return `
      <div class="sheet-head"><h2>${isNew ? '新增固定支出' : '編輯固定支出'}</h2><button class="icon-btn" data-m="back" aria-label="返回">‹</button></div>
      <label class="field flush"><span>名稱</span><input class="input" id="r-name" maxlength="20" placeholder="例如：房租" value="${esc(r.name)}"></label>
      <div class="form-row">
        <label class="field flush"><span>金額</span><input class="input" id="r-amount" inputmode="numeric" pattern="[0-9]*" placeholder="12000" value="${r.amount || ''}"></label>
        <label class="field flush"><span>日期</span><select class="input" id="r-day">${days}</select></label>
      </div>
      <div class="field"><span>分類</span>
        <div class="cat-grid">${expenseCats()
          .map((c) => `<button class="cat" data-m="cat" data-v="${c.id}" aria-pressed="${c.id === r.category_id}"><span class="e" aria-hidden="true">${esc(c.icon)}</span>${esc(c.name)}</button>`)
          .join('')}</div></div>
      <label class="toggle-row">
        <div>共同支出<small>例如房租、水電</small></div>
        <span class="switch"><input type="checkbox" id="r-shared" ${r.shared ? 'checked' : ''}><span></span></span>
      </label>
      <p class="form-error">${esc(s.error)}</p>
      <button class="btn primary" data-m="save" ${s.busy ? 'disabled' : ''}>${isNew ? '新增' : '儲存'}</button>
      ${isNew ? '' : `
        <button class="btn" data-m="pause" ${s.busy ? 'disabled' : ''}>${r.active ? '暫停提醒' : '恢復提醒'}</button>
        <button class="btn danger" data-m="delete" ${s.busy ? 'disabled' : ''}>刪除</button>`}`;
  }

  function render() {
    openSheet(s.editing ? editView() : listView(), onClick);
  }

  function readForm() {
    const root = sheet();
    s.editing.name = root.querySelector('#r-name')?.value ?? s.editing.name;
    s.editing.amount = root.querySelector('#r-amount')?.value ?? s.editing.amount;
    s.editing.day = Number(root.querySelector('#r-day')?.value ?? s.editing.day);
    s.editing.shared = root.querySelector('#r-shared')?.checked ?? s.editing.shared;
  }

  async function submit(fn) {
    s.busy = true;
    s.error = '';
    render();
    try {
      await fn();
      await reload();
      s.editing = null;
      ctx.onChange();
    } catch (e) {
      s.error = e.message;
    }
    s.busy = false;
    render();
  }

  async function onClick(e) {
    if (e.target === sheet()) return closeSheet();
    const el = e.target.closest('[data-m]');
    if (!el) return;
    const act = el.dataset.m;
    if (act === 'close') return closeSheet();
    if (s.editing) readForm();
    if (act === 'new') {
      const cat = expenseCats().find((c) => c.name === '居家') ?? expenseCats()[0];
      s.editing = { id: null, name: '', amount: '', day: 1, category_id: cat?.id, shared: false, active: true };
      s.error = '';
      render();
    } else if (act === 'edit') {
      s.editing = { ...s.items.find((r) => r.id === Number(el.dataset.id)) };
      s.error = '';
      render();
    } else if (act === 'back') {
      s.editing = null;
      render();
    } else if (act === 'cat') {
      s.editing.category_id = Number(el.dataset.v);
      render();
    } else if (act === 'save') {
      const r = s.editing;
      const amount = Number(String(r.amount).replace(/\D/g, ''));
      if (!r.name.trim()) { s.error = '請輸入名稱'; return render(); }
      if (!Number.isInteger(amount) || amount <= 0) { s.error = '請輸入金額'; return render(); }
      const body = { name: r.name.trim(), amount, day: r.day, category_id: r.category_id, shared: r.shared };
      submit(() =>
        r.id
          ? api(`/api/recurring/${r.id}`, { method: 'PATCH', body })
          : api('/api/recurring', { method: 'POST', body: { ...body, today: todayStr() } })
      );
    } else if (act === 'pause') {
      submit(() => api(`/api/recurring/${s.editing.id}`, { method: 'PATCH', body: { active: !s.editing.active } }));
    } else if (act === 'delete') {
      if (!confirm(`要刪除「${s.editing.name}」嗎？已經記過的帳不會受影響。`)) return;
      submit(() => api(`/api/recurring/${s.editing.id}`, { method: 'DELETE' }));
    }
  }

  try {
    await reload();
  } catch (e) {
    return ctx.toast(e.message);
  }
  render();
  const onKey = (e) => {
    if (e.key === 'Escape' && !sheet().hidden) { closeSheet(); document.removeEventListener('keydown', onKey); }
  };
  document.addEventListener('keydown', onKey);
}
