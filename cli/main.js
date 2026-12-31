import { appendFileSync, existsSync, writeFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { scan, shootPage, VIEWPORTS, THEMES } from '../src/scan.js';
import { compareScans, compareLabels, compareText } from '../src/compare.js';
import { scanAndroid } from '../src/android.js';
import { captureIos, scanImages } from '../src/image.js';
import { capture } from '../src/capture.js';
import { pairFolders } from '../src/folders.js';
import { compareSizes, designScale, shotScale } from '../src/design.js';
import { report } from '../src/report.js';
import { scanSource } from '../src/source.js';
import { parsePages, parseRules, readSettings, sides, judge, markdown, annotation, unusedPairs, pairNote, waitFor } from '../src/check.js';
import { androidDevice, iosDevice } from '../src/device.js';
import { planInit, writeInit, rule } from '../src/init.js';

const args = process.argv.slice(2);
const cmd = args.shift();
const opts = {}; const pos = [];
while (args.length) { const a = args.shift(); if (a === '--json' || a === '--write' || a === '--design') opts[a.slice(2)] = true; else if (a.startsWith('--')) opts[a.slice(2)] = args.shift(); else pos.push(a); }
const settings = (file) => {
  if (!file || !existsSync(file)) return { accepted: [], pairs: [] };
  try { return readSettings(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Cannot use ${file}: ${e.message}`); }
};
const theme = opts.theme || undefined;
if (theme && !THEMES.includes(theme)) throw new Error(`theme must be light or dark, not "${theme}"`);
// Compare takes saved results, screenshots, or one of each.
const load = (file) => {
  if (/\.json$/i.test(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (!existsSync(file)) throw new Error(`Cannot find ${file}`);
  try { return scanImages([file]); } catch (e) { throw new Error(`Cannot read ${file}: ${(e.stderr?.toString().trim() || e.message).split('\n').at(-1)}`); }
};
// With --fail-on, compare exits with 1 like check does. A screen that could not be compared always counts.
const failOn = (input) => {
  if (input === undefined) return null;
  const rules = parseRules(input);
  if (rules.includes('contrast')) throw new Error('compare can fail on differences and broken-text. For contrast, use check');
  return rules;
};
const fails = (rules, { matched, different, broken }) => !matched || (rules.includes('differences') && different > 0) || (rules.includes('broken-text') && broken.a.length + broken.b.length > 0);
const isFolder = (path) => existsSync(path) && statSync(path).isDirectory();
const notMeasured = (xs) => `  not measured, check by eye: ${xs.map((w) => `"${w.slice(0, 60)}"`).join(', ')}`;
const isUrl = (path) => /^(https?|file):\/\//i.test(path);
// The design sets the size of the window. Both sides are then read from a picture in the same way.
async function loadDesign([design, built]) {
  if (isUrl(design) || !/\.png$/i.test(design)) throw new Error('With --design, give the design first, exported as a PNG');
  if (/\.json$/i.test(built) || isFolder(built)) throw new Error('With --design, the second side is an address or a screenshot');
  if (!existsSync(design)) throw new Error(`Cannot find ${design}`);
  const png = PNG.sync.read(readFileSync(design));
  const scale = designScale(design, opts.scale);
  const [width, height] = [Math.round(png.width / scale), Math.round(png.height / scale)];
  const a = load(design);
  if (!isUrl(built)) {
    const b = load(built);
    return { a, b, scales: { a: scale, b: shotScale(b.width, width) }, notes: [] };
  }
  const tall = Math.min(height, 8000); // Chrome cannot take a much larger picture
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-'));
  try {
    const file = opts.screenshot ? `${opts.screenshot}.png` : join(dir, 'page.png');
    const { below } = await shootPage(built, file, { width, height: tall, theme });
    const b = load(file);
    const notes = [`opened ${built} at ${width} x ${tall}, the size of the design${scale === 1 ? '. If the design was exported at 2x, add --scale 2' : ''}`];
    if (below) notes.push(`the page goes on for ${below} pixels below the design, and that part was not checked`);
    return { a, b, scales: { a: scale, b: b.width / width }, notes };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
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
  const r = await scan(pos[0], { viewport: opts.viewport, theme, screenshot: opts.screenshot, axePath: opts.axe });
  if (opts.out) { mkdirSync(dirname(opts.out), { recursive: true }); writeFileSync(opts.out, JSON.stringify(r, null, 1)); }
  const c = r.contrast;
  console.log(`${r.finalUrl} [${r.viewport}, ${r.theme}] HTTP ${r.status}`);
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
} else if (cmd === 'compare' && !opts.design && pos[1] && pos.slice(0, 2).some(isFolder)) {
  if (!pos.slice(0, 2).every(isFolder)) throw new Error('Give compare two files or two folders, not one of each');
  const rules = failOn(opts['fail-on']);
  const { accepted, pairs } = settings(opts.accepted);
  const files = pairFolders(pos[0], pos[1]);
  if (!files.pairs.length) throw new Error(`No file has the same name in ${pos[0]} and ${pos[1]}. Name both files of a screen the same, such as login.png`);
  const screens = files.pairs.map(({ name, a, b }) => {
    try {
      const [x, y] = [load(a), load(b)];
      for (const [file, r] of [[a, x], [b, y]]) if (!Array.isArray(r?.text)) throw new Error(`${file} is not a saved ScreenTwin result`);
      const skipped = [];
      const unmeasured = [];
      const labels = compareLabels(x, y, { accepted, pairs, skipped, unmeasured });
      const { broken } = compareText(x, y);
      return { name, matched: labels.length, different: labels.filter((l) => l.differs && !l.accepted).length, labels, skipped, unmeasured, broken };
    } catch (e) { return { name, error: e.message.split('\n')[0] }; }
  });
  if (screens.some((s) => s.error || (rules && fails(rules, s))) || (rules && files.onlyInA.length + files.onlyInB.length)) process.exitCode = 1;
  if (opts.json) console.log(JSON.stringify({ screens, onlyInA: files.onlyInA, onlyInB: files.onlyInB }, null, 1));
  else {
    for (const s of screens) {
      const broken = s.error ? [] : [...new Set([...s.broken.a, ...s.broken.b])];
      const accepted = s.error ? 0 : s.labels.filter((l) => l.accepted).length;
      const state = s.error ? 'NOT READ ' : s.different || broken.length ? 'DIFFERENT' : s.matched ? 'same     ' : 'NO MATCH ';
      console.log(`${state} ${s.name}  ${s.error ?? (s.matched ? `${s.matched} labels compared, ${s.different} different${accepted ? `, ${accepted} accepted` : ''}` : 'no label appears on both sides and could be measured')}`);
      for (const l of s.labels ?? []) if (l.differs && !l.accepted) console.log(`  DIFFERENT "${l.text}"  ${l.a.fg} on ${l.a.bg}  |  ${l.b.fg} on ${l.b.bg}`);
      for (const w of s.skipped ?? []) console.log(`  not compared: "${w}" is much larger on one side, so it may be a different part of the screen`);
      if (s.unmeasured?.length) console.log(notMeasured(s.unmeasured));
      for (const w of broken) console.log(`  BROKEN TEXT "${w}"`);
    }
    for (const [dir, xs] of [[pos[0], files.onlyInA], [pos[1], files.onlyInB]]) if (xs.length) console.log(`only in ${dir}, not compared: ${xs.join(', ')}`);
    const count = (f) => screens.filter(f).length;
    const [none, unread] = [count((s) => !s.error && !s.matched), count((s) => s.error)];
    const missed = screens.reduce((n, s) => n + (s.unmeasured?.length ?? 0), 0);
    console.log(`${screens.length} screens in both folders: ${count((s) => s.different || s.broken?.a.length || s.broken?.b.length)} with differences${none ? `, ${none} with no matching label` : ''}${unread ? `, ${unread} not read` : ''}${missed ? `. ${missed} labels could not be measured` : ''}`);
  }
} else if (cmd === 'compare' && pos[1]) {
  const rules = failOn(opts['fail-on']);
  const design = opts.design ? await loadDesign(pos) : null;
  const [a, b] = design ? [design.a, design.b] : pos.slice(0, 2).map(load);
  const { sizes, overall } = design?.scales.b ? compareSizes(a, b, design.scales) : { sizes: [], overall: null };
  const { accepted, pairs } = settings(opts.accepted);
  const skipped = [];
  const unmeasured = [];
  const labels = compareLabels(a, b, { accepted, pairs, skipped, unmeasured });
  const words = compareText(a, b);
  const r = compareScans(a, b);
  const different = labels.filter((l) => l.differs && !l.accepted).length + sizes.filter((s) => s.differs).length;
  if (rules && fails(rules, { matched: labels.length, different, broken: words.broken })) process.exitCode = 1;
  if (opts.json) console.log(JSON.stringify({ matched: labels.length, different: labels.filter((l) => l.differs && !l.accepted).length, labels, skipped, unmeasured, words, overall: r, ...(design && { sizes: design.scales.b ? sizes : null, allSizes: overall, notes: design.notes }) }, null, 1));
  else {
    for (const n of design?.notes ?? []) console.log(n);
    const open = labels.filter((l) => l.differs && !l.accepted);
    console.log(`${labels.length} labels appear on both sides and could be measured: ${open.length} different, ${labels.filter((l) => l.accepted).length} accepted, ${labels.filter((l) => !l.differs).length} the same`);
    for (const l of labels) console.log(`  ${l.accepted ? 'accepted ' : l.differs ? 'DIFFERENT' : 'same     '} "${l.text}"  ${l.a.fg} on ${l.a.bg}  |  ${l.b.fg} on ${l.b.bg}${l.accepted ? `  (${l.accepted})` : ''}`);
    if (design && !design.scales.b) console.log('text size: not compared, because the screenshot and the design have different widths');
    else if (design) {
      const change = (n) => `about ${Math.abs(Math.round(n * 100))}% ${n > 0 ? 'larger' : 'smaller'} than in the design`;
      const wrong = sizes.filter((s) => s.differs);
      console.log(`text size: ${sizes.length} labels compared, ${wrong.length} different`);
      if (overall !== null) console.log(`  nearly all text is ${change(overall)}. Check the scale of the pictures and the base font size first`);
      else for (const s of wrong) console.log(`  DIFFERENT SIZE "${s.text}"  ${change(s.change)}`);
    }
    for (const s of skipped) console.log(`  not compared: "${s}" is much larger on one side, so it may be a different part of the screen`);
    if (unmeasured.length) console.log(notMeasured(unmeasured));
    for (const p of pairs) if (!labels.some((l) => l.pair === p)) console.log(`  not compared: the pair "${p[0]}" and "${p[1]}"`);
    for (const [side, xs] of [['first', words.broken.a], ['second', words.broken.b]]) for (const w of xs) console.log(`  BROKEN TEXT on the ${side} side: "${w}"`);
    for (const [side, xs] of [['first', words.onlyInA], ['second', words.onlyInB]]) if (xs.length) console.log(`  words only on the ${side} side: ${xs.slice(0, 12).map((w) => `"${w.slice(0, 40)}"`).join(', ')}${xs.length > 12 ? ` and ${xs.length - 12} more` : ''}`);
    console.log(`overall, only meaningful when both screens show the same content: text colours in common ${pct(r.text.score)}, surfaces ${pct(r.surfaces.score)}, main font ${!r.fonts.a || !r.fonts.b ? 'not known' : r.fonts.same ? 'same' : `${r.fonts.a} vs ${r.fonts.b}`}`);
  }
} else if (cmd === 'report' && pos.length && pos.every((p) => /^[^=]+=[^,]+,.+$/.test(p))) {
  const load = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const pairs = pos.map((p) => { const i = p.indexOf('='); const [a, b] = p.slice(i + 1).split(','); return { name: p.slice(0, i), a: load(a), b: load(b) }; });
  writeFileSync(opts.out ?? 'report.html', report(pairs));
  console.log(`wrote ${opts.out ?? 'report.html'}`);
} else if (cmd === 'init') {
  const dir = pos[0] ?? '.';
  const surfaces = { web: opts.web, android: opts.android, ios: opts.ios };
  const changes = planInit(dir, surfaces);
  if (opts.write) writeInit(dir, changes);
  for (const c of changes) console.log(`${opts.write ? 'done' : 'would'}: ${c.action} ${c.file}`);
  const names = changes.map((c) => c.file);
  if (names.length === 1 && names[0] === 'AGENTS.md' && !existsSync(`${dir}/CLAUDE.md`)) console.log('note: there is no CLAUDE.md, so Claude Code may not read this rule');
  if (names.length === 1 && names[0] === 'CLAUDE.md') console.log('note: Codex and some other assistants read AGENTS.md, not CLAUDE.md');
  if (!opts.write) console.log(`\n${rule(surfaces)}\n\nNothing was written. Run again with --write to make the change.`);
} else if (cmd === 'check' && pos.length) {
  const pages = parsePages(pos.join('\n'));
  const rules = parseRules(opts['fail-on']);
  const viewport = opts.viewport || undefined;
  if (viewport && !Object.hasOwn(VIEWPORTS, viewport)) throw new Error(`viewport must be desktop or phone, not "${viewport}"`);
  const apps = { android: opts['android-app'], ios: opts['ios-app'] };
  for (const page of pages) for (const { platform } of page.apps ?? []) if (!apps[platform]) throw new Error(`"${page.name}" needs ${platform}-app, the path of the built app or the identifier of an installed one`);
  // Two devices can be set to different themes, which would make every label differ.
  const deviceTheme = theme ?? (pages.some((p) => p.apps?.length === 2) ? 'light' : undefined);
  const { accepted, pairs } = settings(opts.accepted ?? '.screentwin.json');
  const out = opts.out ?? 'screentwin-results';
  mkdirSync(out, { recursive: true });
  const results = [];
  const devices = {};
  const device = (platform) => (devices[platform] ??= { android: androidDevice, ios: iosDevice }[platform](apps[platform], { theme: deviceTheme }));
  try {
    for (const [i, page] of pages.entries()) {
      const two = sides(page, viewport);
      let result;
      try {
        const scans = [];
        for (const [j, side] of two.entries()) {
          const prefix = join(out, `${i + 1}-${j + 1}`);
          if (side.url) await waitFor(side.url);
          const r = side.app ? await device(side.app.platform).scan(side.app.link, prefix)
            : await scan(side.url, { viewport: side.viewport, theme, screenshot: prefix });
          writeFileSync(`${prefix}.json`, JSON.stringify(r, null, 1));
          scans.push(r);
        }
        result = judge(...scans, { accepted, pairs, rules });
      } catch (e) {
        if (/browserType\.launch/.test(e.message)) throw e; // no browser, so no page can be checked
        result = { error: e.message.split('\n')[0] };
      }
      results.push({ name: page.name, labels: two.map((s) => s.label), result });
      console.log(`${result.error ? 'NOT CHECKED' : result.failed ? 'FAILED     ' : 'passed     '} ${page.name}  ${result.error ?? `${result.compared} labels compared, ${result.found.differences.length} different, ${result.accepted} accepted, ${result.found['broken-text'].length} broken, ${result.found.contrast.length} low contrast`}`);
      for (const l of result.found?.differences ?? []) console.log(`  DIFFERENT "${l.text}"  ${l.a.fg} on ${l.a.bg}  |  ${l.b.fg} on ${l.b.bg}`);
      if (result.unmeasured?.length) console.log(notMeasured(result.unmeasured));
      for (const t of result.found?.['broken-text'] ?? []) console.log(`  BROKEN TEXT "${t}"`);
    }
  } finally { for (const d of Object.values(devices)) d.close(); }
  for (const p of unusedPairs(pairs, results)) console.log(`note: ${pairNote(p)}`);
  const summary = markdown(results, rules, { theme, pairs });
  writeFileSync(join(out, 'summary.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (process.env.GITHUB_ACTIONS) for (const line of results.map(annotation).filter(Boolean)) console.log(line);
  if (results.some(({ result }) => result.error || result.failed)) process.exitCode = 1;
} else if (cmd === 'source' && pos[0]) {
  const found = scanSource(pos[0], { tokenFiles: (opts.tokens ?? '').split(',').filter(Boolean) });
  console.log(`${found.length} hard-coded colours outside token definitions`);
  for (const f of found.slice(0, 20)) console.log(`  ${f.file}:${f.line}  ${f.value}`);
} else {
  console.log('Usage:\n  screentwin scan <url> [--viewport desktop|phone] [--theme light|dark] [--out file.json] [--screenshot prefix]\n  screentwin capture <prefix> [--app package] [--device id]   (reads the Android screen that is open now)\n  screentwin android <prefix> ... [--app package] [--density 420] [--out file.json]\n  screentwin ios <prefix> [--device id] [--out file.json]   (reads the iOS Simulator screen that is open now)\n  screentwin image <shot.png> ... [--scale 3] [--out file.json]   (any screenshot, such as one from a real iPhone; macOS only)\n  screentwin compare <a.json|a.png> <b.json|b.png> [--accepted .screentwin.json] [--fail-on differences,broken-text|none] [--json]\n  screentwin compare <folder> <folder> [--accepted .screentwin.json] [--fail-on differences,broken-text|none] [--json]   (compares the files that have the same name in both folders)\n  screentwin compare --design <design.png> <url|screenshot.png> [--scale 2] [--theme light|dark] [--screenshot prefix] [--fail-on differences,broken-text|none] [--json]   (a design export against the finished page or app; also checks text size)\n  screentwin report <Name=a.json,b.json> ... [--out report.html]\n  screentwin check "Name: <url> [second url | android[:link] | ios[:link]]" ... [--android-app app.apk|package] [--ios-app My.app|bundle.id] [--fail-on differences,broken-text,contrast|none] [--viewport desktop|phone] [--theme light|dark] [--accepted .screentwin.json] [--out folder]   (for CI; exits with 1 when a page fails)\n  screentwin check "Name: ios[:link] android[:link]" ... --ios-app My.app|bundle.id --android-app app.apk|package   (opens the same screen in both apps and compares them; macOS only)\n  screentwin source <dir> [--tokens file,file]\n  screentwin init [project] [--web url] [--android package] [--ios app] [--write]   (adds a rule for AI assistants; shows it first, writes only with --write)');
  process.exitCode = 1;
}
