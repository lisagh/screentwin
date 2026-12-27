import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { distance } from './color.js';
import { inkSize, readColors, textLineHeight } from './pixels.js';
import { summarise } from './scan.js';

const READER = fileURLToPath(new URL('./read-text.swift', import.meta.url));

// Recognition returns one item per line, so the last word of a wrapped sentence looks like a label of its own.
// Join a line to the one above it when it starts in lower case, right below it, with the same edge and colours.
export function joinLines(items) {
  const out = [];
  for (const t of [...items].sort((a, b) => a.y - b.y)) {
    const above = /^\p{Ll}/u.test(t.text) && t.fg && out.findLast(({ last: p }) => {
      const h = Math.max(p.h, t.h);
      const space = t.y - p.y - p.h;
      return p.fg && !/[.!?:]$/.test(p.text) && Math.abs(t.x - p.x) < h * 0.5 && space > -h * 0.5 && space < h * 0.7
        && distance(t.fg, p.fg) < 3 && distance(t.bg, p.bg) < 3;
    });
    if (!above) { out.push({ label: { ...t }, last: t }); continue; }
    const l = above.label;
    const [right, bottom] = [Math.max(l.x + l.w, t.x + t.w), Math.max(l.y + l.h, t.y + t.h)];
    Object.assign(l, { line: l.line ?? l.text, text: `${l.text} ${t.text}`, x: Math.min(l.x, t.x), w: right - Math.min(l.x, t.x), h: bottom - l.y });
    above.last = t;
  }
  return out.map((o) => o.label);
}

// Any screenshot: a simulator, a real iPhone, or a design export. Text comes from recognition, so it can contain mistakes.
export function scanImages(files, { platform = 'image', scale = 3, app, minConfidence = 0.5 } = {}) {
  if (process.platform !== 'darwin') throw new Error('Reading text from screenshots needs macOS.');
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-'));
  const text = [];
  const profiles = new Set();
  let width = null;
  try {
    files.forEach((file, i) => {
      const srgb = join(dir, `${i}.png`);
      const out = JSON.parse(execFileSync('swift', [READER, file, srgb], { maxBuffer: 1 << 26, timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] }));
      profiles.add(out.profile);
      const png = PNG.sync.read(readFileSync(srgb));
      width = files.length === 1 ? png.width : null;
      const lines = [];
      for (const t of out.items) {
        if (t.confidence < minConfidence || !/[\p{L}\p{N}]/u.test(t.text)) continue;
        const pad = Math.round(t.h * 0.15); // recognition boxes are tight, so take in a little background
        const box = { x: Math.round(t.x) - pad, y: Math.round(t.y) - pad, w: Math.round(t.w) + 2 * pad, h: Math.round(t.h) + 2 * pad };
        const c = readColors(png, box);
        // Height of the letters as a share of the screen width. Unknown when an icon may be part of the words.
        const letters = c && !/^\S\s/u.test(t.text) && textLineHeight(png, box, c, [...t.text.replace(/\s/g, '')].length);
        // A checkbox or bullet can be read as a mark in front of the words, so those are left out too.
        const ink = c && !/^(\S\s|[^\p{L}\p{N}])/u.test(t.text) && inkSize(png, { x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 }, c);
        // An icon before the words is often read as a symbol, such as "$ Unpin". Leave it out.
        lines.push({ ...t, ...(letters && { letters: letters / png.width }), ...(ink && { ink }), text: t.text.replace(/^[^\p{L}\p{N}]\s+/u, ''), disabled: false, fg: c?.fg ?? null, bg: c?.bg ?? null, uncertain: c ? null : 'not a flat background', size: (t.h / scale) * 1.3, weight: 400, family: 'unknown' });
      }
      text.push(...joinLines(lines));
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return { platform, app, date: new Date().toISOString(), profiles: [...profiles], recognised: true, width, text, ...summarise(text), fonts: [], sizes: [] };
}

export function captureIos(prefix, { device = 'booted' } = {}) {
  mkdirSync(dirname(prefix), { recursive: true });
  execFileSync('xcrun', ['simctl', 'io', device, 'screenshot', `${prefix}.png`], { timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  return `${prefix}.png`;
}
