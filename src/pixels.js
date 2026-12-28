import { distance } from './color.js';

// A label counts only if its area is one flat background plus one text colour (and the blends
// between them that smoothing creates). Photos, gradients and overlaps are not measured.
export function readColors(png, { x, y, w, h }) {
  const px = [];
  const bins = new Map();
  for (let j = Math.max(0, y); j < Math.min(png.height, y + h); j++) {
    for (let i = Math.max(0, x); i < Math.min(png.width, x + w); i++) {
      const k = (j * png.width + i) * 4;
      const c = [png.data[k], png.data[k + 1], png.data[k + 2], 1];
      px.push(c);
      const key = c.slice(0, 3).join();
      bins.set(key, (bins.get(key) ?? 0) + 1);
    }
  }
  if (px.length < 50) return null;
  const top = [...bins].sort((a, b) => b[1] - a[1]);
  const colours = top.map(([k, n]) => ({ c: [...k.split(',').map(Number), 1], n }));
  let bg = colours[0].c;
  if (colours[0].n / px.length < 0.4) {
    // A very faint gradient or shadow is still a flat background to the eye. Its shades must be too close to
    // tell apart and cover most of the area. Its most common shade stands for all of them.
    const share = ({ c }) => colours.reduce((s, o) => s + (distance(o.c, c) < 1.5 ? o.n : 0), 0) / px.length;
    const best = colours.slice(0, 8).map((o) => ({ c: o.c, share: share(o) })).reduce((x, y) => (y.share > x.share ? y : x));
    if (best.share < 0.5) return null;
    bg = colours.find((o) => distance(o.c, best.c) < 1.5).c;
  }
  const far = colours.map(({ c, n }) => ({ c, n, d: distance(c, bg) }));
  const max = Math.max(...far.filter((f) => f.n >= 3).map((f) => f.d));
  if (!(max > 3)) return null;
  // A resized screenshot has sharpened edges with a few pixels brighter or darker than the real text
  // colour. So find the largest group of similar colours first, then its most common colour.
  const strong = far.filter((f) => f.d > max * 0.9);
  const groups = strong.map((f) => strong.filter((o) => distance(o.c, f.c) < 2));
  const size = (g) => g.reduce((s, f) => s + f.n, 0);
  const fg = groups.reduce((best, g) => (size(g) > size(best) ? g : best)).reduce((best, f) => (f.n > best.n ? f : best)).c;
  const v = [0, 1, 2].map((i) => fg[i] - bg[i]);
  const len = v.reduce((s, q) => s + q * q, 0);
  const explained = px.filter((c) => {
    const t = Math.min(1, Math.max(0, v.reduce((s, q, i) => s + q * (c[i] - bg[i]), 0) / len));
    return Math.hypot(...[0, 1, 2].map((i) => c[i] - bg[i] - t * v[i])) < 24;
  }).length;
  if (explained / px.length > 0.97) return { fg, bg };
  const full = subpixelText(px, bg);
  return full ? { fg: full, bg } : null;
}

// Windows and Linux often smooth text on ordinary screens with coloured edges: red, green and blue each get their own
// share of the text colour. The full text colour is then the far end of all three channels, and some pixels must
// really have it. The shares of one pixel cannot be far apart, which tells such text from coloured pictures.
function subpixelText(px, bg) {
  const count = [new Map(), new Map(), new Map()];
  for (const c of px) for (const i of [0, 1, 2]) count[i].set(c[i], (count[i].get(c[i]) ?? 0) + 1);
  const fg = [0, 1, 2].map((i) => [...count[i]].filter(([, n]) => n >= 3)
    .reduce((far, [v]) => (Math.abs(v - bg[i]) > Math.abs(far - bg[i]) ? v : far), bg[i])).concat(1);
  if (distance(fg, bg) < 10 || px.filter((c) => distance(c, fg) < 2).length < 3) return null;
  const used = [0, 1, 2].filter((i) => Math.abs(fg[i] - bg[i]) > 24);
  if (!used.length) return null;
  const fits = px.filter((c) => {
    if ([0, 1, 2].some((i) => !used.includes(i) && Math.abs(c[i] - bg[i]) > 28)) return false;
    const share = used.map((i) => (c[i] - bg[i]) / (fg[i] - bg[i]));
    return share.every((v, n) => v > -0.08 && v < 1.08 && (!n || Math.abs(v - share[n - 1]) < 0.4 * (used[n] - used[n - 1])));
  }).length;
  return fits / px.length > 0.97 ? fg : null;
}

// True when two screenshots show nearly the same picture. A changed clock or a new icon does not matter.
export function samePicture(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  let [same, all] = [0, 0];
  for (let k = 0; k < a.data.length; k += 4 * 7) {
    all++;
    if ([0, 1, 2].every((i) => Math.abs(a.data[k + i] - b.data[k + i]) < 9)) same++;
  }
  return same / all > 0.9;
}

const pixel = (png, i, j) => { const k = (j * png.width + i) * 4; return [png.data[k], png.data[k + 1], png.data[k + 2], 1]; };

// A box around a filled button includes the page behind its rounded corners. Cut the ends off so
// that the page colour is not taken for the text colour. Null if nothing is left, as with a round button.
export function labelBox(png, { x, y, w, h }) {
  const [l, t, r, b] = [Math.max(0, x), Math.max(0, y), Math.min(png.width, x + w), Math.min(png.height, y + h)];
  if (r - l < 5 || b - t < 5) return null;
  const inside = pixel(png, (l + r) >> 1, t + 2);
  const rounded = [[l, t], [r - 1, t], [l, b - 1], [r - 1, b - 1]].some(([i, j]) => distance(pixel(png, i, j), inside) > 3);
  const cut = rounded ? Math.round((b - t) / 2) : 0;
  return r - l - 2 * cut > 4 ? { x: l + cut, y: t, w: r - l - 2 * cut, h: b - t } : null;
}

// Width and height of the letters themselves, in pixels. An edge can lie inside a pixel, which shows as a paler pixel.
export function inkSize(png, { x, y, w, h }, { fg, bg }) {
  const full = distance(fg, bg);
  const [cols, rows] = [new Array(w).fill(0), new Array(h).fill(0)];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (x + i < 0 || y + j < 0 || x + i >= png.width || y + j >= png.height) continue;
      const ink = Math.min(1, distance(pixel(png, x + i, y + j), bg) / full);
      cols[i] = Math.max(cols[i], ink); rows[j] = Math.max(rows[j], ink);
    }
  }
  const length = (xs) => {
    const [first, last] = [xs.findIndex((v) => v > 0.25), xs.findLastIndex((v) => v > 0.25)];
    return first < 0 ? 0 : first === last ? xs[first] : last - first - 1 + xs[first] + xs[last];
  };
  const size = { w: length(cols), h: length(rows) };
  return size.w && size.h ? size : null;
}

// Height of one line of letters, or null if the shape is too narrow or too wide to be `chars` letters.
// This separates words from an icon that only has a description.
export function textLineHeight(png, { x, y, w, h }, { fg, bg }, chars) {
  const half = distance(fg, bg) / 2;
  const lines = [];
  let line = null;
  for (let j = y; j < y + h; j++) {
    let [first, last] = [Infinity, -1];
    for (let i = x; i < x + w; i++) if (distance(pixel(png, i, j), bg) > half) { first = Math.min(first, i); last = i; }
    if (last < 0) { line = null; continue; }
    if (!line) lines.push(line = { first, last, rows: 0 });
    line.first = Math.min(line.first, first); line.last = Math.max(line.last, last); line.rows++;
  }
  if (!lines.length) return null;
  const tall = Math.max(...lines.map((l) => l.rows));
  const letters = lines.filter((l) => l.rows > tall * 0.4); // leaves out dots, accents and underlines
  const perLetter = letters.reduce((s, l) => s + l.last - l.first + 1, 0) / tall / chars;
  return perLetter > 0.35 && perLetter < 1.8 ? tall : null;
}
