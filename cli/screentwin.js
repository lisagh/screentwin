#!/usr/bin/env node
// Checks the setup first, so a missing piece gives one clear line and not a stack trace.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

export function explain(error) {
  const message = String(error?.message ?? error);
  if (error?.code === 'ERR_MODULE_NOT_FOUND' && /'(playwright-core|pngjs)'/.test(message)) {
    return `The packages ScreenTwin needs are not installed. Run "npm install --omit=dev --ignore-scripts" in ${root}`;
  }
  if (/browserType\.launch/.test(message)) {
    if (/is not found/.test(message)) return 'Google Chrome was not found. Install it and try again.';
    return 'Google Chrome did not start. If this command ran in a sandbox, approve running it outside the sandbox.';
  }
  return `Failed: ${message.split('\n')[0]}`;
}

if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error(`ScreenTwin needs Node 20 or later. This is Node ${process.versions.node}.`);
  process.exitCode = 1;
} else {
  try {
    await import('./main.js');
  } catch (error) {
    console.error(explain(error));
    process.exitCode = 1;
  }
}
