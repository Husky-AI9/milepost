// Milestone business logic: capture, forecast, alert, ripple, explain, what-if.
// Rules decide every date and status (decision D7); Rovo only explains, drafts and suggests.
import * as repo from '../db/repo.js';
import * as jira from '../atlassian/jira.js';
import * as confluence from '../atlassian/confluence.js';
import {
  STATUS, OPEN_STATUSES, STATUS_LABEL, TYPE_LABEL, MILESTONE_TYPES, evaluateMilestone, alertPolicy, checkPromise as checkDateCore,
  parseMoney, parseIssueKeys, exposure, rankByExposure, formatMoney, badgeText, normalizeType, normalizeTiming,
  dependentDate, slackDays, describeSlack, pinFixVersion, offsetLabel,
} from '../lib/engine.js';
import { extractPromises, normalizeDateInput } from '../lib/extract.js';
import { draftCustomerUpdate, draftStakeholderUpdate, ownerAlert, alertEmailHtml } from '../lib/draft.js';
import { todayISO, addDays, formatDate, formatShort, quarterOf, diffDays } from '../lib/dates.js';
import { buildChartModel, trendSeries, trendTable, summarizeMilestones, whyDidItMove as whyList } from '../lib/history.js';
import { whatIfMove } from '../lib/whatif.js';
import { buildTimeline } from '../lib/timeline.js';
import { pushToGraph } from './graph.js';

export class UserError extends Error {}

const MAX_DEPTH = 5;

// ---------------------------------------------------------------- projections

async function projectAll(keys, memo, { record = true } = {}) {
  const out = [];
  for (const key of keys) {
    const p = await jira.getProjection(key, memo);
    if (p && !p.missing) {
      if (record) await recordOnce(p, memo);
      out.push(p);
    }
  }
  return out;
}

/**
 * Records an issue's projection at most once per run. A run that preloaded snapshots
 * (memo.snapshots, see recomputeOpen) needs no extra read, and unchanged rows aren't rewritten.
 */
async function recordOnce(p, memo) {
  if (memo) {
    memo.recorded = memo.recorded || new Set();
    if (memo.recorded.has(p.key)) return;
    memo.recorded.add(p.key);
  }
  const known = memo?.snapshots?.has(p.key) ? memo.snapshots.get(p.key) : undefined;
  const res = await repo.recordProjection(p, known);
  if (memo?.snapshots) memo.snapshots.set(p.key, res.snapshot);
}

/** A release's own work is pinned to the release date (work dated only by "the release"). */
async function projectionsFor(m, memo, opts) {
  const p = await projectAll(m.issueKeys || [], memo, opts);
  return m.milestoneType === 'release' ? pinFixVersion(p, m.dueDate, { versionId: m.versionId }) : p;
}

async function recordHistory(m, cause = null) {
  await repo.upsertHistory({
    milestoneId: m.id,
    snapDay: todayISO(),
    milestoneDate: m.dueDate,
    forecastDate: m.projectedDate,
    slackDays: slackDays(m),
    status: m.status,
    cause,
  });
}

/** Refuses a dependency that would loop back on itself or nest deeper than 5. */
export async function assertNoCycle(id, dependsOnId) {
  let cursor = dependsOnId;
  for (let depth = 1; cursor; depth += 1) {
    if (cursor === id) throw new UserError('That dependency would make a loop: a milestone can’t depend on itself.');
    if (depth > MAX_DEPTH) throw new UserError(`Dependencies can nest at most ${MAX_DEPTH} levels deep.`);
    const parent = await repo.getMilestone(cursor);
    cursor = parent ? parent.dependsOnId : null;
  }
}

// ---------------------------------------------------------------- capture

/**
 * @param input {title|name, dueDate, type, team, customer|for, issueKeys, value, valueNote, renewalDate, ownerAccountId,
 *               dependsOnId, offsetDays, timing, versionId, sourceType, sourceRef, sourceUrl, sourceExcerpt,
 *               pageId, jsmRequestKey, suggestionId, createdAt}
 * @param opts {memo, skipGraph, skipIssueCheck, skipHistory}
 */
export async function createMilestone(input, actorAccountId, opts = {}) {
  const title = String(input.title || input.name || '').trim();
  const customer = String(input.customer || input.for || '').trim() || null;
  const type = normalizeType(input.type || input.milestoneType || (customer ? 'customer' : 'internal'));
  const team = String(input.team || '').trim() || null;
  const issueKeys = parseIssueKeys(input.issueKeys);
  const timing = normalizeTiming(input.timing);
  const dependsOnId = input.dependsOnId || null;
  const rawOffset = input.offsetDays;
  const offsetDays = rawOffset === '' || rawOffset === null || rawOffset === undefined ? null : Number.parseInt(rawOffset, 10);
  if (offsetDays !== null && !Number.isInteger(offsetDays)) throw new UserError('The offset is a whole number of working days, for example -5.');
  if (!title) throw new UserError('Give the milestone a name.');

  let parent = null;
  if (dependsOnId) {
    parent = await repo.getMilestone(dependsOnId);
    if (!parent || parent.status === STATUS.CANCELLED) throw new UserError('The milestone it depends on was not found.');
  }
  const id = repo.newId();
  if (dependsOnId) await assertNoCycle(id, dependsOnId);
  let dueDate = normalizeDateInput(input.dueDate);
  if (parent && Number.isInteger(offsetDays)) dueDate = dependentDate(parent.dueDate, offsetDays);
  if (!dueDate) throw new UserError('Give a milestone date (YYYY-MM-DD), or pick the milestone it depends on with an offset.');
  if (!opts.skipIssueCheck && actorAccountId) {
    for (const key of issueKeys) {
      if (!(await jira.userCanSeeIssue(key))) throw new UserError(`${key} doesn't exist or you can't see it.`);
    }
  }

  let { sourceType = 'manual', sourceRef = null, sourceUrl = null, sourceExcerpt = null } = input;
  if (input.jsmRequestKey && parseIssueKeys(input.jsmRequestKey)[0]) {
    const req = parseIssueKeys(input.jsmRequestKey)[0];
    sourceType = 'jsm';
    sourceRef = `JSM request ${req}`;
    sourceUrl = `${await jira.getBaseUrl()}/browse/${req}`;
  }
  if (input.pageId) {
    try {
      const page = await confluence.getPage(input.pageId, { asUser: !!actorAccountId });
      sourceType = input.sourceType === 'suggestion' ? 'suggestion' : 'confluence';
      sourceRef = `Confluence page "${page.title}"`;
      sourceUrl = page.url;
    } catch (err) {
      console.warn('Could not read source page', err.message);
    }
  }

  const m = {
    id,
    customer,
    title: title.slice(0, 512),
    dueDate,
    value: parseMoney(input.value),
    valueNote: input.valueNote ? String(input.valueNote).slice(0, 255) : null,
    renewalDate: normalizeDateInput(input.renewalDate),
    ownerAccountId: input.ownerAccountId || actorAccountId || null,
    sourceType,
    sourceRef: sourceRef ? String(sourceRef).slice(0, 512) : null,
    sourceUrl: sourceUrl ? String(sourceUrl).slice(0, 1024) : null,
    sourceExcerpt: sourceExcerpt ? String(sourceExcerpt).slice(0, 2000) : null,
    createdBy: actorAccountId || null,
    createdAt: input.createdAt || null,
    issueKeys,
    milestoneType: type,
    team: team ? team.slice(0, 64) : null,
    dependsOnId,
    offsetDays: parent ? offsetDays : null,
    timing,
    versionId: input.versionId ? String(input.versionId) : null,
    baselineDate: dueDate,
  };
  const memo = opts.memo || new Map();
  const projections = await projectionsFor(m, memo);
  const evaluation = evaluateMilestone({ ...m, status: STATUS.ON_TRACK }, projections, { parent });
  Object.assign(m, { status: evaluation.status, projectedDate: evaluation.projectedDate, statusReason: evaluation.reason });
  await repo.insertMilestone(m);
  if (input.suggestionId) await repo.decideSuggestion(input.suggestionId, 'accepted', actorAccountId, m.id);
  const saved = await repo.getMilestone(m.id);
  if (!opts.skipHistory) await recordHistory(saved, 'Milestone created');
  if (!opts.skipGraph) await pushToGraph([saved]);
  return saved;
}

export async function dropMilestone(id, reason = 'Dropped') {
  const m = await repo.getMilestone(id);
  if (!m) throw new UserError('Milestone not found.');
  await repo.updateEvaluation(id, { status: STATUS.CANCELLED, projectedDate: null, reason }, true);
  const dropped = await repo.getMilestone(id);
  await pushToGraph([dropped]);
  return dropped;
}

/** For milestones with no Jira work, like a trade-show booth. */
export async function markHit(id, actorAccountId) {
  const m = await repo.getMilestone(id);
  if (!m) throw new UserError('Milestone not found.');
  if (m.status === STATUS.KEPT) return m;
  const evaluation = { status: STATUS.KEPT, projectedDate: todayISO(), reason: `Marked as hit on ${formatDate(todayISO())}.` };
  await repo.updateEvaluation(id, evaluation, true);
  const updated = await repo.getMilestone(id);
  await recordHistory(updated, 'Marked as hit in Milepost');
  await raiseAlert(m, updated, evaluation, 'Marked as hit in Milepost');
  await pushToGraph([updated]);
  return updated;
}

// ---------------------------------------------------------------- watch, warn, ripple

/**
 * Re-forecast one milestone, record today's history row, alert on a status change, then
 * ripple to its dependents (always: a parent's date can move without its status changing).
 */
export async function recomputeMilestone(id, { trigger = null, memo = new Map(), quiet = false, depth = 0, visited = new Set() } = {}) {
  if (visited.has(id)) return { changed: false, milestone: null };
  visited.add(id);
  // recomputeOpen preloads every milestone once (memo.cache); a single re-forecast reads them as needed.
  const cache = memo.cache;
  const get = async (x) => (cache && cache.byId.has(x) ? cache.byId.get(x) : repo.getMilestone(x));
  const m = await get(id);
  if (!m || m.status === STATUS.CANCELLED || m.status === STATUS.KEPT) return { changed: false, milestone: m };
  const parent = m.dependsOnId ? await get(m.dependsOnId) : null;

  // 1. A dependent with an offset follows its parent's date.
  let movedFrom = null;
  if (parent && Number.isInteger(m.offsetDays)) {
    const date = dependentDate(parent.dueDate, m.offsetDays);
    if (date && date !== m.dueDate) {
      await repo.updateMilestoneDate(m.id, date);
      movedFrom = m.dueDate;
      trigger = trigger || `${parent.title} moved, so this moved to ${formatDate(date)}`;
      m.dueDate = date;
    }
  }

  // 2. Forecast from the linked work.
  const projections = await projectionsFor(m, memo);
  const evaluation = evaluateMilestone(m, projections, { parent });

  // 3. Save, record today's history row, alert (same policy as before).
  const statusChanged = evaluation.status !== m.status;
  const changed = !!movedFrom || statusChanged || evaluation.projectedDate !== m.projectedDate || evaluation.reason !== m.statusReason;
  if (changed) await repo.updateEvaluation(id, evaluation, statusChanged);
  const updated = changed ? await repo.getMilestone(id) : m;
  if (cache && changed && updated) cache.byId.set(id, updated);
  await recordHistory(updated, changed ? trigger : null);
  if (statusChanged && !quiet) await raiseAlert({ ...m, status: m.status }, updated, evaluation, trigger, { parentTitle: parent?.title, movedFrom });
  if (changed) await pushToGraph([updated]);

  // 4. Ripple to dependents.
  if (depth < 3) {
    const children = cache ? cache.children.get(id) || [] : await repo.listDependents(id);
    for (const child of children) {
      // "Release 4.2 moved 22 Dec → 29 Dec" already names the parent; don't say it twice.
      const childTrigger = trigger && String(trigger).includes(updated.title) ? trigger : `${updated.title}: ${trigger || 'forecast changed'}`;
      await recomputeMilestone(child.id, { trigger: childTrigger, memo, quiet, depth: depth + 1, visited });
    }
  }
  return { changed, statusChanged, from: m.status, to: evaluation.status, movedFrom, milestone: updated };
}

/** Replaces the "[your name]" sign-off at the end of a draft with a name, when there is one. */
export function signDraft(body, name) {
  return name && body ? body.replace(/\[your name\]\s*$/, name) : body;
}

/** Signs stored drafts with each milestone owner's current name, looked up now (not stored). */
async function withSignatures(alerts) {
  const names = new Map();
  for (const a of alerts) {
    if (!a.draftBody || !a.ownerAccountId || names.has(a.ownerAccountId)) continue;
    try {
      names.set(a.ownerAccountId, await jira.getUserName(a.ownerAccountId));
    } catch {
      names.set(a.ownerAccountId, null);
    }
  }
  return alerts.map(({ ownerAccountId, ...a }) => ({ ...a, draftBody: signDraft(a.draftBody, names.get(ownerAccountId)) }));
}

async function raiseAlert(before, after, evaluation, trigger, { parentTitle = null, movedFrom = null } = {}) {
  const policy = alertPolicy(before.status, evaluation.status);
  if (!policy.record) return;
  // The stored draft is signed "[your name]"; names are looked up when an alert is shown, so
  // Milepost keeps account ids but no names. The owner's email carries the signed copy.
  const alert = ownerAlert({ milestone: after, oldStatus: before.status, evaluation, trigger, parentTitle, movedFrom });
  const draft = after.customer
    ? draftCustomerUpdate({ milestone: after, evaluation, senderName: '' })
    : draftStakeholderUpdate({ milestones: [after], senderName: '', scope: after.title });
  let emailed = false;
  if (policy.email && after.ownerAccountId && after.issueKeys.length) {
    try {
      const signed = { ...draft, body: signDraft(draft.body, await jira.getUserName(after.ownerAccountId)) };
      await jira.notifyUser(after.issueKeys[0], after.ownerAccountId, alert.subject, `${alert.text}\n\n--- Draft ---\n${signed.subject}\n\n${signed.body}`, alertEmailHtml(alert, signed));
      emailed = true;
    } catch (err) {
      console.warn('Owner notification failed', err.message);
    }
  }
  await repo.insertAlert({
    id: repo.newId(),
    milestoneId: after.id,
    oldStatus: before.status,
    newStatus: evaluation.status,
    subject: alert.subject,
    message: alert.text,
    draftSubject: draft.subject,
    draftBody: draft.body,
    triggerRef: trigger,
    emailed,
  });
}

export async function recomputeForIssues(keys, trigger) {
  const ids = await repo.milestoneIdsForIssues(keys);
  const memo = new Map();
  const visited = new Set();
  const results = [];
  for (const id of ids) results.push(await recomputeMilestone(id, { trigger, memo, visited }));
  return results.filter((r) => r.changed);
}

export async function recomputeOpen(trigger = 'Scheduled check') {
  // Everything in a handful of queries: all milestones with their links, and the issue
  // snapshots behind them. Then each re-forecast works from memory and writes only changes.
  const all = await repo.listMilestones({ limit: 1000 });
  const open = all.filter((m) => OPEN_STATUSES.includes(m.status));
  if (!open.length) return { checked: 0, changed: 0 };
  // Parents first, so each ripple runs once.
  open.sort((a, b) => Number(!!a.dependsOnId) - Number(!!b.dependsOnId));
  const memo = new Map();
  const children = new Map();
  for (const m of all) if (m.dependsOnId) children.set(m.dependsOnId, [...(children.get(m.dependsOnId) || []), m]);
  memo.cache = { byId: new Map(all.map((m) => [m.id, m])), children };
  memo.snapshots = await repo.getSnapshots(open.flatMap((m) => m.issueKeys || []));
  const visited = new Set();
  const results = [];
  for (const m of open) {
    try {
      results.push(await recomputeMilestone(m.id, { trigger, memo, visited }));
    } catch (err) {
      console.warn(`Recompute failed for ${m.id}`, err.message);
    }
  }
  return { checked: open.length, changed: results.filter((r) => r.changed).length };
}

// ---------------------------------------------------------------- briefs and lookups

async function ownerNames(list) {
  const ids = [...new Set(list.map((c) => c.ownerAccountId).filter(Boolean))];
  const names = new Map();
  for (const id of ids) names.set(id, await jira.getUserName(id));
  return names;
}

export function brief(m, { names, parents, today = todayISO() } = {}) {
  const slack = slackDays(m, today);
  const parent = m.dependsOnId ? parents?.get(m.dependsOnId) : null;
  return {
    id: m.id,
    title: m.title,
    name: m.title,
    type: m.milestoneType,
    typeLabel: TYPE_LABEL[m.milestoneType] || 'Milestone',
    team: m.team,
    customer: m.customer,
    for: m.customer,
    dueDate: m.dueDate,
    milestoneDate: m.dueDate,
    baselineDate: m.baselineDate,
    movedDays: m.baselineDate && m.dueDate ? diffDays(m.dueDate, m.baselineDate) : 0,
    status: m.status,
    statusLabel: STATUS_LABEL[m.status] || m.status,
    projectedDate: m.projectedDate,
    forecast: m.projectedDate,
    slack,
    slackText: describeSlack(slack),
    why: m.statusReason,
    value: m.value,
    valueText: formatMoney(m.value),
    renewalDate: m.renewalDate,
    owner: names?.get(m.ownerAccountId) || null,
    fulfilledBy: m.issueKeys,
    issueKeys: m.issueKeys,
    dependsOnId: m.dependsOnId,
    parentTitle: parent ? parent.title : null,
    offsetDays: m.offsetDays,
    offsetLabel: offsetLabel(m.offsetDays),
    timing: m.timing,
    versionId: m.versionId,
    source: m.sourceRef,
    sourceUrl: m.sourceUrl,
    createdAt: m.createdAt,
  };
}

function parentsMap(list) {
  return new Map(list.map((m) => [m.id, m]));
}

export async function findMilestone(ref) {
  if (!ref) return null;
  const byId = await repo.getMilestone(String(ref));
  if (byId) return byId;
  const q = String(ref).toLowerCase().trim();
  const all = (await repo.listMilestones({ limit: 1000 })).filter((m) => m.status !== STATUS.CANCELLED);
  return all.find((m) => m.title.toLowerCase() === q)
    || all.find((m) => m.title.toLowerCase().includes(q))
    || all.find((m) => q.split(/\s+/).every((t) => m.title.toLowerCase().includes(t)))
    || null;
}

function windowRange(window, today) {
  if (window === 'quarter') return quarterOf(today);
  if (window === '90') return { start: null, end: addDays(today, 90) };
  if (window === '30') return { start: null, end: addDays(today, 30) };
  return { start: null, end: null };
}

async function filtered({ team, type, window, status } = {}) {
  const today = todayISO();
  const range = windowRange(window, today);
  const statuses = !status || status === 'all' ? null : status === 'open' ? OPEN_STATUSES : [status];
  let list = await repo.listMilestones({ team: team || null, types: type ? [normalizeType(type)] : null, statuses, dueFrom: range.start, dueTo: range.end, limit: 1000 });
  list = list.filter((m) => m.status !== STATUS.CANCELLED);
  return list;
}

// ---------------------------------------------------------------- questions (Rovo, MCP, UI)

export async function listMilestonesForAgent({ team, type, status, windowDays, customer } = {}) {
  const today = todayISO();
  const statuses = !status || status === 'all' ? null : status === 'open' ? OPEN_STATUSES : [status];
  const list = rankByExposure((await repo.listMilestones({
    team: team || null, types: type ? [normalizeType(type)] : null, statuses, customer: customer || null,
    dueTo: windowDays ? addDays(today, Math.min(Math.max(Number(windowDays) || 90, 1), 730)) : null, limit: 500,
  })).filter((m) => m.status !== STATUS.CANCELLED));
  const names = await ownerNames(list);
  const parents = parentsMap(await repo.listMilestones({ limit: 1000 }));
  const scope = [team, type && TYPE_LABEL[normalizeType(type)], customer].filter(Boolean).join(', ');
  return {
    summary: list.length ? `${list.length} milestone${list.length === 1 ? '' : 's'}${scope ? ` (${scope})` : ''}.` : `No milestones found${scope ? ` for ${scope}` : ''}.`,
    milestones: list.map((m) => brief(m, { names, parents, today })),
  };
}

export async function milestonesAtRisk({ windowDays = 90, team } = {}) {
  const today = todayISO();
  const days = Math.min(Math.max(Number(windowDays) || 90, 1), 730);
  const until = addDays(today, days);
  const list = rankByExposure(await repo.listMilestones({ statuses: [STATUS.AT_RISK, STATUS.NO_DATE, STATUS.BROKEN], dueOnOrBefore: until, team: team || null }));
  const names = await ownerNames(list);
  const parents = parentsMap(await repo.listMilestones({ limit: 1000 }));
  const total = list.reduce((t, c) => t + (Number(c.value) || 0), 0);
  return {
    summary: list.length
      ? `${list.length} milestone${list.length === 1 ? '' : 's'} due by ${formatDate(until)} ${list.length === 1 ? 'is' : 'are'} at risk, missed or without a forecast${total ? ` (${formatMoney(total)} of customer value at stake)` : ''}.`
      : `Nothing due by ${formatDate(until)} is at risk.`,
    milestones: list.map((m) => brief(m, { names, parents, today })),
  };
}

export async function whyDidItMove(ref) {
  const m = await findMilestone(ref);
  if (!m) throw new UserError('No milestone matches that. Give its name or id.');
  const history = await repo.listHistory({ ids: [m.id], since: addDays(todayISO(), -180) });
  const alerts = await withSignatures(await repo.listAlerts({ milestoneId: m.id, includeAcknowledged: true, limit: 50 }));
  const entries = whyList(history, alerts);
  const moved = m.baselineDate && m.baselineDate !== m.dueDate ? diffDays(m.dueDate, m.baselineDate) : 0;
  return {
    summary: `${m.title}: milestone ${formatDate(m.dueDate)}${moved ? ` (first set for ${formatDate(m.baselineDate)}, ${moved > 0 ? '+' : '−'}${Math.abs(moved)} days)` : ''}, forecast ${m.projectedDate ? formatDate(m.projectedDate) : 'none'}, ${STATUS_LABEL[m.status]}. ${m.statusReason || ''}`.trim(),
    milestone: brief(m),
    causes: entries.slice(0, 20),
  };
}

export async function exposureForIssue(issueKey, { checkUser = true } = {}) {
  const key = parseIssueKeys(issueKey)[0];
  if (!key) throw new UserError('Give a Jira issue key like PLAT-142.');
  if (checkUser && !(await jira.userCanSeeIssue(key))) throw new UserError(`${key} doesn't exist or you can't see it.`);
  const list = await repo.listMilestones({ issueKey: key });
  // Milestones on the parent epic are exposed too when a child issue slips.
  let parentKey = null;
  try {
    const issue = await jira.getIssue(key);
    parentKey = issue?.fields?.parent?.key || null;
  } catch {
    /* ignore */
  }
  const viaParent = parentKey ? await repo.listMilestones({ issueKey: parentKey }) : [];
  let all = [...list, ...viaParent.filter((p) => !list.some((c) => c.id === p.id))];
  // ...and so are the dependents of those milestones (the ripple).
  const dependents = [];
  for (const m of all) for (const d of await repo.listDependents(m.id)) if (!all.some((x) => x.id === d.id) && !dependents.some((x) => x.id === d.id)) dependents.push(d);
  all = [...all, ...dependents];
  const exp = exposure(key, all);
  const names = await ownerNames(exp.milestones);
  const parents = parentsMap(all);
  return {
    summary: exp.count
      ? `If ${key} slips, ${exp.count} milestone${exp.count === 1 ? '' : 's'} move${exp.count === 1 ? 's' : ''}: ${exp.titles.join(', ')}${exp.totalValue ? ` (${formatMoney(exp.totalValue)} of customer value)` : ''}; the earliest is ${formatDate(exp.earliestDue)}.${viaParent.length ? ` Includes milestones on parent ${parentKey}.` : ''}${dependents.length ? ` ${dependents.length} follow${dependents.length === 1 ? 's' : ''} a milestone on this work.` : ''}`
      : `No open milestones depend on ${key}.`,
    badge: badgeText(exp),
    issueKey: key,
    parentKey,
    count: exp.count,
    customers: exp.customers,
    totalValue: exp.totalValue,
    earliestDue: exp.earliestDue,
    worstStatus: exp.worstStatus,
    milestones: exp.milestones.map((m) => brief(m, { names, parents })),
  };
}

/** "Can we commit to <date> on this work?" — today's checkPromise, unchanged. */
export async function checkDate({ issueKey, proposedDate, for: forWho, customer }, { checkUser = true } = {}) {
  const key = parseIssueKeys(issueKey)[0];
  if (!key) throw new UserError('Give the Jira issue that would deliver it, like PLAT-142.');
  if (checkUser && !(await jira.userCanSeeIssue(key))) throw new UserError(`${key} doesn't exist or you can't see it.`);
  const projection = await jira.getProjection(key);
  if (!projection || projection.missing) throw new UserError(`${key} was not found.`);
  const snapshot = await repo.getSnapshot(key);
  const dependents = await repo.listMilestones({ issueKey: key, statuses: OPEN_STATUSES });
  const result = checkDateCore({ projection, proposedDate: normalizeDateInput(proposedDate), dependents, slipCount: snapshot?.slipCount || 0 });
  return {
    ...result,
    summary: `${result.headline}${result.reasons.length ? ` ${result.reasons.join(' ')}` : ''}`,
    issueSummary: projection.summary,
    for: forWho || customer || null,
    existingMilestones: dependents.map((c) => ({ title: c.title, for: c.customer, dueDate: c.dueDate, status: c.status })),
  };
}

/** What happens if `milestoneId` moves to `newDate`? Read-only. */
export async function whatIf({ milestoneId, milestone, newDate, shiftDays }) {
  const target = (milestoneId && (await repo.getMilestone(milestoneId))) || (await findMilestone(milestone || milestoneId));
  if (!target) throw new UserError('Pick a milestone to move.');
  if (target.status === STATUS.CANCELLED) throw new UserError('That milestone was dropped.');
  const shift = Number.parseInt(shiftDays, 10);
  const date = normalizeDateInput(newDate) || (Number.isInteger(shift) && shift !== 0 ? addDays(target.dueDate, shift) : null);
  if (!date) throw new UserError('Give the new date as YYYY-MM-DD, or how many days to move it.');
  if (target.dependsOnId && Number.isInteger(target.offsetDays)) {
    throw new UserError(`${target.title} follows its parent's date. Try moving the milestone it depends on instead.`);
  }
  const dependents = [];
  let frontier = [target.id];
  for (let depth = 1; depth <= 3 && frontier.length; depth += 1) {
    const next = [];
    for (const pid of frontier) {
      for (const d of await repo.listDependents(pid)) {
        if (d.status !== STATUS.CANCELLED && !dependents.some((x) => x.id === d.id)) {
          dependents.push(d);
          next.push(d.id);
        }
      }
    }
    frontier = next;
  }
  const relatedIds = (await repo.milestoneIdsForIssues(target.issueKeys)).filter((id) => id !== target.id && !dependents.some((d) => d.id === id));
  const related = [];
  for (const id of relatedIds) {
    const r = await repo.getMilestone(id);
    if (r && r.status !== STATUS.CANCELLED) related.push(r);
  }
  const memo = new Map();
  const projectionsById = {};
  for (const m of [target, ...dependents, ...related]) projectionsById[m.id] = await projectAll(m.issueKeys, memo, { record: false });
  const parentsById = {};
  for (const m of [target, ...related]) {
    if (m.dependsOnId && !parentsById[m.dependsOnId]) parentsById[m.dependsOnId] = await repo.getMilestone(m.dependsOnId);
  }
  const result = whatIfMove({ target, newDate: date, dependents, related, projectionsById, parentsById, today: todayISO() });
  return { ...result, today: todayISO() };
}

export async function draftUpdate({ milestoneId, milestone, customer, issueKey, audience = null, team }, actorAccountId) {
  const sender = await jira.getUserName(actorAccountId);
  let m = milestoneId ? await repo.getMilestone(milestoneId) : null;
  if (!m && milestone) m = await findMilestone(milestone);
  if (!m && (customer || issueKey)) {
    const key = parseIssueKeys(issueKey)[0];
    m = rankByExposure(await repo.listMilestones({ customer, issueKey: key, statuses: OPEN_STATUSES }))[0] || null;
  }
  const wantCustomer = audience === 'customer' || (!audience && m && m.customer);
  if (wantCustomer) {
    if (!m) throw new UserError('No matching milestone. Give a milestone name, a customer, or a Jira issue key.');
    if (!m.customer) throw new UserError(`${m.title} isn't for a customer. Ask for a stakeholder update instead.`);
    const draft = draftCustomerUpdate({ milestone: m, evaluation: { status: m.status, projectedDate: m.projectedDate }, senderName: (await jira.getUserName(m.ownerAccountId)) || sender || '' });
    return { summary: `Draft update to ${m.customer} about ${m.title} (${STATUS_LABEL[m.status]}). Edit before sending; Milepost never sends it.`, milestone: brief(m), draft };
  }
  const scopeList = m
    ? [m, ...(await repo.listDependents(m.id))]
    : (await repo.listMilestones({ team: team || null, limit: 500 })).filter((x) => x.status !== STATUS.CANCELLED);
  const history = await repo.listHistory({ ids: scopeList.map((x) => x.id), since: addDays(todayISO(), -14) });
  const draft = draftStakeholderUpdate({ milestones: scopeList, history, senderName: sender || '', scope: m ? m.title : team || '' });
  return { summary: `Draft stakeholder update covering ${scopeList.length} milestone${scopeList.length === 1 ? '' : 's'}. Edit before sending; Milepost never sends it.`, draft };
}

// ---------------------------------------------------------------- suggestions (human-confirmed)

async function knownMilestones() {
  return (await repo.listMilestones({ statuses: OPEN_STATUSES, limit: 500 })).map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate }));
}

export async function suggestFromText({ text, pageId, sourceRef, sourceUrl, refDate }) {
  const knownCustomers = await repo.distinctCustomers();
  const found = extractPromises(text, { refDate: refDate || todayISO(), knownCustomers, knownMilestones: await knownMilestones() });
  const created = [];
  for (const f of found) {
    if (pageId && (await repo.suggestionExists(pageId, f.title, f.dueDate))) continue;
    const s = { id: repo.newId(), ...f, pageId: pageId || null, sourceRef, sourceUrl };
    await repo.insertSuggestion(s);
    created.push(s);
  }
  return { found: found.length, created };
}

export async function suggestFromPage(pageId, { asUser = true } = {}) {
  const page = await confluence.getPage(pageId, { asUser });
  const refDate = page.createdAt ? String(page.createdAt).slice(0, 10) : todayISO();
  const out = await suggestFromText({ text: page.text, pageId: page.id, sourceRef: `Confluence page "${page.title}"`, sourceUrl: page.url, refDate });
  return { ...out, page: { id: page.id, title: page.title, url: page.url }, pending: await repo.listSuggestions({ pageId: page.id }) };
}

export async function rejectSuggestion(id, actorAccountId) {
  await repo.decideSuggestion(id, 'rejected', actorAccountId);
}

// ---------------------------------------------------------------- views

export async function issueView(issueKey) {
  const today = todayISO();
  const exp = await exposureForIssue(issueKey, { checkUser: true });
  const projection = await jira.getProjection(exp.issueKey);
  const madeHere = (await repo.listMilestones({ sourceRefLike: `/browse/${exp.issueKey}` }))
    .filter((c) => (c.sourceUrl || '').endsWith(`/browse/${exp.issueKey}`));
  const names = await ownerNames(madeHere);
  const full = [];
  for (const b of exp.milestones) {
    const m = await repo.getMilestone(b.id);
    if (m) full.push(m);
  }
  const history = await repo.listHistory({ ids: full.map((m) => m.id), since: addDays(today, -70) });
  return {
    exposure: exp,
    projection,
    madeHere: madeHere.map((m) => brief(m, { names })),
    today,
    model: buildChartModel(full, history, { today, weeks: 8, generatedAt: new Date().toISOString() }),
    timeline: buildTimeline(full.map((m) => ({ ...m, reason: m.statusReason })), { today }),
  };
}

function statusMix(list) {
  const order = ['at_risk', 'broken', 'no_date', 'on_track', 'kept'];
  return order
    .map((s) => [s, STATUS_LABEL[s], list.filter((m) => m.status === s).length])
    .filter(([, , n]) => n > 0);
}

function byTeam(list) {
  const rows = [];
  const teams = [...new Set(list.map((m) => m.team || 'No team'))].sort();
  for (const t of teams) {
    for (const s of ['at_risk', 'broken', 'no_date', 'on_track', 'kept']) {
      const n = list.filter((m) => (m.team || 'No team') === t && m.status === s).length;
      if (n) rows.push([t, n, STATUS_LABEL[s]]);
    }
  }
  return rows;
}

/** Everything the Milestones page draws, in one call. */
export async function milestonesPage({ team = null, type = null, window = 'all' } = {}) {
  const today = todayISO();
  const list = await filtered({ team, type, window });
  const all = await repo.listMilestones({ limit: 1000 });
  const history = await repo.listHistory({ ids: list.map((m) => m.id), since: addDays(today, -70) });
  const names = await ownerNames(list);
  const parents = parentsMap(all);
  const ranked = rankByExposure(list);
  return {
    today,
    filters: { team, type, window },
    teams: await repo.distinctTeams(),
    types: MILESTONE_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
    summary: summarizeMilestones(list, history, today),
    model: buildChartModel(list, history, { today, weeks: 8, generatedAt: new Date().toISOString() }),
    timeline: buildTimeline(list.map((m) => ({ ...m, reason: m.statusReason })), { today }),
    trend: { points: trendSeries(history, list, { weeks: 6, today }), table: trendTable(history, list, { weeks: 6, today }) },
    statusMix: statusMix(list),
    byTeam: byTeam(list),
    attention: ranked.filter((m) => [STATUS.AT_RISK, STATUS.BROKEN, STATUS.NO_DATE].includes(m.status)).map((m) => brief(m, { names, parents, today })),
    all: ranked.map((m) => brief(m, { names, parents, today })),
    pickers: all.filter((m) => m.status !== STATUS.CANCELLED).map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate, type: m.milestoneType, follows: !!(m.dependsOnId && Number.isInteger(m.offsetDays)) })),
    alerts: await withSignatures(await repo.listAlerts({ limit: 20 })),
    suggestions: await repo.listSuggestions({ state: 'pending' }),
  };
}

/** Detail modal: a milestone with its "why did it move?", its dependents and a drafted update. */
export async function milestoneDetail(id, actorAccountId) {
  const m = await repo.getMilestone(id);
  if (!m) throw new UserError('Milestone not found.');
  const why = await whyDidItMove(id);
  const dependents = await repo.listDependents(id);
  const parent = m.dependsOnId ? await repo.getMilestone(m.dependsOnId) : null;
  const update = await draftUpdate({ milestoneId: id, audience: m.customer ? 'customer' : 'stakeholders' }, actorAccountId);
  return {
    milestone: brief(m, { parents: parentsMap([parent, ...dependents].filter(Boolean)) }),
    parent: parent ? brief(parent) : null,
    dependents: dependents.map((d) => brief(d)),
    causes: why.causes,
    draft: update.draft,
  };
}

/**
 * Read-only timeline for the Confluence macro. A row shows only if the viewer can see its
 * first linked Jira issue (checked as the user, failing closed); milestones without linked
 * work show only to Jira users.
 */
/**
 * The milestones the invoking user may see outside Jira (Confluence macro, byline, pickers):
 * ones whose first linked issue they can open, or, with no linked work, any Jira user.
 * Fails closed; a parent the viewer can't see is cut from the chain.
 */
export async function visibleToViewer(list) {
  const seen = new Map();
  let isJiraUser = null;
  const visible = [];
  for (const m of list) {
    const key = m.issueKeys[0];
    if (!key) {
      if (isJiraUser === null) isJiraUser = await jira.userIsJiraUser();
      if (isJiraUser) visible.push(m);
      continue;
    }
    if (!seen.has(key)) seen.set(key, await jira.userCanSeeIssue(key));
    if (seen.get(key)) visible.push(m);
  }
  const ids = new Set(visible.map((m) => m.id));
  return visible.map((m) => (m.dependsOnId && !ids.has(m.dependsOnId) ? { ...m, dependsOnId: null } : m));
}

export async function timelineForViewer({ team = null, type = null, window = 'all' } = {}) {
  const today = todayISO();
  const list = await filtered({ team: team || null, type: type || null, window: window || 'all' });
  const safe = await visibleToViewer(list);
  const history = await repo.listHistory({ ids: safe.map((m) => m.id), since: addDays(today, -70) });
  return {
    today,
    hidden: list.length - safe.length,
    model: buildChartModel(safe, history, { today, weeks: 8, generatedAt: new Date().toISOString() }),
    timeline: buildTimeline(safe.map((m) => ({ ...m, reason: m.statusReason })), { today }),
    summary: summarizeMilestones(safe, history, today),
  };
}

export { formatShort };
