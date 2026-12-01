// Milestone timeline layout. Pure: orders milestones into lanes (each parent followed by
// its dependents, indented) and, for the native UI Kit fallback, turns them into rows of
// percentage-width segments drawn with plain Boxes. The SVG roadmap (charts/roadmap.js)
// uses the same ordering, so both views always agree.
import { toISODate, diffDays, addDays, minDate, maxDate, todayISO, formatShort, parseISO } from './dates.js';
import { STATUS, TYPE_LABEL, offsetLabel } from './engine.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const round = (n) => Math.max(0, Math.round(n * 10) / 10);
const typeOf = (m) => m.milestoneType || m.type || 'internal';
const titleOf = (m) => m.title || m.name || '';

/**
 * Lanes of rows. A family (a parent and its dependents) stays together in the lane of its
 * root, so the ripple from a release to Support, Docs and Marketing reads top to bottom.
 * @returns {Array<{key: string, label: string, rows: Array<{m: object, depth: number}>}>}
 */
export function orderMilestones(milestones, { groupBy = 'team' } = {}) {
  const live = milestones.filter((m) => m.status !== STATUS.CANCELLED);
  const ids = new Set(live.map((m) => m.id));
  const children = new Map();
  for (const m of live) {
    if (m.dependsOnId && ids.has(m.dependsOnId) && m.dependsOnId !== m.id) {
      if (!children.has(m.dependsOnId)) children.set(m.dependsOnId, []);
      children.get(m.dependsOnId).push(m);
    }
  }
  const byDate = (a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || titleOf(a).localeCompare(titleOf(b));
  const roots = live.filter((m) => !(m.dependsOnId && ids.has(m.dependsOnId) && m.dependsOnId !== m.id)).sort(byDate);
  const keyOf = (m) => (groupBy === 'type' ? typeOf(m) : groupBy === 'none' ? 'all' : (m.team || 'No team'));
  const labelOf = (k) => (groupBy === 'type' ? (TYPE_LABEL[k] || k) : groupBy === 'none' ? 'Milestones' : k);
  const lanes = new Map();
  const seen = new Set();
  const walk = (m, depth, rows) => {
    if (seen.has(m.id) || depth > 4) return;
    seen.add(m.id);
    rows.push({ m, depth });
    for (const c of (children.get(m.id) || []).sort(byDate)) walk(c, depth + 1, rows);
  };
  for (const root of roots) {
    const k = keyOf(root);
    if (!lanes.has(k)) lanes.set(k, { key: k, label: labelOf(k), rows: [] });
    walk(root, 0, lanes.get(k).rows);
  }
  // Anything left (a dependency cycle) still gets drawn.
  for (const m of live.filter((x) => !seen.has(x.id)).sort(byDate)) {
    const k = keyOf(m);
    if (!lanes.has(k)) lanes.set(k, { key: k, label: labelOf(k), rows: [] });
    lanes.get(k).rows.push({ m, depth: 0 });
    seen.add(m.id);
  }
  const first = (lane) => minDate(lane.rows.map((r) => r.m.dueDate)) || '9999';
  return [...lanes.values()].sort((a, b) => first(a).localeCompare(first(b)) || a.label.localeCompare(b.label));
}

function startOf(m, today) {
  const created = toISODate(m.start) || toISODate(String(m.createdAt || '').slice(0, 10)) || today;
  // The bar starts when the milestone was set; one logged after its date starts at that date.
  return minDate([created, m.dueDate]);
}

export function rowCaption(m, today = todayISO()) {
  const due = toISODate(m.dueDate);
  const delivered = m.status === STATUS.KEPT || /^Delivered/.test(m.reason || m.why || m.statusReason || '');
  const overdueOpen = m.status === STATUS.BROKEN && !delivered;
  const forecast = overdueOpen ? maxDate([toISODate(m.projectedDate), today]) : toISODate(m.projectedDate);
  const late = forecast && forecast > due ? diffDays(forecast, due) : 0;
  const spare = forecast && forecast < due ? diffDays(due, forecast) : 0;
  if (!forecast) return `Milestone ${formatShort(due)} · no forecast`;
  if (overdueOpen) return `Milestone ${formatShort(due)} · still open · ${late} day${late === 1 ? '' : 's'} overdue`;
  if (delivered) return `Milestone ${formatShort(due)} · delivered ${formatShort(forecast)}${late ? ` · ${late} days late` : ''}`;
  if (late) return `Milestone ${formatShort(due)} · forecast ${formatShort(forecast)} · ${late} day${late === 1 ? '' : 's'} late`;
  if (spare) return `Milestone ${formatShort(due)} · forecast ${formatShort(forecast)} · ${spare} day${spare === 1 ? '' : 's'} to spare`;
  return `Milestone ${formatShort(due)} · forecast on the day`;
}

/** Segments for the native fallback timeline (UI Kit Boxes with % widths). */
export function buildTimeline(milestones, { today = todayISO(), maxRows = 40, padDays = 7, groupBy = 'team' } = {}) {
  const lanes = orderMilestones(milestones.filter((m) => toISODate(m.dueDate)), { groupBy });
  const ordered = [];
  for (const lane of lanes) for (const r of lane.rows) if (ordered.length < maxRows) ordered.push({ ...r, lane: lane.label });
  if (!ordered.length) return { rows: [], months: [], todayPct: null, axisStart: null, axisEnd: null, lanes: [] };

  // Like the chart: show at most the last two weeks of work that started long ago.
  const windowStart = addDays(today, -14);
  const starts = ordered.map(({ m }) => {
    const s0 = startOf(m, today);
    return s0 < windowStart ? minDate([windowStart, toISODate(m.dueDate)]) : s0;
  });
  const axisStart = addDays(minDate([...starts, ...ordered.map(({ m }) => m.projectedDate), today]), -padDays);
  const axisEnd = addDays(maxDate([...ordered.map(({ m }) => m.dueDate), ...ordered.map(({ m }) => m.projectedDate), today]), padDays);
  const span = Math.max(diffDays(axisEnd, axisStart), 1);
  const pct = (from, to) => round((diffDays(to, from) / span) * 100);

  const rows = ordered.map(({ m, depth, lane }, i) => {
    const due = toISODate(m.dueDate);
    let start = starts[i];
    const delivered = m.status === STATUS.KEPT || /^Delivered/.test(m.reason || m.why || m.statusReason || '');
    const overdueOpen = m.status === STATUS.BROKEN && !delivered;
    const projected = overdueOpen ? maxDate([toISODate(m.projectedDate), today]) : toISODate(m.projectedDate);
    if (!overdueOpen && projected && projected < start) start = projected;
    const segments = [];
    const push = (kind, from, to) => {
      let w = pct(from, to);
      if (kind !== 'gap' && w < 1) w = 1; // keep short bars visible
      if (kind === 'gap' ? w > 0 : true) segments.push({ kind, widthPct: w, from, to });
    };
    push('gap', axisStart, start);
    if (!projected) {
      push('gap', start, due);
      segments.push({ kind: 'marker', widthPct: 0, from: due, to: due });
    } else if (projected <= due) {
      push(m.status === STATUS.KEPT ? 'done' : 'track', start, projected);
      push('gap', projected, due);
      segments.push({ kind: 'marker', widthPct: 0, from: due, to: due });
    } else {
      if (start < due) push('track', start, due);
      segments.push({ kind: 'marker', widthPct: 0, from: due, to: due });
      push('late', due, projected);
    }
    const lateDays = projected && projected > due ? diffDays(projected, due) : 0;
    const title = titleOf(m);
    return {
      id: m.id,
      lane,
      depth,
      team: m.team || null,
      type: typeOf(m),
      customer: m.customer || null,
      title,
      label: depth ? `${'  '.repeat(depth - 1)}└ ${title}${offsetLabel(m.offsetDays) ? ` · ${offsetLabel(m.offsetDays)}` : ''}` : title,
      status: m.status,
      value: m.value,
      fulfilledBy: m.fulfilledBy || m.issueKeys || [],
      dueDate: due,
      projectedDate: projected,
      lateDays,
      caption: rowCaption(m, today),
      segments,
    };
  });

  const months = [];
  const s = parseISO(axisStart);
  let cursor = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1)).toISOString().slice(0, 10);
  while (cursor < axisEnd) {
    const d = parseISO(cursor);
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    const from = cursor < axisStart ? axisStart : cursor;
    const to = next > axisEnd ? axisEnd : next;
    const w = pct(from, to);
    const named = months.some((m) => m.label);
    const label = w < 6 ? '' : d.getUTCMonth() === 0 || !named ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : MONTHS[d.getUTCMonth()];
    months.push({ label, widthPct: w }); // a sliver of a month gets no label
    cursor = next;
  }

  return { rows, months, todayPct: pct(axisStart, today), axisStart, axisEnd, lanes: lanes.map((l) => l.label) };
}
