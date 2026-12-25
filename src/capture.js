import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function findAdb() {
  const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')];
  return sdk.filter(Boolean).map((d) => join(d, 'platform-tools/adb')).find(existsSync) ?? 'adb';
}

// Reads the screen that is showing now. It never taps, types or signs in.
export function capture(prefix, { app, adb = findAdb(), device } = {}) {
  const run = (...a) => execFileSync(adb, [...(device ? ['-s', device] : []), ...a], { maxBuffer: 1 << 26, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  const windows = run('shell', 'dumpsys', 'window', 'windows').toString();
  const focus = run('shell', 'dumpsys', 'window').toString().match(/mCurrentFocus=Window\{(\S+) \S+ ([\w.]+)/);
  if (!focus) throw new Error('No app window is in front. Unlock the device and open the screen first.');
  if (app && focus[2] !== app) throw new Error(`${focus[2]} is in front, not ${app}. Open the screen first.`);
  const block = windows.split(/\n\s*Window #\d+ /).find((b) => b.startsWith(`Window{${focus[1]}`)) ?? '';
  if (/\bfl=[^\n]*\bSECURE\b/.test(block)) throw new Error('This screen blocks screenshots, so it cannot be measured.');
  run('shell', 'uiautomator', 'dump', '/sdcard/cross-platform-checker.xml');
  const xml = run('exec-out', 'cat', '/sdcard/cross-platform-checker.xml');
  const png = run('exec-out', 'screencap', '-p');
  run('shell', 'rm', '-f', '/sdcard/cross-platform-checker.xml');
  const density = +(run('shell', 'wm', 'density').toString().match(/\d+(?=\s*$)/)?.[0] ?? 420);
  const version = run('shell', 'dumpsys', 'package', focus[2]).toString().match(/versionName=(\S+)/)?.[1] ?? null;
  mkdirSync(dirname(prefix), { recursive: true });
  writeFileSync(`${prefix}.xml`, xml);
  writeFileSync(`${prefix}.png`, png);
  const meta = { app: focus[2], version, density, device: run('shell', 'getprop', 'ro.product.model').toString().trim(), date: new Date().toISOString() };
  writeFileSync(`${prefix}.meta.json`, JSON.stringify(meta, null, 1));
  return meta;
}
