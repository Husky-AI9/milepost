// Milepost status engine. Pure functions only: no Forge imports, so it is unit-tested
// directly. Rules decide every date and status (decision D7); the Rovo agent only
// explains, drafts and suggests around these results.
import { toISODate, maxDate, minDate, diffDays, addDays, addWorkingDays, todayISO, formatDate } from './dates.js';

export const STATUS = Object.freeze({
  ON_TRACK: 'on_track',
  AT_RISK: 'at_risk',
  BROKEN: 'broken',
  KEPT: 'kept',
  NO_DATE: 'no_date',
  CANCELLED: 'cancelled',
});

// Status keys are the stored values (kept = Hit, broken = Missed, …); only the labels show.
export const STATUS_LABEL = Object.freeze({
  on_track: 'On track',
  at_risk: 'At risk',
  broken: 'Missed',
  kept: 'Hit',
  no_date: 'No forecast',
  cancelled: 'Dropped',
});

// Higher = worse. Used to decide whether a change deserves an alert, and by the what-if.
export const SEVERITY = Object.freeze({ cancelled: -1, kept: 0, on_track: 1, no_date: 2, at_risk: 3, broken: 4 });

export const OPEN_STATUSES = Object.freeze(['on_track', 'at_risk', 'no_date', 'broken']);

// Types change labels and colours, not logic (decision D2). The exceptions are `release`
// (synced from a Jira version) and the `not_before` timing.
export const MILESTONE_TYPES = Object.freeze(['release', 'launch', 'customer', 'contract', 'audit', 'event', 'internal']);
export const TYPE_LABEL = Object.freeze({
  release: 'Release', launch: 'Launch', customer: 'Customer', contract: 'Contract', audit: 'Audit', event: 'Event', internal: 'Internal',
});
export const TIMINGS = Object.freeze(['by', 'not_before']);

export function normalizeType(value) {
  const v = String(value || '').toLowerCase().trim();
  return MILESTONE_TYPES.includes(v) ? v : 'internal';
}

export function normalizeTiming(value) {
  return String(value || '').toLowerCase().replace(/[\s-]/g, '_') === 'not_before' ? 'not_before' : 'by';
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

export function isIssueKey(value) {
  return ISSUE_KEY.test(String(value || '').trim().toUpperCase());
}

export function parseIssueKeys(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/);
  const keys = raw.map((k) => String(k || '').trim().toUpperCase()).filter(Boolean);
  return [...new Set(keys)].filter(isIssueKey);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ------------------------------------------------------------------ projections

/**
 * Forecast for one Jira issue. Fallback chain: due date -> latest fix version release
 * date -> active/future sprint end. `ownDate`/`ownSource` keep the issue's own date so a
 * release move can be simulated later (see `repin`).
 */
export function projectIssue(issue, { sprintFieldId } = {}) {
  const f = (issue && issue.fields) || {};
  const done = f.status?.statusCategory?.key === 'done';
  const doneDate = done
    ? toISODate(f.resolutiondate) || toISODate(f.statuscategorychangedate) || toISODate(f.updated)
    : null;
  const versions = (f.fixVersions || []).filter(Boolean);
  const fixVersionIds = versions.map((v) => (v.id === undefined || v.id === null ? null : String(v.id))).filter(Boolean);
  const latestVersion = versions
    .filter((v) => toISODate(v.releaseDate))
    .sort((a, b) => (toISODate(a.releaseDate) < toISODate(b.releaseDate) ? 1 : -1))[0];
  let projectedDate = null;
  let dateSource = null;
  if (done) {
    projectedDate = doneDate;
    dateSource = 'resolved';
  } else if (toISODate(f.duedate)) {
    projectedDate = toISODate(f.duedate);
    dateSource = 'due date';
  } else if (latestVersion) {
    projectedDate = toISODate(latestVersion.releaseDate);
    dateSource = 'fix version';
  } else {
    const sprints = sprintFieldId && Array.isArray(f[sprintFieldId]) ? f[sprintFieldId] : [];
    const end = maxDate(sprints.filter((s) => s && s.state !== 'closed').map((s) => s.endDate));
    if (end) {
      projectedDate = end;
      dateSource = 'sprint end';
    }
  }
  return {
    key: issue?.key || null,
    summary: f.summary || issue?.key || '',
    done,
    doneDate,
    projectedDate,
    dateSource,
    ownDate: projectedDate,
    ownSource: dateSource,
    fixVersionIds,
    fixVersionName: latestVersion?.name || null,
    statusName: f.status?.name || null,
    issueType: f.issuetype?.name || null,
    hierarchyLevel: f.issuetype?.hierarchyLevel ?? 0,
    childCount: 0,
    undatedChildren: 0,
    children: [],
    childDate: null,
    childKey: null,
    childSource: null,
  };
}

const compactChild = (c) => ({
  key: c.key, done: !!c.done, projectedDate: c.projectedDate || null, dateSource: c.dateSource || null, fixVersionIds: c.fixVersionIds || [],
});

/** Re-derives an issue's forecast from its own date and its open children. */
export function recombine(p) {
  if (!p || p.done) return p;
  const open = (p.children || []).filter((c) => !c.done);
  const undatedChildren = open.filter((c) => !c.projectedDate).length;
  const childMax = maxDate(open.map((c) => c.projectedDate));
  const latest = childMax ? open.find((c) => c.projectedDate === childMax) : null;
  const projectedDate = maxDate([p.ownDate, childMax]);
  let dateSource = p.ownSource || null;
  if (childMax && (!p.ownDate || childMax > p.ownDate)) dateSource = `${latest.dateSource} of child ${latest.key}`;
  return {
    ...p,
    projectedDate,
    dateSource: projectedDate ? dateSource : null,
    undatedChildren,
    childDate: childMax,
    childKey: latest ? latest.key : null,
    childSource: latest ? latest.dateSource : null,
  };
}

/** For an epic (or any parent), the work is only as early as its latest open child. */
export function combineWithChildren(parent, children = []) {
  if (!children.length || parent.done) return { ...parent, childCount: children.length, undatedChildren: 0, children: [] };
  return recombine({ ...parent, childCount: children.length, children: children.map(compactChild) });
}

const inVersion = (ids, versionId) => !versionId || (ids || []).includes(String(versionId));

/** Moves work that is dated only by a fix version to `date` (own date and open children). */
export function repin(p, date, versionId = null) {
  if (!p || p.done || !toISODate(date)) return p;
  const pinOwn = p.ownSource === 'fix version' && inVersion(p.fixVersionIds, versionId);
  const children = (p.children || []).map((c) => (
    !c.done && c.dateSource === 'fix version' && inVersion(c.fixVersionIds, versionId) ? { ...c, projectedDate: date } : c
  ));
  return recombine({ ...p, ownDate: pinOwn ? date : p.ownDate, children });
}

/**
 * For a release milestone, work dated only by "the release" moves with the release.
 * Fixes the edge case of an issue in two versions (say 4.2 and 4.3), which would otherwise
 * project to 4.3's date and wrongly flag 4.2. Also used by the what-if.
 */
export function pinFixVersion(projections, date, { versionId = null } = {}) {
  return (projections || []).map((p) => repin(p, date, versionId));
}

// ------------------------------------------------------------------ evaluation

/**
 * Decide a milestone's status from the forecasts of the work that delivers it.
 * @returns {{status: string, projectedDate: string|null, reason: string}}
 */
export function evaluateCommitment(milestone, projections, today = todayISO()) {
  const due = toISODate(milestone.dueDate);
  if (milestone.status === STATUS.CANCELLED) {
    return { status: STATUS.CANCELLED, projectedDate: null, reason: 'Dropped' };
  }
  if (!due) return { status: STATUS.NO_DATE, projectedDate: null, reason: 'The milestone has no date.' };
  if (!projections || !projections.length) {
    return {
      status: STATUS.NO_DATE,
      projectedDate: null,
      reason: today > due
        ? `The milestone date ${formatDate(due)} has passed and no linked work shows whether it was hit.`
        : 'No linked work yet. Link the Jira issues that deliver it, or mark it as hit when it happens.',
    };
  }
  if (projections.every((p) => p.done)) {
    const delivered = maxDate(projections.map((p) => p.doneDate));
    if (!delivered || delivered <= due) {
      return {
        status: STATUS.KEPT,
        projectedDate: delivered,
        reason: `Delivered${delivered ? ` ${formatDate(delivered)}` : ''}, on or before the milestone date ${formatDate(due)}.`,
      };
    }
    return {
      status: STATUS.BROKEN,
      projectedDate: delivered,
      reason: `Delivered ${formatDate(delivered)}, ${plural(diffDays(delivered, due), 'day')} after the milestone date ${formatDate(due)}.`,
    };
  }
  const open = projections.filter((p) => !p.done);
  const projected = maxDate(open.map((p) => p.projectedDate));
  if (today > due) {
    return {
      status: STATUS.BROKEN,
      projectedDate: projected,
      reason: `The milestone date ${formatDate(due)} has passed; ${open.map((p) => p.key).join(', ')} still open.`,
    };
  }
  if (projected && projected > due) {
    const latest = open
      .filter((p) => p.projectedDate && p.projectedDate > due)
      .sort((a, b) => (a.projectedDate < b.projectedDate ? 1 : -1))[0];
    return {
      status: STATUS.AT_RISK,
      projectedDate: projected,
      reason: `${latest.key} now lands ${formatDate(projected)} (${latest.dateSource}), ${plural(diffDays(projected, due), 'day')} after the milestone date ${formatDate(due)}.`,
    };
  }
  const undated = open.filter((p) => !p.projectedDate);
  if (undated.length) {
    return {
      status: STATUS.NO_DATE,
      projectedDate: projected,
      reason: `${undated.map((p) => p.key).join(', ')} ${undated.length === 1 ? 'has' : 'have'} no due date, fix version or sprint, so there's no forecast.`,
    };
  }
  const slack = diffDays(due, projected);
  const childNote = open.some((p) => p.undatedChildren > 0) ? ' Some child work items are undated.' : '';
  return {
    status: STATUS.ON_TRACK,
    projectedDate: projected,
    reason: slack === 0
      ? `Forecast ${formatDate(projected)}, exactly on the milestone date.${childNote}`
      : `Forecast ${formatDate(projected)}, ${plural(slack, 'day')} before the milestone date.${childNote}`,
  };
}

/** The status rules plus one dependency rule: a not_before milestone can't land before its parent ships. */
export function evaluateMilestone(m, projections, { parent = null, today = todayISO() } = {}) {
  if (m.timing === 'not_before' && parent && m.status !== STATUS.KEPT && m.status !== STATUS.CANCELLED) {
    const ships = parent.projectedDate || parent.dueDate;
    if (ships && m.dueDate && ships > m.dueDate) {
      return {
        status: STATUS.AT_RISK,
        projectedDate: ships,
        reason: `Set for ${formatDate(m.dueDate)}, but ${parent.title} is forecast for ${formatDate(ships)}. `
          + `It would go out ${plural(diffDays(ships, m.dueDate), 'day')} before the work does.`,
      };
    }
  }
  const base = evaluateCommitment(m, projections, today);
  // A not_before milestone goes out with its parent, never earlier: ready work waits for it.
  if (m.timing === 'not_before' && parent && base.status === STATUS.ON_TRACK && base.projectedDate) {
    const ships = parent.projectedDate || parent.dueDate;
    if (ships && ships > base.projectedDate) {
      const slack = diffDays(m.dueDate, ships);
      return {
        ...base,
        projectedDate: ships,
        reason: `Work ready ${formatDate(base.projectedDate)}; it goes out with ${parent.title}, forecast ${formatDate(ships)}`
          + `${slack === 0 ? ', on the milestone date.' : `, ${plural(slack, 'day')} before the milestone date.`}`,
      };
    }
  }
  return base;
}

/** A dependent's date: `offsetDays` working days from its parent's date (−5 = five working days before). */
export const dependentDate = (parentDate, offsetDays) => (offsetDays ? addWorkingDays(parentDate, offsetDays) : toISODate(parentDate));

/** Days to spare (negative = forecast to miss). An open milestone past its date counts from today. */
export function slackDays(m, today = todayISO()) {
  if (!m || !m.dueDate || !m.projectedDate) return null;
  const forecast = m.status !== STATUS.KEPT && today > m.dueDate ? maxDate([m.projectedDate, today]) : m.projectedDate;
  return diffDays(m.dueDate, forecast);
}

export function describeSlack(slack) {
  if (slack === null || slack === undefined) return 'no forecast';
  if (slack === 0) return 'on the day';
  return slack > 0 ? `${plural(slack, 'day')} to spare` : `${plural(-slack, 'day')} late`;
}

/** "T−5" / "T+2" / "T" label for a dependent's offset. */
export function offsetLabel(offsetDays) {
  if (!Number.isInteger(offsetDays)) return null;
  if (offsetDays === 0) return 'T';
  return offsetDays < 0 ? `T−${-offsetDays}` : `T+${offsetDays}`;
}

/** In-app alerts on every status change; email the owner only when things get worse, or when a milestone is hit. */
export function alertPolicy(oldStatus, newStatus) {
  if (!oldStatus || oldStatus === newStatus) return { record: false, email: false };
  if (newStatus === STATUS.CANCELLED) return { record: false, email: false };
  if (newStatus === STATUS.KEPT) return { record: true, email: true };
  const worse = (SEVERITY[newStatus] ?? 0) > (SEVERITY[oldStatus] ?? 0);
  return { record: true, email: worse && (newStatus === STATUS.AT_RISK || newStatus === STATUS.BROKEN) };
}

/**
 * "Can we commit to <date> on this work?" — checked BEFORE a date is given to anyone.
 * Verdicts: yes | risky | no | unknown.
 */
export function checkPromise({ projection, proposedDate, today = todayISO(), dependents = [], slipCount = 0, bufferDays = 14 }) {
  const proposed = toISODate(proposedDate);
  const reasons = [];
  const base = {
    issueKey: projection?.key || null,
    proposedDate: proposed,
    projectedDate: projection?.projectedDate || null,
    dateSource: projection?.dateSource || null,
    dependents: dependents.length,
    slipCount,
  };
  if (!proposed) return { ...base, verdict: 'unknown', headline: 'That date could not be read. Use YYYY-MM-DD.', reasons, safeDate: null };
  if (proposed < today) return { ...base, verdict: 'no', headline: `${formatDate(proposed)} is already in the past.`, reasons, safeDate: null };
  if (projection?.done) {
    return { ...base, verdict: 'yes', headline: `${projection.key} is already delivered (${formatDate(projection.doneDate)}).`, reasons, safeDate: today };
  }
  if (!projection?.projectedDate) {
    return {
      ...base,
      verdict: 'unknown',
      headline: `${projection?.key || 'This work'} has no plan date yet, so any date would be a guess.`,
      reasons: ['Ask the owning team to set a due date, fix version or sprint before committing to a date.'],
      safeDate: null,
    };
  }
  const buffer = diffDays(proposed, projection.projectedDate);
  const padding = bufferDays + 7 * Math.min(slipCount, 3);
  const safeDate = addDays(projection.projectedDate, padding);
  const atRiskDependents = dependents.filter((d) => d.status === STATUS.AT_RISK || d.status === STATUS.BROKEN);
  const earliest = minDate(dependents.map((d) => d.dueDate));

  if (buffer < 0) {
    reasons.push(`Current plan (${projection.dateSource}) lands ${formatDate(projection.projectedDate)}, ${plural(-buffer, 'day')} after ${formatDate(proposed)}.`);
    if (dependents.length) reasons.push(`${plural(dependents.length, 'other milestone')} already depend on this work.`);
    return { ...base, verdict: 'no', headline: `No — the plan already lands after ${formatDate(proposed)}.`, reasons, safeDate, bufferDays: buffer };
  }
  if (buffer < bufferDays) reasons.push(`Only ${plural(buffer, 'day')} of buffer after the planned ${formatDate(projection.projectedDate)} (we look for ${bufferDays}).`);
  if (slipCount > 0) reasons.push(`This work's date has already moved later ${slipCount} time${slipCount === 1 ? '' : 's'} since Milepost started tracking it.`);
  if (projection.undatedChildren > 0) reasons.push(`${plural(projection.undatedChildren, 'open child item')} ${projection.undatedChildren === 1 ? 'is' : 'are'} undated.`);
  if (atRiskDependents.length) reasons.push(`${plural(atRiskDependents.length, 'milestone')} on this work ${atRiskDependents.length === 1 ? 'is' : 'are'} already at risk or missed.`);
  if (dependents.length && earliest && earliest < proposed) reasons.push(`The earliest milestone on this work is ${formatDate(earliest)}.`);

  const risky = buffer < bufferDays || slipCount > 0 || projection.undatedChildren > 0 || atRiskDependents.length > 0;
  return {
    ...base,
    verdict: risky ? 'risky' : 'yes',
    headline: risky
      ? `Risky — possible, but ${formatDate(safeDate)} would be a safer date.`
      : `Yes — the plan lands ${formatDate(projection.projectedDate)}, ${plural(buffer, 'day')} before ${formatDate(proposed)}.`,
    reasons,
    safeDate: risky ? safeDate : proposed,
    bufferDays: buffer,
  };
}

// ------------------------------------------------------------------ money, ranking, summaries

/** Parse "$400k", "1.2M", "400,000", 400000 -> number (or null). */
export function parseMoney(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const m = String(value).replace(/[$€£,\s]|usd|aud|eur|gbp/gi, '').match(/^(\d+(?:\.\d+)?)([kmb])?$/i);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult * 100) / 100;
}

export function formatMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e6) return `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}k`;
  return `$${Math.round(v)}`;
}

/** Riskiest and most valuable first. */
export function rankByExposure(milestones) {
  return [...milestones].sort((a, b) => {
    const s = (SEVERITY[b.status] ?? 0) - (SEVERITY[a.status] ?? 0);
    if (s) return s;
    const v = (Number(b.value) || 0) - (Number(a.value) || 0);
    if (v) return v;
    return String(a.dueDate).localeCompare(String(b.dueDate));
  });
}

export function summarize(milestones, today = todayISO()) {
  const live = milestones.filter((c) => c.status !== STATUS.CANCELLED);
  const by = (s) => live.filter((c) => c.status === s);
  const sum = (list) => list.reduce((t, c) => t + (Number(c.value) || 0), 0);
  const open = live.filter((c) => OPEN_STATUSES.includes(c.status) && c.status !== STATUS.BROKEN);
  const kept = by(STATUS.KEPT);
  const broken = by(STATUS.BROKEN);
  const resolved = kept.length + broken.length;
  const monthEnd = addDays(today, 30);
  return {
    total: live.length,
    open: open.length,
    onTrack: by(STATUS.ON_TRACK).length,
    atRisk: by(STATUS.AT_RISK).length,
    noDate: by(STATUS.NO_DATE).length,
    broken: broken.length,
    kept: kept.length,
    keptRate: resolved ? Math.round((kept.length / resolved) * 100) : null,
    valueOpen: sum(open),
    valueAtRisk: sum(by(STATUS.AT_RISK).concat(broken, by(STATUS.NO_DATE))),
    dueNext30AtRisk: live.filter((c) => (c.status === STATUS.AT_RISK || c.status === STATUS.NO_DATE) && c.dueDate <= monthEnd).length,
    customers: [...new Set(live.map((c) => c.customer).filter(Boolean))].sort(),
  };
}

/** Which milestones are exposed if this issue slips? */
export function exposure(issueKey, milestones) {
  const live = milestones.filter((c) => OPEN_STATUSES.includes(c.status));
  const worst = live.reduce((w, c) => ((SEVERITY[c.status] ?? 0) > (SEVERITY[w] ?? -2) ? c.status : w), null);
  return {
    issueKey,
    count: live.length,
    customers: [...new Set(live.map((c) => c.customer).filter(Boolean))],
    titles: live.map((c) => c.title),
    totalValue: live.reduce((t, c) => t + (Number(c.value) || 0), 0),
    earliestDue: minDate(live.map((c) => c.dueDate)),
    worstStatus: worst,
    milestones: rankByExposure(live),
  };
}

export function badgeText(exp) {
  if (!exp.count) return 'No milestones depend on this work';
  const names = exp.milestones.map((m) => m.title);
  const who = names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
  const value = exp.totalValue ? ` · ${formatMoney(exp.totalValue)} at stake` : '';
  return `${plural(exp.count, 'milestone')} · ${who} · next ${formatDate(exp.earliestDue)}${value}`;
}
