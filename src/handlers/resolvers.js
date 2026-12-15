// Backend for every UI Kit surface (Milestones page, issue panel and badge, admin page,
// Confluence capture, the timeline macro) and for the chart frame, which can invoke the
// resolver of the module it lives in.
import Resolver from '@forge/resolver';
import { CAN_SEED_DEMO } from '../edition.js';
import * as svc from '../services/milestones.js';
import * as releases from '../services/releases.js';
import * as repo from '../db/repo.js';
import * as jira from '../atlassian/jira.js';
import { seedJira, seedMilestones, seedFinish, resetDemo, DEFAULT_TEAM_OFFSETS } from '../services/seed.js';
import { extractPromises, normalizeDateInput } from '../lib/extract.js';
import { todayISO } from '../lib/dates.js';
import { OPEN_STATUSES } from '../lib/engine.js';

const resolver = new Resolver();

function define(name, fn) {
  resolver.define(name, async ({ payload, context }) => {
    try {
      return { ok: true, data: await fn(payload || {}, context || {}) };
    } catch (err) {
      if (err instanceof svc.UserError) return { ok: false, error: err.message };
      console.error(`${name} failed`, err);
      return { ok: false, error: 'Something went wrong. Check the app logs for details.' };
    }
  });
}

// Confluence (and the macro) can be opened by people who can't see the Jira work behind a
// milestone, so lists shown there are filtered to what the viewer may see.
const inConfluence = (ctx) => {
  const ext = ctx?.extension || {};
  const type = String(ext.type || '');
  return type.startsWith('confluence:') || type === 'macro' || (!type && !ext.issue && !!(ext.content || ext.space));
};

async function openMilestones(ctx) {
  const list = await repo.listMilestones({ statuses: OPEN_STATUSES, limit: 500 });
  return inConfluence(ctx) ? svc.visibleToViewer(list) : list;
}

async function requireAdmin() {
  if (!(await jira.isSiteAdmin())) throw new svc.UserError('Only Jira admins can do this.');
}

// Milestones page
define('getPage', (p) => svc.milestonesPage({ team: p.team || null, type: p.type || null, window: p.window || 'all' }));
define('getDetail', ({ id }, ctx) => svc.milestoneDetail(id, ctx.accountId));
define('logMilestone', (p, ctx) => svc.createMilestone(p, ctx.accountId));
define('dropMilestone', ({ id }) => svc.dropMilestone(id, 'Dropped by a user'));
define('markHit', ({ id }, ctx) => svc.markHit(id, ctx.accountId));
define('checkDate', (p) => svc.checkDate(p));
define('whatIf', (p) => svc.whatIf({ milestoneId: p.milestoneId, newDate: p.newDate }));
define('getDraft', ({ milestoneId, audience }, ctx) => svc.draftUpdate({ milestoneId, audience }, ctx.accountId));
define('getStakeholderUpdate', ({ team }, ctx) => svc.draftUpdate({ audience: 'stakeholders', team: team || null }, ctx.accountId));
define('acknowledgeAlert', async ({ id }) => {
  await repo.acknowledgeAlert(id);
  return true;
});
define('getChangeStamp', () => repo.changeStamp());
define('recheckAll', () => svc.recomputeOpen('Manual re-check'));
define('getPickers', async (p, ctx) => (await openMilestones(ctx))
  .map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate, type: m.milestoneType, team: m.team, follows: !!(m.dependsOnId && Number.isInteger(m.offsetDays)) })));
define('getTeamOffsets', () => repo.getJsonSetting('team_offsets', DEFAULT_TEAM_OFFSETS));

// Jira issue panel and badge
define('getIssueView', ({ issueKey }) => svc.issueView(issueKey));

// Confluence
define('extractSelection', async ({ text }, ctx) => {
  const knownCustomers = !inConfluence(ctx) || (await jira.userIsJiraUser()) ? await repo.distinctCustomers() : [];
  const knownMilestones = (await openMilestones(ctx)).map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate }));
  const found = extractPromises(text || '', { refDate: todayISO(), knownCustomers, knownMilestones });
  const first = found[0];
  return {
    customer: first?.customer || null,
    title: first?.title || String(text || '').trim().slice(0, 120),
    dueDate: first?.dueDate || normalizeDateInput(text || ''),
    type: first?.type || null,
    team: first?.team || null,
    dependsOnId: first?.dependsOnId || null,
    dependsOnTitle: first?.dependsOnTitle || null,
    offsetDays: first?.offsetDays ?? null,
    excerpt: String(text || '').slice(0, 2000),
    customers: knownCustomers,
  };
});
define('scanPage', ({ pageId }) => svc.suggestFromPage(pageId, { asUser: true }));
define('getSuggestions', ({ pageId }) => repo.listSuggestions({ pageId: pageId || null }));
define('rejectSuggestion', async ({ id }, ctx) => {
  await svc.rejectSuggestion(id, ctx.accountId);
  return true;
});
define('getPageMilestones', async ({ pageId }) => svc.visibleToViewer(await repo.listMilestones({ sourceRefLike: `/pages/${String(pageId).replace(/\D/g, '')}/` })));
define('getCustomers', async (p, ctx) => (!inConfluence(ctx) || (await jira.userIsJiraUser()) ? repo.distinctCustomers() : []));
define('getTimeline', (config) => svc.timelineForViewer({ team: config.team || null, type: config.type || null, window: config.window || 'all' }));

// Admin
define('getAdminStatus', async () => ({
  isAdmin: await jira.isSiteAdmin(),
  graphConnected: !!(await repo.getSetting('twg_connection_id')),
  demo: await repo.getJsonSetting('demo_state', null),
  teamOffsets: await repo.getJsonSetting('team_offsets', DEFAULT_TEAM_OFFSETS),
}));
define('seedStep', async (p, ctx) => {
  await requireAdmin();
  if (!CAN_SEED_DEMO) throw new svc.UserError('The demo seed is not part of this edition of Milepost.');
  if (p.step === 'jira') return seedJira({ projectKey: p.projectKey, versionId: p.versionId || null }, ctx.accountId);
  if (p.step === 'milestones') return seedMilestones(ctx.accountId);
  if (p.step === 'finish') return seedFinish({ spaceKey: p.spaceKey || null });
  throw new svc.UserError('Unknown seed step.');
});
define('resetDemo', async (p) => {
  await requireAdmin();
  return resetDemo({ ...p, deleteDemoIssues: CAN_SEED_DEMO && !!p?.deleteDemoIssues });
});
define('listReleases', async ({ projectKey }) => {
  await requireAdmin();
  return releases.listReleases(projectKey);
});
define('trackRelease', async ({ versionId, team }, ctx) => {
  await requireAdmin();
  return releases.trackRelease({ versionId, team: team || 'Product' }, ctx.accountId);
});
define('setTeamOffsets', async ({ offsets }) => {
  await requireAdmin();
  const clean = {};
  for (const [team, value] of Object.entries(offsets || {})) {
    const n = Number.parseInt(value, 10);
    if (String(team).trim() && Number.isInteger(n) && Math.abs(n) <= 60) clean[String(team).trim().slice(0, 64)] = n;
  }
  await repo.setSetting('team_offsets', JSON.stringify(clean));
  return clean;
});

export const handler = resolver.getDefinitions();
