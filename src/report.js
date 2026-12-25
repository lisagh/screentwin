import { compareScans } from './compare.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pct = (n) => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);

// pairs: [{ name, a, b }] where a and b are scan results of the same product.
export function report(pairs) {
  const rows = pairs.map(({ name, a, b }) => {
    const c = compareScans(a, b);
    const pairsSeen = new Map();
    for (const f of [...a.contrast.failures, ...b.contrast.failures]) pairsSeen.set(`${f.fg} on ${f.bg}`, f);
    const measured = a.contrast.measured + b.contrast.measured;
    const total = measured + a.contrast.notMeasured + b.contrast.notMeasured;
    const chips = [...pairsSeen.values()].sort((x, y) => x.ratio - y.ratio)
      .map((f) => `<li><span style="color:${f.fg};background:${f.bg}">Aa</span> ${f.fg} on ${f.bg}: ${f.ratio}:1, needs ${f.need}:1</li>`).join('');
    return `<tr><th scope="row">${esc(name)}</th><td>${pct(c.text.score)}</td><td>${pct(c.surfaces.score)}</td><td>${c.fonts.same ? 'Same' : 'Different'}</td><td>${chips ? `<ul>${chips}</ul>` : 'None found'}</td><td>${measured} of ${total}</td></tr>`;
  }).join('');
  const dates = pairs.flatMap((p) => [p.a.date, p.b.date]).sort();
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>UI drift trial</title>
<style>:root{--ink:#1b1d22;--muted:#565b66;--line:#d9dce3;--page:#fff}body{margin:0;background:var(--page);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:40px 20px}h1{font-size:30px;line-height:1.2;margin:0 0 8px}p{max-width:70ch;color:var(--muted)}.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:760px}th,td{text-align:left;vertical-align:top;padding:12px 12px 12px 0;border-bottom:1px solid var(--line)}thead th{font-size:14px;color:var(--muted)}ul{margin:0;padding:0;list-style:none}li span{display:inline-block;border:1px solid var(--line);border-radius:4px;padding:0 8px;font-weight:600}</style>
<main><h1>Do desktop web and phone web look like one product?</h1>
<p>Trial run, ${dates[0].slice(0, 10)}. One public, signed-out start page per product, desktop and phone browser sizes. This does not cover the iOS or Android apps and is not a ranking.</p>
<div class="wrap"><table><thead><tr><th>Product</th><th>Text colours in common</th><th>Backgrounds in common</th><th>Main font</th><th>Colour pairs below WCAG AA</th><th>Text items measured</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>Text over images, gradients or other backgrounds that could not be confirmed against the screenshot is left out, not counted as a failure. "In common" is weighted by the number of characters. Not affiliated with or endorsed by the products named.</p></main></html>`;
}
