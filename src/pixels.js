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
  const bg = [...top[0][0].split(',').map(Number), 1];
  if (top[0][1] / px.length < 0.4) return null;
  const far = top.map(([k, n]) => { const c = [...k.split(',').map(Number), 1]; return { c, n, d: distance(c, bg) }; });
  const max = Math.max(...far.filter((f) => f.n >= 3).map((f) => f.d));
  if (!(max > 3)) return null;
  const fg = far.filter((f) => f.d > max * 0.9).sort((a, b) => b.n - a.n)[0].c;
  const v = [0, 1, 2].map((i) => fg[i] - bg[i]);
  const len = v.reduce((s, q) => s + q * q, 0);
  const explained = px.filter((c) => {
    const t = Math.min(1, Math.max(0, v.reduce((s, q, i) => s + q * (c[i] - bg[i]), 0) / len));
    return Math.hypot(...[0, 1, 2].map((i) => c[i] - bg[i] - t * v[i])) < 24;
  }).length;
  return explained / px.length > 0.97 ? { fg, bg } : null;
}
