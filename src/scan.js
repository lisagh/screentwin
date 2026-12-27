import { chromium } from 'playwright-core';
import { collectVisibleText, collectCss } from './collect.js';
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { readColors } from './pixels.js';
import { contrast, toHex } from './color.js';

export const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

export const THEMES = ['light', 'dark'];

export const required = (t) => (t.size >= 24 || (t.size >= 18.66 && t.weight >= 700) ? 3 : 4.5);

// Slow pages show a spinner first, and content often fades in. Wait for text, then for two identical pictures.
// Pages that never stop moving, such as carousels, are measured after a few seconds anyway.
async function settled(page, { textLimit = 25000, moveLimit = 6000 } = {}) {
  const hasText = () => page.evaluate(() => /[\p{L}\p{N}]/u.test(document.body?.innerText ?? ''));
  for (const end = Date.now() + textLimit; !await hasText(); await page.waitForTimeout(500)) if (Date.now() > end) return false;
  let last = null;
  for (const end = Date.now() + moveLimit; Date.now() < end; await page.waitForTimeout(500)) {
    const shot = await page.screenshot();
    if (last?.equals(shot)) return true;
    last = shot;
  }
  return true;
}

export async function scan(url, { viewport = 'desktop', theme = 'light', screenshot, maxScreens = 6, axePath } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ ...VIEWPORTS[viewport], locale: 'en-US', reducedMotion: 'reduce', colorScheme: theme, bypassCSP: true });
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(1500);
    if (!await settled(page)) throw new Error('The page showed no readable text within 25 seconds.');
    await page.addStyleTag({ content: '*{pointer-events:auto!important;scroll-behavior:auto!important}' });
    const css = await page.evaluate(collectCss);
    const text = [];
    for (let i = 0; i < maxScreens; i++) {
      const items = await page.evaluate(collectVisibleText);
      const shot = await page.screenshot();
      if (screenshot) writeFileSync(`${screenshot}-${i}.png`, shot);
      const png = PNG.sync.read(shot);
      // A phone browser shrinks a page that has no viewport tag, so take the scale from the picture.
      confirmBackgrounds(items, png, png.width / await page.evaluate(() => innerWidth));
      text.push(...items);
      const moved = await page.evaluate(() => { const y = scrollY; scrollBy(0, innerHeight * 0.85); return scrollY > y; });
      if (!moved) break;
      await page.waitForTimeout(700);
    }
    let axe;
    if (axePath) {
      await page.addScriptTag({ path: axePath });
      axe = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: ['color-contrast'] });
        const flat = (xs) => xs.flatMap((v) => v.nodes.map((n) => ({ html: n.html.slice(0, 160), data: n.any[0]?.data })));
        return { fail: flat(r.violations), incomplete: flat(r.incomplete).length, pass: flat(r.passes).length };
      });
    }
    return { url, finalUrl: page.url(), status: response?.status(), title: await page.title(), viewport, theme, date: new Date().toISOString(), css, axe, text, ...summarise(text) };
  } finally {
    await browser.close();
  }
}

// A picture of a page in a window as large as the design, so that a page that scrolls inside a smaller area shows all of it.
export async function shootPage(url, file, { width, height, theme = 'light' }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const phone = width < 600 && { isMobile: true, hasTouch: true };
    const context = await browser.newContext({ viewport: { width, height }, ...phone, deviceScaleFactor: 2, locale: 'en-US', reducedMotion: 'reduce', colorScheme: theme });
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (response?.status() >= 400) throw new Error(`${url} answered HTTP ${response.status()}`);
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(1500);
    if (!await settled(page)) throw new Error('The page showed no readable text within 25 seconds.');
    await page.screenshot({ path: file });
    return { below: await page.evaluate(() => Math.max(0, Math.round(document.documentElement.scrollHeight - innerHeight))) };
  } finally {
    await browser.close();
  }
}

// The background worked out from CSS must also be what the screenshot shows around the text.
export function confirmBackgrounds(items, png, scale) {
  for (const t of items) {
    const [x, y, w, h] = t.view.map((v) => Math.round(v * scale));
    if (!t.bg) { // CSS could not settle it, but a plain label can still be read from the picture
      const c = readColors(png, { x, y, w, h });
      if (c) Object.assign(t, c, { fromPixels: true, uncertain: null });
      continue;
    }
    let hit = 0; let all = 0;
    for (let j = Math.max(0, y); j < Math.min(png.height, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(png.width, x + w); i++) {
        const k = (j * png.width + i) * 4;
        all++;
        if (Math.abs(png.data[k] - t.bg[0]) < 6 && Math.abs(png.data[k + 1] - t.bg[1]) < 6 && Math.abs(png.data[k + 2] - t.bg[2]) < 6) hit++;
      }
    }
    if (!all || hit / all < 0.25) { t.bg = null; t.uncertain = 'does not match the screenshot'; }
  }
}

export function summarise(text) {
  const live = text.filter((t) => !t.disabled);
  const measured = live.filter((t) => t.bg).map((t) => ({ ...t, ratio: contrast(t.fg, t.bg), need: required(t) }));
  const fails = measured.filter((t) => t.ratio < t.need - 0.005);
  const count = (xs, key) => {
    const m = new Map();
    for (const t of xs) { const k = key(t); m.set(k, (m.get(k) ?? 0) + t.text.length); }
    return [...m].sort((a, b) => b[1] - a[1]).map(([value, chars]) => ({ value, chars }));
  };
  return {
    contrast: { measured: measured.length, notMeasured: live.length - measured.length, failed: fails.length,
      failures: fails.map((t) => ({ text: t.text, fg: toHex(t.fg), bg: toHex(t.bg), ratio: +t.ratio.toFixed(2), need: t.need, size: t.size, x: t.x, y: t.y })) },
    textColors: count(measured, (t) => toHex(t.fg)),
    surfaces: count(measured, (t) => toHex(t.bg)),
    fonts: count(live, (t) => t.family),
    sizes: count(live, (t) => t.size),
  };
}
