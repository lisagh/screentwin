import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const FILE = /\.(json|png|jpe?g|heic)$/i;

// The screens in a folder, by name: "settings/profile" for settings/profile.png. A saved result is used before a screenshot.
function screens(dir) {
  const found = new Map();
  const walk = (sub) => {
    for (const e of readdirSync(join(dir, sub), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const path = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) { walk(path); continue; }
      if (!FILE.test(e.name)) continue;
      const name = path.replace(FILE, '');
      const key = name.toLowerCase();
      const old = found.get(key);
      const saved = (p) => /\.json$/i.test(p);
      if (old && saved(old.path) === saved(path)) throw new Error(`${dir} has two files for the screen "${name}": ${old.path} and ${path}`);
      if (!old || saved(path)) found.set(key, { name, path });
    }
  };
  walk('');
  return found;
}

// Pairs the files that have the same name in both folders. The file type and upper or lower case do not matter.
export function pairFolders(a, b) {
  const [first, second] = [screens(a), screens(b)];
  const only = (x, y) => [...x].filter(([k]) => !y.has(k)).map(([, s]) => s.path).sort();
  return {
    pairs: [...first].filter(([k]) => second.has(k)).map(([k, s]) => ({ name: s.name, a: join(a, s.path), b: join(b, second.get(k).path) })).sort((x, y) => x.name.localeCompare(y.name)),
    onlyInA: only(first, second),
    onlyInB: only(second, first),
  };
}
