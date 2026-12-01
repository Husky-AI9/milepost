// What-if chart: every milestone a move touches, drawn twice. Ghost (now) and solid (after
// the move), with an arrow for each date that moves. Rows that break are tinted red, rows
// that gain room are tinted green.
import { diffDays, formatDate, formatShort, maxDate, toISODate } from '../dates.js';
import { STATUS_LABEL, TYPE_LABEL, offsetLabel } from '../engine.js';
import { FONT, NEUTRAL, TYPE_COLOR, STATUS_COLOR, STATUS_PILL, STATUS_TEXT, LATE, SPARE } from './theme.js';
import { tag, text, esc, truncate, diamond, pill, svgDoc, textWidth, r1 } from './svg.js';
import { timeScale, timeAxis } from './axis.js';
import { defs } from './roadmap.js';

const slackText = (s) => (s === null || s === undefined ? 'no forecast' : s === 0 ? 'on the day' : s > 0 ? `${s}d spare` : `${-s}d late`);

export function renderWhatIf(result, opts = {}) {
  const width = opts.width || 1200;
  const today = opts.today || null;
  const p = opts.idPrefix || 'mpw';
  const items = (result?.items || []).slice(0, 18);
  if (!items.length) {
    return svgDoc({ width, height: 120, title: 'What if', desc: 'Pick a milestone and a date.', font: FONT },
      text(width / 2, 64, 'Pick a milestone and a new date to see what moves.', { 'font-size': 14, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' }));
  }
  const LABEL_W = 330;
  const PLOT_L = LABEL_W + 18;
  const PLOT_R = width - 150;
  const HEADER = 52;
  const ROW_H = 54;
  const dates = items.flatMap((i) => [i.before.dueDate, i.before.projectedDate, i.after.dueDate, i.after.projectedDate]).concat(today ? [today] : []);
  const sc = timeScale(dates, { x0: PLOT_L, x1: PLOT_R, padStart: 5, padEnd: 5, minSpan: 21 });
  const plotBottom = HEADER + items.length * ROW_H;
  const height = plotBottom + 46;
  const axis = timeAxis(sc, { top: 0, headerHeight: HEADER, bottom: plotBottom, today, width });

  const rows = items.map((it, idx) => {
    const top = HEADER + idx * ROW_H;
    const yc = top + ROW_H / 2;
    const g = [];
    const tint = it.change === 'breaks' ? LATE.fill : it.change === 'gains' ? SPARE.fill : null;
    g.push(tag('title', {}, esc(`${it.title}: ${it.transition}. Milestone ${formatDate(it.before.dueDate)} → ${formatDate(it.after.dueDate)}, forecast ${it.before.projectedDate ? formatDate(it.before.projectedDate) : 'none'} → ${it.after.projectedDate ? formatDate(it.after.projectedDate) : 'none'}. ${it.after.reason || ''}`)));
    g.push(tag('rect', { x: 0, y: top, width, height: ROW_H, fill: tint || 'transparent', opacity: tint ? 0.75 : null, class: tint ? `mp-tint mp-tint-${it.change}` : 'mp-hit' }));
    g.push(tag('line', { x1: 12, y1: top + ROW_H - 0.5, x2: width - 12, y2: top + ROW_H - 0.5, stroke: NEUTRAL.grid, class: 'mp-grid' }));

    // label column
    const indent = Math.min(it.depth, 3) * 18;
    g.push(tag('rect', { x: 14 + indent, y: yc - 15, width: 10, height: 10, rx: 2.5, fill: TYPE_COLOR[it.type] || TYPE_COLOR.internal }));
    const role = it.role === 'target'
      ? `Moved ${it.movedDays > 0 ? '+' : '−'}${Math.abs(it.movedDays)}d`
      : it.role === 'dependent' ? `Follows ${offsetLabel(it.offsetDays) || 'its parent'}${it.moved ? ` · ${it.movedDays > 0 ? '+' : '−'}${Math.abs(it.movedDays)}d` : ' · date unchanged'}`
        : 'Same work';
    const after = pill(LABEL_W - 4, yc - 10, (STATUS_LABEL[it.after.status] || it.after.status).toUpperCase(), {
      bg: STATUS_PILL[it.after.status]?.[0] || '#F1F2F4', fg: STATUS_PILL[it.after.status]?.[1] || '#44546F', anchor: 'end', cls: `mp-pill mp-pill-${it.after.status}`,
    });
    let pillsW = after.width;
    let beforeSvg = '';
    if (it.before.status !== it.after.status) {
      const bx = LABEL_W - 4 - after.width - 20;
      const before = pill(bx, yc - 10, (STATUS_LABEL[it.before.status] || it.before.status).toUpperCase(), { bg: '#F1F2F4', fg: '#44546F', anchor: 'end', cls: 'mp-pill mp-pill-no_date' });
      beforeSvg = before.svg + text(LABEL_W - 4 - after.width - 10, yc - 6, '→', { 'font-size': 12, 'font-weight': 700, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' });
      pillsW += before.width + 20;
    }
    g.push(text(14 + indent + 16, yc - 6, truncate(it.title, LABEL_W - (14 + indent + 16) - pillsW - 12, 13, true), { 'font-size': 13, 'font-weight': 600, fill: NEUTRAL.fg, class: 'mp-fg' }));
    g.push(beforeSvg, after.svg);
    g.push(text(14 + indent + 16, yc + 12, truncate(`${TYPE_LABEL[it.type] || 'Milestone'}${it.customer ? ` · ${it.customer}` : it.team ? ` · ${it.team}` : ''} · ${role}`, LABEL_W - (14 + indent + 16) - 6, 11), {
      'font-size': 11, fill: NEUTRAL.fg2, class: 'mp-fg2',
    }));

    // before: ghost
    const xb = sc.x(it.before.dueDate);
    const xa = sc.x(it.after.dueDate);
    if (it.before.projectedDate) {
      const xbf = sc.x(it.before.projectedDate);
      g.push(tag('line', { x1: Math.min(xb, xbf), y1: yc - 8, x2: Math.max(xb, xbf), y2: yc - 8, stroke: NEUTRAL.link, 'stroke-width': 2, 'stroke-dasharray': '2 3', class: 'mp-link-stroke' }));
      if (it.before.projectedDate !== it.before.dueDate) g.push(tag('circle', { cx: xbf, cy: yc - 8, r: 3.5, fill: NEUTRAL.surface, stroke: NEUTRAL.link, 'stroke-width': 1.5, class: 'mp-surface' }));
    }
    g.push(tag('path', { d: diamond(xb, yc - 8, 7), fill: NEUTRAL.surface, 'fill-opacity': 0.7, stroke: NEUTRAL.fg3, 'stroke-width': 1.4, 'stroke-dasharray': '2.5 2', class: 'mp-ghost' }));

    // after: solid, offset below
    const ya = yc + 8;
    if (it.after.projectedDate) {
      const xaf = sc.x(it.after.projectedDate);
      if (it.after.projectedDate > it.after.dueDate) {
        g.push(tag('rect', { x: xa, y: ya - 5, width: Math.max(xaf - xa, 2), height: 10, rx: 2, fill: `url(#${p}-hatch)`, stroke: LATE.stroke, class: 'mp-bar mp-late' }));
      } else if (it.after.projectedDate < it.after.dueDate) {
        g.push(tag('rect', { x: xaf, y: ya - 5, width: Math.max(xa - xaf, 2), height: 10, rx: 2, fill: SPARE.fill, stroke: SPARE.stroke, 'stroke-dasharray': '3 2', class: 'mp-bar mp-spare' }));
      }
      if (it.after.projectedDate !== it.after.dueDate) g.push(tag('circle', { cx: xaf, cy: ya, r: 4.5, fill: NEUTRAL.surface, stroke: NEUTRAL.fg, 'stroke-width': 2, class: 'mp-dot' }));
    }
    if (it.moved && Math.abs(xa - xb) >= 10) {
      const later = it.movedDays > 0;
      // Arrow colour says what the move means for this milestone, not which way it went.
      const tone = it.change === 'breaks' || it.change === 'tighter' ? 'late' : it.change === 'gains' ? 'early' : null;
      g.push(tag('path', {
        d: `M${r1(xb + (later ? 8 : -8))},${r1(yc - 8)} C${r1((xb + xa) / 2)},${r1(yc - 8)} ${r1((xb + xa) / 2)},${r1(ya)} ${r1(xa + (later ? -11 : 11))},${r1(ya)}`,
        fill: 'none', stroke: tone === 'late' ? LATE.stroke : tone === 'early' ? SPARE.stroke : NEUTRAL.fg3, 'stroke-width': 1.5,
        'marker-end': `url(#${p}-${tone === 'late' ? 'arrow-late' : tone === 'early' ? 'arrow-early' : 'arrow'})`, class: tone ? 'mp-move' : 'mp-move mp-link-stroke',
      }));
    }
    g.push(tag('path', { d: diamond(xa, ya, 9), fill: STATUS_COLOR[it.after.status] || STATUS_COLOR.no_date, stroke: NEUTRAL.surface, 'stroke-width': 2, class: 'mp-dia' }));

    // slack before -> after
    const right = Math.max(xa, xb, it.after.projectedDate ? sc.x(it.after.projectedDate) : 0, it.before.projectedDate ? sc.x(it.before.projectedDate) : 0) + 16;
    const color = STATUS_TEXT[it.after.status] || NEUTRAL.fg2;
    const label = it.before.slack === it.after.slack ? slackText(it.after.slack) : `${slackText(it.before.slack)} → ${slackText(it.after.slack)}`;
    g.push(text(Math.min(right, width - 8 - textWidth(label, 11.5, true)), yc + 4, label, { 'font-size': 11.5, 'font-weight': 700, fill: color }));
    return tag('g', { class: `mp-row mp-change-${it.change}`, 'data-id': it.id, 'data-i': idx, tabindex: 0 }, g.join(''));
  });

  const legendY = plotBottom + 28;
  const legendItems = [
    [tag('path', { d: diamond(22, legendY, 6), fill: NEUTRAL.surface, stroke: NEUTRAL.fg3, 'stroke-width': 1.4, 'stroke-dasharray': '2.5 2', class: 'mp-ghost' }), 'Now'],
    [tag('path', { d: diamond(22, legendY, 7), fill: STATUS_COLOR.on_track }), 'After the move'],
    [tag('rect', { x: 14, y: legendY - 5, width: 18, height: 10, rx: 2, fill: `url(#${p}-hatch)`, stroke: LATE.stroke }), 'Forecast past the date'],
    [tag('rect', { x: 14, y: legendY - 5, width: 18, height: 10, rx: 2, fill: SPARE.fill, stroke: SPARE.stroke, 'stroke-dasharray': '3 2' }), 'Days to spare'],
    [tag('rect', { x: 14, y: legendY - 7, width: 18, height: 14, rx: 2, fill: LATE.fill }), 'Breaks'],
    [tag('rect', { x: 14, y: legendY - 7, width: 18, height: 14, rx: 2, fill: SPARE.fill }), 'Gains room'],
  ];
  let lx = 0;
  const legend = legendItems.map(([shape, label]) => {
    const g = tag('g', { transform: `translate(${r1(lx)},0)` }, shape + text(38, legendY + 4, label, { 'font-size': 11, fill: NEUTRAL.fg2, class: 'mp-fg2' }));
    lx += 38 + textWidth(label, 11) + 22;
    return g;
  }).join('');

  const desc = result.summary || '';
  return svgDoc({ width, height, title: opts.title || `What if ${result.target?.title || 'it'} moves to ${formatShort(result.newDate)}`, desc, font: FONT, cls: 'mp-chart mp-whatif' }, [
    defs(p),
    tag('rect', { x: 0, y: 0, width, height, fill: NEUTRAL.surface, class: 'mp-bg' }),
    axis.back,
    tag('g', { class: 'mp-rows' }, rows.join('')),
    axis.front,
    tag('g', { class: 'mp-legend' }, legend),
  ].join(''));
}
