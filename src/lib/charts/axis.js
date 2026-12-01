// Shared time axis for the roadmap and what-if charts: a date scale, month bands and
// labels, Monday gridlines with day numbers, and the Today line.
import { addDays, diffDays, minDate, maxDate, parseISO, toISODate, weekday } from '../dates.js';
import { NEUTRAL } from './theme.js';
import { tag, text, textWidth } from './svg.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function timeScale(dates, { x0, x1, padStart = 4, padEnd = 6, minSpan = 28 }) {
  const clean = dates.map(toISODate).filter(Boolean);
  let start = addDays(minDate(clean), -padStart);
  let end = addDays(maxDate(clean), padEnd);
  if (diffDays(end, start) < minSpan) end = addDays(start, minSpan);
  const span = diffDays(end, start);
  const x = (d) => x0 + (diffDays(toISODate(d), start) / span) * (x1 - x0);
  return { start, end, span, x, x0, x1, pxPerDay: (x1 - x0) / span };
}

function monthSegments(scale) {
  const out = [];
  const s = parseISO(scale.start);
  let cursor = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1)).toISOString().slice(0, 10);
  let i = 0;
  while (cursor < scale.end) {
    const d = parseISO(cursor);
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    out.push({ from: cursor < scale.start ? scale.start : cursor, to: next > scale.end ? scale.end : next, month: d.getUTCMonth(), year: d.getUTCFullYear(), i });
    cursor = next;
    i += 1;
  }
  return out;
}

/**
 * Header (month names, Monday day numbers, Today pill) plus full-height bands and gridlines.
 * Returns { back, front }: `back` goes under everything, `front` (the Today line) over bars.
 */
export function timeAxis(scale, { top = 0, headerHeight = 50, bottom, today, width, showDays = true }) {
  const back = [];
  const front = [];
  const months = monthSegments(scale);
  const xt = today && today >= scale.start && today <= scale.end ? scale.x(today) : null;
  let yearShown = false;
  for (const m of months) {
    const xa = scale.x(m.from);
    const xb = scale.x(m.to);
    if (m.i % 2 === 1) back.push(tag('rect', { x: xa, y: top + headerHeight, width: xb - xa, height: bottom - top - headerHeight, fill: NEUTRAL.band, class: 'mp-band' }));
    if (m.i > 0) back.push(tag('line', { x1: xa, y1: top + 6, x2: xa, y2: bottom, stroke: NEUTRAL.gridStrong, 'stroke-width': 1, class: 'mp-grid2' }));
    const wide = xb - xa - 12;
    const withYear = !yearShown || m.month === 0;
    const candidates = [
      withYear ? `${MONTHS_LONG[m.month]} ${m.year}` : MONTHS_LONG[m.month],
      withYear ? `${MONTHS[m.month]} ${m.year}` : MONTHS[m.month],
      MONTHS[m.month],
    ];
    const label = candidates.find((c) => textWidth(c, 12, true) <= wide);
    if (label) {
      back.push(text(xa + 8, top + 20, label, { 'font-size': 12, 'font-weight': 700, fill: NEUTRAL.fg, class: 'mp-fg' }));
      if (label.includes(String(m.year))) yearShown = true;
    }
  }
  if (showDays && scale.pxPerDay * 7 >= 22) {
    for (let d = scale.start; d <= scale.end; d = addDays(d, 1)) {
      if (weekday(d) !== 1) continue;
      const x = scale.x(d);
      back.push(tag('line', { x1: x, y1: top + headerHeight, x2: x, y2: bottom, stroke: NEUTRAL.grid, 'stroke-width': 1, class: 'mp-grid' }));
      if (xt === null || Math.abs(x - xt) > 30) {
        back.push(text(x, top + 40, String(Number(d.slice(8, 10))), { 'font-size': 10, fill: NEUTRAL.fg3, 'text-anchor': 'middle', class: 'mp-fg3' }));
      }
    }
  }
  back.push(tag('line', { x1: 0, y1: top + headerHeight - 0.5, x2: width, y2: top + headerHeight - 0.5, stroke: NEUTRAL.gridStrong, class: 'mp-grid2' }));
  if (xt !== null) {
    front.push(tag('line', { x1: xt, y1: top + headerHeight - 4, x2: xt, y2: bottom, stroke: NEUTRAL.today, 'stroke-width': 1.5, 'stroke-dasharray': '5 4', class: 'mp-today' }));
    front.push(tag('g', { class: 'mp-today-pill' }, [
      tag('rect', { x: xt - 25, y: top + 30, width: 50, height: 18, rx: 9, fill: NEUTRAL.today }),
      text(xt, top + 42.5, 'Today', { 'font-size': 10, 'font-weight': 700, fill: '#FFFFFF', 'text-anchor': 'middle', 'letter-spacing': 0.3 }),
    ].join('')));
  }
  return { back: back.join(''), front: front.join(''), todayX: xt };
}
