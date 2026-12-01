// Milestone roadmap: the Gantt-style hero chart. Pure (returns an SVG string), so the
// chart frame, the Confluence macro, README previews and tests all draw the same thing.
//
//   ◆ milestone date (status colour)   ● forecast   ▬ planned work (type colour)
//   ▨ forecast past the milestone date  ▭ days to spare   ◇⤳ moved since first set
//   └ depends on (a dependent follows its parent; red dashed = goes out before the work)
import { addDays, diffDays, formatDate, formatShort, maxDate, minDate, toISODate } from '../dates.js';
import { STATUS, STATUS_LABEL, TYPE_LABEL, formatMoney, offsetLabel } from '../engine.js';
import { orderMilestones } from '../timeline.js';
import { FONT, NEUTRAL, TYPE_COLOR, STATUS_COLOR, STATUS_TEXT, STATUS_PILL, LATE, SPARE } from './theme.js';
import { tag, text, esc, truncate, diamond, pill, svgDoc, textWidth, r1 } from './svg.js';
import { timeScale, timeAxis } from './axis.js';

const typeOf = (m) => m.type || m.milestoneType || 'internal';
const isDelivered = (m) => m.status === STATUS.KEPT || /^Delivered/.test(m.reason || m.statusReason || '');

export function defs(p) {
  return tag('defs', {}, [
    tag('pattern', { id: `${p}-hatch`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      tag('rect', { width: 6, height: 6, fill: LATE.fill, class: 'mp-hatch-bg' }) + tag('rect', { width: 2.6, height: 6, fill: LATE.stripe, opacity: 0.6 })),
    tag('marker', { id: `${p}-arrow`, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      tag('path', { d: 'M0,1 L9,5 L0,9 z', fill: NEUTRAL.fg3, class: 'mp-arrowhead' })),
    tag('marker', { id: `${p}-arrow-late`, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      tag('path', { d: 'M0,1 L9,5 L0,9 z', fill: LATE.stroke })),
    tag('marker', { id: `${p}-arrow-early`, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      tag('path', { d: 'M0,1 L9,5 L0,9 z', fill: SPARE.stroke })),
  ].join(''));
}

export function slackLabel(m, today) {
  const due = toISODate(m.dueDate);
  if (isDelivered(m)) return { text: `Hit ${formatShort(m.projectedDate || due)}`, color: STATUS_TEXT.kept };
  const open = m.status === STATUS.BROKEN;
  const forecast = open ? maxDate([m.projectedDate, today]) : toISODate(m.projectedDate);
  if (!forecast) return { text: 'No forecast', color: STATUS_TEXT.no_date };
  const d = diffDays(due, forecast);
  if (open && forecast <= today) return { text: `${-d}d overdue`, color: STATUS_TEXT.broken };
  if (d > 0) return { text: `${d}d spare`, color: STATUS_TEXT.on_track };
  if (d === 0) return { text: 'On the day', color: STATUS_TEXT.on_track };
  return { text: `${-d}d late`, color: STATUS_TEXT[m.status] || STATUS_TEXT.at_risk };
}

export function describeRow(m, today) {
  const parts = [
    `${m.title}${m.customer ? ` for ${m.customer}` : ''}`,
    `${TYPE_LABEL[typeOf(m)] || 'Milestone'}${m.team ? `, ${m.team}` : ''}`,
    `milestone ${formatDate(m.dueDate)}`,
    m.projectedDate ? `forecast ${formatDate(m.projectedDate)}` : 'no forecast',
    `${STATUS_LABEL[m.status] || m.status} (${slackLabel(m, today).text})`,
    m.baselineDate && m.baselineDate !== m.dueDate ? `first set for ${formatDate(m.baselineDate)}` : null,
    m.reason || null,
  ];
  return parts.filter(Boolean).join(' · ');
}

function metaLine(m) {
  const parts = [TYPE_LABEL[typeOf(m)] || 'Milestone'];
  if (m.customer) parts.push(m.customer);
  else if (m.team) parts.push(m.team);
  if (Number(m.value)) parts.push(formatMoney(m.value));
  const off = m.offsetLabel || offsetLabel(m.offsetDays);
  if (off) parts.push(m.timing === 'not_before' ? `${off} · not before` : off);
  else if (m.timing === 'not_before') parts.push('not before');
  return parts.join(' · ');
}

function legend(x, y, p, width) {
  const items = [
    ['dia', 'Milestone date'],
    ['dot', 'Forecast'],
    ['bar', 'Planned work'],
    ['late', 'Forecast past the date'],
    ['spare', 'Days to spare'],
    ['move', 'Moved since first set'],
    ['link', 'Depends on'],
    ['today', 'Today'],
  ];
  const out = [];
  let cx = x;
  for (const [kind, label] of items) {
    const g = [];
    if (kind === 'dia') g.push(tag('path', { d: diamond(cx + 6, y, 6), fill: STATUS_COLOR.on_track }));
    if (kind === 'dot') g.push(tag('circle', { cx: cx + 6, cy: y, r: 4.5, fill: NEUTRAL.surface, stroke: NEUTRAL.fg, 'stroke-width': 2, class: 'mp-surface mp-stroke-fg' }));
    if (kind === 'bar') g.push(tag('rect', { x: cx, y: y - 5, width: 18, height: 10, rx: 5, fill: TYPE_COLOR.release }));
    if (kind === 'late') g.push(tag('rect', { x: cx, y: y - 5, width: 18, height: 10, rx: 2, fill: `url(#${p}-hatch)`, stroke: LATE.stroke, 'stroke-width': 1 }));
    if (kind === 'spare') g.push(tag('rect', { x: cx, y: y - 5, width: 18, height: 10, rx: 2, fill: SPARE.fill, stroke: SPARE.stroke, 'stroke-dasharray': '3 2', class: 'mp-spare' }));
    if (kind === 'move') {
      g.push(tag('path', { d: diamond(cx + 5, y + 1, 5), fill: 'none', stroke: NEUTRAL.fg3, 'stroke-dasharray': '2 2', 'stroke-width': 1.3, class: 'mp-ghost' }));
      g.push(tag('path', { d: `M${cx + 9},${y - 3} Q${cx + 16},${y - 11} ${cx + 23},${y - 3}`, fill: 'none', stroke: NEUTRAL.fg3, 'stroke-width': 1.3, 'marker-end': `url(#${p}-arrow)`, class: 'mp-link-stroke' }));
    }
    if (kind === 'link') g.push(tag('path', { d: `M${cx + 2},${y - 7} V${y + 3} H${cx + 16}`, fill: 'none', stroke: NEUTRAL.link, 'stroke-width': 1.4, class: 'mp-link-stroke' }));
    if (kind === 'today') g.push(tag('line', { x1: cx + 6, y1: y - 8, x2: cx + 6, y2: y + 8, stroke: NEUTRAL.today, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
    const gw = kind === 'move' ? 28 : kind === 'dia' || kind === 'dot' || kind === 'today' ? 14 : 20;
    g.push(text(cx + gw + 4, y + 4, label, { 'font-size': 11, fill: NEUTRAL.fg2, class: 'mp-fg2' }));
    out.push(g.join(''));
    cx += gw + 4 + textWidth(label, 11) + 18;
    if (cx > width - 60) break;
  }
  return tag('g', { class: 'mp-legend' }, out.join(''));
}

function emptyChart(width, message) {
  return svgDoc({ width, height: 120, title: 'Milestone roadmap', desc: message, font: FONT },
    text(width / 2, 64, message, { 'font-size': 14, fill: NEUTRAL.fg2, 'text-anchor': 'middle', class: 'mp-fg2' }));
}

/**
 * @param {{today: string, milestones: object[]}} model  see buildChartModel (lib/history.js)
 * @param {{width?: number, groupBy?: 'team'|'type'|'none', compact?: boolean, showMoves?: boolean,
 *          legend?: boolean, highlight?: string[], idPrefix?: string, maxRows?: number}} opts
 */
export function renderRoadmap(model, opts = {}) {
  const today = model.today;
  const width = opts.width || 1200;
  const compact = !!opts.compact;
  const p = opts.idPrefix || 'mp';
  const showMoves = opts.showMoves !== false;
  const highlight = new Set(opts.highlight || []);
  const lanes = orderMilestones(model.milestones.filter((m) => toISODate(m.dueDate)), { groupBy: opts.groupBy || 'team' });
  const maxRows = opts.maxRows || 60;
  let count = 0;
  for (const lane of lanes) {
    lane.rows = lane.rows.filter(() => (count += 1) <= maxRows);
  }
  const visibleLanes = lanes.filter((l) => l.rows.length);
  if (!visibleLanes.length) return emptyChart(width, 'No milestones to draw yet.');

  const LABEL_W = compact ? 244 : 312;
  const PLOT_L = LABEL_W + 18;
  const PLOT_R = width - (compact ? 96 : 116);
  const HEADER = 52;
  const LANE_H = compact ? 26 : 30;
  const ROW_H = compact ? 42 : 50;
  const LEGEND_H = opts.legend === false ? 10 : 50;

  const rows = visibleLanes.flatMap((l) => l.rows);
  // Work that started long ago would stretch the axis into empty months: show at most the
  // last two weeks of it (the bar runs in from the left edge), and keep every date that matters.
  const windowStart = addDays(today, -14);
  const clampStart = (d) => (d && toISODate(d) && toISODate(d) < windowStart ? windowStart : toISODate(d));
  const dates = rows.flatMap(({ m }) => [clampStart(m.start), m.baselineDate, m.dueDate, m.projectedDate]).concat(today);
  const sc = timeScale(dates, { x0: PLOT_L, x1: PLOT_R });

  // ---- layout
  let y = HEADER;
  const pos = new Map();
  const laneBlocks = [];
  let index = 0;
  for (const lane of visibleLanes) {
    laneBlocks.push({ lane, y });
    y += LANE_H;
    for (const r of lane.rows) {
      pos.set(r.m.id, { yc: y + ROW_H / 2, top: y, depth: r.depth, m: r.m, i: index });
      index += 1;
      y += ROW_H;
    }
  }
  const plotBottom = y;
  const height = y + LEGEND_H;
  const axis = timeAxis(sc, { top: 0, headerHeight: HEADER, bottom: plotBottom, today, width });

  // ---- lanes
  const laneSvg = laneBlocks.map(({ lane, y: ly }) => tag('g', { class: 'mp-lanehead' }, [
    tag('rect', { x: 0, y: ly, width, height: LANE_H, fill: NEUTRAL.lane, class: 'mp-lane' }),
    text(14, ly + LANE_H / 2 + 4, lane.label.toUpperCase(), { 'font-size': 11, 'font-weight': 700, fill: NEUTRAL.fg2, 'letter-spacing': 0.9, class: 'mp-fg2' }),
    text(14 + textWidth(lane.label.toUpperCase(), 11, true) + 0.9 * lane.label.length + 10, ly + LANE_H / 2 + 4, `${lane.rows.length}`, { 'font-size': 11, fill: NEUTRAL.fg3, class: 'mp-fg3' }),
  ].join(''))).join('');

  // ---- dependency connectors (under the rows)
  const links = [];
  for (const [id, c] of pos) {
    const m = c.m;
    const parent = m.dependsOnId ? pos.get(m.dependsOnId) : null;
    if (!parent) continue;
    const xp = sc.x(parent.m.dueDate);
    const xc = sc.x(m.dueDate);
    const ships = parent.m.projectedDate || parent.m.dueDate;
    const violated = m.timing === 'not_before' && ships && m.dueDate && ships > m.dueDate && m.status !== STATUS.KEPT;
    const yLink = c.yc + (compact ? 14 : 17);
    links.push(tag('path', {
      d: `M${r1(xp)},${r1(parent.yc + 10)} V${r1(yLink)} H${r1(xc)} V${r1(c.yc + 11)}`,
      fill: 'none',
      stroke: violated ? LATE.stroke : NEUTRAL.link,
      'stroke-width': violated ? 1.6 : 1.3,
      'stroke-dasharray': violated ? '5 3' : null,
      'marker-end': `url(#${p}-${violated ? 'arrow-late' : 'arrow'})`,
      class: violated ? 'mp-link mp-link-late' : 'mp-link mp-link-stroke',
      'data-from': m.dependsOnId,
      'data-to': id,
    }));
  }

  // ---- rows
  const rowSvg = [];
  const rowBacks = [];
  for (const [id, c] of pos) {
    const m = c.m;
    const yc = c.yc;
    const type = typeOf(m);
    const delivered = isDelivered(m);
    const overdueOpen = m.status === STATUS.BROKEN && !delivered;
    const forecast = overdueOpen ? maxDate([m.projectedDate, today]) : toISODate(m.projectedDate);
    const due = toISODate(m.dueDate);
    // Work that began before the window runs in from the left edge.
    let start = toISODate(m.start) && toISODate(m.start) < windowStart ? minDate([sc.start, due]) : minDate([toISODate(m.start) || today, due]);
    if (forecast && forecast < start) start = forecast;
    const xs = sc.x(start);
    const xd = sc.x(due);
    const xf = forecast ? sc.x(forecast) : null;
    const g = [];

    g.push(tag('title', {}, esc(describeRow(m, today))));
    // Transparent hit area (hover/click in the chart frame); the visible row background is
    // drawn in its own layer below the connectors so highlights never hide them.
    g.push(tag('rect', { x: 0, y: c.top, width, height: ROW_H, fill: 'transparent', class: 'mp-hit' }));
    rowBacks.push(tag('rect', { x: 0, y: c.top, width, height: ROW_H, fill: highlight.has(id) ? '#FFF7D6' : 'transparent', class: highlight.has(id) ? 'mp-rowbg mp-flash' : 'mp-rowbg', 'data-id': id }));
    rowBacks.push(tag('line', { x1: 12, y1: c.top + ROW_H - 0.5, x2: width - 12, y2: c.top + ROW_H - 0.5, stroke: NEUTRAL.grid, class: 'mp-grid' }));

    // label column
    const indent = Math.min(c.depth, 3) * 18;
    if (c.depth > 0) {
      g.push(tag('path', { d: `M${14 + indent - 10},${c.top + 4} V${yc - 7} H${14 + indent - 3}`, fill: 'none', stroke: NEUTRAL.link, 'stroke-width': 1.3, class: 'mp-link-stroke' }));
    }
    g.push(tag('rect', { x: 14 + indent, y: yc - (compact ? 12 : 14), width: 10, height: 10, rx: 2.5, fill: TYPE_COLOR[type] || TYPE_COLOR.internal }));
    const [pbg, pfg] = STATUS_PILL[m.status] || STATUS_PILL.no_date;
    const pl = pill(LABEL_W - 4, yc - (compact ? 7 : 9), (STATUS_LABEL[m.status] || m.status).toUpperCase(), { bg: pbg, fg: pfg, anchor: 'end', cls: `mp-pill mp-pill-${m.status}` });
    const titleMax = LABEL_W - (14 + indent + 16) - pl.width - 12;
    g.push(text(14 + indent + 16, yc - (compact ? 3 : 5), truncate(m.name || m.title, titleMax, compact ? 12 : 13, true), {
      'font-size': compact ? 12 : 13, 'font-weight': 600, fill: NEUTRAL.fg, class: 'mp-fg',
    }));
    g.push(pl.svg);
    g.push(text(14 + indent + 16, yc + (compact ? 11 : 13), truncate(metaLine(m), LABEL_W - (14 + indent + 16) - 6, 11), {
      'font-size': 11, fill: NEUTRAL.fg2, class: 'mp-fg2',
    }));

    // bars
    const bars = [];
    if (forecast) {
      const trackEnd = forecast < due ? forecast : due;
      const xt = sc.x(trackEnd);
      if (xt - xs >= 1) {
        bars.push(tag('rect', {
          x: xs, y: yc - 6, width: Math.max(xt - xs, 2), height: 12, rx: 6,
          fill: delivered ? STATUS_COLOR.kept : (TYPE_COLOR[type] || TYPE_COLOR.internal), opacity: delivered ? 0.85 : 0.92, class: 'mp-bar',
        }));
      }
      if (forecast < due && !delivered) {
        bars.push(tag('rect', { x: xf, y: yc - 6, width: Math.max(xd - xf, 2), height: 12, rx: 3, fill: SPARE.fill, stroke: SPARE.stroke, 'stroke-width': 1, 'stroke-dasharray': '3 2', class: 'mp-bar mp-spare' }));
      }
      if (forecast > due) {
        bars.push(tag('rect', { x: xd, y: yc - 6, width: Math.max(xf - xd, 2), height: 12, rx: 3, fill: `url(#${p}-hatch)`, stroke: LATE.stroke, 'stroke-width': 1, class: 'mp-bar mp-late' }));
      }
    } else {
      bars.push(tag('line', { x1: xs, y1: yc, x2: xd, y2: yc, stroke: NEUTRAL.link, 'stroke-width': 2, 'stroke-dasharray': '2 4', 'stroke-linecap': 'round', class: 'mp-link-stroke' }));
    }
    g.push(tag('g', { class: 'mp-bars' }, bars.join('')));

    // moved since first set
    if (showMoves && m.baselineDate && m.baselineDate !== m.dueDate) {
      const xb = sc.x(m.baselineDate);
      const moved = diffDays(m.dueDate, m.baselineDate);
      g.push(tag('path', { d: diamond(xb, yc, 8), fill: NEUTRAL.surface, 'fill-opacity': 0.6, stroke: NEUTRAL.fg3, 'stroke-width': 1.4, 'stroke-dasharray': '2.5 2', class: 'mp-ghost' }));
      if (Math.abs(xd - xb) >= 18) {
        const later = moved > 0;
        const lift = compact ? 19 : 25;
        g.push(tag('path', {
          d: `M${r1(xb)},${r1(yc - 10)} C${r1(xb)},${r1(yc - lift)} ${r1(xd)},${r1(yc - lift)} ${r1(xd)},${r1(yc - 12)}`,
          fill: 'none', stroke: later ? LATE.stroke : SPARE.stroke, 'stroke-width': 1.5,
          'marker-end': `url(#${p}-${later ? 'arrow-late' : 'arrow-early'})`, class: 'mp-move',
        }));
        g.push(text((xb + xd) / 2, yc - lift + 5, `${later ? '+' : '−'}${Math.abs(moved)}d`, {
          'font-size': 10, 'font-weight': 700, fill: later ? STATUS_TEXT.broken : STATUS_TEXT.on_track, 'text-anchor': 'middle',
          stroke: NEUTRAL.surface, 'stroke-width': 3, 'paint-order': 'stroke', class: 'mp-move-label',
        }));
      }
    }

    // markers
    g.push(tag('path', { d: diamond(xd, yc, compact ? 8 : 9), fill: STATUS_COLOR[m.status] || STATUS_COLOR.no_date, stroke: NEUTRAL.surface, 'stroke-width': 2, class: 'mp-dia' }));
    if (forecast && forecast !== due && !delivered) {
      g.push(tag('circle', { cx: xf, cy: yc, r: 4.5, fill: NEUTRAL.surface, stroke: NEUTRAL.fg, 'stroke-width': 2, class: 'mp-dot' }));
    }
    const parentRow = m.dependsOnId ? pos.get(m.dependsOnId) : null;
    const ships = parentRow ? parentRow.m.projectedDate || parentRow.m.dueDate : null;
    const sl = m.timing === 'not_before' && ships && ships > due && m.status !== STATUS.KEPT
      ? { text: `${diffDays(ships, due)}d before the work`, color: STATUS_TEXT.broken }
      : slackLabel(m, today);
    const xa = Math.max(xd + 14, xf !== null ? xf + 11 : 0);
    g.push(text(xa, yc + 4, sl.text, { 'font-size': 11.5, 'font-weight': 700, fill: sl.color, class: 'mp-slack' }));

    rowSvg.push(tag('g', {
      class: `mp-row mp-status-${m.status}${highlight.has(id) ? ' mp-changed' : ''}`,
      'data-id': id,
      'data-i': c.i,
      'data-parent': m.dependsOnId && pos.has(m.dependsOnId) ? m.dependsOnId : null,
      tabindex: 0,
    }, g.join('')));
  }

  const counts = rows.reduce((acc, { m }) => ({ ...acc, [m.status]: (acc[m.status] || 0) + 1 }), {});
  const desc = `${rows.length} milestones in ${visibleLanes.length} lanes, ${formatDate(sc.start)} to ${formatDate(sc.end)}. `
    + `${counts.at_risk || 0} at risk, ${counts.broken || 0} missed, ${counts.on_track || 0} on track, ${counts.kept || 0} hit.`;

  return svgDoc({ width, height, title: opts.title || 'Milestone roadmap', desc, font: FONT, cls: `mp-chart mp-roadmap${compact ? ' mp-compact' : ''}` }, [
    defs(p),
    tag('rect', { x: 0, y: 0, width, height, fill: NEUTRAL.surface, class: 'mp-bg' }),
    axis.back,
    tag('g', { class: 'mp-rowbacks' }, rowBacks.join('')),
    laneSvg,
    tag('g', { class: 'mp-links' }, links.join('')),
    tag('g', { class: 'mp-rows' }, rowSvg.join('')),
    axis.front,
    opts.legend === false ? '' : legend(14, plotBottom + 28, p, width),
  ].join(''));
}
