// Pure helpers over `milestone_history` rows (one per milestone per day): the trend chart,
// the slip chart, "slipped this week", "why did it move?" and the compact chart model.
import { addDays, diffDays, formatDate, formatShort, minDate, quarterOf, todayISO, toISODate } from './dates.js';
import { STATUS, SEVERITY, OPEN_STATUSES, TYPE_LABEL, slackDays, summarize, offsetLabel } from './engine.js';

const TYPE_PRIORITY = { release: 0, customer: 1, contract: 2, launch: 3, audit: 4, event: 5, internal: 6 };

/** Unique, readable series names ("SSO login (Acme Corp)" only when titles collide). */
export function displayNames(milestones) {
  const counts = new Map();
  for (const m of milestones) counts.set(m.title, (counts.get(m.title) || 0) + 1);
  return new Map(milestones.map((m) => [m.id, counts.get(m.title) > 1 ? `${m.title} (${m.customer || m.team || TYPE_LABEL[m.milestoneType] || m.id.slice(0, 4)})` : m.title]));
}

/** The milestones worth a line on a chart: open first, riskiest, releases and customers first. */
export function pickChartMilestones(milestones, max = 6) {
  return [...milestones]
    .filter((m) => m.status !== STATUS.CANCELLED)
    .sort((a, b) => {
      const open = Number(OPEN_STATUSES.includes(b.status)) - Number(OPEN_STATUSES.includes(a.status));
      if (open) return open;
      const sev = (SEVERITY[b.status] ?? 0) - (SEVERITY[a.status] ?? 0);
      if (sev) return sev;
      const type = (TYPE_PRIORITY[a.milestoneType] ?? 9) - (TYPE_PRIORITY[b.milestoneType] ?? 9);
      if (type) return type;
      return String(a.dueDate).localeCompare(String(b.dueDate));
    })
    .slice(0, max);
}

function rowsById(history) {
  const map = new Map();
  for (const h of [...history].sort((a, b) => (a.snapDay < b.snapDay ? -1 : a.snapDay > b.snapDay ? 1 : 0))) {
    if (!map.has(h.milestoneId)) map.set(h.milestoneId, []);
    map.get(h.milestoneId).push(h);
  }
  return map;
}

const lastOnOrBefore = (rows, day) => {
  let last = null;
  for (const r of rows) {
    if (r.snapDay <= day) last = r;
    else break;
  }
  return last;
};

/**
 * Trend data for UI Kit's LineChart: array-of-arrays rows [weekLabel, slackDays, milestoneName],
 * oldest week first. Weeks before a milestone existed are skipped.
 */
export function trendSeries(history, milestones, { weeks = 6, today = todayISO(), max = 6 } = {}) {
  const chosen = pickChartMilestones(milestones, max);
  const names = displayNames(chosen);
  const byId = rowsById(history);
  const points = [];
  for (let w = weeks - 1; w >= 0; w -= 1) {
    const weekEnd = addDays(today, -7 * w);
    const label = formatShort(weekEnd);
    for (const m of chosen) {
      const last = lastOnOrBefore(byId.get(m.id) || [], weekEnd);
      if (last && last.slackDays !== null && last.slackDays !== undefined) points.push([label, last.slackDays, names.get(m.id)]);
    }
  }
  return points;
}

/** Same data as a table, for screen readers and the video: one row per milestone, one column per week. */
export function trendTable(history, milestones, { weeks = 6, today = todayISO(), max = 6 } = {}) {
  const chosen = pickChartMilestones(milestones, max);
  const names = displayNames(chosen);
  const byId = rowsById(history);
  const weekEnds = [];
  for (let w = weeks - 1; w >= 0; w -= 1) weekEnds.push(addDays(today, -7 * w));
  return {
    columns: weekEnds.map(formatShort),
    rows: chosen.map((m) => {
      const rows = byId.get(m.id) || [];
      return {
        id: m.id,
        name: names.get(m.id),
        demo: rows.some((r) => /demo history/i.test(String(r.cause || ''))),
        cells: weekEnds.map((d) => {
          const last = lastOnOrBefore(rows, d);
          return last && last.slackDays !== null ? last.slackDays : null;
        }),
      };
    }),
  };
}

/**
 * Milestone trend analysis ("slip chart") series: for each milestone, its forecast date at
 * each weekly check. Rising line = slipping, flat = stable, falling = pulled in.
 */
export function slipSeries(history, milestones, { weeks = 8, today = todayISO(), max = 6 } = {}) {
  const chosen = pickChartMilestones(milestones, max);
  const names = displayNames(chosen);
  const byId = rowsById(history);
  return chosen
    .map((m, i) => {
      const rows = byId.get(m.id) || [];
      const points = [];
      for (let w = weeks - 1; w >= 0; w -= 1) {
        const day = addDays(today, -7 * w);
        const last = lastOnOrBefore(rows, day);
        if (last) points.push({ day, forecast: last.forecastDate || last.milestoneDate, date: last.milestoneDate });
      }
      const first = points[0];
      const latest = points[points.length - 1];
      return {
        id: m.id,
        index: i,
        name: names.get(m.id),
        type: m.milestoneType,
        status: m.status,
        milestoneDate: m.dueDate,
        points,
        drift: first && latest && first.forecast && latest.forecast ? diffDays(latest.forecast, first.forecast) : 0,
      };
    })
    .filter((s) => s.points.length);
}

/** Milestones whose slack today is lower than it was 7 days ago. */
export function slippedSince(history, milestones, { days = 7, today = todayISO() } = {}) {
  const byId = rowsById(history);
  const then = addDays(today, -days);
  return milestones.filter((m) => {
    if (!OPEN_STATUSES.includes(m.status)) return false;
    const now = slackDays(m, today);
    const prev = lastOnOrBefore(byId.get(m.id) || [], then);
    return now !== null && prev && prev.slackDays !== null && now < prev.slackDays;
  });
}

/** Header metrics for the Milestones page. */
export function summarizeMilestones(milestones, history = [], today = todayISO()) {
  const base = summarize(milestones, today);
  const q = quarterOf(today);
  const hitThisQuarter = milestones.filter((m) => {
    if (m.status !== STATUS.KEPT) return false;
    const day = m.projectedDate || m.dueDate;
    return day >= q.start && day <= q.end;
  }).length;
  const slipped = slippedSince(history, milestones, { today });
  return {
    ...base,
    missed: base.broken,
    hit: base.kept,
    hitRate: base.keptRate,
    hitThisQuarter,
    slippedThisWeek: slipped.length,
    slippedIds: slipped.map((m) => m.id),
    quarter: q,
    teams: [...new Set(milestones.map((m) => m.team).filter(Boolean))].sort(),
  };
}

/**
 * "Why did it move?": dated causes, newest first, from history rows that carry a cause and
 * from the milestone's alerts. "12 Nov: −4 days · PLAT-88 due date 12 Jan → 16 Jan".
 */
export function whyDidItMove(history, alerts = []) {
  const rows = [...history].sort((a, b) => (a.snapDay < b.snapDay ? -1 : 1));
  const entries = [];
  let prev = null;
  for (const r of rows) {
    if (r.cause) {
      const delta = prev && prev.slackDays !== null && r.slackDays !== null ? r.slackDays - prev.slackDays : null;
      const moved = prev && prev.milestoneDate && r.milestoneDate && prev.milestoneDate !== r.milestoneDate
        ? `milestone moved ${formatShort(prev.milestoneDate)} → ${formatShort(r.milestoneDate)}` : null;
      // A check that changed nothing isn't a reason it moved; the first row is where tracking began.
      if (prev && !moved && !delta) {
        prev = r;
        continue;
      }
      const parts = [
        prev ? null : 'tracking started',
        delta === null || delta === 0 ? null : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'} of slack`,
        r.cause,
        moved && !String(r.cause).includes('→') ? moved : null,
      ].filter(Boolean);
      entries.push({ day: r.snapDay, delta, cause: r.cause, text: `${formatShort(r.snapDay)}: ${parts.join(' · ')}` });
    }
    prev = r;
  }
  for (const a of alerts) {
    const day = toISODate(String(a.createdAt || '').slice(0, 10));
    if (!day) continue;
    const trigger = a.triggerRef || '';
    if (entries.some((e) => e.day === day && trigger && String(e.cause).includes(trigger.slice(0, 40)))) continue;
    entries.push({ day, delta: null, cause: trigger || a.subject, status: a.newStatus, text: `${formatShort(day)}: ${a.subject}${trigger ? ` · ${trigger}` : ''}` });
  }
  return entries.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/**
 * Compact model the chart frame draws from: milestones plus weekly history samples.
 * Sent over the Forge events bridge, so it stays small.
 */
export function buildChartModel(milestones, history = [], { today = todayISO(), weeks = 8, generatedAt = null } = {}) {
  const live = milestones.filter((m) => m.status !== STATUS.CANCELLED);
  const names = displayNames(live);
  const byId = rowsById(history);
  const samples = [];
  for (const m of live) {
    const rows = byId.get(m.id) || [];
    for (let w = weeks - 1; w >= 0; w -= 1) {
      const day = addDays(today, -7 * w);
      const last = lastOnOrBefore(rows, day);
      if (last) samples.push({ id: m.id, day, date: last.milestoneDate, forecast: last.forecastDate, slack: last.slackDays, status: last.status });
    }
  }
  return {
    today,
    generatedAt,
    milestones: live.map((m) => {
      const rows = byId.get(m.id) || [];
      const created = toISODate(String(m.createdAt || '').slice(0, 10));
      return {
        id: m.id,
        title: m.title,
        name: names.get(m.id),
        type: m.milestoneType,
        team: m.team || null,
        customer: m.customer || null,
        value: m.value || null,
        dueDate: m.dueDate,
        baselineDate: m.baselineDate || m.dueDate,
        projectedDate: m.projectedDate || null,
        status: m.status,
        reason: m.statusReason || null,
        slack: slackDays(m, today),
        dependsOnId: m.dependsOnId || null,
        offsetDays: Number.isInteger(m.offsetDays) ? m.offsetDays : null,
        offsetLabel: offsetLabel(m.offsetDays),
        timing: m.timing || 'by',
        versionId: m.versionId || null,
        issueKeys: m.issueKeys || [],
        start: minDate([created, rows[0]?.snapDay]) || today,
      };
    }),
    history: samples,
  };
}

export function historyCaption(points) {
  return points.length ? `Weekly checks from ${formatDate(points[0].day)}` : 'No history yet';
}
