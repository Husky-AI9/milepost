// Tiny SVG string helpers. Every piece of user text goes through esc(); numbers are
// rounded so the markup stays small and stable for tests.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export const r1 = (v) => Math.round(Number(v) * 10) / 10;

/** Attribute string from an object; null/undefined/false values are skipped. */
export function at(o) {
  return Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== false)
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? r1(v) : esc(v)}"`)
    .join('');
}

export const tag = (name, attrs = {}, inner = null) => (inner === null ? `<${name}${at(attrs)}/>` : `<${name}${at(attrs)}>${inner}</${name}>`);

export const text = (x, y, content, attrs = {}) => tag('text', { x, y, ...attrs }, esc(content));

/** Rough text width for a sans-serif font (good enough for truncation and pill sizing). */
export function textWidth(s, size = 12, bold = false) {
  let w = 0;
  for (const ch of String(s ?? '')) {
    if ('iljI.,:;|!\'’ '.includes(ch)) w += 0.3;
    else if ('mwMW@%'.includes(ch)) w += 0.88;
    else if (ch >= 'A' && ch <= 'Z') w += 0.66;
    else if (ch >= '0' && ch <= '9') w += 0.56;
    else w += 0.53;
  }
  return w * size * (bold ? 1.07 : 1);
}

export function truncate(s, maxWidth, size = 12, bold = false) {
  const str = String(s ?? '');
  if (textWidth(str, size, bold) <= maxWidth) return str;
  let out = str;
  while (out.length > 1 && textWidth(`${out}…`, size, bold) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

export const diamond = (x, y, r) => `M${r1(x)},${r1(y - r)}L${r1(x + r)},${r1(y)}L${r1(x)},${r1(y + r)}L${r1(x - r)},${r1(y)}Z`;

export function pill(x, y, label, { bg, fg, anchor = 'start', size = 10, cls = null, height = 18 } = {}) {
  const w = textWidth(label, size, true) + 14;
  const x0 = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  return {
    width: w,
    svg: tag('g', { class: cls }, [
      tag('rect', { x: x0, y: y - height / 2, width: w, height, rx: 4, fill: bg, class: cls ? `${cls}-bg` : null }),
      text(x0 + w / 2, y + size * 0.36, label, { 'font-size': size, 'font-weight': 700, fill: fg, 'text-anchor': 'middle', 'letter-spacing': 0.3 }),
    ].join('')),
  };
}

export function svgDoc({ width, height, title, desc, cls = 'mp-chart', font }, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(width)} ${r1(height)}" width="${r1(width)}" height="${r1(height)}"`
    + ` role="img" aria-labelledby="mp-t mp-d" class="${esc(cls)}" font-family="${esc(font)}">`
    + `<title id="mp-t">${esc(title)}</title><desc id="mp-d">${esc(desc)}</desc>${body}</svg>`;
}
