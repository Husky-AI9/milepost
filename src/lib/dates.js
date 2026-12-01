// Pure date helpers. All dates are ISO calendar dates ("YYYY-MM-DD") in UTC.
const DAY_MS = 86400000;

export function toISODate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return isValidISO(iso) ? iso : null;
  }
  return null;
}

export function isValidISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function parseISO(value) {
  const iso = toISODate(value);
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fromParts(year, monthIndex, day) {
  const d = new Date(Date.UTC(year, monthIndex, day));
  if (d.getUTCMonth() !== ((monthIndex % 12) + 12) % 12 && day <= 31) return null;
  return d.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  if (!d) return null;
  return new Date(d.getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** a - b, in whole days. */
export function diffDays(a, b) {
  const da = parseISO(a);
  const db = parseISO(b);
  if (!da || !db) return null;
  return Math.round((da - db) / DAY_MS);
}

export function maxDate(values) {
  const v = (values || []).map(toISODate).filter(Boolean).sort();
  return v.length ? v[v.length - 1] : null;
}

export function minDate(values) {
  const v = (values || []).map(toISODate).filter(Boolean).sort();
  return v.length ? v[0] : null;
}

export function todayISO(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function endOfMonth(iso) {
  const d = parseISO(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

export function endOfQuarter(year, quarter) {
  return new Date(Date.UTC(year, quarter * 3, 0)).toISOString().slice(0, 10);
}

export function weekday(iso) {
  return parseISO(iso).getUTCDay();
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-01" -> "1 Dec 2026" (locale-independent so it renders the same everywhere). */
export function formatDate(iso) {
  const d = parseISO(iso);
  if (!d) return 'no date';
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function nowSQL(now = new Date()) {
  return now.toISOString().slice(0, 19).replace('T', ' ');
}

/** Moves n working days (Mon–Fri) from iso; negative goes back. Holidays aren't modelled. */
export function addWorkingDays(iso, n) {
  let d = toISODate(iso);
  if (!d || !n) return d;
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0;) {
    d = addDays(d, step);
    const w = weekday(d);
    if (w !== 0 && w !== 6) left -= 1;
  }
  return d;
}

/** "2026-12-01" -> "1 Dec" (no year), for chart labels. */
export function formatShort(iso) {
  return formatDate(iso).replace(/ \d{4}$/, '');
}

/** Quarter bounds for a date: { start, end }. */
export function quarterOf(iso) {
  const d = parseISO(iso);
  const q = Math.floor(d.getUTCMonth() / 3);
  return {
    start: new Date(Date.UTC(d.getUTCFullYear(), q * 3, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(d.getUTCFullYear(), q * 3 + 3, 0)).toISOString().slice(0, 10),
    quarter: q + 1,
    year: d.getUTCFullYear(),
    label: `Q${q + 1} ${d.getUTCFullYear()}`,
  };
}
