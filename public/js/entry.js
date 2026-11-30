// The bottom sheet for adding or editing one record.
import { api } from './passkey.js';
import { esc, todayStr } from './format.js';

const sheet = () => document.getElementById('sheet');

export const MEALS = [['breakfast', '早餐'], ['lunch', '午餐'], ['dinner', '晚餐'], ['supper', '消夜'], ['drink', '飲料']];
export const MEAL_LABEL = Object.fromEntries(MEALS);
const FOOD = 1; // 餐飲
const CARD_CAT = 11; // 信用卡

// A sensible default 餐別 from the time of day (can be changed in the sheet).
function mealForNow() {
  const h = new Date().getHours();
  if (h >= 5 && h < 10) return 'breakfast';
  if (h >= 10 && h < 15) return 'lunch';
  if (h >= 15 && h < 17) return 'drink';
  if (h >= 17 && h < 21) return 'dinner';
  return 'supper';
}

function close() {
  sheet().hidden = true;
  sheet().innerHTML = '';
  document.body.style.overflow = '';
  document.removeEventListener('keydown', onKey);
}
function onKey(e) {
  if (e.key === 'Escape') close();
}

// opts: { type, txn, preset: { note, category_id, shared }, categories, cards, onDone({ action, txn }) }
// `cards` are my cards; active ones (plus the one an existing record used) appear as payment choices.
export function openEntry({ type = 'expense', txn = null, preset = null, categories, cards = [], onDone }) {
  const s = {
    type: txn?.type ?? type,
    amount: txn ? String(txn.amount) : '',
    categoryId: txn?.category_id ?? preset?.category_id ?? null,
    date: txn?.date ?? todayStr(),
    note: txn?.note ?? preset?.note ?? '',
    shared: txn?.shared ?? preset?.shared ?? false,
    cardId: txn?.card_id ?? null,
    meal: txn ? txn.meal : mealForNow(),
    busy: false,
  };
  // Hidden categories stay out of the picker, except the one an existing record already uses.
  const catsOf = (t) => categories.filter((c) => c.type === t && (!c.archived || c.id === txn?.category_id));
  if (!catsOf(s.type).some((c) => c.id === s.categoryId)) s.categoryId = catsOf(s.type)[0]?.id ?? null;
  const payCards = cards.filter((c) => !c.archived || c.id === s.cardId);

  function render() {
    const isExpense = s.type === 'expense';
    sheet().innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${txn ? '編輯紀錄' : '記一筆'}">
        <div class="sheet-head">
          <h2>${txn ? '編輯紀錄' : '記一筆'}</h2>
          <button class="icon-btn" data-e="close" aria-label="關閉">✕</button>
        </div>
        <div class="segmented">
          <button data-e="type" data-v="expense" aria-pressed="${isExpense}">支出</button>
          <button data-e="type" data-v="income" aria-pressed="${!isExpense}">收入</button>
        </div>
        <label class="amount-box ${s.type}">
          <span>$</span>
          <input id="e-amount" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0"
                 aria-label="金額" value="${esc(s.amount)}">
        </label>
        <div class="cat-grid">
          ${catsOf(s.type)
            .map(
              (c) => `<button class="cat" data-e="cat" data-v="${c.id}" aria-pressed="${c.id === s.categoryId}">
                        <span class="e" aria-hidden="true">${esc(c.icon)}</span>${esc(c.name)}</button>`
            )
            .join('')}
        </div>
        ${isExpense && s.categoryId === FOOD ? `
        <div class="field"><span>餐別</span>
          <div class="pay-row">
            ${MEALS.map(([k, label]) => `<button class="pay" data-e="meal" data-v="${k}" aria-pressed="${s.meal === k}">${label}</button>`).join('')}
          </div>
        </div>` : ''}
        ${isExpense && payCards.length ? `
        <div class="field"><span>付款方式</span>
          <div class="pay-row">
            <button class="pay" data-e="card" data-v="" aria-pressed="${s.cardId === null}">💵 現金／其他</button>
            ${payCards.map((c) => `<button class="pay card-${esc(c.color)}" data-e="card" data-v="${c.id}" aria-pressed="${c.id === s.cardId}">💳 ${esc(c.name)}${c.last4 ? ` ${esc(c.last4)}` : ''}</button>`).join('')}
          </div>
        </div>` : ''}
        <div class="form-row">
          <label class="field flush"><span>日期</span>
            <input id="e-date" type="date" value="${esc(s.date)}"></label>
        </div>
        <label class="field"><span>備註（可不填）</span>
          <input id="e-note" maxlength="100" placeholder="例如：午餐 拉麵" value="${esc(s.note)}"></label>
        <label class="toggle-row">
          <div>共同支出<small>房租、水電這類家裡的開銷，方便之後篩選</small></div>
          <span class="switch"><input id="e-shared" type="checkbox" ${s.shared ? 'checked' : ''}><span></span></span>
        </label>
        <p class="form-error" id="e-error"></p>
        <button class="btn primary" data-e="save" ${s.busy ? 'disabled' : ''}>${txn ? '儲存修改' : '記下來'}</button>
        ${txn ? `<button class="btn danger" data-e="delete" ${s.busy ? 'disabled' : ''}>刪除這筆</button>` : ''}
      </div>`;
  }

  // Keep typed values when re-rendering (switching type or category).
  function readInputs() {
    const root = sheet();
    s.amount = root.querySelector('#e-amount')?.value ?? s.amount;
    s.date = root.querySelector('#e-date')?.value ?? s.date;
    s.note = root.querySelector('#e-note')?.value ?? s.note;
    s.shared = root.querySelector('#e-shared')?.checked ?? s.shared;
  }

  const setError = (msg) => {
    const el = sheet().querySelector('#e-error');
    if (el) el.textContent = msg || '';
  };

  async function save() {
    readInputs();
    const amount = Number(s.amount);
    if (!Number.isInteger(amount) || amount <= 0) return setError('請輸入金額');
    if (amount > 100_000_000) return setError('金額太大了');
    if (!s.categoryId) return setError('請選擇分類');
    if (s.type === 'expense' && s.categoryId === CARD_CAT && s.cardId === null) {
      return setError(payCards.length ? '「信用卡」分類要選一張信用卡' : '還沒有信用卡，請先到首頁的「信用卡」新增一張');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return setError('請選擇日期');

    const body = {
      type: s.type, amount, category_id: s.categoryId, date: s.date, note: s.note.trim(), shared: s.shared,
      card_id: s.type === 'expense' ? s.cardId : null,
      meal: s.type === 'expense' && s.categoryId === FOOD ? s.meal ?? null : null,
    };
    s.busy = true;
    render();
    try {
      const saved = txn
        ? await api(`/api/transactions/${txn.id}`, { method: 'PATCH', body })
        : await api('/api/transactions', { method: 'POST', body });
      close();
      onDone({ action: txn ? 'updated' : 'created', txn: saved });
    } catch (e) {
      s.busy = false;
      render();
      setError(e.message);
      if (e.status === 401) { close(); onDone({ action: 'logged-out' }); }
    }
  }

  async function remove() {
    if (!confirm('確定要刪除這筆紀錄嗎？刪除後無法復原。')) return;
    s.busy = true;
    render();
    try {
      await api(`/api/transactions/${txn.id}`, { method: 'DELETE' });
      close();
      onDone({ action: 'deleted', txn });
    } catch (e) {
      s.busy = false;
      render();
      setError(e.message);
    }
  }

  const root = sheet();
  root.onclick = (e) => {
    if (e.target === root) return close();
    const el = e.target.closest('[data-e]');
    if (!el) return;
    const act = el.dataset.e;
    if (act === 'close') return close();
    if (act === 'save') return save();
    if (act === 'delete') return remove();
    readInputs();
    if (act === 'type' && el.dataset.v !== s.type) {
      s.type = el.dataset.v;
      s.categoryId = catsOf(s.type)[0]?.id ?? null;
      render();
    } else if (act === 'cat') {
      s.categoryId = Number(el.dataset.v);
      // 信用卡 must be paid by card: pick the first active card if none is chosen yet.
      if (s.categoryId === CARD_CAT && s.cardId === null) s.cardId = payCards.find((c) => !c.archived)?.id ?? null;
      render();
    } else if (act === 'meal') {
      s.meal = s.meal === el.dataset.v ? null : el.dataset.v; // tap again to clear
      render();
    } else if (act === 'card') {
      s.cardId = el.dataset.v ? Number(el.dataset.v) : null;
      render();
    }
  };
  root.oninput = (e) => {
    if (e.target.id === 'e-amount') {
      const digits = e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
      if (digits !== e.target.value) e.target.value = digits;
      setError('');
    }
  };

  render();
  root.hidden = false;
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKey);
  if (!txn) setTimeout(() => root.querySelector('#e-amount')?.focus(), 60);
}
