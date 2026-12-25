import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'web-build', 'coverage', 'ios', 'android', 'assets', '__tests__']);
const CODE = /\.(jsx?|tsx?|css|scss)$/;
const LITERAL = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch)\([^)]*\)/g;
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, '$1');

// Hard-coded colours outside token definitions. CSS custom property definitions count as tokens.
export function scanSource(dir, { tokenFiles = [] } = {}) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (!SKIP.has(name)) walk(p); continue; }
      const rel = relative(dir, p);
      if (!CODE.test(name) || tokenFiles.includes(rel)) continue;
      strip(readFileSync(p, 'utf8')).split('\n').forEach((line, i) => {
        const body = line.replace(/--[\w-]+\s*:[^;}]*/g, '').replace(/url\([^)]*\)/g, '');
        for (const m of body.matchAll(LITERAL)) {
          if (m[0].startsWith('#') && /\.css$/.test(name) && /[{,]\s*$/.test(body) && !body.includes(':')) continue; // id selector
          found.push({ file: rel, line: i + 1, value: m[0] });
        }
      });
    }
  };
  walk(dir);
  return found;
}
