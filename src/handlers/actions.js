// Rovo agent actions. Eight of them are also exposed as MCP tools (rovo:mcp), so an agent in
// Claude, Cursor or Rovo Studio can ask "what if we move 4.2 a week?" or check a date before
// anyone commits to it. Dates and statuses come from the rules engine; the agent explains.
import * as svc from '../services/milestones.js';
import { HAS_CONFLUENCE } from '../edition.js';
import * as repo from '../db/repo.js';
import { STATUS_LABEL } from '../lib/engine.js';
import { formatDate } from '../lib/dates.js';
import { DEFAULT_TEAM_OFFSETS } from '../services/seed.js';

function accountIdOf(payload, context) {
  return context?.principal?.accountId || payload?.context?.accountId || payload?.context?.principal?.accountId || null;
}

function wrap(fn) {
  return async (payload, context) => {
    try {
      return await fn(payload || {}, context || {});
    } catch (err) {
      if (err instanceof svc.UserError) return { error: err.message };
      console.error('Action failed', err);
      return { error: 'Milepost could not complete that request.' };
    }
  };
}

const slim = (i) => ({
  milestone: i.title,
  role: i.role,
  change: i.change,
  status: i.transition,
  milestoneDate: i.before.dueDate === i.after.dueDate ? i.after.dueDate : `${i.before.dueDate} → ${i.after.dueDate}`,
  forecast: i.before.projectedDate === i.after.projectedDate ? i.after.projectedDate : `${i.before.projectedDate || 'none'} → ${i.after.projectedDate || 'none'}`,
  why: i.after.reason,
});

export const listMilestonesAction = wrap((p) => svc.listMilestonesForAgent({ team: p.team, type: p.type, status: p.status, windowDays: p.windowDays, customer: p.for }));

export const milestonesAtRiskAction = wrap((p) => svc.milestonesAtRisk({ windowDays: p.windowDays, team: p.team }));

export const whyDidItMoveAction = wrap((p) => svc.whyDidItMove(p.milestone));

export const checkDateAction = wrap((p) => svc.checkDate({ issueKey: p.issueKey, proposedDate: p.proposedDate, for: p.for }));

export const whatIfMoveAction = wrap(async (p) => {
  const r = await svc.whatIf({ milestone: p.milestone, newDate: p.newDate, shiftDays: p.shiftDays });
  return {
    summary: r.summary,
    moved: { milestone: r.target.title, from: r.target.fromDate, to: r.target.toDate },
    breaks: r.breaks.map(slim),
    gainsRoom: r.gains.map(slim),
    lessRoom: r.tighter.map(slim),
    unchanged: r.same.map((i) => i.title),
  };
});

export const exposureForIssueAction = wrap((p) => svc.exposureForIssue(p.issueKey));

export const logMilestoneAction = wrap(async (p, ctx) => {
  let dependsOnId = null;
  let offsetDays = p.offsetDays;
  if (p.dependsOn) {
    const parent = await svc.findMilestone(p.dependsOn);
    if (!parent) return { error: `No milestone matches "${p.dependsOn}".` };
    dependsOnId = parent.id;
    if ((offsetDays === undefined || offsetDays === null || offsetDays === '') && !p.date) {
      const offsets = await repo.getJsonSetting('team_offsets', DEFAULT_TEAM_OFFSETS);
      offsetDays = p.team && Number.isInteger(offsets[p.team]) ? offsets[p.team] : 0;
    }
  }
  const m = await svc.createMilestone({
    title: p.name,
    dueDate: p.date,
    type: p.type,
    team: p.team,
    customer: p.for,
    issueKeys: p.issueKeys,
    dependsOnId,
    offsetDays,
    timing: p.timing,
    sourceType: 'agent',
    sourceRef: p.source || 'Logged via agent',
  }, accountIdOf(p, ctx));
  return {
    summary: `Logged: ${m.title}, ${formatDate(m.dueDate)}. Status: ${STATUS_LABEL[m.status]}. ${m.statusReason}`,
    milestone: svc.brief(m),
  };
});

export const draftUpdateAction = wrap((p, ctx) => svc.draftUpdate({ milestone: p.milestone, audience: p.audience || null, team: p.team || null }, accountIdOf(p, ctx)));

/** Creates PENDING suggestions only. A person confirms each one in Milepost. */
export const suggestMilestonesAction = wrap(async (p) => {
  const pageId = HAS_CONFLUENCE ? p.pageId || p?.context?.confluence?.contentId || null : null;
  if (pageId) {
    const out = await svc.suggestFromPage(pageId, { asUser: true });
    return {
      summary: `Found ${out.found} possible milestone${out.found === 1 ? '' : 's'} on "${out.page.title}". ${out.created.length} new suggestion${out.created.length === 1 ? '' : 's'} wait for a person to confirm in Milepost. Nothing has been added yet.`,
      suggestions: out.pending.map((s) => ({ milestone: s.title, date: s.dueDate, team: s.team, for: s.customer, dependsOn: s.dependsOnTitle, excerpt: s.excerpt })),
    };
  }
  if (!p.text) return { error: HAS_CONFLUENCE ? 'Give a Confluence page id or paste the notes.' : 'Paste the plan or meeting notes to scan.' };
  const out = await svc.suggestFromText({ text: p.text, sourceRef: 'Pasted into Rovo' });
  return {
    summary: `Found ${out.found} possible milestone${out.found === 1 ? '' : 's'}. They wait for a person to confirm on the Milepost page in Jira. Nothing has been added yet.`,
    suggestions: out.created.map((s) => ({ milestone: s.title, date: s.dueDate, team: s.team, for: s.customer, dependsOn: s.dependsOnTitle, excerpt: s.excerpt })),
  };
});
