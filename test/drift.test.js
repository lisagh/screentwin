import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { contrast, parseHex, distance } from '../src/color.js';
import { parseNodes, scanAndroid } from '../src/android.js';
import { readColors, samePicture } from '../src/pixels.js';
import { compareColors, compareLabels, compareText, fontBase } from '../src/compare.js';
import { joinLines, scanImages } from '../src/image.js';
import { scanSource } from '../src/source.js';
import { planInit, writeInit } from '../src/init.js';
import { androidDevice, isAppId, pickIphone, shellQuote } from '../src/device.js';
import { frontWindow } from '../src/capture.js';
import { compareSizes, designScale, shotScale } from '../src/design.js';
import { parsePages, parseRules, readSettings, sides, judge, markdown, annotation } from '../src/check.js';
import { scan, confirmBackgrounds } from '../src/scan.js';

test('contrast matches known WCAG values', () => {
  assert.equal(contrast(parseHex('#000'), parseHex('#fff')), 21);
  assert.equal(contrast(parseHex('#767676'), parseHex('#fff')).toFixed(2), '4.54');
});

test('colour distance matches reference Lab values', () => {
  assert.ok(Math.abs(distance(parseHex('#000'), parseHex('#fff')) - 100) < 0.1);
  assert.ok(distance(parseHex('#000'), parseHex('#010101')) < 1);
  assert.ok(distance(parseHex('#1cb0f6'), parseHex('#58cc02')) > 50);
});

test('colour comparison ignores invisible differences and reports visible ones', () => {
  assert.ok(distance(parseHex('#2f4b52'), parseHex('#304b52')) < 2);
  const a = [{ value: '#111111', chars: 80 }, { value: '#ff0000', chars: 20 }];
  const r = compareColors(a, [{ value: '#121212', chars: 50 }]);
  assert.equal(r.onlyInA[0].value, '#ff0000');
  assert.equal(r.score, 0.9);
  assert.equal(compareColors(a, []).score, null);
});

test('source scan skips tokens and comments', () => {
  const d = mkdtempSync(join(tmpdir(), 'drift-'));
  writeFileSync(join(d, 'theme.js'), "export const red = '#ff0000';");
  writeFileSync(join(d, 'a.css'), ':root { --ink: #111111; }\n#fade {\n color: #abcdef; /* #000000 */\n}');
  writeFileSync(join(d, 'b.js'), "// #123456\nconst c = '#ff6b5b';");
  const f = scanSource(d, { tokenFiles: ['theme.js'] });
  assert.deepEqual(f.map((x) => x.value).sort(), ['#abcdef', '#ff6b5b']);
});

test('page scan', async () => {
  const r = await scan(new URL('./fixtures/page.html', import.meta.url).href);
  const by = (s) => r.text.find((t) => t.text === s);
  assert.deepEqual(r.contrast.failures.map((f) => f.text).sort(), ['bad text', 'half black']);
  assert.equal(by('gradient text').bg, null);
  assert.deepEqual(by('on sibling').bg, [0, 0, 0, 1]);
  assert.deepEqual(by('hover layer').bg, [255, 255, 255, 1]);
  assert.equal(by('hidden'), undefined);
  assert.equal(by('covered text'), undefined);
  assert.equal(by('disabled').disabled, true);
  assert.ok(by('oklch text').fg[0] < 60);
  assert.equal(r.css.variable, 1);
});

test('font weight names do not count as a different font', () => {
  assert.equal(fontBase('Poppins_500Medium'), fontBase('Poppins'));
  assert.notEqual(fontBase('Inter'), fontBase('Poppins'));
  assert.equal(fontBase('duolingo-sans'), 'duolingo-sans');
});

test('a background the screenshot contradicts is not measured', () => {
  const png = { width: 4, height: 4, data: Buffer.alloc(64, 255) };
  const items = [{ bg: [255, 255, 255, 1], view: [0, 0, 4, 4] }, { bg: [0, 0, 0, 1], view: [0, 0, 4, 4] }];
  confirmBackgrounds(items, png, 1);
  assert.ok(items[0].bg);
  assert.equal(items[1].bg, null);
});

const image = (paint) => {
  const png = { width: 40, height: 20, data: Buffer.alloc(3200, 255) };
  for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) { const c = paint(x, y); if (c) c.forEach((v, i) => { png.data[(y * 40 + x) * 4 + i] = v; }); }
  return png;
};

test('android labels: flat backgrounds are read, busy ones are not', () => {
  const box = { x: 0, y: 0, w: 40, h: 20 };
  const flat = readColors(image((x) => (x % 5 === 0 ? [88, 204, 2] : x % 5 === 1 ? [171, 229, 128] : null)), box);
  assert.deepEqual([flat.fg.slice(0, 3), flat.bg.slice(0, 3)], [[88, 204, 2], [255, 255, 255]]);
  assert.equal(readColors(image((x, y) => [x * 6, y * 12, 90]), box), null);
  assert.equal(readColors(image((x, y) => (x % 5 === 0 ? [0, 0, 0] : y > 15 ? [200, 30, 30] : null)), box), null);
  const [n] = parseNodes('<node text="A &amp; B&#10;C" package="p" enabled="true" bounds="[1,2][31,42]" />');
  assert.deepEqual([n.text, n.x, n.w, n.h], ['A & B C', 1, 30, 40]);
});

test('the same label in another colour is reported', () => {
  const t = (text, fg) => ({ text, fg, bg: [255, 255, 255, 1] });
  const r = compareLabels({ text: [t('Log in', [28, 176, 246, 1]), t('Help', [0, 0, 0, 1])] }, { text: [t('LOG IN', [88, 204, 2, 1]), t('Help', [1, 1, 1, 1])] });
  assert.deepEqual(r.map((x) => x.differs), [true, false]);
});

test('labels: repeats match any version, numbers are ignored, accepted pairs expire when a colour changes', () => {
  const t = (text, fg) => ({ text, fg, bg: [255, 255, 255, 1] });
  const [blue, green, black] = [[28, 176, 246, 1], [88, 204, 2, 1], [0, 0, 0, 1]];
  const repeated = compareLabels({ text: [t('Edit', blue), t('Edit', black), t('30', blue)] }, { text: [t('edit', black), t('30', green)] });
  assert.deepEqual(repeated.map((x) => [x.text, x.differs]), [['Edit', false]]);
  const white = '#ffffff';
  const accepted = [{ text: 'Log in', reason: 'brand', a: { fg: '#1cb0f6', bg: white }, b: { fg: '#58cc02', bg: white } }];
  assert.equal(compareLabels({ text: [t('Log in', blue)] }, { text: [t('Log in', green)] }, { accepted })[0].accepted, 'brand');
  assert.equal(compareLabels({ text: [t('Log in', blue)] }, { text: [t('Log in', black)] }, { accepted })[0].accepted, undefined);
});

test('screenshots: recognised text gets the same colours CSS reports, also from a Display P3 file', { skip: process.platform !== 'darwin' && 'needs macOS' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const page = join(dir, 'p.html');
  writeFileSync(page, '<meta name="viewport" content="width=device-width"><body style="margin:40px;background:#fff;font:600 22px Arial"><p style="color:#1cb0f6">Already have an account</p><p style="background:#58cc02;color:#fff;padding:12px">Get started now</p>');
  const web = await scan(pathToFileURL(page).href, { viewport: 'phone', screenshot: join(dir, 's') });
  const srgb = join(dir, 's-0.png');
  const p3 = join(dir, 'p3.png');
  execFileSync('sips', ['--matchTo', '/System/Library/ColorSync/Profiles/Display P3.icc', srgb, '--out', p3], { stdio: 'ignore' });
  for (const file of [srgb, p3]) {
    const r = scanImages([file], { scale: 2 });
    assert.deepEqual(compareLabels(web, r).map((x) => x.differs), [false, false], r.profiles.join());
  }
});

test('words on one side only and broken values are listed', () => {
  const side = (...xs) => ({ text: xs.map((text) => ({ text })) });
  const r = compareText(side('Sarah', '30', 'days with you', 'Help'), side('Hello, Sarah', 'NaN days with you'));
  assert.deepEqual(r, { onlyInA: ['30', 'Help'], onlyInB: ['Hello, Sarah', 'NaN days with you'], broken: { a: [], b: ['NaN days with you'] } });
});

test('a slow page is measured after its content appears, and an empty page is an error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  writeFileSync(join(dir, 'slow.html'), '<meta name="viewport" content="width=device-width"><body><script>setTimeout(() => { document.body.innerHTML = "<p>Loaded late</p>"; }, 6000)</script>');
  assert.deepEqual((await scan(pathToFileURL(join(dir, 'slow.html')).href)).text.map((t) => t.text), ['Loaded late']);
  writeFileSync(join(dir, 'empty.html'), '<body></body>');
  await assert.rejects(scan(pathToFileURL(join(dir, 'empty.html')).href), /no readable text/);
});

test('android: text cut off by another view is not measured', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const png = new PNG({ width: 200, height: 100 });
  png.data.fill(255);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x += 5) png.data.fill(90, (y * 200 + x) * 4, (y * 200 + x) * 4 + 3);
  writeFileSync(join(dir, 's.png'), PNG.sync.write(png));
  const node = (text, y, y2) => `<node text="${text}" package="p" enabled="true" bounds="[0,${y}][200,${y2}]" />`;
  writeFileSync(join(dir, 's.xml'), node('Whole', 0, 40) + node('Cut', 50, 63));
  assert.deepEqual(scanAndroid([join(dir, 's')], { density: 420 }).text.map((t) => [t.text, !!t.bg]), [['Whole', true], ['Cut', false]]);
});

test('android: words that Flutter puts in descriptions are measured, icons with a description are not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const png = new PNG({ width: 400, height: 300 });
  const fill = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) png.data.set([...c, 255], (j * 400 + i) * 4); };
  const letters = (x, y, n, c) => { for (let i = 0; i < n; i++) { fill(x + i * 14, y, 3, 20, c); fill(x + i * 14, y, 10, 3, c); } };
  fill(0, 0, 400, 300, [255, 255, 255]);
  letters(20, 20, 7, [102, 102, 102]); // plain text
  for (let j = 0; j < 80; j++) { // a filled button with round ends, on a white page
    const cut = Math.round(40 - Math.sqrt(1600 - (j - 39.5) ** 2));
    fill(20 + cut, 80 + j, 360 - 2 * cut, 1, [8, 194, 37]);
  }
  letters(150, 110, 8, [0, 0, 0]);
  fill(30, 200, 24, 4, [0, 0, 0]); fill(30, 190, 4, 24, [0, 0, 0]); // an icon
  writeFileSync(join(dir, 's.png'), PNG.sync.write(png));
  const node = (text, desc, [x, y, x2, y2], cls = 'android.view.View') => `<node text="${text}" class="${cls}" package="p" content-desc="${desc}" enabled="true" bounds="[${x},${y}][${x2},${y2}]" />`;
  const flutter = node('', 'Sign up', [10, 10, 130, 50]) + node('', 'Continue', [20, 80, 380, 160], 'android.widget.Button') + node('', 'Back', [10, 175, 80, 230], 'android.widget.Button')
    + node('', 'Title&#10;Details', [10, 10, 130, 50]) + node('typed', '', [10, 240, 130, 280], 'android.widget.EditText');
  const read = (xml) => { writeFileSync(join(dir, 's.xml'), xml); return scanAndroid([join(dir, 's')], { density: 160 }).text; };
  const got = Object.fromEntries(read(flutter).map((t) => [t.text, t.bg ? [t.fg.slice(0, 3), t.bg.slice(0, 3)] : t.uncertain]));
  assert.deepEqual(got['Sign up'], [[102, 102, 102], [255, 255, 255]]);
  assert.deepEqual(got.Continue, [[0, 0, 0], [8, 194, 37]]);
  assert.equal(got.Back, 'may be an icon, not text');
  assert.equal(got['Title Details'], 'several texts in one element');
  // One ordinary label means the app fills in `text`, so descriptions are left alone as before.
  assert.deepEqual(read(flutter + node('Native', '', [10, 10, 130, 50])).map((t) => t.text), ['typed', 'Native']);
});

test('setup problems are explained in one line', async () => {
  const { spawnSync } = await import('node:child_process');
  const { cpSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-'));
  try {
    for (const part of ['cli', 'src', 'package.json']) cpSync(new URL(`../${part}`, import.meta.url), join(dir, part), { recursive: true });
    const run = spawnSync(process.execPath, [join(dir, 'cli/screentwin.js'), 'scan', 'http://127.0.0.1:1/'], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /^The packages ScreenTwin needs are not installed\. Run "npm ci .*\n$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const project = (files = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-init-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

test('init shows its plan and writes nothing until told to', () => {
  const dir = project();
  const plan = planInit(dir, { web: 'https://example.com' });
  assert.deepEqual(plan.map((c) => [c.file, c.action]), [['AGENTS.md', 'create'], ['CLAUDE.md', 'create']]);
  assert.deepEqual(readdirSync(dir), []);
  writeInit(dir, plan);
  assert.match(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), /https:\/\/example\.com/);
  assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
});

test('init keeps existing text and can be repeated and updated', () => {
  const dir = project({ 'CLAUDE.md': '# Mine\n\nKeep $& this.\n' });
  writeInit(dir, planInit(dir));
  assert.equal(planInit(dir)[0].action, 'unchanged');
  writeFileSync(join(dir, 'CLAUDE.md'), `${readFileSync(join(dir, 'CLAUDE.md'), 'utf8')}\nAfter.\n`);
  writeInit(dir, planInit(dir, { android: 'com.example.app' }));
  const text = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(text.startsWith('# Mine\n\nKeep $& this.\n\n<!-- screentwin:start -->'));
  assert.ok(text.endsWith('<!-- screentwin:end -->\n\nAfter.\n'));
  assert.equal(text.match(/screentwin:start/g).length, 1);
  assert.match(text, /com\.example\.app/);
});

test('init writes a shared rule once and never outside the project', () => {
  const both = project({ 'AGENTS.md': 'A\n', 'CLAUDE.md': '@AGENTS.md\n' });
  assert.deepEqual(planInit(both).map((c) => c.file), ['AGENTS.md']);
  const linked = project({ 'AGENTS.md': 'A\n' });
  symlinkSync('AGENTS.md', join(linked, 'CLAUDE.md'));
  assert.equal(planInit(linked).length, 1);
  const outside = project();
  symlinkSync(join(both, 'AGENTS.md'), join(outside, 'AGENTS.md'));
  assert.throws(() => planInit(outside), /outside this project/);
  assert.throws(() => planInit(project({ 'AGENTS.md': '<!-- screentwin:start -->' })), /damaged/);
});

test('a phone page without a viewport tag is measured in the right place', async () => {
  const { scan } = await import('../src/scan.js');
  const dir = project({ 'page.html': '<!doctype html><body style="background:#faf8ff;font:600 17px sans-serif"><p><button style="background:#a78bfa;color:#fff;border:0;padding:16px;font:inherit">White</button><p><button style="background:#a78bfa;color:#1f1f23;border:0;padding:16px;font:inherit">Charcoal</button>' });
  const r = await scan(pathToFileURL(join(dir, 'page.html')).href, { viewport: 'phone' });
  assert.equal(r.contrast.measured, 2);
  assert.deepEqual(r.contrast.failures.map((f) => [f.text, f.ratio]), [['White', 2.72]]);
});

test('check reads its page list and rules, and rejects mistakes', () => {
  assert.deepEqual(parsePages('# note\nLog in: https://a.test/login?x=1\n\nhttps://b.test  https://c.test\n'), [
    { name: 'Log in', urls: ['https://a.test/login?x=1'] }, { name: 'https://b.test', urls: ['https://b.test', 'https://c.test'] }]);
  assert.throws(() => parsePages('  \n'), /No pages/);
  assert.throws(() => parsePages('Login: file:///etc/passwd'), /Cannot read/);
  assert.deepEqual(parseRules('none'), []);
  assert.throws(() => parseRules('diferences'), /not one of them/);
  assert.throws(() => parseRules(''), /fail-on/);
});

test('check fails on chosen problems, honours accepted ones, and never passes a page it could not compare', () => {
  const t = (text, fg) => ({ text, fg, bg: [255, 255, 255, 1] });
  const side = (text, more = {}) => ({ url: 'https://a.test/', finalUrl: 'https://a.test/', status: 200, text, contrast: { failures: [] }, ...more });
  const [a, b] = [side([t('Log in', [28, 176, 246, 1])]), side([t('Log in', [88, 204, 2, 1])])];
  assert.equal(judge(a, b).failed, true);
  assert.equal(judge(a, b, { rules: ['broken-text'] }).failed, false);
  const accepted = [{ text: 'Log in', reason: 'brand', a: { fg: '#1cb0f6', bg: '#ffffff' }, b: { fg: '#58cc02', bg: '#ffffff' } }];
  assert.equal(judge(a, b, { accepted }).failed, false);
  assert.match(judge(a, side([t('Other', [0, 0, 0, 1])])).error, /nothing was compared/);
  assert.match(judge(a, side(b.text, { status: 404 })).error, /HTTP 404/);
  assert.equal(judge(a, side(b.text, { finalUrl: 'https://login.test/' })).moved.length, 1);
});

test('text from a page cannot add Markdown, HTML or workflow commands', () => {
  const look = { fg: '#000000', bg: '#ffffff' };
  const text = '</pre><img src=x> | [a](b) `c`';
  const result = { compared: 1, accepted: 0, moved: [], failed: true, found: { differences: [{ text, a: look, b: look }], 'broken-text': [text], contrast: [] } };
  const out = markdown([{ name: 'Home', labels: ['desktop', 'phone'], result }], ['differences']);
  // Markdown is not read inside <pre>, so there only HTML matters.
  assert.ok(!out.includes('<img') && !out.replace(/<pre>.*?<\/pre>/s, '').includes('[a](b)') && out.match(/<\/pre>/g).length === 1);
  assert.equal(annotation({ name: 'x\n::set-env::', result: { error: '100%' } }), '::error title=ScreenTwin::x%0A::set-env::: 100%25');
});

test('check reads app screens and compares them with the phone size of the page', () => {
  const [first, link] = parsePages('Home: https://a.test/ android\nLogin: https://a.test/login ios:my-app://login?x=1');
  assert.deepEqual(first.apps, [{ platform: 'android', link: undefined }]);
  assert.deepEqual(link.apps, [{ platform: 'ios', link: 'my-app://login?x=1' }]);
  assert.deepEqual(sides(link).map((s) => [s.label, s.viewport]), [['web', 'phone'], ['iOS', undefined]]);
  assert.equal(sides(link, 'desktop')[0].viewport, 'desktop');
  assert.throws(() => parsePages('Login: https://a.test/ ios:https://a.test/login'), /Safari/);
  assert.throws(() => parsePages('Login: https://a.test/ windows'), /Cannot read/);
});

test('check compares the two apps with each other, in the order they are written', () => {
  const [link, home, bare] = parsePages('Login: ios:my-app://login?x=1 android:my-app://login\nHome: android ios\nios:a://b android:a://b');
  assert.deepEqual([link.name, link.urls, link.apps], ['Login', [], [{ platform: 'ios', link: 'my-app://login?x=1' }, { platform: 'android', link: 'my-app://login' }]]);
  assert.deepEqual(sides(link).map((s) => s.label), ['iOS', 'Android']);
  assert.deepEqual(sides(home).map((s) => [s.label, s.app.link]), [['Android', undefined], ['iOS', undefined]]);
  assert.equal(bare.name, 'ios:a://b android:a://b');
  assert.throws(() => parsePages('Login: ios:a://b ios:a://c'), /same platform twice/);
  assert.throws(() => parsePages('Login: ios:https://a.test/ android:a://b'), /Safari/);
  assert.throws(() => parsePages('Login: ios:a://b'), /Cannot read/);
  const cli = new URL('../cli/screentwin.js', import.meta.url).pathname;
  assert.match(spawnSync(process.execPath, [cli, 'check', 'Login: ios android', '--ios-app', 'com.example.app'], { encoding: 'utf8' }).stderr, /needs android-app/);
});

test('an installed app is named by its identifier, and a wrong path is not taken for one', () => {
  assert.ok(isAppId('com.example.app') && isAppId('com.my-team.App2'));
  for (const s of ['build/My.app', '/tmp/app.apk', 'app', 'a.b;reboot', 'a.b c', '']) assert.ok(!isAppId(s), s);
  assert.throws(() => androidDevice('build/none.apk'), /There is no Android app at build\/none\.apk/);
});

test('a link cannot run commands on the Android device', () => {
  assert.equal(shellQuote("my://a?b=1&c='; reboot"), "'my://a?b=1&c='\\''; reboot'");
});

test('the running iPhone Simulator is used first, then the newest one', () => {
  const phone = (name, state = 'Shutdown', isAvailable = true) => ({ name, state, isAvailable });
  const devices = { 'com.apple.CoreSimulator.SimRuntime.iOS-9-3': [phone('iPhone 6')], 'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [phone('iPad mini'), phone('iPhone 17')], 'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [phone('iPhone 18', 'Shutdown', false)] };
  assert.equal(pickIphone({ devices }).name, 'iPhone 17');
  devices['com.apple.CoreSimulator.SimRuntime.iOS-9-3'][0].state = 'Booted';
  assert.equal(pickIphone({ devices }).name, 'iPhone 6');
});

test('a hung or crashed program in front of the app is named', () => {
  const dump = (name) => `  mCurrentFocus=Window{693f0f4 u0 ${name}}\n  mFocusedApp=x`;
  assert.deepEqual(frontWindow(dump('com.a/com.a.Main')), { id: '693f0f4', name: 'com.a' });
  assert.deepEqual(frontWindow(dump('Application Not Responding: com.android.systemui')).trouble, { what: 'is not responding', program: 'com.android.systemui' });
  assert.deepEqual(frontWindow(dump('Application Error: com.a')).trouble, { what: 'stopped', program: 'com.a' });
  assert.equal(frontWindow('  mCurrentFocus=null'), null);
});

test('a page is measured in the theme that was asked for, also when it only sets color-scheme', async () => {
  const dir = project({
    'styled.html': '<style>body{background:#fff;color:#1b1d22}@media(prefers-color-scheme:dark){body{background:#101418;color:#f0f0f0}}</style><p>Saved trails</p>',
    'plain.html': '<meta name="color-scheme" content="light dark"><p>Saved trails</p>',
  });
  const look = async (file, theme) => { const r = await scan(pathToFileURL(join(dir, file)).href, { theme }); return [r.theme, r.text[0].bg?.slice(0, 3), r.text[0].fromPixels]; };
  assert.deepEqual(await look('styled.html'), ['light', [255, 255, 255], undefined]);
  assert.deepEqual(await look('styled.html', 'dark'), ['dark', [16, 20, 24], undefined]);
  const [, plain, fromPixels] = await look('plain.html', 'dark');
  assert.ok(plain[0] < 60 && !fromPixels, `${plain}`);
});

test('labels with other words are compared when they are listed as a pair', () => {
  const t = (text, fg) => ({ text, fg, bg: [255, 255, 255, 1] });
  const [blue, green] = [[28, 176, 246, 1], [88, 204, 2, 1]];
  const [web, app] = [{ text: [t('Sign in with Google', blue)] }, { text: [t('Continue with Google', green)] }];
  const { pairs } = readSettings('{"pairs": [["Sign in with Google", "Continue with Google"], ["Sing up", "Join"]]}');
  assert.deepEqual(compareLabels(web, app), []);
  const [found] = compareLabels(web, app, { pairs });
  assert.deepEqual([found.text, found.differs, found.a.fg], ['Sign in with Google / Continue with Google', true, '#1cb0f6']);
  assert.deepEqual(compareLabels(app, web, { pairs }).map((l) => [l.text, l.a.fg]), [['Continue with Google / Sign in with Google', '#58cc02']]);
  const accepted = [{ text: found.text, reason: 'brand', a: found.a, b: found.b }];
  assert.equal(compareLabels(web, app, { pairs, accepted })[0].accepted, 'brand');
  // The same words on both sides are still compared with each other, not only with the other label.
  assert.equal(compareLabels({ text: [...web.text, ...app.text] }, { text: [...web.text, ...app.text] }, { pairs }).filter((l) => !l.pair).length, 2);
  const result = judge({ ...web, contrast: { failures: [] } }, { ...app, contrast: { failures: [] } }, { pairs });
  assert.equal(result.failed, true);
  const out = markdown([{ name: 'Login', labels: ['web', 'Android'], result }], [], { theme: 'dark', pairs });
  assert.match(out, /dark theme/);
  assert.match(out, /"Sing up" and "Join" was not found/);
  assert.ok(!/"Sign in with Google" and/.test(out));
  assert.throws(() => readSettings('{"pairs": [["Log in"]]}'), /two labels/);
});

test('an icon read as an extra character does not stop a label from matching', () => {
  const t = (text, fg = [20, 20, 20, 1]) => ({ text, fg, bg: [255, 255, 255, 1] });
  const shot = (...text) => ({ recognised: true, text });
  const names = (a, b, o) => compareLabels(a, b, o).map((l) => l.text);
  assert.deepEqual(names(shot(t('4 Unpin')), shot(t('Unpin'))), ['Unpin']);
  assert.deepEqual(names(shot(t('Search')), shot(t('Q Search'))), ['Search']);
  assert.equal(compareLabels(shot(t('4 Unpin', [200, 0, 0, 1])), shot(t('Unpin')))[0].differs, true);
  // Real first characters stay, and so does text that was not recognised from a picture.
  assert.deepEqual(names(shot(t('2 items')), shot(t('3 items'))), []);
  assert.deepEqual(names({ text: [t('4 Unpin')] }, { text: [t('Unpin')] }), []);
  // A label that matches as it is wins.
  assert.deepEqual(names(shot(t('Unpin'), t('4 Unpin', [200, 0, 0, 1])), shot(t('Unpin'))), ['Unpin']);
  assert.deepEqual(names(shot(t('G Sign in with Google')), shot(t('Continue with Google')), { pairs: [['Sign in with Google', 'Continue with Google']] }), ['Sign in with Google / Continue with Google']);
  assert.deepEqual(compareText(shot(t('4 Unpin'), t('Q')), shot(t('Unpin'))).onlyInA, ['Q']);
});

test('sharpened edges in a resized screenshot do not change the text colour', () => {
  const png = new PNG({ width: 40, height: 20 });
  for (let i = 0; i < 800; i++) {
    const v = i < 21 ? 255 : i < 40 ? 241 : i < 56 ? 247 : i < 69 ? 246 : i < 80 ? 244 : 11;
    png.data.set([v, v, v, 255], i * 4);
  }
  assert.deepEqual(readColors(png, { x: 0, y: 0, w: 40, h: 20 }).fg, [241, 241, 241, 1]);
});

test('compare reads screenshots directly, alone or next to a saved result', { skip: process.platform !== 'darwin' && 'needs macOS' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const cli = new URL('../cli/screentwin.js', import.meta.url).pathname;
  const shot = async (name, color) => {
    const page = join(dir, `${name}.html`);
    writeFileSync(page, `<meta name="viewport" content="width=device-width"><body style="margin:40px;background:#fff;font:600 22px Arial"><p style="color:${color}">Get started now</p>`);
    const r = await scan(pathToFileURL(page).href, { viewport: 'phone', screenshot: join(dir, name) });
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(r));
    return join(dir, `${name}-0.png`);
  };
  const [blue, green] = [await shot('blue', '#1a4fa0'), await shot('green', '#1f6f43')];
  const run = (...files) => JSON.parse(execFileSync(process.execPath, [cli, 'compare', ...files, '--json'], { encoding: 'utf8' }));
  assert.equal(run(blue, green).different, 1);
  assert.equal(run(blue, blue).different, 0);
  assert.equal(run(join(dir, 'blue.json'), green).different, 1);
  assert.throws(() => execFileSync(process.execPath, [cli, 'compare', blue, join(dir, 'none.png')], { stdio: 'pipe' }), /Cannot find/);
});

test('screenshots: a wrapped sentence is one label, separate labels stay separate', () => {
  const [black, gray, white] = [[20, 20, 20, 1], [90, 90, 90, 1], [255, 255, 255, 1]];
  const t = (text, x, y, fg = gray) => ({ text, x, y, w: text.length * 10, h: 30, fg, bg: white });
  const read = (...xs) => joinLines(xs).map((l) => l.text);
  assert.deepEqual(read(t('Allow agents to read and update', 70, 100), t('memory.', 72, 142)), ['Allow agents to read and update memory.']);
  assert.deepEqual(read(t('Holds updates for', 70, 100), t('review instead of applying', 70, 142), t('automatically.', 70, 184)), ['Holds updates for review instead of applying automatically.']);
  assert.deepEqual(read(t('Home', 70, 100), t('Search', 70, 142)), ['Home', 'Search']); // starts in upper case
  assert.deepEqual(read(t('home', 70, 100), t('search', 70, 170)), ['home', 'search']); // too far apart
  assert.deepEqual(read(t('Title', 70, 100, black), t('subtitle', 70, 142)), ['Title', 'subtitle']); // other colour
  assert.deepEqual(read(t('First sentence.', 70, 100), t('memory', 70, 142)), ['First sentence.', 'memory']);
  assert.deepEqual(read(t('Left column', 70, 100), t('right column', 400, 142)), ['Left column', 'right column']);
  const [joined] = joinLines([t('Allow agents to read and update', 70, 100), t('memory.', 72, 142)]);
  assert.deepEqual([joined.x, joined.y, joined.w, joined.h], [70, 100, 310, 72]);
});

test('screenshots: the same word in a very different size is not compared', () => {
  const [black, gray] = [[0, 0, 0, 1], [90, 90, 90, 1]];
  const t = (text, letters, fg) => ({ text, letters, fg, bg: [255, 255, 255, 1] });
  const run = (a, b) => { const skipped = []; return { labels: compareLabels({ text: a }, { text: b }, { skipped }), skipped }; };
  const title = run([t('Memory', 0.04, black)], [t('Memory', 0.02, gray)]);
  assert.deepEqual([title.labels, title.skipped], [[], ['Memory']]);
  // With two versions, the one of the same size is used, even when the other has the same colour.
  const both = run([t('Memory', 0.04, black)], [t('Memory', 0.02, black), t('Memory', 0.041, gray)]);
  assert.deepEqual([both.labels.length, both.labels[0].differs, both.skipped], [1, true, []]);
  // A small size difference, or no size, does not stop the comparison.
  assert.equal(run([t('Save', 0.024, black)], [t('Save', 0.02, gray)]).labels[0].differs, true);
  assert.equal(run([t('Save', undefined, black)], [t('Save', 0.02, gray)]).labels[0].differs, true);
});

test('the home screen is recognised, also with another clock or a new icon, and an app is not', () => {
  const picture = (paint) => {
    const png = new PNG({ width: 100, height: 200 });
    for (let y = 0; y < 200; y++) for (let x = 0; x < 100; x++) png.data.set([...paint(x, y), 255], (y * 100 + x) * 4);
    return png;
  };
  const home = (x, y) => [x * 2, y, 200];
  assert.equal(samePicture(picture(home), picture(home)), true);
  assert.equal(samePicture(picture(home), picture((x, y) => (y < 8 || (x < 20 && y > 40 && y < 60) ? [255, 255, 255] : home(x, y)))), true);
  assert.equal(samePicture(picture(home), picture((x, y) => (y < 8 ? home(x, y) : [255, 255, 255]))), false);
  assert.equal(samePicture(picture(home), new PNG({ width: 200, height: 100 })), false);
});

test('two folders: files with the same name are compared, and nothing is left out silently', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const cli = new URL('../cli/screentwin.js', import.meta.url).pathname;
  const white = [255, 255, 255, 1];
  const save = (path, ...text) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), JSON.stringify({ text: text.map(([t, fg]) => ({ text: t, fg, bg: white })) })); };
  const [blue, green] = [[26, 79, 160, 1], [31, 111, 67, 1]];
  save('ios/login.json', ['Log in', blue], ['Help', blue]); save('android/Login.json', ['Log in', green], ['Help', blue]);
  save('ios/settings/profile.json', ['Name', blue]); save('android/settings/profile.json', ['Name', blue]);
  save('ios/about.json', ['About', blue]); save('android/about.json', ['Version', blue]);
  save('ios/only.json', ['Hi', blue]); save('android/extra.json', ['Hi', blue]);
  writeFileSync(join(dir, 'ios/bad.json'), '{}'); save('android/bad.json', ['Hi', blue]);
  writeFileSync(join(dir, 'ios/notes.txt'), 'x');
  const run = (...args) => spawnSync(process.execPath, [cli, 'compare', ...args], { encoding: 'utf8', cwd: dir });
  const r = run('ios', 'android');
  assert.equal(r.status, 1); // one file could not be read
  assert.match(r.stdout, /DIFFERENT login {2}2 labels compared, 1 different\n {2}DIFFERENT "Log in" {2}#1a4fa0 on #ffffff {2}\| {2}#1f6f43 on #ffffff/);
  assert.match(r.stdout, /same {6}settings\/profile {2}1 labels compared, 0 different/);
  assert.match(r.stdout, /NO MATCH {2}about/);
  assert.match(r.stdout, /NOT READ {2}bad .*not a saved ScreenTwin result/);
  assert.match(r.stdout, /only in ios, not compared: only\.json\nonly in android, not compared: extra\.json/);
  assert.match(r.stdout, /4 screens in both folders: 1 with differences, 1 with no matching label, 1 not read/);
  const { screens } = JSON.parse(run('ios', 'android', '--json').stdout);
  assert.deepEqual(screens.map((s) => s.name), ['about', 'bad', 'login', 'settings/profile']);
  // An accepted difference is not reported.
  writeFileSync(join(dir, 'ok.json'), JSON.stringify({ accepted: [{ text: 'Log in', reason: 'brand', a: { fg: '#1a4fa0', bg: '#ffffff' }, b: { fg: '#1f6f43', bg: '#ffffff' } }] }));
  assert.match(run('ios', 'android', '--accepted', 'ok.json').stdout, /same {6}login {2}2 labels compared, 0 different, 1 accepted/);
  assert.match(run('ios', 'ios/login.json').stderr, /two files or two folders/);
  mkdirSync(join(dir, 'empty'));
  assert.match(run('ios', 'empty').stderr, /No file has the same name/);
  // A saved result is used before a screenshot, but two screenshots of one screen are a mistake.
  writeFileSync(join(dir, 'ios/login.png'), ''); assert.match(run('ios', 'android').stdout, /DIFFERENT login/);
  writeFileSync(join(dir, 'ios/shot.png'), ''); writeFileSync(join(dir, 'ios/shot.jpg'), '');
  assert.match(run('ios', 'android').stderr, /two files for the screen "shot"/);
});

test('compare fails only when asked to, and then never passes a screen it did not compare', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const cli = new URL('../cli/screentwin.js', import.meta.url).pathname;
  const save = (path, text, fg = [26, 79, 160, 1]) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify({ text: [{ text, fg, bg: [255, 255, 255, 1] }], textColors: [], surfaces: [], fonts: [] }));
  };
  const status = (...args) => spawnSync(process.execPath, [cli, 'compare', ...args], { encoding: 'utf8', cwd: dir }).status;
  save('a/login.json', 'Log in'); save('same/login.json', 'Log in'); save('other/login.json', 'Log in', [31, 111, 67, 1]); save('none/login.json', 'Hello');
  save('more/login.json', 'Log in'); save('more/extra.json', 'Hi');
  save('broken/login.json', 'NaN days'); save('broken2/login.json', 'NaN days');
  const both = (x, y, ...more) => [status(x, y, ...more), status(`${x}/login.json`, `${y}/login.json`, ...more)];
  const rule = ['--fail-on', 'differences,broken-text'];
  assert.deepEqual(both('a', 'other'), [0, 0]); // as before, without the option
  assert.deepEqual(both('a', 'same', ...rule), [0, 0]);
  assert.deepEqual(both('a', 'other', ...rule), [1, 1]);
  assert.deepEqual(both('a', 'other', '--fail-on', 'broken-text'), [0, 0]);
  assert.deepEqual(both('broken', 'broken2', ...rule), [1, 1]);
  assert.deepEqual(both('a', 'none', '--fail-on', 'none'), [1, 1]);
  assert.equal(status('a', 'more', ...rule), 1);
  assert.equal(status('a', 'other', ...rule, '--json'), 1);
  writeFileSync(join(dir, 'ok.json'), JSON.stringify({ accepted: [{ text: 'Log in', reason: 'brand', a: { fg: '#1a4fa0', bg: '#ffffff' }, b: { fg: '#1f6f43', bg: '#ffffff' } }] }));
  assert.deepEqual(both('a', 'other', ...rule, '--accepted', 'ok.json'), [0, 0]);
  assert.match(spawnSync(process.execPath, [cli, 'compare', 'a', 'same', '--fail-on', 'contrast'], { encoding: 'utf8', cwd: dir }).stderr, /use check/);
});

test('a background with a gradient too faint to see is measured, a visible one is not', () => {
  const text = (x, y) => y > 5 && y < 14 && x % 5 === 0;
  const ramp = (step) => image((x, y) => (text(x, y) ? [47, 75, 82] : [240 + (x >> 2) % 5 * step, 250, 250]));
  const faint = readColors(ramp(1), { x: 0, y: 0, w: 40, h: 20 });
  assert.deepEqual(faint.fg.slice(0, 3), [47, 75, 82]);
  assert.ok(distance(faint.bg, [242, 250, 250, 1]) < 1.5);
  assert.equal(readColors(image((x, y) => (text(x, y) ? [47, 75, 82] : [255 - x * 4, 250, 250])), { x: 0, y: 0, w: 40, h: 20 }), null);
});

test('a label on both sides that could not be measured is listed', () => {
  const [black, white] = [[0, 0, 0, 1], [255, 255, 255, 1]];
  const ok = (text) => ({ text, fg: black, bg: white });
  const no = (text) => ({ text, fg: null, bg: null });
  const [a, b] = [{ text: [ok('Save'), no('Title'), no('30'), no('Only here'), no('Twice'), ok('Twice')] }, { text: [ok('Save'), ok('Title'), ok('30'), ok('Twice')] }];
  const unmeasured = [];
  assert.deepEqual(compareLabels(a, b, { unmeasured }).map((l) => l.text), ['Save', 'Twice']);
  assert.deepEqual(unmeasured, ['Title']);
  const result = judge({ ...a, contrast: { failures: [] } }, { ...b, contrast: { failures: [] } });
  assert.equal(result.failed, false);
  assert.match(markdown([{ name: 'Home', labels: ['web', 'iOS'], result }], []), /Not measured, check by eye: Title\./);
});

test('design: text size is compared in points, and only for the same line of words', () => {
  const label = (text, w, h, more) => ({ text, ink: { w, h }, ...more });
  const design = { text: [label('Settings', 60, 12), label('Calm', 30, 10), label('Party', 80, 12), label('One two three', 50, 12, { line: 'One two' }), label('42', 10, 10), label('Only here', 9, 9)] };
  const built = { text: [label('Settings', 127.5, 25.5), label('Calm', 61, 21), label('Party', 180, 33), label('One two three', 80, 24, { line: 'One' }), label('42', 40, 40)] };
  const { sizes, overall } = compareSizes(design, built, { a: 1, b: 2 });
  assert.deepEqual(sizes.map((s) => [s.text, s.differs]), [['Settings', true], ['Calm', false]]);
  assert.ok(Math.abs(sizes[0].change - 0.0625) < 0.001);
  assert.equal(overall, null);
  const words = ['Home', 'Search', 'Profile', 'Settings', 'Log out'];
  const all = (k) => ({ text: words.map((w) => label(w, 60 * k, 12 * k)) });
  assert.ok(Math.abs(compareSizes(all(1), all(1.14)).overall - 0.14) < 0.001);
});

test('design: the scale comes from the option, the file name or the width of the screenshot', () => {
  assert.deepEqual([designScale('home.png'), designScale('home@2x.png'), designScale('home@2x.png', '3')], [1, 2, 3]);
  assert.throws(() => designScale('home.png', 'big'), /scale/);
  assert.deepEqual([shotScale(1206, 402), shotScale(1179, 402), shotScale(1080, 412)], [3, 3, null]);
});

test('design: a page is compared with a design export, colours and text size', { skip: process.platform !== 'darwin' && 'needs macOS' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'screentwin-test-'));
  const page = (name, settings, save) => {
    const file = join(dir, `${name}.html`);
    writeFileSync(file, `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px Arial"><div style="height:100vh;overflow:auto;background:#fff"><p style="margin:40px 20px;${settings}">Settings</p><p style="margin:40px 20px">Notifications</p><p style="margin:900px 20px 40px;${save}">Save changes</p></div>`);
    return pathToFileURL(file).href;
  };
  const cli = new URL('../cli/screentwin.js', import.meta.url).pathname;
  const run = (...a) => { const r = spawnSync(process.execPath, [cli, 'compare', '--design', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const blank = new PNG({ width: 400, height: 1200 }); blank.data.fill(255);
  writeFileSync(join(dir, 'blank.png'), PNG.sync.write(blank));
  const good = page('good', '', '');
  run(join(dir, 'blank.png'), good, '--screenshot', join(dir, 'design@2x'));
  const design = join(dir, 'design@2x.png');
  assert.match(run(design, good), /3 labels appear on both sides and could be measured: 0 different[^]*text size: 3 labels compared, 0 different/);
  const out = run(design, page('bad', 'font-size:17px', 'color:#c00'));
  assert.match(out, /at 400 x 1200/);
  assert.match(out, /DIFFERENT "Save changes"/);
  assert.equal(spawnSync(process.execPath, [cli, 'compare', '--design', design, page('size', 'font-size:17px', ''), '--fail-on', 'differences'], { encoding: 'utf8' }).status, 1);
  assert.match(out, /text size: 3 labels compared, 1 different\n  DIFFERENT SIZE "Settings"  about [567]% larger/);
});

test('text with coloured edges, as on ordinary Windows and Linux screens, is measured', () => {
  const box = { x: 0, y: 0, w: 40, h: 20 };
  // One column of full colour with coloured edges, as the smoothing of a thin stem gives.
  const stem = (fg, bg, shares) => image((x, y) => (y < 4 || y > 15 ? bg : bg.map((v, i) => Math.round(v + (fg[i] - v) * (shares[x % 8]?.[i] ?? 0)))));
  const edges = [[0, 0.1, 0.4], [0.7, 0.95, 1], [1, 1, 1], [0.9, 0.6, 0.3], [0.05, 0, 0]];
  for (const [fg, bg] of [[[69, 69, 69], [255, 255, 255]], [[4, 65, 113], [219, 234, 248]], [[255, 255, 255], [18, 39, 87]]]) {
    const c = readColors(stem(fg, bg, edges), box);
    assert.deepEqual([c?.fg.slice(0, 3), c?.bg.slice(0, 3)], [fg, bg]);
  }
  const red = [[1, 1, 1], [0, 1, 1], [0, 1, 1]]; // black with solid red next to it is two colours, not one label
  assert.equal(readColors(stem([0, 0, 0], [255, 255, 255], red), box), null);
});
