import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function findAdb() {
  const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')];
  return sdk.filter(Boolean).map((d) => join(d, 'platform-tools/adb')).find(existsSync) ?? 'adb';
}

// The window in front, from `dumpsys window`. When a program hangs or crashes, Android puts its own message
// over the app, and `trouble` names that program.
export function frontWindow(dump) {
  const m = dump.match(/mCurrentFocus=Window\{(\S+) \S+ ([^}\n]+)\}/);
  const trouble = m?.[2].match(/^Application (Not Responding|Error): (\S+)/);
  return m && { id: m[1], name: m[2].match(/^[\w.]*/)[0], ...(trouble && { trouble: { what: trouble[1] === 'Error' ? 'stopped' : 'is not responding', program: trouble[2] } }) };
}

// Reads the screen that is showing now. It never taps, types or signs in.
export function capture(prefix, { app, adb = findAdb(), device } = {}) {
  const run = (...a) => execFileSync(adb, [...(device ? ['-s', device] : []), ...a], { maxBuffer: 1 << 26, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  const windows = run('shell', 'dumpsys', 'window', 'windows').toString();
  const front = frontWindow(run('shell', 'dumpsys', 'window').toString());
  if (!front) throw new Error('No app window is in front. Unlock the device and open the screen first.');
  if (front.trouble) throw Object.assign(new Error(`Android shows a message that ${front.trouble.program} ${front.trouble.what}.`), { program: front.trouble.program });
  if (app && front.name !== app) throw new Error(`${front.name} is in front, not ${app}. Open the screen first.`);
  const block = windows.split(/\n\s*Window #\d+ /).find((b) => b.startsWith(`Window{${front.id}`)) ?? '';
  if (/\bfl=[^\n]*\bSECURE\b/.test(block)) throw new Error('This screen blocks screenshots, so it cannot be measured.');
  run('shell', 'uiautomator', 'dump', '/sdcard/screentwin.xml');
  const xml = run('exec-out', 'cat', '/sdcard/screentwin.xml');
  const png = run('exec-out', 'screencap', '-p');
  run('shell', 'rm', '-f', '/sdcard/screentwin.xml');
  const density = +(run('shell', 'wm', 'density').toString().match(/\d+(?=\s*$)/)?.[0] ?? 420);
  const version = run('shell', 'dumpsys', 'package', front.name).toString().match(/versionName=(\S+)/)?.[1] ?? null;
  mkdirSync(dirname(prefix), { recursive: true });
  writeFileSync(`${prefix}.xml`, xml);
  writeFileSync(`${prefix}.png`, png);
  const meta = { app: front.name, version, density, device: run('shell', 'getprop', 'ro.product.model').toString().trim(), date: new Date().toISOString() };
  writeFileSync(`${prefix}.meta.json`, JSON.stringify(meta, null, 1));
  return meta;
}
