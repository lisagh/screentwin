import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { labelBox, readColors, textLineHeight } from './pixels.js';
import { summarise } from './scan.js';

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Text and position from `uiautomator dump`, colours from the matching screenshot.
// Flutter apps leave `text` empty and put their words in `content-desc`. Other apps use that
// field to describe icons, so it is read only when an app shows no ordinary text on the screen.
export function parseNodes(xml) {
  const nodes = [...xml.matchAll(/<node\b[^>]*>/g)].map(([n]) => {
    const at = (k) => decode(n.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1] ?? '');
    const b = at('bounds').match(/\d+/g)?.map(Number) ?? [0, 0, 0, 0];
    return { text: at('text'), desc: at('content-desc'), input: at('class').endsWith('EditText'), pkg: at('package'), disabled: at('enabled') === 'false', x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
  });
  const words = (s) => /[\p{L}\p{N}]/u.test(s);
  const ordinary = new Set(nodes.filter((n) => words(n.text) && !n.input).map((n) => n.pkg));
  return nodes.map(({ desc, input, ...n }) => {
    const described = !words(n.text) && !ordinary.has(n.pkg);
    const raw = (described ? desc : n.text).trim();
    return { ...n, text: raw.replace(/\s+/g, ' '), ...(described && { described, merged: /\n/.test(raw) }) };
  }).filter((n) => words(n.text) && n.w > 4 && n.h > 4);
}

// A description may belong to an icon or cover a whole button, so check the pixels before trusting it.
function readDescribed(png, n) {
  if (n.merged) return { why: 'several texts in one element' };
  const box = labelBox(png, n);
  const c = box && readColors(png, box);
  if (!c) return { why: 'not a flat background' };
  const line = textLineHeight(png, box, c, [...n.text.replace(/\s/g, '')].length);
  return line ? { c, line } : { why: 'may be an icon, not text' };
}

export function scanAndroid(shots, { app, density = 420 } = {}) {
  const text = [];
  const seen = new Set();
  for (const base of shots) {
    const png = PNG.sync.read(readFileSync(`${base}.png`));
    for (const { described, merged, ...n } of parseNodes(readFileSync(`${base}.xml`, 'utf8'))) {
      if ((app && n.pkg !== app) || seen.has(n.text)) continue;
      seen.add(n.text);
      // Android cuts the box where another view covers the text. A sliver shows only blurred edge pixels.
      const sliver = n.h < 10 * (density / 160);
      const d = described && !sliver ? readDescribed(png, { ...n, merged }) : null;
      const c = sliver ? null : d ? d.c : readColors(png, n);
      // Android does not report text size. The box height gives an upper bound, so the
      // lenient 3:1 limit applies whenever the text could be large.
      // A described box can be a whole button, so there the height of the letters gives the bound.
      const size = d?.line ? d.line / 0.5 / (density / 160) : n.h / (density / 160) / 1.2;
      text.push({ ...n, fg: c?.fg ?? null, bg: c?.bg ?? null, uncertain: c ? null : sliver ? 'mostly covered or off screen' : d?.why ?? 'not a flat background', size, weight: 400, family: 'unknown' });
    }
  }
  return { platform: 'android', app, date: new Date().toISOString(), text, ...summarise(text), fonts: [], sizes: [] };
}
