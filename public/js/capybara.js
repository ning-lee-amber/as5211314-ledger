// Our own capybara mascot, drawn as inline SVG. Moods:
//   relaxed  – soaking deep in the hot spring with a yuzu on its head
//   ok       – the water is getting low
//   worried  – no hot spring, sitting on the bank with a sweat drop
//   sleeping – nothing recorded yet, napping

const FUR = '#B98552';
const FUR_DARK = '#93633A';
const INK = '#3B2614';
const YUZU = '#F4A93B';
const LEAF = '#6BA539';
const WATER = '#A8D8EE';

function eyes(mood) {
  if (mood === 'relaxed' || mood === 'sleeping') {
    return `<path d="M111 55 q4 3 8 0" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  }
  const brow = mood === 'worried'
    ? `<path d="M110 47 l8 3" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`
    : '';
  return `<circle cx="115" cy="55" r="2.6" fill="${INK}"/>${brow}`;
}

function animal(mood) {
  return `
    <ellipse cx="68" cy="76" rx="48" ry="30" fill="${FUR}"/>
    <ellipse cx="98" cy="40" rx="7" ry="5.5" fill="${FUR_DARK}"/>
    <ellipse cx="108" cy="58" rx="27" ry="23" fill="${FUR}"/>
    <rect x="110" y="48" width="36" height="32" rx="15" fill="${FUR}"/>
    <rect x="124" y="64" width="22" height="16" rx="8" fill="${FUR_DARK}" opacity="0.35"/>
    <ellipse cx="141" cy="60" rx="3.2" ry="2.3" fill="${INK}"/>
    <path d="M136 72 q4 2 8 0" stroke="${INK}" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <ellipse cx="123" cy="67" rx="5" ry="3" fill="#E8967A" opacity="0.55"/>
    ${eyes(mood)}`;
}

const yuzu = (x, y) => `
  <circle cx="${x}" cy="${y}" r="10" fill="${YUZU}"/>
  <circle cx="${x - 3}" cy="${y - 3}" r="2.5" fill="#FFFFFF" opacity="0.45"/>
  <path d="M${x} ${y - 9} q6 -7 12 -4 q-6 5 -12 4z" fill="${LEAF}"/>`;

const water = (top) => `
  <rect x="0" y="${top}" width="160" height="${120 - top}" rx="12" fill="${WATER}" opacity="0.92"/>
  <path d="M14 ${top + 8} q7 -5 14 0 M58 ${top + 12} q7 -5 14 0 M104 ${top + 8} q7 -5 14 0"
        stroke="#FFFFFF" stroke-width="2.4" fill="none" stroke-linecap="round" opacity="0.8"/>`;

const steam = `
  <path d="M30 40 q-5 -7 0 -14 q5 -7 0 -14 M46 44 q-5 -7 0 -14 q5 -7 0 -14"
        stroke="${WATER}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity="0.9"/>`;

const ground = '<ellipse cx="80" cy="108" rx="72" ry="9" fill="#8A5A2B" opacity="0.14"/>';
const legs = `<ellipse cx="44" cy="102" rx="9" ry="6" fill="${FUR_DARK}"/><ellipse cx="92" cy="103" rx="9" ry="6" fill="${FUR_DARK}"/>`;

export function capybara(mood = 'relaxed', { size = 132, label = '' } = {}) {
  let art;
  if (mood === 'relaxed') {
    art = `${steam}<g transform="translate(0 4)">${animal(mood)}${yuzu(103, 30)}</g>${water(78)}`;
  } else if (mood === 'ok') {
    art = `<g transform="translate(0 2)">${animal(mood)}${yuzu(103, 30)}</g>${water(92)}`;
  } else if (mood === 'worried') {
    art = `${ground}${legs}${animal(mood)}
      <path d="M134 30 q-5 8 0 11 q5 -3 0 -11z" fill="#8CCBF0"/>
      ${yuzu(20, 98)}`;
  } else {
    art = `${ground}<g transform="translate(0 12)">${animal('sleeping')}</g>
      <text x="128" y="30" font-size="13" font-weight="700" fill="${FUR_DARK}">z</text>
      <text x="138" y="20" font-size="17" font-weight="700" fill="${FUR_DARK}">Z</text>
      ${yuzu(22, 100)}`;
  }
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="capy" width="${size}" height="${Math.round(size * 0.75)}" viewBox="0 0 160 120" ${a11y}>${art}</svg>`;
}
