// Slip chart (milestone trend analysis). x = the weekly check, y = the forecast date at that
// check. Flat = stable, rising = slipping, falling = pulled in. The diagonal is "forecast =
// check date": a line can only end on it once the milestone is reached.
import { addDays, diffDays, formatDate, formatShort, maxDate, minDate, toISODate, weekday } from '../dates.js';
import { STATUS, OPEN_STATUSES, SEVERITY } from '../engine.js';
import { FONT, NEUTRAL, SERIES } from './theme.js';
import { tag, text, esc, truncate, diamond, svgDoc, r1 } from './svg.js';

const TYPE_PRIORITY = { release: 0, customer: 1, contract: 2, launch: 3, audit: 4, event: 5, internal: 6 };

export function chooseSeries(model, max = 6) {
  const byId = new Map();
  for (const h of model.history || []) {
    if (!byId.has(h.id)) byId.set(h.id, []);
    byId.get(h.id).push(h);
  }
  const candidates = model.milestones.filter((m) => (byId.get(m.id) || []).length >= 2 && m.status !== STATUS.CANCELLED);
  candidates.sort((a, b) => {
    const o = Number(OPEN_STATUSES.includes(b.status)) - Number(OPEN_STATUSES.includes(a.status));
    if (o) return o;
    const s = (SEVERITY[b.status] ?? 0) - (SEVERITY[a.status] ?? 0);
    if (s) return s;
    const t = (TYPE_PRIORITY[a.type] ?? 9) - (TYPE_PRIORITY[b.type] ?? 9);
    return t || String(a.dueDate).localeCompare(String(b.dueDate));
  });
  return candidates.slice(0, max).map((m, i) => {
    const pts = (byId.get(m.id) || [])
      .map((h) => ({ day: h.day, forecast: toISODate(h.forecast) || toISODate(h.date) }))
      .filter((h) => h.forecast)
      .sort((a, b) => (a.day < b.day ? -1 : 1));
    const drift = pts.length ? diffDays(pts[pts.length - 1].forecast, pts[0].forecast) : 0;
    return { m, color: SERIES[i % SERIES.length], points: pts, drift };
  });
}

export function renderSlipChart(model, opts = {}) {
  const width = opts.width || 1200;
  const height = opts.height || 560;
  const series = chooseSeries(model, opts.max || 6);
  if (!series.length) {
    return svgDoc({ width, height: 140, title: 'Slip chart', desc: 'Not enough history yet.', font: FONT },
      text(width / 2, 64, 'Not enough history yet. Milepost records every milestone once a day;', { 'font-size': 14, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' })
      + text(width / 2, 88, 'the slip chart fills in after two weekly checks.', { 'font-size': 14, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' }));
  }
  const L = 92;
  const R = width - 272;
  const T = 34;
  const B = height - 72;
  const days = series.flatMap((s) => s.points.map((p) => p.day));
  const forecasts = series.flatMap((s) => s.points.map((p) => p.forecast)).concat(series.map((s) => s.m.dueDate));
  const x0 = addDays(minDate(days), -3);
  const x1 = addDays(maxDate([...days, model.today]), 4);
  // Zoom to the forecasts; the diagonal (forecast = check date) shows only when it's near.
  let y0 = addDays(minDate(forecasts), -6);
  let y1 = addDays(maxDate(forecasts), 6);
  if (diffDays(y1, y0) < 21) y1 = addDays(y0, 21);
  const sx = (d) => L + (diffDays(d, x0) / diffDays(x1, x0)) * (R - L);
  const sy = (d) => B - (diffDays(d, y0) / diffDays(y1, y0)) * (B - T);

  const out = [];
  out.push(tag('defs', {}, tag('clipPath', { id: 'mp-slip-clip' }, tag('rect', { x: L, y: T, width: R - L, height: B - T }))));
  out.push(tag('rect', { x: 0, y: 0, width, height, fill: NEUTRAL.surface, class: 'mp-bg' }));
  out.push(tag('rect', { x: L, y: T, width: R - L, height: B - T, fill: NEUTRAL.surface, stroke: NEUTRAL.gridStrong, class: 'mp-plot' }));

  // "already passed" zone below the diagonal (forecast earlier than the check date)
  const zone = `M${r1(L)},${r1(B)} L${r1(L)},${r1(sy(x0))} L${r1(R)},${r1(sy(x1))} L${r1(R)},${r1(B)} Z`;
  out.push(tag('g', { 'clip-path': 'url(#mp-slip-clip)' }, [
    tag('path', { d: zone, fill: NEUTRAL.lane, class: 'mp-lane' }),
    tag('line', { x1: L, y1: sy(x0), x2: R, y2: sy(x1), stroke: NEUTRAL.link, 'stroke-width': 1.2, 'stroke-dasharray': '6 4', class: 'mp-link-stroke' }),
  ].join('')));
  if (sy(x1) < B - 28) {
    out.push(text(R - 10, B - 12, 'Below the diagonal: forecast earlier than the check, so the milestone is reached', { 'font-size': 10.5, fill: NEUTRAL.fg3, 'text-anchor': 'end', class: 'mp-fg3' }));
  }

  // grid: one vertical per weekly check, horizontals each Monday (or fortnight when long)
  const checks = [...new Set(days)].sort();
  for (const d of checks) {
    out.push(tag('line', { x1: sx(d), y1: T, x2: sx(d), y2: B, stroke: NEUTRAL.grid, class: 'mp-grid' }));
    out.push(text(sx(d), B + 18, formatShort(d), { 'font-size': 11, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' }));
  }
  const spanY = diffDays(y1, y0);
  const stepWeeks = spanY > 140 ? 4 : spanY > 70 ? 2 : 1;
  let monday = y0;
  while (weekday(monday) !== 1) monday = addDays(monday, 1);
  for (let d = monday, k = 0; d <= y1; d = addDays(d, 7), k += 1) {
    if (k % stepWeeks) continue;
    const yy = sy(d);
    out.push(tag('line', { x1: L, y1: yy, x2: R, y2: yy, stroke: NEUTRAL.grid, class: 'mp-grid' }));
    out.push(text(L - 10, yy + 4, formatShort(d), { 'font-size': 11, fill: NEUTRAL.fg2, 'text-anchor': 'end', class: 'mp-fg2' }));
  }
  // today = the latest check
  if (model.today >= x0 && model.today <= x1) {
    out.push(tag('line', { x1: sx(model.today), y1: T, x2: sx(model.today), y2: B, stroke: NEUTRAL.today, 'stroke-width': 1.5, 'stroke-dasharray': '5 4', class: 'mp-today' }));
  }
  out.push(text(L - 10, T - 12, 'Forecast date', { 'font-size': 11, 'font-weight': 700, fill: NEUTRAL.fg, 'text-anchor': 'start', class: 'mp-fg' }));
  out.push(text((L + R) / 2, B + 40, 'Weekly check', { 'font-size': 11, 'font-weight': 700, fill: NEUTRAL.fg, 'text-anchor': 'middle', class: 'mp-fg' }));

  // series
  const labels = [];
  for (const s of series) {
    const pts = s.points.map((p) => [sx(p.day), sy(p.forecast)]);
    const g = [];
    g.push(tag('title', {}, esc(`${s.m.name || s.m.title}: forecast ${s.points.map((p) => `${formatShort(p.day)} → ${formatShort(p.forecast)}`).join(', ')}. Milestone date ${formatDate(s.m.dueDate)}.`)));
    // milestone date: dashed guide to a hollow diamond on the right edge
    const yd = sy(s.m.dueDate);
    g.push(tag('line', { x1: R - 16, y1: yd, x2: R + 4, y2: yd, stroke: s.color, 'stroke-width': 2, 'stroke-dasharray': '3 2' }));
    g.push(tag('path', { d: diamond(R + 11, yd, 6), fill: NEUTRAL.surface, stroke: s.color, 'stroke-width': 2, class: 'mp-surface' }));
    g.push(tag('polyline', {
      points: pts.map(([x, y]) => `${r1(x)},${r1(y)}`).join(' '),
      fill: 'none', stroke: s.color, 'stroke-width': 2.75, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'mp-series',
    }));
    pts.forEach(([x, y], i) => {
      const last = i === pts.length - 1;
      g.push(tag('circle', { cx: x, cy: y, r: last ? 5.5 : 3.6, fill: last ? s.color : NEUTRAL.surface, stroke: last ? NEUTRAL.surface : s.color, 'stroke-width': 2, class: last ? 'mp-last' : 'mp-surface' }));
    });
    out.push(tag('g', { class: 'mp-row mp-slip-series', 'data-id': s.m.id }, g.join('')));
    const last = s.points[s.points.length - 1];
    labels.push({ s, last, y: sy(last.forecast) });
  }

  // end labels, pushed apart so they never overlap
  labels.sort((a, b) => a.y - b.y);
  const GAP = 34;
  for (let i = 1; i < labels.length; i += 1) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + GAP);
  const overflow = labels.length ? labels[labels.length - 1].y - (B + 6) : 0;
  if (overflow > 0) labels.forEach((l) => { l.y -= overflow; });
  for (let i = labels.length - 2; i >= 0; i -= 1) labels[i].y = Math.min(labels[i].y, labels[i + 1].y - GAP);
  for (const l of labels) {
    const { s, last } = l;
    const late = diffDays(last.forecast, s.m.dueDate);
    const lx = R + 26;
    out.push(tag('path', { d: `M${r1(sx(last.day) + 6)},${r1(sy(last.forecast))} L${r1(lx - 4)},${r1(l.y - 4)}`, stroke: s.color, 'stroke-width': 1, opacity: 0.5, fill: 'none' }));
    out.push(text(lx, l.y - 1, truncate(s.m.name || s.m.title, width - lx - 10, 12, true), { 'font-size': 12, 'font-weight': 700, fill: s.color }));
    const driftText = s.drift === 0 ? 'stable' : `${s.drift > 0 ? '+' : '−'}${Math.abs(s.drift)}d drift`;
    const vs = late > 0 ? `${late}d past its date` : late < 0 ? `${-late}d to spare` : 'on the day';
    out.push(text(lx, l.y + 14, `forecast ${formatShort(last.forecast)} · ${driftText} · ${vs}`, { 'font-size': 10.5, fill: late > 0 ? '#AE2E24' : NEUTRAL.fg2, class: late > 0 ? null : 'mp-fg2' }));
  }

  out.push(text(L, height - 14, 'Rising line = the forecast is slipping  ·  Flat = stable  ·  Falling = pulled in  ·  ◇ on the right = each milestone\'s date', {
    'font-size': 11, fill: NEUTRAL.fg2, class: 'mp-fg2',
  }));

  const worst = [...series].sort((a, b) => b.drift - a.drift)[0];
  const desc = `Forecast dates at each weekly check for ${series.length} milestones. `
    + (worst && worst.drift > 0 ? `${worst.m.name || worst.m.title} slipped the most: ${worst.drift} days.` : 'No milestone slipped.');
  return svgDoc({ width, height, title: opts.title || 'Slip chart', desc, font: FONT, cls: 'mp-chart mp-slip' }, out.join(''));
}
