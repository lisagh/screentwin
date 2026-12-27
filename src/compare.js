import { parseHex, distance, toHex } from './color.js';

export const VISIBLE = 2.3;

// Share of A's text (by characters) whose colour has a visually equal colour in B, and back.
export function compareColors(a, b, threshold = VISIBLE) {
  const near = (hex, list) => list.reduce((best, o) => {
    const d = distance(parseHex(hex), parseHex(o.value));
    return d < best.d ? { d, value: o.value } : best;
  }, { d: Infinity });
  const oneWay = (from, to) => {
    const total = from.reduce((s, c) => s + c.chars, 0);
    const missing = from.map((c) => ({ ...c, nearest: near(c.value, to) })).filter((c) => c.nearest.d > threshold);
    return { share: total ? 1 - missing.reduce((s, c) => s + c.chars, 0) / total : null, missing };
  };
  const [ab, ba] = [oneWay(a, b), oneWay(b, a)];
  return { score: ab.share === null || ba.share === null ? null : (ab.share + ba.share) / 2, onlyInA: ab.missing, onlyInB: ba.missing };
}

// Expo and similar tools name each weight as its own family, such as Poppins_500Medium.
export const fontBase = (f = '') => f.replace(/[_-](\d{3})?(thin|extralight|light|regular|medium|semibold|bold|extrabold|black)?$/i, '').toLowerCase();

export function compareScans(a, b) {
  return {
    text: compareColors(a.textColors, b.textColors),
    surfaces: compareColors(a.surfaces, b.surfaces),
    fonts: { a: a.fonts[0]?.value, b: b.fonts[0]?.value, same: fontBase(a.fonts[0]?.value) === fontBase(b.fonts[0]?.value) },
  };
}

const key = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); // text recognition loses some spaces

// Text recognition can read an icon as one extra character: a pin before "Unpin" becomes "4 Unpin".
// Returns the label without that first character, or null if there is none.
const withoutIcon = (scan, text) => {
  const rest = scan.recognised && text.match(/^\s*[\p{L}\p{N}]\s+(.+)$/u)?.[1];
  return rest && key(rest).length > 2 ? rest : null;
};

const BROKEN = /\b(NaN|undefined|null|Infinity|Invalid Date)\b|\[object \w+\]/;

// Words seen on one side only. Often harmless (scrolling, dates, recognition), but it also shows missing or broken text.
export function compareText(a, b) {
  const all = (scan) => [...new Map(scan.text.map((t) => [key(t.text), t.text])).entries()].filter(([k]) => k);
  const only = (scan, x, y) => {
    const joined = y.map(([k]) => k).join('|');
    const exact = new Set(y.map(([k]) => k));
    return x.filter(([k, text]) => !joined.includes(k) && !exact.has(key(withoutIcon(scan, text) ?? ''))).map(([, text]) => text);
  };
  const [ta, tb] = [all(a), all(b)];
  const broken = (scan) => scan.text.filter((t) => BROKEN.test(t.text)).map((t) => t.text);
  return { onlyInA: only(a, ta, tb), onlyInB: only(b, tb, ta), broken: { a: broken(a), b: broken(b) } };
}

// The strongest evidence: the same words, shown in visibly different colours.
// A label shown several times matches if any of its versions looks the same on the other side.
// `accepted` lists differences the team decided to keep. They count only while the colours stay the same.
// Two screenshots also give the size of the letters. The same word in a very different size, such as a page title
// and a menu item, is probably not the same element, so it goes to `skipped` instead.
// Labels on both sides that could not be measured on one of them go to `unmeasured`, so they are not mistaken for a match.
// `pairs` lists labels that do the same job in other words, such as "Sign in with Google" and "Continue with Google".
export function compareLabels(a, b, { threshold = VISIBLE, accepted = [], pairs = [], skipped = [], unmeasured = [] } = {}) {
  const group = (scan) => {
    const m = new Map();
    for (const t of scan.text) {
      const k = key(t.text);
      if (!t.bg || !k || /^\d+$/.test(k)) continue; // bare numbers match by accident
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return m;
  };
  // Drop a first character that may be an icon only when the rest is a label on the other side or in a
  // pair, so "2 items" and "3 items" stay different labels.
  const dropIcons = (scan, own, other) => {
    const known = new Set([...other.keys(), ...pairs.flat().map(key)]);
    const found = new Map();
    for (const [k, ts] of own) {
      const rest = withoutIcon(scan, ts[0].text);
      const r = rest && key(rest);
      if (r && !known.has(k) && known.has(r) && !own.has(r)) found.set(r, [...(found.get(r) ?? []), ...ts.map((t) => ({ ...t, text: rest }))]);
    }
    return new Map([...own, ...found]);
  };
  const gap = (t, o) => Math.max(distance(t.fg, o.fg), distance(t.bg, o.bg));
  const alike = (t, o) => !t.letters || !o.letters || Math.max(t.letters / o.letters, o.letters / t.letters) < 1.5;
  const look = (t) => ({ fg: toHex(t.fg), bg: toHex(t.bg) });
  const same = (x, y) => x.fg === y.fg && x.bg === y.bg;
  const [ga, gb] = [group(a), group(b)];
  const [first, other] = [dropIcons(a, ga, gb), dropIcons(b, gb, ga)];
  const match = (k, l, pair) => {
    const [t, o] = first.get(k).flatMap((x) => other.get(l).map((y) => [x, y])).filter((p) => alike(...p)).sort((p, q) => gap(...p) - gap(...q))[0] ?? [];
    if (!t) { skipped.push(first.get(k)[0].text); return null; }
    const r = { text: pair ? `${t.text} / ${o.text}` : t.text, a: look(t), b: look(o), differs: gap(t, o) > threshold, ...(pair && { pair }) };
    const note = r.differs && accepted.find((x) => key(x.text) === key(r.text) && same(x.a, r.a) && same(x.b, r.b));
    return note ? { ...r, accepted: note.reason || 'no reason given' } : r;
  };
  const both = (k, l) => first.has(k) && other.has(l);
  // The two labels of a pair may be on either side.
  const paired = pairs.flatMap((pair) => {
    const [k, l] = pair.map(key);
    return [[k, l], [l, k]].filter(([x, y]) => x !== y && both(x, y)).map(([x, y]) => match(x, y, pair));
  });
  const texts = (scan) => new Map(scan.text.filter((t) => !/^\d*$/.test(key(t.text))).map((t) => [key(t.text), t.text]));
  const [ta, tb] = [texts(a), texts(b)];
  for (const [k, text] of ta) if (tb.has(k) && !both(k, k)) unmeasured.push(text);
  return [...[...first.keys()].filter((k) => both(k, k)).map((k) => match(k, k)), ...paired].filter(Boolean);
}
