import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { readColors } from './pixels.js';
import { summarise } from './scan.js';

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Text and position from `uiautomator dump`, colours from the matching screenshot.
export function parseNodes(xml) {
  return [...xml.matchAll(/<node\b[^>]*>/g)].map(([n]) => {
    const at = (k) => decode(n.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1] ?? '');
    const b = at('bounds').match(/\d+/g)?.map(Number) ?? [0, 0, 0, 0];
    return { text: at('text').trim().replace(/\s+/g, ' '), pkg: at('package'), disabled: at('enabled') === 'false', x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
  }).filter((n) => /[\p{L}\p{N}]/u.test(n.text) && n.w > 4 && n.h > 4);
}

export function scanAndroid(shots, { app, density = 420 } = {}) {
  const text = [];
  const seen = new Set();
  for (const base of shots) {
    const png = PNG.sync.read(readFileSync(`${base}.png`));
    for (const n of parseNodes(readFileSync(`${base}.xml`, 'utf8'))) {
      if ((app && n.pkg !== app) || seen.has(n.text)) continue;
      seen.add(n.text);
      // Android cuts the box where another view covers the text. A sliver shows only blurred edge pixels.
      const sliver = n.h < 10 * (density / 160);
      const c = sliver ? null : readColors(png, n);
      // Android does not report text size. The box height gives an upper bound, so the
      // lenient 3:1 limit applies whenever the text could be large.
      const size = n.h / (density / 160) / 1.2;
      text.push({ ...n, fg: c?.fg ?? null, bg: c?.bg ?? null, uncertain: c ? null : sliver ? 'mostly covered or off screen' : 'not a flat background', size, weight: 400, family: 'unknown' });
    }
  }
  return { platform: 'android', app, date: new Date().toISOString(), text, ...summarise(text), fonts: [], sizes: [] };
}
