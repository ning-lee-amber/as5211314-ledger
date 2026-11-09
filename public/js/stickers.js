// Capybara stickers for the message board. Keys must match STICKERS in lib/extras.js.
import { capybara } from './capybara.js';

export const STICKERS = {
  love: { label: '愛你', mood: 'relaxed', emoji: '❤️' },
  thanks: { label: '辛苦了', mood: 'relaxed', emoji: '🍵' },
  dinner: { label: '晚餐吃什麼', mood: 'ok', emoji: '🍚' },
  ok: { label: '好喔', mood: 'ok', emoji: '👌' },
  sorry: { label: '對不起', mood: 'worried', emoji: '🙏' },
  night: { label: '晚安', mood: 'sleeping', emoji: '🌙' },
};

export function sticker(key, { size = 120 } = {}) {
  const s = STICKERS[key];
  if (!s) return '<span class="muted">（貼圖）</span>';
  return `<span class="sticker" role="img" aria-label="水豚貼圖：${s.label}">
      ${capybara(s.mood, { size })}
      <span class="sticker-emoji" aria-hidden="true">${s.emoji}</span>
      <span class="sticker-cap" aria-hidden="true">${s.label}</span>
    </span>`;
}
