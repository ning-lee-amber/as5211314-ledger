// Shared helpers for the shopping list, to-dos and message board.

// Trimmed string of 1..max characters, or null.
export function cleanText(value, max, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') return allowEmpty && value === undefined ? '' : null;
  const s = value.trim();
  if ((!s && !allowEmpty) || [...s].length > max) return null;
  return s;
}

export const STICKERS = ['love', 'thanks', 'dinner', 'ok', 'sorry', 'night'];

export const shoppingJson = (r) => ({
  id: r.id, text: r.text, note: r.note, added_by: r.added_by, done: r.done === 1, done_at: r.done_at, created_at: r.created_at,
});

export const todoJson = (r) => ({
  id: r.id, text: r.text, assignee_id: r.assignee_id, due_date: r.due_date, done: r.done === 1,
  done_at: r.done_at, created_by: r.created_by, created_at: r.created_at,
});

export const messageJson = (r, myId) => ({
  id: r.id, user_id: r.user_id, kind: r.kind, body: r.body, created_at: r.created_at, mine: r.user_id === myId,
});

// Parses the [id] route param; returns an integer or null.
export function routeId(params) {
  const id = Number(params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}
