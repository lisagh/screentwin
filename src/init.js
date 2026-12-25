import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';

const START = '<!-- screentwin:start -->';
const END = '<!-- screentwin:end -->';
const oneLine = (value) => String(value).replace(/\s+/g, ' ').replace(/[`<>]/g, '').trim();

export function rule({ web, android, ios } = {}) {
  const surfaces = [web && `web \`${oneLine(web)}\``, android && `Android \`${oneLine(android)}\``, ios && `iOS \`${oneLine(ios)}\``].filter(Boolean);
  return [
    START,
    '## Colors must match across platforms',
    '',
    'After you change a color, theme or design token that more than one platform or site uses, check that the same screens still match before you call the work done. Use the ScreenTwin `check` skill. If it is not installed, tell the user the check was not run and that it is at https://github.com/lisagh/screentwin. Do not install it without asking.',
    ...(surfaces.length ? ['', `Compare: ${surfaces.join(', ')}.`] : []),
    '',
    'Report what differs. Ask before you change code to fix a difference, and before you add one to `.screentwin.json`.',
    END,
  ].join('\n');
}

function withRule(text, block) {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start === -1 && end === -1) return `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${block}\n`;
  if (start === -1 || end < start || text.indexOf(START, start + 1) !== -1 || text.indexOf(END, end + 1) !== -1) {
    throw new Error('The ScreenTwin markers in this file are damaged. Remove the old section by hand and try again.');
  }
  return text.slice(0, start) + block + text.slice(end + END.length);
}

// Works out the changes without writing anything. Codex and others read AGENTS.md; Claude Code reads CLAUDE.md.
export function planInit(dir, surfaces) {
  const root = realpathSync(dir);
  const block = rule(surfaces);
  const found = ['AGENTS.md', 'CLAUDE.md'].filter((name) => existsSync(join(root, name)));
  if (!found.length) {
    return [{ file: 'AGENTS.md', action: 'create', text: `${block}\n` }, { file: 'CLAUDE.md', action: 'create', text: '@AGENTS.md\n' }];
  }
  const seen = new Set();
  const changes = [];
  for (const file of found) {
    const path = realpathSync(join(root, file));
    const inside = relative(root, path);
    if (inside.startsWith('..') || isAbsolute(inside)) throw new Error(`${file} is a link to a file outside this project. Nothing was changed.`);
    if (seen.has(path)) continue;
    seen.add(path);
    const old = readFileSync(path, 'utf8');
    if (file === 'CLAUDE.md' && found.includes('AGENTS.md') && /^\s*@(\.\/)?AGENTS\.md\s*$/m.test(old)) continue;
    const text = withRule(old, block);
    changes.push({ file, action: text === old ? 'unchanged' : old.includes(START) ? 'update' : 'add to', text });
  }
  return changes;
}

export function writeInit(dir, changes) {
  for (const c of changes) if (c.action !== 'unchanged') writeFileSync(join(dir, c.file), c.text);
}
