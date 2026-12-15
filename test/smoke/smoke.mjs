// End-to-end Milepost backend run against in-memory fakes (see run.mjs): the three-step
// demo seed, the §12 statuses, moving release 4.2 through the version trigger (the ripple),
// alerts and emails, history and "why did it move?", scope changes, the what-if, every Rovo
// action, Confluence capture and the macro's permission filter, release tracking and reset.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { state } from '@forge/api';
import { statements } from '@forge/sql';
import { pushed } from '@forge/teamwork-graph';
import { handler as R } from './src/handlers/resolvers.js';
import * as T from './src/handlers/triggers.js';
import * as A from './src/handlers/actions.js';
import { onGraphConnectionChange } from './src/handlers/graph.js';
import * as repo from './src/db/repo.js';
import { todayISO, addDays } from './src/lib/dates.js';
import { dependentDate } from './src/lib/engine.js';

const ME = 'acc-dana';
const JIRA = { accountId: ME, extension: { type: 'jira:globalPage' } };
const CONF = { accountId: ME, extension: { type: 'confluence:contentAction' } };
const D = todayISO();

async function call(name, payload = {}, context = JIRA) {
  const res = await R[name]({ payload, context });
  if (!res.ok) throw new Error(`${name} failed: ${res.error}`);
  return res.data;
}
async function callError(name, payload = {}, context = JIRA) {
  const res = await R[name]({ payload, context });
  assert.equal(res.ok, false, `${name} should have failed`);
  return res.error;
}
const ok = (msg) => console.log(`  ✓ ${msg}`);
// MP_DUMP=<file> writes real resolver outputs, for exercising the UI Kit screens offline.
const dump = { seed: {} };
const keep = (name, value) => {
  dump[name] = value;
  return value;
};
const section = (msg) => console.log(`\n${msg}`);

async function milestones() {
  const list = await repo.listMilestones({ limit: 200 });
  return Object.fromEntries(list.map((m) => [m.title, m]));
}

// ------------------------------------------------------------------ install and seed
section('Install and seed');
await T.onLifecycle();
const admin = await call('getAdminStatus');
assert.equal(admin.isAdmin, true);
await onGraphConnectionChange({ action: 'CREATED', connectionId: 'conn-1' });
ok('migrations v001–v017 apply; graph connected');

state.isAdmin = false;
assert.match(await callError('seedStep', { step: 'jira', projectKey: 'PLAT' }), /Only Jira admins/);
state.isAdmin = true;
ok('seeding needs a Jira admin');

keep('getAdminStatus', admin);
const s1 = await call('seedStep', { step: 'jira', projectKey: 'PLAT' });
dump.seed.jira = s1;
assert.equal(s1.version.name, '4.2');
assert.equal(s1.version.created, true);
const vid = s1.version.id;
const I = s1.issues;
assert.equal(Object.keys(I).length, 10);
assert.equal(state.versions[vid].releaseDate, addDays(D, 21));
assert.deepEqual(state.issues[I.sso].fields.fixVersions, [vid]);
assert.equal(state.issues[I.ssoStory].fields.parent, I.sso);
ok(`step 1: release 4.2 (${vid}) on ${addDays(D, 21)} and ${Object.keys(I).length} issues`);

const s2 = await call('seedStep', { step: 'milestones' });
dump.seed.milestones = s2;
assert.equal(s2.milestones, 10);
ok('step 2: ten milestones');

const s3 = await call('seedStep', { step: 'finish', spaceKey: 'LAUNCH' });
dump.seed.finish = s3;
assert.ok(s3.page && s3.page.id, 'plan page created');
const pageId = s3.page.id;
assert.match(state.pages[pageId].title, /^Q1 launch plan \(Milepost demo/);
ok(`step 3: history backfilled, plan page ${pageId} created`);

// ------------------------------------------------------------------ the §12 statuses
section('Seeded statuses (plan §12)');
let M = await milestones();
const expect = {
  'Release 4.2': 'at_risk',
  'Sales enablement': 'kept',
  'Support ready': 'on_track',
  'Docs ready': 'at_risk',
  'Launch post': 'at_risk',
  'Acme Corp go-live': 'on_track',
  'Initech go-live': 'on_track',
  'Globex security review': 'at_risk',
  'SOC 2 fieldwork': 'on_track',
  'Trade show booth': 'kept',
};
for (const [title, status] of Object.entries(expect)) assert.equal(M[title]?.status, status, `${title}: ${M[title]?.status} (${M[title]?.statusReason})`);
const rel = M['Release 4.2'];
assert.equal(rel.milestoneType, 'release');
assert.equal(rel.versionId, vid);
assert.equal(rel.projectedDate, addDays(D, 23), 'the SSO story due D+23 sets the release forecast');
assert.equal(M['Support ready'].dueDate, dependentDate(addDays(D, 21), -5));
assert.equal(M['Docs ready'].dueDate, dependentDate(addDays(D, 21), -3));
assert.equal(M['Launch post'].timing, 'not_before');
assert.match(M['Launch post'].statusReason, /before/);
assert.equal(M['Acme Corp go-live'].projectedDate, addDays(D, 23));
ok('all ten statuses match; release forecast D+23 from the child story; dependents on working-day offsets');

const hist = await repo.listHistory({ ids: [rel.id], since: addDays(D, -60) });
assert.deepEqual(hist.map((h) => h.slackDays), [6, 6, 3, 3, -1, -2]);
ok('release history: +6 +6 +3 +3 −1 then today −2');

assert.ok(pushed.some((o) => o.id === `milestone-${rel.id}` && /^Milestone: Release 4\.2/.test(o.displayName)), 'graph object for the release');
ok(`${pushed.length} Teamwork Graph objects pushed`);

// ------------------------------------------------------------------ the Milestones page
section('Milestones page, issue panel and badge');
const page = await call('getPage', {});
assert.equal(page.model.milestones.length, 10);
assert.ok(page.model.history.length >= 25);
assert.ok(page.trend.points.length > 0);
assert.ok(page.trend.table.rows.some((r) => r.demo));
assert.ok(page.timeline.rows.length === 10);
assert.ok(page.statusMix.some(([s, , n]) => s === 'at_risk' && n === 4));
assert.ok(page.byTeam.length > 0);
assert.equal(page.summary.atRisk, 4);
assert.ok(page.attention.some((m) => m.title === 'Globex security review'));
assert.ok(page.pickers.find((p) => p.title === 'Support ready').follows);
const support = page.model.milestones.find((m) => m.title === 'Support ready');
assert.equal(support.dependsOnId, rel.id);
assert.equal(support.offsetLabel, 'T−5');
ok('page data: model, history, trend points and table, status mix, team bars, timeline, attention, pickers');

assert.equal((await call('getPage', { team: 'Support' })).all.length, 1);
assert.ok((await call('getPage', { type: 'customer' })).all.every((m) => m.type === 'customer'));
ok('team and type filters');

const view = await call('getIssueView', { issueKey: I.sso });
const onSso = view.exposure.milestones.map((m) => m.title);
for (const t of ['Release 4.2', 'Acme Corp go-live', 'Support ready', 'Docs ready', 'Launch post']) assert.ok(onSso.includes(t), `${t} on the SSO epic`);
assert.ok(view.model.milestones.length >= 5);
ok(`SSO epic panel: ${view.exposure.count} milestones move with it`);

const childView = await call('getIssueView', { issueKey: I.ssoStory });
assert.ok(childView.exposure.milestones.some((m) => m.title === 'Acme Corp go-live'), 'parent epic milestones show on the child');
ok('child story panel includes the epic’s milestones');

const badge = await T.issueContextProps({ extension: { issue: { key: I.sso } } });
// The badge counts what the panel lists: the epic's milestones and their dependents.
assert.equal(badge.status.value.label, `${view.exposure.count} milestones · 3 at risk`);
ok(`badge: "${badge.status.value.label}"`);

state.userCanSee = (key) => key !== I.audit;
assert.match(await callError('getIssueView', { issueKey: I.audit }), /can't see it/);
state.userCanSee = () => true;
ok('issue panel checks the viewer can see the issue');

// ------------------------------------------------------------------ the live beat
section('SQL request budget');
{
  let before = statements.length;
  const sweep = await T.hourlySweep();
  const sweepCost = statements.length - before;
  assert.ok(sweep.checked > 0, 'the sweep checks the open milestones');
  assert.ok(sweepCost <= 6 + sweep.checked, `a sweep with nothing changed costs ${sweepCost} SQL requests`);
  before = statements.length;
  const stamp = await call('getChangeStamp');
  assert.equal(statements.length - before, 1, 'the page poll is one request');
  assert.equal(await call('getChangeStamp'), stamp, 'stamp is stable while nothing changes');
  ok(`daily sweep: ${sweepCost} SQL requests for ${sweep.checked} milestones; page poll: 1 request`);
}

section('Move release 4.2 a week later (version trigger)');
state.versions[vid].releaseDate = addDays(D, 28);
await T.onPlanChanged({ eventType: 'avi:jira:updated:version', version: { id: vid, name: '4.2' } });
M = await milestones();
assert.equal(M['Release 4.2'].dueDate, addDays(D, 28));
assert.equal(M['Release 4.2'].status, 'on_track');
assert.equal(M['Support ready'].dueDate, dependentDate(addDays(D, 28), -5));
assert.equal(M['Docs ready'].dueDate, dependentDate(addDays(D, 28), -3));
assert.equal(M['Launch post'].dueDate, addDays(D, 28));
for (const t of ['Support ready', 'Docs ready', 'Launch post']) assert.equal(M[t].status, 'on_track', `${t} gains room`);
assert.equal(M['Sales enablement'].status, 'kept');
assert.equal(M['Acme Corp go-live'].status, 'at_risk');
assert.equal(M['Acme Corp go-live'].projectedDate, addDays(D, 28));
ok('release on track; Support, Docs and Launch post move five working days and gain room; Acme turns At risk');

const alerts = await repo.listAlerts({ limit: 50 });
const acmeAlert = alerts.find((a) => a.milestoneId === M['Acme Corp go-live'].id);
assert.ok(acmeAlert, 'an alert for Acme');
assert.equal(acmeAlert.oldStatus, 'on_track');
assert.equal(acmeAlert.newStatus, 'at_risk');
assert.match(acmeAlert.draftSubject || '', /Acme|Update/i);
assert.ok(state.notifications.some((n) => n.key === I.sso && /Acme Corp go-live/.test(n.subject)), 'owner emailed through the SSO epic');
ok(`alert + email: "${acmeAlert.subject}"`);

assert.match(acmeAlert.draftBody || '', /\[your name\]\s*$/, 'stored draft keeps no name');
const acmeMail = state.notifications.find((n) => n.key === I.sso && /Acme Corp go-live/.test(n.subject));
assert.match(JSON.stringify(acmeMail), /Dana PM/, 'the owner email is signed');
ok('stored drafts keep no names; the owner email is signed');

const why = await A.whyDidItMoveAction({ milestone: 'Acme' });
assert.match(why.causes[0].text, /−5 days of slack · Release 4\.2 moved/);
ok(`why: "${why.causes[0].text}"`);

const afterPage = keep('getPage', await call('getPage', {}));
keep('getIssueView', await call('getIssueView', { issueKey: I.sso }));
keep('getPickers', await call('getPickers', {}));
keep('getTeamOffsets', await call('getTeamOffsets', {}));
keep('getCustomers', await call('getCustomers', {}));
keep('getDetail', await call('getDetail', { id: afterPage.attention[0].id }));
keep('checkDate', await call('checkDate', { issueKey: I.sso, proposedDate: addDays(D, 30) }));
keep('getStakeholderUpdate', await call('getStakeholderUpdate', {}));
dump.issueKey = I.sso;
assert.ok(afterPage.summary.slippedThisWeek >= 1);
assert.ok(afterPage.alerts.some((a) => /Dana PM\s*$/.test(a.draftBody || '')), 'drafts are signed with the owner name when shown');
ok(`page: ${afterPage.summary.slippedThisWeek} slipped this week, ${afterPage.alerts.length} unread alerts`);

// ------------------------------------------------------------------ issue changes and scope changes
section('Issue and scope changes (issue trigger)');
const oldDue = state.issues[I.ssoStory].fields.duedate;
state.issues[I.ssoStory].fields.duedate = addDays(D, 30);
await T.onIssueUpdated({ issue: { key: I.ssoStory, fields: { parent: { key: I.sso } } }, changelog: { items: [{ field: 'duedate', fieldId: 'duedate', fromString: oldDue, toString: addDays(D, 30) }] } });
M = await milestones();
assert.equal(M['Release 4.2'].status, 'at_risk');
assert.equal(M['Release 4.2'].projectedDate, addDays(D, 30));
ok('child story slips to D+30: the release is At risk again');

state.issues[I.ssoStory].fields.duedate = oldDue;
await T.onIssueUpdated({ issue: { key: I.ssoStory, fields: { parent: { key: I.sso } } }, changelog: { items: [{ field: 'duedate', fieldId: 'duedate', fromString: addDays(D, 30), toString: oldDue }] } });
assert.equal((await milestones())['Release 4.2'].status, 'on_track');
ok('and back');

state.issues[I.audit].fields.fixVersions = [vid];
await T.onIssueUpdated({ issue: { key: I.audit, fields: {} }, changelog: { items: [{ field: 'Fix Version', fieldId: 'fixVersions', from: null, to: vid, fromString: null, toString: '4.2' }] } });
M = await milestones();
assert.ok(M['Release 4.2'].issueKeys.includes(I.audit), 'scope added');
assert.equal(M['Release 4.2'].status, 'at_risk', 'the audit epic is due D+45');
state.issues[I.audit].fields.fixVersions = [];
await T.onIssueUpdated({ issue: { key: I.audit, fields: {} }, changelog: { items: [{ field: 'Fix Version', fieldId: 'fixVersions', from: vid, to: null, fromString: '4.2', toString: null }] } });
M = await milestones();
assert.ok(!M['Release 4.2'].issueKeys.includes(I.audit), 'scope removed');
assert.equal(M['Release 4.2'].status, 'on_track');
ok('an epic added to 4.2 joins its work (At risk), and leaves again (On track)');

// ------------------------------------------------------------------ what-if and check-date
section('What if?, check a date, drafts');
const wi = keep('whatIf', await call('whatIf', { milestoneId: M['Release 4.2'].id, newDate: addDays(D, 35) }));
assert.equal(wi.target.toDate, addDays(D, 35));
assert.ok(wi.items.find((i) => i.title === 'Support ready').moved);
assert.ok(wi.tighter.some((i) => i.title === 'Acme Corp go-live'), 'Acme, already at risk, gets later still');
assert.match(wi.summary, /less room \(Acme Corp go-live\)/);
assert.equal((await milestones())['Release 4.2'].dueDate, addDays(D, 28), 'nothing changed');
ok(`what-if to D+35: ${wi.summary}`);

const back = await A.whatIfMoveAction({ milestone: '4.2', shiftDays: -7 });
assert.ok(back.breaks.some((b) => b.milestone === 'Release 4.2'), 'back to D+21 breaks the release');
assert.ok(back.gainsRoom.some((b) => b.milestone === 'Acme Corp go-live'), 'and gives Acme room');
ok(`what-if action, a week earlier: breaks ${back.breaks.map((b) => b.milestone).join(', ')}; gains ${back.gainsRoom.map((b) => b.milestone).join(', ')}`);

assert.match(await callError('whatIf', { milestoneId: M['Support ready'].id, newDate: addDays(D, 40) }), /follows its parent/);
ok('a dependent can’t be moved on its own');

const yes = await A.checkDateAction({ issueKey: I.soc2, proposedDate: addDays(D, 70) });
const slipped = await A.checkDateAction({ issueKey: I.sso, proposedDate: addDays(D, 70) });
assert.equal(slipped.verdict, 'risky');
assert.ok(slipped.reasons.some((r) => /moved later/.test(r)), 'the SSO epic has slipped before');
const no = await A.checkDateAction({ issueKey: I.sso, proposedDate: addDays(D, 20) });
assert.equal(yes.verdict, 'yes');
assert.equal(no.verdict, 'no');
ok(`check-date: SOC 2 work by D+70 ${yes.verdict}; SSO by D+70 ${slipped.verdict} (it has slipped); SSO by D+20 ${no.verdict}`);

const upd = await call('getStakeholderUpdate', {});
assert.match(upd.draft.subject, /^Milestones update — week of/);
assert.match(upd.draft.body, /Needs attention/);
assert.match(upd.draft.body, /Acme Corp go-live/);
const cust = await call('getDraft', { milestoneId: M['Acme Corp go-live'].id, audience: 'customer' });
assert.match(cust.draft.body, /Acme Corp/);
const detail = await call('getDetail', { id: M['Support ready'].id });
assert.equal(detail.parent.title, 'Release 4.2');
assert.ok((await call('getDetail', { id: M['Release 4.2'].id })).dependents.length === 4);
ok('stakeholder and customer drafts; detail with parent and dependents');

// ------------------------------------------------------------------ Rovo actions
section('Rovo actions');
const listed = await A.listMilestonesAction({ team: 'Support' });
assert.equal(listed.milestones.length, 1);
const risky = await A.milestonesAtRiskAction({ windowDays: 90 });
assert.ok(risky.milestones.some((m) => m.title === 'Acme Corp go-live'));
const exp = await A.exposureForIssueAction({ issueKey: I.sso });
assert.ok(exp.count >= 5);
const logged = await A.logMilestoneAction({ name: 'Pricing page live', dependsOn: 'Release 4.2', team: 'Marketing', type: 'launch', timing: 'not_before', context: { accountId: ME } });
assert.ok(logged.milestone, logged.error);
assert.equal(logged.milestone.dueDate, addDays(D, 28), 'Marketing lead time 0 = the release date');
assert.equal(logged.milestone.timing, 'not_before');
const drafted = await A.draftUpdateAction({ audience: 'stakeholders', context: { accountId: ME } });
assert.match(drafted.draft.subject, /Milestones update/);
const suggested = await A.suggestMilestonesAction({ text: 'Support will publish the SSO help article by 15 Dec 2026.' });
assert.ok(suggested.suggestions.length >= 1);
assert.equal((await A.whyDidItMoveAction({ milestone: 'no such milestone' })).error.length > 0, true);
ok(`list ${listed.milestones.length}, at risk ${risky.milestones.length}, exposure ${exp.count}, logged "${logged.milestone.title}", drafted, ${suggested.suggestions.length} suggested, errors are friendly`);

// ------------------------------------------------------------------ Confluence
section('Confluence: scan, confirm, byline, macro permissions');
const scan = keep('scanPage', await call('scanPage', { pageId }, CONF));
dump.pageId = pageId;
assert.ok(scan.found >= 4, `found ${scan.found}`);
const dpa = scan.pending.find((x) => /DPA/.test(x.title));
assert.ok(dpa, 'the DPA sign-off is suggested');
assert.equal(dpa.dependsOnId, M['Release 4.2'].id);
assert.equal(dpa.offsetDays, -1);
ok(`scan found ${scan.found}: ${scan.pending.map((x) => x.title).join(', ')}`);

const confirmed = await call('logMilestone', {
  title: dpa.title, type: dpa.type || 'internal', team: dpa.team || 'Legal', dependsOnId: dpa.dependsOnId, offsetDays: dpa.offsetDays, timing: 'by',
  suggestionId: dpa.id, pageId, sourceType: 'suggestion',
}, CONF);
assert.equal(confirmed.dueDate, dependentDate(addDays(D, 28), -1));
const other = scan.pending.find((x) => x.id !== dpa.id);
await call('rejectSuggestion', { id: other.id }, CONF);
const pending = await call('getSuggestions', { pageId }, CONF);
assert.ok(!pending.some((x) => x.id === dpa.id || x.id === other.id));
const onPage = keep('getPageMilestones', await call('getPageMilestones', { pageId }, CONF));
keep('logMilestone', confirmed);
assert.ok(onPage.some((m) => m.id === confirmed.id));
ok(`confirmed "${confirmed.title}" (follows Release 4.2, ${confirmed.dueDate}); rejected one; byline lists it`);

const sel = keep('extractSelection', await call('extractSelection', { text: 'Legal signs off the DPA update before the 4.2 launch.' }, CONF));
assert.equal(sel.dependsOnId, M['Release 4.2'].id);
ok('highlight capture links "before the 4.2 launch" to Release 4.2');

const full = keep('getTimeline', await call('getTimeline', {}, CONF));
assert.equal(full.hidden, 0);
state.userCanSee = (key) => key !== I.audit && key !== I.sso;
state.isJiraUser = false;
const limited = await call('getTimeline', {}, CONF);
assert.equal(limited.hidden, 5, 'the release and Acme (SSO), Globex (audit), and two milestones with no linked work');
assert.ok(!limited.model.milestones.some((m) => ['Release 4.2', 'Globex security review', 'Acme Corp go-live', 'DPA update'].includes(m.title)));
assert.ok(limited.model.milestones.every((m) => !m.dependsOnId || limited.model.milestones.some((x) => x.id === m.dependsOnId)), 'no dangling parents');
assert.deepEqual(await call('getCustomers', {}, CONF), []);
assert.ok((await call('getPickers', {}, CONF)).every((p) => p.title !== 'Acme Corp go-live'));
state.userCanSee = () => true;
state.isJiraUser = true;
ok(`macro: ${full.model.milestones.length} for a Jira user who sees everything, ${limited.model.milestones.length} for a viewer who can't see the SSO or audit work`);

// ------------------------------------------------------------------ admin: releases and lead times
section('Admin: track a release, lead times, version events');
const v43 = (await (await import('@forge/api')).default.asApp().requestJira('/rest/api/3/version', { method: 'POST', body: JSON.stringify({ projectId: 10000, name: '4.3', releaseDate: addDays(D, 60) }) }).then((r) => r.json())).id;
const rels = keep('listReleases', await call('listReleases', { projectKey: 'PLAT' }));
assert.ok(rels.find((r) => r.name === '4.2').tracked);
assert.equal(rels.find((r) => r.name === '4.3').tracked, false);
const r43 = keep('trackRelease', await call('trackRelease', { versionId: v43, team: 'Product' }));
assert.equal(r43.title, 'Release 4.3');
assert.equal(r43.dueDate, addDays(D, 60));
assert.equal((await call('trackRelease', { versionId: v43 })).id, r43.id, 'tracking twice is a no-op');
ok('release 4.3 tracked from the setup page');

const offsets = await call('setTeamOffsets', { offsets: { Support: '-6', Docs: -3, '': 4, Bogus: 'x' } });
assert.deepEqual(offsets, { Support: -6, Docs: -3 });
assert.deepEqual(await call('getTeamOffsets'), { Support: -6, Docs: -3 });
ok('team lead times saved and cleaned');

delete state.versions[v43];
await T.onPlanChanged({ eventType: 'avi:jira:deleted:version', version: { id: v43, name: '4.3' } });
assert.equal((await repo.getMilestone(r43.id)).status, 'cancelled');
ok('deleting 4.3 in Jira drops its milestone');

state.versions[vid].released = true;
await T.onPlanChanged({ eventType: 'avi:jira:released:version', version: { id: vid, name: '4.2' } });
state.versions[vid].released = false;
await T.onPlanChanged({ eventType: 'avi:jira:unreleased:version', version: { id: vid, name: '4.2' } });
ok('released / unreleased events re-sync');

// ------------------------------------------------------------------ hit, drop, alerts, sweep, reset
section('Hit, drop, alerts, hourly sweep, reset');
await call('markHit', { id: M['Initech go-live'].id });
await call('dropMilestone', { id: M['SOC 2 fieldwork'].id });
M = await milestones();
assert.equal(M['Initech go-live'].status, 'kept');
assert.equal(M['SOC 2 fieldwork'].status, 'cancelled');
const unread = await repo.listAlerts({ limit: 50 });
await call('acknowledgeAlert', { id: unread[0].id });
assert.equal((await repo.listAlerts({ limit: 50 })).length, unread.length - 1);
ok('mark as hit, drop, dismiss an alert');

const sweep = await T.hourlySweep();
assert.ok(sweep);
const today = await repo.listHistory({ since: D });
assert.ok(today.filter((h) => h.snapDay === D).length >= 8, 'a history row today for every open milestone');
ok(`hourly sweep: ${JSON.stringify(sweep)}`);

// ------------------------------------------------------------------ personal data
section('Personal data reporting');
state.closedAccounts = [ME];
const owned = (await repo.listMilestones({ limit: 200 })).filter((m) => m.ownerAccountId === ME).length;
assert.ok(owned > 0);
const pr = await T.privacyReport();
assert.equal(pr.closed, 1);
assert.ok(pr.reported >= 1);
assert.ok(state.privacyReports.at(-1).some((a) => a.accountId === ME));
assert.equal((await repo.listMilestones({ limit: 200 })).filter((m) => m.ownerAccountId === ME).length, 0, 'closed account erased');
assert.equal((await repo.storedAccounts()).filter((a) => a.accountId === ME).length, 0);
assert.ok((await repo.listAlerts({ limit: 100, includeAcknowledged: true })).every((a) => !a.draftBody), 'drafts on their milestones cleared');
const again = await T.privacyReport();
assert.equal(again.skipped, true, 'not reported again within the week');
state.closedAccounts = [];
ok(`reported ${pr.reported} account(s); the closed one erased from ${owned} milestone(s); weekly cycle kept`);

const reset = keep('resetDemo', await call('resetDemo', { deleteDemoIssues: true }));
keep('setTeamOffsets', offsets);
assert.equal(reset.deletedIssues, 10);
assert.equal(reset.versionDeleted, true);
assert.equal((await repo.listMilestones({ limit: 10 })).length, 0);
assert.equal(Object.keys(state.issues).length, 0);
assert.ok(await repo.getSetting('twg_connection_id'));
assert.ok(await repo.getSetting('team_offsets'));
ok('reset: data, demo issues and release gone; graph connection and lead times kept');

if (process.env.MP_DUMP) writeFileSync(process.env.MP_DUMP, JSON.stringify(dump));
console.log('\nSmoke test passed.');
