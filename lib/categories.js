// Validation for categories that both people share.

export const MAX_CATEGORIES = 60;

// Returns { value } or { error }. `partial` allows updating only some fields.
export function validateCategory(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') return { error: '資料格式不正確' };
  const value = {};

  if (!partial || 'type' in body) {
    if (!['expense', 'income'].includes(body.type)) return { error: '請選擇支出或收入' };
    value.type = body.type;
  }
  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || [...name].length > 8) return { error: '分類名稱要是 1 到 8 個字' };
    value.name = name;
  }
  if (!partial || 'icon' in body) {
    const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
    if (!icon || icon.length > 16 || [...icon].length > 6) return { error: '請選一個圖示' };
    value.icon = icon;
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return { error: '資料格式不正確' };
    value.archived = body.archived ? 1 : 0;
  }
  if ('daily' in body) {
    if (typeof body.daily !== 'boolean') return { error: '資料格式不正確' };
    value.daily = body.daily ? 1 : 0;
  }
  if (partial && Object.keys(value).length === 0) return { error: '沒有要修改的內容' };
  return { value };
}

export const categoryJson = (c) => ({
  id: c.id, type: c.type, name: c.name, icon: c.icon, archived: c.archived === 1, daily: c.daily === 1,
});
