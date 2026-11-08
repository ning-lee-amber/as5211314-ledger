// Tiny SVG charts (no external libraries, so the strict security policy stays intact).
import { esc, money } from './format.js';

// Warm palette that reads on both the light and dark themes.
export const PALETTE = ['#F4A93B', '#E07A55', '#5CC4A6', '#7FA9D6', '#B98552', '#E8967A', '#9BC163', '#B892D6', '#E9C653', '#9AA5B1'];

// Donut chart. segments: [{ value, color }]. The middle shows `centerTop` / `centerBottom`.
export function donut(segments, { size = 200, thickness = 30, centerTop = '', centerBottom = '' } = {}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = size / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const arcs = total
    ? segments
        .map((s) => {
          const len = (s.value / total) * circ;
          const gap = segments.length > 1 ? Math.min(2, len / 3) : 0;
          const arc = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${thickness}"
            stroke-dasharray="${Math.max(len - gap, 0.01)} ${circ}" stroke-dashoffset="${-offset}"
            transform="rotate(-90 ${c} ${c})"/>`;
          offset += len;
          return arc;
        })
        .join('')
    : `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${thickness}"/>`;
  return `
    <svg class="donut" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(centerBottom)} ${esc(centerTop)}">
      ${arcs}
      <text x="${c}" y="${c - 4}" text-anchor="middle" class="donut-top">${esc(centerTop)}</text>
      <text x="${c}" y="${c + 18}" text-anchor="middle" class="donut-bottom">${esc(centerBottom)}</text>
    </svg>`;
}

// Daily spending bars for one month. values[i] = total for day i+1.
// Highlights the biggest day and today, and draws a dashed daily-average line.
export function dailyBars(values, { todayIndex = -1, width = 340, height = 170 } = {}) {
  const n = values.length;
  const max = Math.max(...values, 1);
  const padL = 4, padR = 4, padT = 18, padB = 22;
  const w = width - padL - padR;
  const h = height - padT - padB;
  const slot = w / n;
  const barW = Math.max(slot * 0.62, 2);
  const peak = values.indexOf(Math.max(...values));
  const daysSoFar = todayIndex >= 0 ? todayIndex + 1 : n;
  const avg = values.slice(0, daysSoFar).reduce((a, b) => a + b, 0) / daysSoFar;

  const bars = values
    .map((v, i) => {
      const bh = v > 0 ? Math.max((v / max) * h, 3) : 0;
      const x = padL + i * slot + (slot - barW) / 2;
      const y = padT + h - bh;
      const cls = i === peak && v > 0 ? 'bar peak' : i === todayIndex ? 'bar today' : 'bar';
      return `<rect class="${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(barW / 2, 3)}">
                <title>${i + 1} 日：${money(v)} 元</title></rect>`;
    })
    .join('');

  const labels = [1, 5, 10, 15, 20, 25, n]
    .filter((d, i, a) => d <= n && a.indexOf(d) === i && !(d === 25 && n - d < 3))
    .map((d) => `<text class="axis" x="${(padL + (d - 1) * slot + slot / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle">${d}</text>`)
    .join('');

  const avgY = padT + h - (avg / max) * h;
  const avgLine = avg > 0
    ? `<line class="avg" x1="${padL}" x2="${width - padR}" y1="${avgY.toFixed(1)}" y2="${avgY.toFixed(1)}"/>`
    : '';
  const peakLabel = values[peak] > 0
    ? `<text class="peak-label" x="${Math.min(Math.max(padL + peak * slot + slot / 2, 24), width - 24).toFixed(1)}" y="${(padT + h - Math.max((values[peak] / max) * h, 3) - 5).toFixed(1)}" text-anchor="middle">${money(values[peak])}</text>`
    : '';

  return `
    <svg class="bars" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="每日支出長條圖">
      <line class="base" x1="${padL}" x2="${width - padR}" y1="${padT + h}" y2="${padT + h}"/>
      ${avgLine}${bars}${peakLabel}${labels}
    </svg>`;
}
