// Event-driven forecasting: a date, version, sprint or status change on linked work
// re-forecasts the milestones that depend on it within seconds, and ripples to their
// dependents. Version events keep release milestones in step with Jira.
import * as svc from '../services/milestones.js';
import * as releases from '../services/releases.js';
import { syncAll } from '../services/graph.js';
import { applyMigrations } from '../db/schema.js';
import { toISODate, formatDate } from '../lib/dates.js';
import { OPEN_STATUSES } from '../lib/engine.js';
import { reportPersonalData } from '../services/privacy.js';

// Changelog items can omit values; plain property access on "toString" would hit Object.prototype.
// Dates read as "26 Nov 2026", not "2026-11-26".
const str = (v) => {
  if (typeof v !== 'string' || !v) return '—';
  return /^\d{4}-\d{2}-\d{2}/.test(v) && toISODate(v) ? formatDate(toISODate(v)) : v;
};

const FIELD_NAMES = { duedate: 'due date', 'fix version': 'fix version', fixversions: 'fix version', sprint: 'sprint', status: 'status', resolution: 'resolution', parent: 'parent' };
const fieldName = (f) => FIELD_NAMES[String(f || '').toLowerCase()] || f;

const RELEVANT_FIELDS = new Set(['duedate', 'fix version', 'fixversions', 'sprint', 'status', 'resolution', 'parent', 'issueparentassociation', 'parent link']);
const isVersionField = (i) => /^fix ?versions?$/i.test(String(i.fieldId || i.field || ''));
const own = (v) => (typeof v === 'string' && v ? v : null);

export async function onIssueUpdated(event) {
  const key = event?.issue?.key;
  if (!key) return;
  const items = event?.changelog?.items || [];
  const changed = items.filter((i) => RELEVANT_FIELDS.has(String(i.field || '').toLowerCase()) || RELEVANT_FIELDS.has(String(i.fieldId || '').toLowerCase()));
  if (items.length && !changed.length) return;
  const keys = [key];
  const parent = event?.issue?.fields?.parent?.key;
  if (parent) keys.push(parent);
  const what = changed.length
    ? changed.map((i) => `${key} ${fieldName(i.field)} ${str(own(i.fromString))} → ${str(own(i.toString))}`).join('; ')
    : `${key} was updated`;
  // Scope change: an issue added to or pulled from a tracked release.
  for (const i of changed.filter(isVersionField)) {
    const to = own(i.to);
    const from = own(i.from);
    if (to) await releases.syncRelease(to, `${key} added to ${own(i.toString) || 'the release'}`);
    if (from) await releases.syncRelease(from, `${key} removed from ${own(i.fromString) || 'the release'}`);
  }
  const results = await svc.recomputeForIssues(keys, what);
  const moved = results.filter((r) => r.statusChanged);
  if (moved.length) console.log(`Status changed after ${what}:`, moved.map((r) => `${r.milestone.id} ${r.from}→${r.to}`).join(', '));
}

/** Version events carry no previous values, so the stored date is the snapshot syncRelease diffs against. */
export async function onPlanChanged(event) {
  const v = event?.version;
  if (v?.id) {
    const verb = String(event.eventType || '').split(':')[2] || 'updated'; // updated | released | unreleased | deleted
    const synced = await releases.syncRelease(v.id, `Release "${v.name}" ${verb}`);
    if (!synced) await svc.recomputeOpen(`Fix version "${v.name}" ${verb}`);
    return;
  }
  await svc.recomputeOpen(event?.sprint ? `Sprint "${event.sprint.name}" changed` : 'Plan changed');
}

export async function onLifecycle() {
  await applyMigrations();
}

/**
 * Daily (manifest: interval day). Triggers already re-forecast within seconds of a Jira change;
 * this catches dates that pass and writes today's history row. A site with no open milestones
 * costs one SQL request.
 */
export async function hourlySweep() {
  const result = await svc.recomputeOpen('Scheduled check'); // also upserts today's history row for every open milestone
  if (result.checked) await syncAll();
  console.log('Daily sweep', JSON.stringify(result));
  return result;
}

/** Weekly: reports stored account ids to Atlassian and erases closed accounts (services/privacy.js). */
export async function privacyReport() {
  try {
    const result = await reportPersonalData();
    console.log('Personal data report', JSON.stringify(result));
    return result;
  } catch (err) {
    console.warn('Personal data report failed', err?.status || '', err?.message || '');
    return { error: true };
  }
}

/**
 * jira:issueContext dynamic properties: the badge people see before they move a date.
 * Counts what the panel lists (milestones on this work, on its parent, and their dependents),
 * e.g. "5 milestones · 3 at risk".
 */
export async function issueContextProps(payload) {
  const key = payload?.extension?.issue?.key || payload?.issue?.key || payload?.context?.extension?.issue?.key;
  try {
    if (!key) return { status: { type: 'badge', value: { label: '0' } } };
    const exp = await svc.exposureForIssue(key, { checkUser: false });
    const open = (exp.milestones || []).filter((c) => OPEN_STATUSES.includes(c.status));
    if (!open.length) return { status: { type: 'badge', value: { label: '0' } } };
    const missed = open.filter((c) => c.status === 'broken').length;
    const atRisk = open.filter((c) => c.status === 'at_risk').length;
    const label = `${open.length} milestone${open.length === 1 ? '' : 's'}`
      + `${missed ? ` · ${missed} missed` : ''}${atRisk ? ` · ${atRisk} at risk` : ''}${!missed && !atRisk ? ' · on track' : ''}`;
    return { status: { type: 'lozenge', value: { label, type: missed ? 'removed' : atRisk ? 'moved' : 'success' } } };
  } catch (err) {
    console.warn('issueContextProps failed', err.message);
    return {};
  }
}
