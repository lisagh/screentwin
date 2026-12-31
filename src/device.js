import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capture, findAdb } from './capture.js';
import { scanAndroid } from './android.js';
import { captureIos, scanImages } from './image.js';
import { samePicture } from './pixels.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const exec = (cmd, args, timeout = 120000) => {
  try { return execFileSync(cmd, args, { maxBuffer: 1 << 26, timeout, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    throw new Error(`${cmd.split('/').pop()} ${args.slice(0, 3).join(' ')}: ${(e.stderr?.toString().trim() || e.message).split('\n').pop()}`);
  }
};

// Waits for three identical pictures in a row. Screens that never stop moving are measured anyway after the limit.
export async function still(shoot, { limit = 20000, pause = 1000 } = {}) {
  let last = null; let same = 0;
  for (const end = Date.now() + limit; Date.now() < end; await wait(pause)) {
    const shot = shoot();
    same = last?.equals(shot) ? same + 1 : 0;
    if (same === 2) return true;
    last = shot;
  }
  return false;
}

// Apps start with a blank or splash screen, so look again until there is text to measure.
async function measured(read, limit = 60000) {
  for (const end = Date.now() + limit; ; await wait(2000)) {
    let error;
    try { const r = await read(); if (r.text.length) return r; } catch (e) { error = e; }
    if (Date.now() > end) throw error ?? new Error('The app showed no readable text within 60 seconds.');
  }
}

// An installed app is named by its identifier, such as com.example.app. It has no slash, so it is not taken for a path.
export const isAppId = (s) => /^[a-z][\w-]*(\.[\w-]+)+$/i.test(s);

export const shellQuote = (s) => `'${s.replace(/'/g, "'\\''")}'`;

function packageName(apk) {
  const dir = join(findAdb(), '../../build-tools');
  const tool = existsSync(dir) && readdirSync(dir).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((v) => join(dir, v, 'aapt2')).find(existsSync);
  if (!tool) throw new Error('Android build-tools were not found, so the app cannot be read.');
  return exec(tool, ['dump', 'packagename', apk]).toString().trim();
}

// A device keeps its own light or dark setting unless a theme is asked for. The old setting comes back afterwards.
// `source` is a built .apk to install, or the package name of an app that is already on the device.
export function androidDevice(source, { theme } = {}) {
  const built = existsSync(source);
  if (!built && !isAppId(source)) throw new Error(`There is no Android app at ${source}`);
  const adb = findAdb();
  const app = built ? packageName(source) : source;
  if (built) exec(adb, ['install', '-r', '-g', source], 300000);
  else if (!exec(adb, ['shell', `pm list packages ${app}`]).toString().split(/\s+/).includes(`package:${app}`)) throw new Error(`There is no file ${source}, and no app with that package name on the Android device`);
  const night = (...value) => exec(adb, ['shell', 'cmd', 'uimode', 'night', ...value]).toString().match(/Night mode: (\w+)/)?.[1];
  const before = theme && night();
  if (theme) night(theme === 'dark' ? 'yes' : 'no');
  return {
    async scan(link, prefix) {
      exec(adb, ['shell', 'am', 'force-stop', app]);
      const target = link ? `-a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d ${shellQuote(link)} -p ${app}`
        : `-n ${shellQuote(exec(adb, ['shell', `cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${app}`]).toString().trim().split('\n').pop())}`;
      const started = exec(adb, ['shell', `am start -W ${target} 2>&1`]).toString();
      if (/^Error/m.test(started)) throw new Error(`The Android app could not open ${link ?? 'its first screen'}: ${started.match(/^Error.*/m)[0]}`);
      return measured(async () => {
        await still(() => exec(adb, ['exec-out', 'screencap', '-p']));
        let meta;
        try { meta = capture(prefix, { app, adb }); } catch (e) {
          // On a slow machine another program may hang while the device starts. Close that message and look again.
          if (e.program && e.program.split(':')[0] !== app) exec(adb, ['shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS']);
          throw e;
        }
        return { ...scanAndroid([prefix], { app, density: meta.density }), capture: meta };
      });
    },
    close() { if (['yes', 'no', 'auto'].includes(before)) night(before); },
  };
}

// Uses the iPhone Simulator that is running, or starts the newest one and stops it afterwards.
export function pickIphone(list) {
  const version = (runtime) => runtime.match(/iOS-(\d+)-(\d+)/)?.slice(1).reduce((n, v) => n * 100 + +v, 0) ?? 0;
  const phones = Object.entries(list.devices).flatMap(([runtime, ds]) => ds.filter((d) => d.isAvailable && d.name.startsWith('iPhone')).map((d) => ({ ...d, version: version(runtime) })));
  return phones.find((d) => d.state === 'Booted') ?? phones.sort((a, b) => b.version - a.version)[0];
}

// `source` is a .app folder to install, or the bundle identifier of an app that is already on the Simulator.
export function iosDevice(source, { theme } = {}) {
  if (process.platform !== 'darwin') throw new Error('Checking an iOS app needs a macOS runner, such as macos-latest.');
  const built = existsSync(join(source, 'Info.plist'));
  if (!built && (existsSync(source) || !isAppId(source))) throw new Error(`There is no iOS Simulator app at ${source}. It must be a .app folder built for the Simulator.`);
  const app = built ? exec('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(source, 'Info.plist')]).toString().trim() : source;
  const sim = (...a) => exec('xcrun', ['simctl', ...a], 600000);
  const phone = pickIphone(JSON.parse(sim('list', 'devices', '-j')));
  if (!phone) throw new Error('No iPhone Simulator was found.');
  const id = phone.udid;
  let before;
  let home;
  // A slow Simulator still shows the home screen for a while after it is told to open the app.
  const homeScreen = async () => {
    const dir = mkdtempSync(join(tmpdir(), 'screentwin-'));
    const shoot = () => readFileSync(captureIos(join(dir, 'home'), { device: id }));
    try {
      sim('launch', id, 'com.apple.springboard');
      await still(shoot);
      return PNG.sync.read(shoot());
    } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const close = () => {
    if (['light', 'dark'].includes(before)) sim('ui', id, 'appearance', before);
    if (phone.state !== 'Booted') sim('shutdown', id);
  };
  try {
    sim('bootstatus', id, '-b');
    if (built) sim('install', id, source);
    else try { sim('get_app_container', id, app); } catch { throw new Error(`There is no app folder ${source}, and no app with that bundle identifier on the ${phone.name} Simulator`); }
    if (theme) { before = sim('ui', id, 'appearance').toString().trim(); sim('ui', id, 'appearance', theme); }
  } catch (e) { try { close(); } catch { /* the first problem matters more */ } throw e; }
  return {
    async scan(link, prefix) {
      try { sim('terminate', id, app); } catch { /* it was not running */ }
      if (home === undefined) home = await homeScreen();
      if (link) {
        // Without this, iOS first asks whether to open the app, and that question would be measured instead.
        sim('spawn', id, 'defaults', 'write', 'com.apple.launchservices.schemeapproval', `com.apple.CoreSimulator.CoreSimulatorBridge-->${link.split(':')[0]}`, app);
        // A Simulator that has just started sometimes does not answer the first time.
        for (let tries = 3; ; await wait(5000)) try { sim('openurl', id, link); break; } catch (e) { if (!--tries || !/timed out/i.test(e.message)) throw e; }
      } else sim('launch', id, app);
      return measured(async () => {
        await still(() => readFileSync(captureIos(prefix, { device: id })));
        if (!sim('spawn', id, 'launchctl', 'list').toString().includes(`UIKitApplication:${app}[`)) throw new Error('The iOS app is not running. It may have stopped, or another app opened the link.');
        if (home && samePicture(home, PNG.sync.read(readFileSync(`${prefix}.png`)))) throw new Error('The iOS app did not open within 60 seconds. The Simulator still shows its home screen.');
        return { ...scanImages([`${prefix}.png`], { platform: 'ios', app }), device: phone.name };
      });
    },
    close,
  };
}
