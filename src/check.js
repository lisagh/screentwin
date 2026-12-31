import { compareLabels, compareText } from './compare.js';

export const RULES = ['differences', 'broken-text', 'contrast'];

// One page per line: "Login: https://example.com/login" compares its desktop and phone sizes.
// A second address on the line compares the two sites instead. "android" or "ios" compares the page with
// the first screen of the app, and "android:myapp://login" with the screen that link opens.
// "ios:myapp://login android:myapp://login" compares the two apps with each other, without a web page.
const APP = String.raw`(android|ios)(?::([a-z][\w+.-]*:\S+))?`;
const WEB_LINE = new RegExp(String.raw`^(?:(.+?)\s*:\s+)?(https?:\/\/\S+)(?:\s+(?:(https?:\/\/\S+)|${APP}))?$`, 'i');
const APPS_LINE = new RegExp(String.raw`^(?:(.+?)\s*:\s+)?${APP}\s+${APP}$`, 'i');

function readApp(platform, link, line) {
  const app = { platform: platform.toLowerCase(), link };
  if (app.platform === 'ios' && /^https?:/i.test(link)) throw new Error(`"${line}" opens a web address on iOS, which would open Safari. Use the app's own scheme, such as ios:myapp://login.`);
  return app;
}

export function parsePages(input) {
  const lines = input.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!lines.length) throw new Error('No pages to check. Add a line such as "Login: https://example.com/login".');
  return lines.map((line) => {
    const two = line.match(APPS_LINE);
    if (two) {
      const apps = [readApp(two[2], two[3], line), readApp(two[4], two[5], line)];
      if (apps[0].platform === apps[1].platform) throw new Error(`"${line}" names the same platform twice. Write one "ios" and one "android".`);
      return { name: two[1] ?? line, urls: [], apps };
    }
    const m = line.match(WEB_LINE);
    if (!m) throw new Error(`Cannot read this line: "${line}". Write it as "Login: https://example.com/login".`);
    const apps = m[4] && [readApp(m[4], m[5], line)];
    return { name: m[1] ?? m[2], urls: m[3] ? [m[2], m[3]] : [m[2]], ...(apps && { apps }) };
  });
}

export function parseRules(input = 'differences,broken-text') {
  const rules = input.split(',').map((r) => r.trim()).filter(Boolean);
  if (rules.length === 1 && rules[0] === 'none') return [];
  const wrong = rules.find((r) => !RULES.includes(r));
  if (wrong || !rules.length) throw new Error(`fail-on must be "none" or a list of: ${RULES.join(', ')}.${wrong ? ` "${wrong}" is not one of them.` : ''}`);
  return rules;
}

// .screentwin.json: differences to keep, and labels to compare although their words differ.
export function readSettings(text) {
  const { accepted = [], pairs = [] } = JSON.parse(text);
  const good = (p) => Array.isArray(p) && p.length === 2 && p.every((s) => typeof s === 'string' && /\p{L}/u.test(s));
  if (!Array.isArray(pairs) || !pairs.every(good)) throw new Error('"pairs" must be a list of two labels each, such as [["Sign in with Google", "Continue with Google"]].');
  return { accepted, pairs };
}

// The two scans a page needs.
export function sides({ urls, apps }, viewport = apps ? 'phone' : 'desktop') {
  if (apps) return [...urls.map((url) => ({ label: 'web', url, viewport })), ...apps.map((app) => ({ label: app.platform === 'ios' ? 'iOS' : 'Android', app }))];
  return urls.length === 2
    ? urls.map((url, i) => ({ label: i ? 'second site' : 'first site', url, viewport }))
    : ['desktop', 'phone'].map((v) => ({ label: v, url: urls[0], viewport: v }));
}

// A page that could not be checked is an error, so that an empty result never looks like a pass.
export function judge(a, b, { accepted = [], pairs = [], rules = parseRules() } = {}) {
  for (const s of [a, b]) if (s.status >= 400) return { error: `${s.url} answered HTTP ${s.status}` };
  const unmeasured = [];
  const labels = compareLabels(a, b, { accepted, pairs, unmeasured });
  if (!labels.length) return { error: 'No label appears on both sides and could be measured, so nothing was compared' };
  const words = compareText(a, b).broken;
  const found = {
    differences: labels.filter((l) => l.differs && !l.accepted),
    'broken-text': [...new Set([...words.a, ...words.b])],
    contrast: [...new Map([...a.contrast.failures, ...b.contrast.failures].map((f) => [`${f.text} ${f.fg} ${f.bg}`, f])).values()],
  };
  const moved = [a, b].filter((s) => s.finalUrl && new URL(s.finalUrl).host !== new URL(s.url).host).map((s) => `${s.url} led to ${s.finalUrl}`);
  return { compared: labels.length, unmeasured, pairs: labels.map((l) => l.pair).filter(Boolean), accepted: labels.filter((l) => l.accepted).length, found, moved, failed: rules.some((r) => found[r].length) };
}

// Page text is untrusted: show it as plain text in Markdown tables.
const md = (s) => String(s).replace(/\s+/g, ' ').replace(/[&<>|`*_[\]\\@#~]/g, (c) => `&#${c.charCodeAt(0)};`);
const look = (c) => `${c.fg} on ${c.bg}`;
const LIMIT = 20;
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- |').join('')}`,
  ...rows.slice(0, LIMIT).map((r) => `| ${r.join(' | ')} |`), ...(rows.length > LIMIT ? ['', `And ${rows.length - LIMIT} more.`] : []), ''];

// A pair that was never found may have a typing mistake, so say so.
export const unusedPairs = (pairs, results) => pairs.filter((p) => !results.some(({ result }) => result.pairs?.includes(p)));
export const pairNote = ([a, b]) => `The pair "${a}" and "${b}" was not found on any page that was checked, so it was not compared.`;

export function markdown(results, rules, { theme = 'light', pairs = [] } = {}) {
  const out = [`## ScreenTwin${theme === 'dark' ? ', dark theme' : ''}`, ''];
  for (const { name, labels, result: r } of results) {
    if (r.error) { out.push(`### ${md(name)}: could not be checked`, '', md(r.error), ''); continue; }
    const { differences, contrast } = r.found;
    const broken = r.found['broken-text'];
    out.push(`### ${md(name)}: ${r.failed ? 'failed' : 'passed'}`, '',
      `${r.compared} labels compared: ${differences.length} different, ${r.accepted} accepted. Broken text: ${broken.length}. Below WCAG AA contrast: ${contrast.length}.`, '');
    for (const m of r.moved) out.push(`Check the address: ${md(m)}`, '');
    if (r.unmeasured?.length) out.push(`Not measured, check by eye: ${r.unmeasured.slice(0, LIMIT).map(md).join(', ')}${r.unmeasured.length > LIMIT ? ` and ${r.unmeasured.length - LIMIT} more` : ''}.`, '');
    if (differences.length) {
      out.push(...table(['Label', ...labels], differences.map((l) => [md(l.text), look(l.a), look(l.b)])));
      const keep = { accepted: differences.slice(0, LIMIT).map(({ text, a, b }) => ({ text, reason: 'Say why', a, b })) };
      // Escaped HTML, because a label could contain a code fence.
      out.push('<details><summary>Keep these on purpose</summary>', '', 'Add the ones you want to keep to <code>.screentwin.json</code>:', '',
        `<pre>${JSON.stringify(keep, null, 2).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</pre>`, '', '</details>', '');
    }
    if (broken.length) out.push(...table(['Broken text'], broken.map((t) => [md(t)])));
    if (contrast.length) out.push(...table(['Low contrast', 'Colors', 'Ratio', 'Needs'], contrast.map((f) => [md(f.text), look(f), `${f.ratio}:1`, `${f.need}:1`])));
  }
  for (const p of unusedPairs(pairs, results)) out.push(md(pairNote(p)), '');
  out.push(`Fails on: ${rules.join(', ') || 'nothing except pages that could not be checked'}. A difference is not always a mistake. Checked by [ScreenTwin](https://github.com/lisagh/screentwin).`, '');
  return out.join('\n');
}

// One line per page for the GitHub Actions log. Escaped so that page text cannot add commands of its own.
export function annotation({ name, result: r }) {
  const parts = r.error ? [r.error] : [
    r.found.differences.length && `${r.found.differences.length} labels look different`,
    r.found['broken-text'].length && `${r.found['broken-text'].length} pieces of broken text`,
    r.found.contrast.length && `${r.found.contrast.length} text items below WCAG AA contrast`,
  ].filter(Boolean);
  if (!parts.length) return null;
  const text = `${name}: ${parts.join(', ')}`.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return `::${r.error || r.failed ? 'error' : 'warning'} title=ScreenTwin::${text}`;
}

// A site started in the step before may need a moment. Any answer counts, also an error page.
export async function waitFor(url, limit = 60000) {
  for (const end = Date.now() + limit; ; await new Promise((r) => setTimeout(r, 1000))) {
    try { await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10000) }); return; } catch {
      if (Date.now() > end) throw new Error(`${url} did not answer within ${limit / 1000} seconds`);
    }
  }
}
