// Compares a design export, such as a frame from Figma, with the finished page or a screenshot of it.
const key = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// "home@2x.png" was exported at twice the size of the design.
export const designScale = (file, given) => {
  const scale = +(given ?? file.match(/@(\d(?:\.\d+)?)x\.\w+$/i)?.[1] ?? 1);
  if (!(scale > 0 && scale <= 4)) throw new Error('scale must be a number from 1 to 4, such as 2 for a design exported at 2x');
  return scale;
};

// Pixels per point of a screenshot. A phone has 2 or 3 and is about as wide as the design. Null if that does not fit.
export function shotScale(pixels, width) {
  const scale = Math.max(1, Math.round(pixels / width));
  return Math.abs(pixels / width / scale - 1) < 0.08 ? scale : null;
}

// The same words in the same font get wider in step with the font size, so their width shows a wrong size.
// The height must change with it. If not, something else, such as an emoji, was measured along.
// `a` and `b` are the pixels per point on each side. A label shown several times matches if any version fits.
export function compareSizes(design, built, { a = 1, b = 1 } = {}) {
  const group = (scan) => {
    const m = new Map();
    for (const t of scan.text) {
      const k = key(t.text);
      if (t.ink && k && !/^\d+$/.test(k)) m.set(k, [...(m.get(k) ?? []), { ...t, line: key(t.line ?? t.text) }]);
    }
    return m;
  };
  const [first, other] = [group(design), group(built)];
  const sizes = [];
  for (const [k, ts] of first) {
    // Text that wraps in another place has other words on its first line, so its width says nothing.
    const best = ts.flatMap((t) => (other.get(k) ?? []).filter((o) => o.line === t.line).map((o) => {
      const [w, h] = [(o.ink.w / b) / (t.ink.w / a) - 1, (o.ink.h / b) / (t.ink.h / a) - 1];
      const points = Math.abs(o.ink.w / b - t.ink.w / a);
      return { text: t.text, change: w, fits: Math.abs(h - w) < 0.1, differs: Math.abs(w) > 0.035 && points > 1.5 && Math.sign(h) === Math.sign(w) };
    })).filter((s) => s.fits).sort((x, y) => Math.abs(x.change) - Math.abs(y.change))[0];
    if (best) sizes.push({ text: best.text, change: best.change, differs: best.differs });
  }
  // One change for nearly all text points to the scale of the picture or a base font size, not to single labels.
  const sorted = sizes.map((s) => s.change).sort((x, y) => x - y);
  const middle = sorted[sorted.length >> 1] ?? 0;
  const together = sizes.length >= 5 && Math.abs(middle) > 0.035 && sizes.filter((s) => Math.abs(s.change - middle) < 0.035).length > sizes.length * 0.7;
  return { sizes, overall: together ? middle : null };
}
