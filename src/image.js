import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { readColors } from './pixels.js';
import { summarise } from './scan.js';

const READER = fileURLToPath(new URL('./read-text.swift', import.meta.url));

// Any screenshot: a simulator, a real iPhone, or a design export. Text comes from recognition, so it can contain mistakes.
export function scanImages(files, { platform = 'image', scale = 3, app, minConfidence = 0.5 } = {}) {
  if (process.platform !== 'darwin') throw new Error('Reading text from screenshots needs macOS.');
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-'));
  const text = [];
  const profiles = new Set();
  try {
    files.forEach((file, i) => {
      const srgb = join(dir, `${i}.png`);
      const out = JSON.parse(execFileSync('swift', [READER, file, srgb], { maxBuffer: 1 << 26, timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] }));
      profiles.add(out.profile);
      const png = PNG.sync.read(readFileSync(srgb));
      for (const t of out.items) {
        if (t.confidence < minConfidence || !/[\p{L}\p{N}]/u.test(t.text)) continue;
        const pad = Math.round(t.h * 0.15); // recognition boxes are tight, so take in a little background
        const c = readColors(png, { x: Math.round(t.x) - pad, y: Math.round(t.y) - pad, w: Math.round(t.w) + 2 * pad, h: Math.round(t.h) + 2 * pad });
        // An icon before the words is often read as a symbol, such as "$ Unpin". Leave it out.
        text.push({ ...t, text: t.text.replace(/^[^\p{L}\p{N}]\s+/u, ''), disabled: false, fg: c?.fg ?? null, bg: c?.bg ?? null, uncertain: c ? null : 'not a flat background', size: (t.h / scale) * 1.3, weight: 400, family: 'unknown' });
      }
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return { platform, app, date: new Date().toISOString(), profiles: [...profiles], recognised: true, text, ...summarise(text), fonts: [], sizes: [] };
}

export function captureIos(prefix, { device = 'booted' } = {}) {
  mkdirSync(dirname(prefix), { recursive: true });
  execFileSync('xcrun', ['simctl', 'io', device, 'screenshot', `${prefix}.png`], { timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  return `${prefix}.png`;
}
