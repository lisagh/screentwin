// Runs inside the page. Returns the text visible in the current viewport.
// A background that cannot be established (image, gradient, blend, pseudo-element) gives
// bg: null, so it is reported as "not measured" and never as a failure.
export function collectVisibleText() {
  const ctx = (window.__driftCtx ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }));
  const cache = (window.__driftCache ??= new Map());
  const rgba = (css) => {
    if (!cache.has(css)) {
      const m = css.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/);
      if (m) cache.set(css, [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]);
      else {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        cache.set(css, [d[0], d[1], d[2], d[3] / 255]);
      }
    }
    return cache.get(css);
  };
  // What shows when no element has a background: white, or a dark gray on pages that ask for dark colours.
  const probe = document.documentElement.appendChild(document.createElement('div'));
  probe.style.cssText = 'all:initial;color-scheme:inherit;background:Canvas';
  const canvas = rgba(getComputedStyle(probe).backgroundColor);
  probe.remove();
  const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const seen = (window.__driftSeen ??= new WeakSet());
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.data.trim().replace(/\s+/g, ' ');
    const el = node.parentElement;
    if (!text || !el || seen.has(node) || !/[\p{L}\p{N}]/u.test(text)) continue;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = [...range.getClientRects()].find((q) => q.width > 2 && q.height > 4);
    if (!r) continue;
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.clipPath === 'inset(50%)') continue;
    const stack = document.elementsFromPoint(x, y);
    const at = stack.indexOf(el);
    if (at < 0) continue; // clipped or off-layer
    if (stack.slice(0, at).some((e) => !el.contains(e) && rgba(getComputedStyle(e).backgroundColor)[3] > 0.5)) continue; // covered

    let opacity = 1;
    let uncertain = null;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      opacity *= +s.opacity;
      if (s.mixBlendMode !== 'normal' || s.filter !== 'none') uncertain ??= 'blend or filter';
    }
    if (opacity < 0.05) continue;
    if (opacity < 0.99) uncertain ??= 'transparent layer';
    if (cs.backgroundClip === 'text' || rgba(cs.webkitTextFillColor)[3] < 0.05) uncertain ??= 'text fill';
    const layers = [];
    let solid = false;
    for (const e of stack.slice(at)) {
      const s = getComputedStyle(e);
      if (!e.contains(el)) { // a sibling layer, which can be faded out on its own
        let own = 1;
        for (let p = e; p && !p.contains(el); p = p.parentElement) own *= +getComputedStyle(p).opacity;
        if (own < 0.05) continue;
        if (own < 0.99) uncertain ??= 'transparent layer';
      }
      for (const p of ['::before', '::after']) {
        const ps = getComputedStyle(e, p);
        if (ps.content !== 'none' && ps.position === 'absolute' && (ps.backgroundImage !== 'none' || rgba(ps.backgroundColor)[3] > 0)) uncertain ??= 'pseudo-element';
      }
      if (/^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME)$/i.test(e.tagName) || s.backgroundImage !== 'none') { uncertain ??= 'image or gradient'; break; }
      if (s.backdropFilter && s.backdropFilter !== 'none') uncertain ??= 'backdrop filter';
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) { solid = true; break; }
    }
    if (!solid) layers.push(canvas);
    const bg = layers.reverse().reduce((b, t) => over(t, b));
    seen.add(node);
    const disabled = !!el.closest(':disabled,[aria-disabled="true"],[inert]');
    out.push({
      text: text.slice(0, 80), tag: el.tagName.toLowerCase(),
      fg: over(rgba(cs.webkitTextFillColor), bg), bg: uncertain ? null : bg, uncertain,
      size: parseFloat(cs.fontSize), weight: +cs.fontWeight, family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      disabled, x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height),
      view: [r.left, r.top, r.width, r.height],
    });
  }
  return out;
}

// Of the colour declarations readable in the page's CSS, how many go through a variable.
export function collectCss() {
  const props = /^(color|background-color|border(-\w+)?-color|fill|stroke|outline-color)$/;
  const res = { variable: 0, literal: 0, unreadableSheets: 0, sheets: 0 };
  const literal = /#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch|lab|lch|color)a?\(/i;
  const visit = (rules) => {
    for (const rule of rules) {
      if (rule.style) {
        for (const p of rule.style) {
          if (!props.test(p)) continue;
          const v = rule.style.getPropertyValue(p);
          if (v.includes('var(')) res.variable++;
          else if (literal.test(v)) res.literal++;
        }
      }
      if (rule.cssRules) visit(rule.cssRules);
    }
  };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    res.sheets++;
    try { visit(s.cssRules); } catch { res.unreadableSheets++; }
  }
  return res;
}
