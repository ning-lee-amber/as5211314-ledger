// Draws the app icon (our capybara soaking in a hot spring with a yuzu) and writes PNGs.
// Run: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [159, 211, 234];
const FUR = [185, 133, 82];
const FUR_DARK = [147, 99, 58];
const SNOUT = [166, 114, 70];
const INK = [59, 38, 20];
const BLUSH = [232, 150, 122];
const YUZU = [244, 169, 59];
const LEAF = [107, 165, 57];
const WATER = [214, 239, 249];

// Shapes in a 0..1 coordinate space; later shapes paint over earlier ones.
const inRoundRect = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inEllipse = (x, y, cx, cy, rx, ry, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = x - cx, dy = y - cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
};

const layers = [
  [FUR_DARK, (x, y) => inCircle(x, y, 0.31, 0.33, 0.07) || inCircle(x, y, 0.69, 0.33, 0.07)],
  [FUR, (x, y) => inRoundRect(x, y, 0.22, 0.28, 0.78, 0.92, 0.2)],
  [SNOUT, (x, y) => inRoundRect(x, y, 0.33, 0.57, 0.67, 0.86, 0.12)],
  [INK, (x, y) => inCircle(x, y, 0.44, 0.63, 0.024) || inCircle(x, y, 0.56, 0.63, 0.024)],
  [INK, (x, y) => inCircle(x, y, 0.37, 0.48, 0.03) || inCircle(x, y, 0.63, 0.48, 0.03)],
  [BLUSH, (x, y) => inCircle(x, y, 0.29, 0.6, 0.04) || inCircle(x, y, 0.71, 0.6, 0.04)],
  [YUZU, (x, y) => inCircle(x, y, 0.5, 0.22, 0.1)],
  [LEAF, (x, y) => inEllipse(x, y, 0.585, 0.115, 0.075, 0.03, -0.5)],
  [WATER, (x, y) => y > 0.8 + 0.015 * Math.sin(x * 25)],
];

function render(size) {
  const SS = 4; // supersampling for smooth edges
  const px = Buffer.alloc(size * size * 3);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (i + (sx + 0.5) / SS) / size;
          const y = (j + (sy + 0.5) / SS) / size;
          let c = BG;
          for (const [color, hit] of layers) if (hit(x, y)) c = color;
          acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
        }
      }
      const o = (j * size + i) * 3;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(acc[k] / (SS * SS));
    }
  }
  return px;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size) {
  const px = render(size);
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let j = 0; j < size; j++) {
    raw[j * (size * 3 + 1)] = 0; // filter: none
    px.copy(raw, j * (size * 3 + 1) + 1, j * size * 3, (j + 1) * size * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(name, out), png(size));
  console.log('wrote', name);
}
