#!/usr/bin/env node
import { existsSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { scan } from '../src/scan.js';
import { compareScans, compareLabels, compareText } from '../src/compare.js';
import { scanAndroid } from '../src/android.js';
import { captureIos, scanImages } from '../src/image.js';
import { capture } from '../src/capture.js';
import { report } from '../src/report.js';
import { scanSource } from '../src/source.js';

const args = process.argv.slice(2);
const cmd = args.shift();
const opts = {}; const pos = [];
while (args.length) { const a = args.shift(); if (a === '--json') opts.json = true; else if (a.startsWith('--')) opts[a.slice(2)] = args.shift(); else pos.push(a); }
process.on('unhandledRejection', (e) => { console.error(`Failed: ${e.message.split('\n')[0]}`); process.exit(1); });
const pct = (n) => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);

if ((cmd === 'ios' || cmd === 'image') && pos.length) {
  try {
    const files = cmd === 'ios' ? [captureIos(pos[0], { device: opts.device })] : pos;
    const r = scanImages(files, { platform: cmd, app: opts.app, scale: +(opts.scale ?? 3) });
    if (opts.out) writeFileSync(opts.out, JSON.stringify(r, null, 1));
    console.log(`${files.join(', ')} (${r.profiles.join(', ')})\n${r.text.length} lines of text read, ${r.contrast.measured} measured, ${r.contrast.failed} below WCAG AA`);
    for (const f of r.contrast.failures.slice(0, 8)) console.log(`    ${f.ratio}:1 (needs ${f.need}) ${f.fg} on ${f.bg}  "${f.text}"`);
  } catch (e) { console.error(`Not read: ${(e.stderr?.toString().trim() || e.message).split('\n').slice(-1)[0]}`); process.exitCode = 1; }
} else if (cmd === 'capture' && pos[0]) {
  try {
    const m = capture(pos[0], { app: opts.app, device: opts.device });
    console.log(`${m.app} ${m.version} on ${m.device}, density ${m.density}\nwrote ${pos[0]}.png and ${pos[0]}.xml`);
  } catch (e) { console.error(`Not captured: ${e.message.split('\n')[0]}`); process.exitCode = 1; }
} else if (cmd === 'scan' && pos[0]) {
  const r = await scan(pos[0], { viewport: opts.viewport, screenshot: opts.screenshot, axePath: opts.axe });
  if (opts.out) { mkdirSync(dirname(opts.out), { recursive: true }); writeFileSync(opts.out, JSON.stringify(r, null, 1)); }
  const c = r.contrast;
  console.log(`${r.finalUrl} [${r.viewport}] HTTP ${r.status}`);
  console.log(`  contrast: ${c.failed} of ${c.measured} text items below WCAG AA, ${c.notMeasured} not measured`);
  for (const f of c.failures.slice(0, 5)) console.log(`    ${f.ratio}:1 (needs ${f.need}) ${f.fg} on ${f.bg}  "${f.text}"`);
  console.log(`  text colours ${r.textColors.length}, surfaces ${r.surfaces.length}, sizes ${r.sizes.length}, main font ${r.fonts[0]?.value}`);
  console.log(`  CSS colours: ${r.css.variable} via variables, ${r.css.literal} literal, ${r.css.unreadableSheets}/${r.css.sheets} stylesheets unreadable`);
} else if (cmd === 'android' && pos.length) {
  const meta = existsSync(`${pos[0]}.meta.json`) ? JSON.parse(readFileSync(`${pos[0]}.meta.json`, 'utf8')) : {};
  const r = { ...scanAndroid(pos, { app: opts.app ?? meta.app, density: +(opts.density ?? meta.density ?? 420) }), capture: meta };
  if (opts.out) writeFileSync(opts.out, JSON.stringify(r, null, 1));
  console.log(`${r.app ?? 'android'}: contrast ${r.contrast.failed} of ${r.contrast.measured} below WCAG AA, ${r.contrast.notMeasured} not measured`);
  for (const f of r.contrast.failures.slice(0, 8)) console.log(`    ${f.ratio}:1 (needs ${f.need}) ${f.fg} on ${f.bg}  "${f.text}"`);
} else if (cmd === 'compare' && pos[1]) {
  const [a, b] = pos.map((p) => JSON.parse(readFileSync(p, 'utf8')));
  const accepted = opts.accepted && existsSync(opts.accepted) ? JSON.parse(readFileSync(opts.accepted, 'utf8')).accepted ?? [] : [];
  const labels = compareLabels(a, b, { accepted });
  const words = compareText(a, b);
  const r = compareScans(a, b);
  if (opts.json) console.log(JSON.stringify({ matched: labels.length, different: labels.filter((l) => l.differs && !l.accepted).length, labels, words, overall: r }, null, 1));
  else {
    const open = labels.filter((l) => l.differs && !l.accepted);
    console.log(`${labels.length} labels appear on both sides and could be measured: ${open.length} different, ${labels.filter((l) => l.accepted).length} accepted, ${labels.filter((l) => !l.differs).length} the same`);
    for (const l of labels) console.log(`  ${l.accepted ? 'accepted ' : l.differs ? 'DIFFERENT' : 'same     '} "${l.text}"  ${l.a.fg} on ${l.a.bg}  |  ${l.b.fg} on ${l.b.bg}${l.accepted ? `  (${l.accepted})` : ''}`);
    for (const [side, xs] of [['first', words.broken.a], ['second', words.broken.b]]) for (const w of xs) console.log(`  BROKEN TEXT on the ${side} side: "${w}"`);
    for (const [side, xs] of [['first', words.onlyInA], ['second', words.onlyInB]]) if (xs.length) console.log(`  words only on the ${side} side: ${xs.slice(0, 12).map((w) => `"${w.slice(0, 40)}"`).join(', ')}${xs.length > 12 ? ` and ${xs.length - 12} more` : ''}`);
    console.log(`overall, only meaningful when both screens show the same content: text colours in common ${pct(r.text.score)}, surfaces ${pct(r.surfaces.score)}, main font ${!r.fonts.a || !r.fonts.b ? 'not known' : r.fonts.same ? 'same' : `${r.fonts.a} vs ${r.fonts.b}`}`);
  }
} else if (cmd === 'report' && pos.length && pos.every((p) => /^[^=]+=[^,]+,.+$/.test(p))) {
  const load = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const pairs = pos.map((p) => { const i = p.indexOf('='); const [a, b] = p.slice(i + 1).split(','); return { name: p.slice(0, i), a: load(a), b: load(b) }; });
  writeFileSync(opts.out ?? 'report.html', report(pairs));
  console.log(`wrote ${opts.out ?? 'report.html'}`);
} else if (cmd === 'source' && pos[0]) {
  const found = scanSource(pos[0], { tokenFiles: (opts.tokens ?? '').split(',').filter(Boolean) });
  console.log(`${found.length} hard-coded colours outside token definitions`);
  for (const f of found.slice(0, 20)) console.log(`  ${f.file}:${f.line}  ${f.value}`);
} else {
  console.log('Usage:\n  cross-platform-checker scan <url> [--viewport desktop|phone] [--out file.json] [--screenshot prefix]\n  cross-platform-checker capture <prefix> [--app package] [--device id]   (reads the Android screen that is open now)\n  cross-platform-checker android <prefix> ... [--app package] [--density 420] [--out file.json]\n  cross-platform-checker ios <prefix> [--device id] [--out file.json]   (reads the iOS Simulator screen that is open now)\n  cross-platform-checker image <shot.png> ... [--scale 3] [--out file.json]   (any screenshot, such as one from a real iPhone; macOS only)\n  cross-platform-checker compare <a.json> <b.json> [--accepted .cross-platform-checker.json] [--json]\n  cross-platform-checker report <Name=a.json,b.json> ... [--out report.html]\n  cross-platform-checker source <dir> [--tokens file,file]');
  process.exitCode = 1;
}
