import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingDays, addDays, quarterOf } from '../src/lib/dates.js';
import {
  evaluateMilestone, dependentDate, slackDays, pinFixVersion, projectIssue, combineWithChildren, offsetLabel,
  describeSlack, normalizeType, normalizeTiming,
} from '../src/lib/engine.js';
import { trendSeries, trendTable, slipSeries, slippedSince, summarizeMilestones, whyDidItMove, buildChartModel, displayNames } from '../src/lib/history.js';
import { whatIfMove } from '../src/lib/whatif.js';

const open = { name: 'To Do', statusCategory: { key: 'new' } };
const doneStatus = { name: 'Done', statusCategory: { key: 'done' } };
const issue = (key, fields) => ({ key, fields: { summary: key, status: open, issuetype: { name: 'Task', hierarchyLevel: 0 }, ...fields } });
const epic = (key, fields) => issue(key, { issuetype: { name: 'Epic', hierarchyLevel: 1 }, ...fields });

test('working days', () => {
  assert.equal(addWorkingDays('2026-12-04', 1), '2026-12-07'); // Fri +1 -> Mon
  assert.equal(addWorkingDays('2026-12-07', -1), '2026-12-04'); // Mon -1 -> Fri
  assert.equal(addWorkingDays('2026-12-22', -5), '2026-12-15'); // across a weekend
  assert.equal(addWorkingDays('2026-12-22', 0), '2026-12-22');
  assert.equal(dependentDate('2026-12-21', -5), '2026-12-14');
  assert.equal(dependentDate('2026-12-21', 0), '2026-12-21');
  assert.deepEqual([offsetLabel(-5), offsetLabel(0), offsetLabel(2), offsetLabel(null)], ['T−5', 'T', 'T+2', null]);
  assert.deepEqual([normalizeType('Release'), normalizeType('nope'), normalizeTiming('not-before'), normalizeTiming('x')], ['release', 'internal', 'not_before', 'by']);
});

test('not_before: flagged when the parent ships after it, normal rules otherwise', () => {
  const post = { title: 'Launch post', dueDate: '2026-12-21', timing: 'not_before', status: 'on_track' };
  const task = [projectIssue(issue('MKT-1', { duedate: '2026-12-18' }))];
  const late = evaluateMilestone(post, task, { parent: { title: 'Release 4.2', dueDate: '2026-12-21', projectedDate: '2026-12-23' }, today: '2026-11-30' });
  assert.equal(late.status, 'at_risk');
  assert.match(late.reason, /Release 4.2 is forecast for 23 Dec 2026\. It would go out 2 days before the work does\./);
  const fine = evaluateMilestone(post, task, { parent: { title: 'Release 4.2', dueDate: '2026-12-21', projectedDate: '2026-12-20' }, today: '2026-11-30' });
  assert.equal(fine.status, 'on_track');
  // Ready work waits for the parent: the forecast is the day it ships, not the day the work is done.
  assert.equal(fine.projectedDate, '2026-12-20');
  assert.match(fine.reason, /Work ready 18 Dec 2026; it goes out with Release 4\.2, forecast 20 Dec 2026, 1 day before the milestone date\./);
  const onTheDay = evaluateMilestone(post, task, { parent: { title: 'Release 4.2', dueDate: '2026-12-21', projectedDate: '2026-12-21' }, today: '2026-11-30' });
  assert.equal(onTheDay.projectedDate, '2026-12-21');
  assert.match(onTheDay.reason, /on the milestone date\./);
  const byTiming = evaluateMilestone({ ...post, timing: 'by' }, task, { parent: { title: 'R', projectedDate: '2026-12-30' }, today: '2026-11-30' });
  assert.equal(byTiming.status, 'on_track');
});

test('slack days, including an open milestone past its date', () => {
  assert.equal(slackDays({ dueDate: '2026-12-25', projectedDate: '2026-12-23', status: 'on_track' }, '2026-11-30'), 2);
  assert.equal(slackDays({ dueDate: '2026-12-01', projectedDate: '2026-12-05', status: 'at_risk' }, '2026-11-30'), -4);
  assert.equal(slackDays({ dueDate: '2026-11-20', projectedDate: '2026-11-18', status: 'broken' }, '2026-11-30'), -10);
  assert.equal(slackDays({ dueDate: '2026-11-20', projectedDate: null }, '2026-11-30'), null);
  assert.deepEqual([describeSlack(2), describeSlack(-1), describeSlack(0), describeSlack(null)], ['2 days to spare', '1 day late', 'on the day', 'no forecast']);
});

test('pinFixVersion moves only work dated by that version, including child issues', () => {
  const twoVersions = projectIssue(issue('PLAT-9', { fixVersions: [{ id: '42', releaseDate: '2026-12-21' }, { id: '43', releaseDate: '2027-01-18' }] }));
  assert.equal(twoVersions.projectedDate, '2027-01-18');
  assert.equal(pinFixVersion([twoVersions], '2026-12-21', { versionId: '42' })[0].projectedDate, '2026-12-21');
  const dueDated = projectIssue(issue('PLAT-10', { duedate: '2026-12-10', fixVersions: [{ id: '42', releaseDate: '2026-12-21' }] }));
  assert.equal(pinFixVersion([dueDated], '2026-12-28', { versionId: '42' })[0].projectedDate, '2026-12-10');
  const otherVersion = projectIssue(issue('PLAT-11', { fixVersions: [{ id: '43', releaseDate: '2027-01-18' }] }));
  assert.equal(pinFixVersion([otherVersion], '2026-12-28', { versionId: '42' })[0].projectedDate, '2027-01-18');
  // SSO epic: dated by release 4.2, its child story is due 2 days later.
  const sso = combineWithChildren(
    projectIssue(epic('PLAT-1', { fixVersions: [{ id: '42', releaseDate: '2026-12-21' }] })),
    [projectIssue(issue('PLAT-7', { duedate: '2026-12-23' }))],
  );
  assert.deepEqual([sso.projectedDate, sso.dateSource], ['2026-12-23', 'due date of child PLAT-7']);
  const moved = pinFixVersion([sso], '2026-12-28', { versionId: '42' })[0];
  assert.deepEqual([moved.projectedDate, moved.dateSource], ['2026-12-28', 'fix version']);
  const pulled = pinFixVersion([sso], '2026-12-14', { versionId: '42' })[0];
  assert.deepEqual([pulled.projectedDate, pulled.dateSource], ['2026-12-23', 'due date of child PLAT-7']);
});

// ---------------------------------------------------------------- demo scenario (plan §12)
const today = '2026-11-30';
const ssoEpic = combineWithChildren(
  projectIssue(epic('PLAT-1', { fixVersions: [{ id: '42', releaseDate: '2026-12-21' }] })),
  [projectIssue(issue('PLAT-7', { duedate: '2026-12-23' }))],
);
const sfdcEpic = projectIssue(epic('PLAT-2', { duedate: '2026-12-10', fixVersions: [{ id: '42', releaseDate: '2026-12-21' }] }));
const release = { id: 'rel', title: 'Release 4.2', milestoneType: 'release', versionId: '42', dueDate: '2026-12-21', projectedDate: '2026-12-23', status: 'at_risk', team: 'Product' };
const sales = { id: 'sales', title: 'Sales enablement', milestoneType: 'launch', team: 'Sales', dependsOnId: 'rel', offsetDays: -10, timing: 'by', dueDate: '2026-12-07', projectedDate: '2026-11-27', status: 'kept' };
const support = { id: 'support', title: 'Support ready', milestoneType: 'launch', team: 'Support', dependsOnId: 'rel', offsetDays: -5, timing: 'by', dueDate: '2026-12-14', projectedDate: '2026-12-11', status: 'on_track' };
const docs = { id: 'docs', title: 'Docs ready', milestoneType: 'launch', team: 'Docs', dependsOnId: 'rel', offsetDays: -3, timing: 'by', dueDate: '2026-12-16', projectedDate: '2026-12-17', status: 'at_risk' };
const post = { id: 'post', title: 'Launch post', milestoneType: 'launch', team: 'Marketing', dependsOnId: 'rel', offsetDays: 0, timing: 'not_before', dueDate: '2026-12-21', projectedDate: '2026-12-23', status: 'at_risk' };
const acme = { id: 'acme', title: 'Acme Corp go-live', milestoneType: 'customer', customer: 'Acme Corp', value: 400000, team: 'Customer Success', dueDate: '2026-12-25', projectedDate: '2026-12-23', status: 'on_track' };
const initech = { id: 'initech', title: 'Initech go-live', milestoneType: 'customer', customer: 'Initech', team: 'Customer Success', dueDate: '2026-12-14', projectedDate: '2026-12-10', status: 'on_track' };
const projectionsById = {
  rel: [ssoEpic, sfdcEpic],
  sales: [projectIssue(issue('SAL-1', { status: doneStatus, resolutiondate: '2026-11-27T10:00:00.000+0000' }))],
  support: [projectIssue(issue('SUP-1', { duedate: '2026-12-11' }))],
  docs: [projectIssue(issue('DOC-1', { duedate: '2026-12-17' }))],
  post: [projectIssue(issue('MKT-1', { duedate: '2026-12-18' }))],
  acme: [ssoEpic],
  initech: [sfdcEpic],
};

test('a release is at risk when its work outruns it ("the date nobody updated")', () => {
  const ev = evaluateMilestone(release, pinFixVersion(projectionsById.rel, release.dueDate, { versionId: '42' }), { today });
  assert.equal(ev.status, 'at_risk');
  assert.equal(ev.projectedDate, '2026-12-23');
  assert.match(ev.reason, /PLAT-1 now lands 23 Dec 2026 \(due date of child PLAT-7\)/);
});

test('what-if: move Release 4.2 a week', () => {
  const r = whatIfMove({ target: release, newDate: '2026-12-28', dependents: [sales, support, docs, post], related: [acme, initech], projectionsById, today });
  const by = Object.fromEntries(r.items.map((i) => [i.id, i]));
  assert.equal(r.items[0].role, 'target');
  assert.deepEqual([by.rel.after.status, by.rel.change], ['on_track', 'gains']);
  assert.deepEqual([by.support.after.dueDate, by.support.change], ['2026-12-21', 'gains']);
  assert.deepEqual([by.docs.after.dueDate, by.docs.after.status, by.docs.change], ['2026-12-23', 'on_track', 'gains']);
  assert.deepEqual([by.post.after.dueDate, by.post.after.status], ['2026-12-28', 'on_track']);
  assert.deepEqual([by.sales.change, by.sales.moved], ['same', false]); // already hit: frozen
  assert.deepEqual([by.acme.after.status, by.acme.after.projectedDate, by.acme.change], ['at_risk', '2026-12-28', 'breaks']);
  assert.equal(by.initech.change, 'same');
  assert.deepEqual(r.breaks.map((i) => i.title), ['Acme Corp go-live']);
  assert.equal(r.gains.length, 4);
  assert.equal(r.summary, 'Moving Release 4.2 from 21 Dec 2026 to 28 Dec 2026 breaks 1 milestone (Acme Corp go-live), gives 4 milestones more room (Release 4.2, Support ready, Docs ready, Launch post), moves 3 dependent milestones with it.');
});

test('what-if: pulling a release in can break its dependents', () => {
  const r = whatIfMove({ target: release, newDate: '2026-12-14', dependents: [support, docs], related: [], projectionsById, today });
  const by = Object.fromEntries(r.items.map((i) => [i.id, i]));
  assert.equal(by.rel.after.status, 'at_risk'); // child story still says 23 Dec
  assert.equal(by.support.after.dueDate, '2026-12-07');
  assert.deepEqual([by.support.after.status, by.support.change], ['at_risk', 'breaks']);
});

// ---------------------------------------------------------------- history
const hist = (id, rows) => rows.map(([snapDay, slackDays, forecastDate, milestoneDate, cause = null]) => ({ milestoneId: id, snapDay, slackDays, forecastDate, milestoneDate, status: 'on_track', cause }));
const history = [
  ...hist('rel', [['2026-10-26', 6, '2026-12-15', '2026-12-21', 'Demo history'], ['2026-11-02', 6, '2026-12-15', '2026-12-21'], ['2026-11-09', 3, '2026-12-18', '2026-12-21', 'PLAT-7 due date 15 Dec → 18 Dec'], ['2026-11-23', -1, '2026-12-22', '2026-12-21', 'PLAT-7 due date 18 Dec → 22 Dec'], ['2026-11-30', -2, '2026-12-23', '2026-12-21', 'PLAT-7 due date 22 Dec → 23 Dec']]),
  ...hist('acme', [['2026-11-16', 4, '2026-12-21', '2026-12-25'], ['2026-11-30', 2, '2026-12-23', '2026-12-25']]),
];
const ms = [release, acme];

test('trend series: last row per week, weeks before a milestone existed skipped', () => {
  const pts = trendSeries(history, ms, { weeks: 6, today });
  assert.deepEqual(pts.filter((p) => p[2] === 'Release 4.2').map((p) => [p[0], p[1]]), [['26 Oct', 6], ['2 Nov', 6], ['9 Nov', 3], ['16 Nov', 3], ['23 Nov', -1], ['30 Nov', -2]]);
  assert.deepEqual(pts.filter((p) => p[2] === 'Acme Corp go-live').map((p) => p[0]), ['16 Nov', '23 Nov', '30 Nov']);
  assert.equal(pts[0][0], '26 Oct'); // oldest first
  const table = trendTable(history, ms, { weeks: 6, today });
  assert.deepEqual(table.columns, ['26 Oct', '2 Nov', '9 Nov', '16 Nov', '23 Nov', '30 Nov']);
  assert.equal(table.rows.find((r) => r.id === 'rel').demo, true);
});

test('slip chart series, slipped this week, summary', () => {
  const s = slipSeries(history, ms, { weeks: 6, today });
  const rel = s.find((x) => x.id === 'rel');
  assert.equal(rel.points.length, 6);
  assert.equal(rel.drift, 8); // 15 Dec -> 23 Dec
  assert.deepEqual(slippedSince(history, ms, { today }).map((m) => m.id), ['rel', 'acme']);
  const sum = summarizeMilestones(ms, history, today);
  assert.deepEqual([sum.atRisk, sum.slippedThisWeek, sum.quarter.end], [1, 2, '2026-12-31']);
});

test('why did it move: newest first, with slack deltas', () => {
  const why = whyDidItMove(history.filter((h) => h.milestoneId === 'rel'), [{ createdAt: '2026-11-30 10:00:00', subject: 'At risk: Release 4.2', triggerRef: 'PLAT-7 due date 22 Dec → 23 Dec' }]);
  assert.equal(why[0].text, '30 Nov: −1 day of slack · PLAT-7 due date 22 Dec → 23 Dec');
  assert.equal(why[1].text, '23 Nov: −4 days of slack · PLAT-7 due date 18 Dec → 22 Dec');
  assert.equal(why.length, 4); // the alert duplicates the 30 Nov cause, so it is merged
});

test('chart model is compact and carries what the charts need', () => {
  const model = buildChartModel([release, acme, { ...post, status: 'cancelled' }], history, { today, weeks: 6 });
  assert.equal(model.milestones.length, 2);
  const rel = model.milestones.find((m) => m.id === 'rel');
  assert.deepEqual([rel.slack, rel.start, rel.type], [-2, '2026-10-26', 'release']);
  assert.ok(model.history.length <= 12);
  assert.equal(displayNames([{ id: 'a', title: 'SSO' }, { id: 'b', title: 'SSO', customer: 'Globex' }]).get('b'), 'SSO (Globex)');
});

test('addDays sanity for the fixtures', () => assert.equal(addDays(today, 21), '2026-12-21'));

test('what-if: a milestone that is already late and gets later is "less room", not "unchanged"', () => {
  const moved = { ...release, dueDate: '2026-12-28' };
  const lateAcme = { ...acme, status: 'at_risk', projectedDate: '2026-12-28' };
  const r = whatIfMove({ target: moved, newDate: '2027-01-04', dependents: [], related: [lateAcme], projectionsById, today });
  const by = Object.fromEntries(r.items.map((i) => [i.id, i]));
  assert.deepEqual([by.acme.before.slack, by.acme.after.slack, by.acme.change], [-3, -10, 'tighter']);
  assert.deepEqual(r.tighter.map((i) => i.title), ['Acme Corp go-live']);
  assert.ok(!r.same.some((i) => i.id === 'acme'));
  assert.match(r.summary, /leaves 1 milestone with less room \(Acme Corp go-live\)/);
});

test('quarters carry a label for the KPI tiles', () => {
  assert.deepEqual(quarterOf('2026-11-30'), { start: '2026-10-01', end: '2026-12-31', quarter: 4, year: 2026, label: 'Q4 2026' });
  assert.equal(quarterOf('2027-02-14').label, 'Q1 2027');
});
