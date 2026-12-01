import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  projectIssue, combineWithChildren, evaluateCommitment, alertPolicy, checkPromise,
  parseMoney, formatMoney, summarize, exposure, badgeText, parseIssueKeys, rankByExposure, STATUS_LABEL,
} from '../src/lib/engine.js';

const issue = (key, fields) => ({ key, fields: { summary: key, status: { name: 'To Do', statusCategory: { key: 'new' } }, issuetype: { name: 'Epic', hierarchyLevel: 1 }, ...fields } });
const done = (date) => ({ status: { name: 'Done', statusCategory: { key: 'done' } }, resolutiondate: `${date}T10:00:00.000+0000` });

test('forecast falls back: due date -> fix version -> sprint end', () => {
  assert.equal(projectIssue(issue('A-1', { duedate: '2026-12-01', fixVersions: [{ id: 1, releaseDate: '2027-01-01' }] })).dateSource, 'due date');
  const fv = projectIssue(issue('A-2', { fixVersions: [{ id: 7, releaseDate: '2026-12-10' }, { id: 8, releaseDate: '2027-01-05', name: '4.3' }] }));
  assert.deepEqual([fv.projectedDate, fv.dateSource, fv.fixVersionName], ['2027-01-05', 'fix version', '4.3']);
  assert.deepEqual(fv.fixVersionIds, ['7', '8']);
  const sp = projectIssue(issue('A-3', { customfield_10020: [{ state: 'closed', endDate: '2026-10-01T00:00:00Z' }, { state: 'active', endDate: '2026-11-20T00:00:00Z' }] }), { sprintFieldId: 'customfield_10020' });
  assert.deepEqual([sp.projectedDate, sp.dateSource], ['2026-11-20', 'sprint end']);
  assert.equal(projectIssue(issue('A-4', {})).projectedDate, null);
  const d = projectIssue(issue('A-5', done('2026-11-02')));
  assert.deepEqual([d.done, d.doneDate], [true, '2026-11-02']);
});

test('epic is only as early as its latest open child', () => {
  const epic = projectIssue(issue('P-1', { duedate: '2026-12-01' }));
  const kids = [projectIssue(issue('P-2', { duedate: '2026-12-20' })), projectIssue(issue('P-3', done('2026-11-01'))), projectIssue(issue('P-4', {}))];
  const c = combineWithChildren(epic, kids);
  assert.equal(c.projectedDate, '2026-12-20');
  assert.match(c.dateSource, /P-2/);
  assert.equal(c.undatedChildren, 1);
  assert.equal(c.ownDate, '2026-12-01');
  assert.equal(c.children.length, 3);
});

test('status engine: on track, at risk, missed, hit, no forecast', () => {
  const today = '2026-11-06';
  const c = { dueDate: '2026-12-01' };
  const p = (fields) => projectIssue(issue('PLAT-142', fields));
  assert.equal(evaluateCommitment(c, [p({ duedate: '2026-11-25' })], today).status, 'on_track');
  const risk = evaluateCommitment(c, [p({ duedate: '2027-01-15' })], today);
  assert.equal(risk.status, 'at_risk');
  assert.match(risk.reason, /PLAT-142 now lands 15 Jan 2027 \(due date\), 45 days after the milestone date 1 Dec 2026/);
  assert.equal(evaluateCommitment(c, [p({ duedate: '2026-11-25' })], '2026-12-02').status, 'broken');
  assert.equal(evaluateCommitment(c, [p(done('2026-11-30'))], today).status, 'kept');
  assert.equal(evaluateCommitment(c, [p(done('2026-12-03'))], '2026-12-05').status, 'broken');
  assert.equal(evaluateCommitment(c, [p({})], today).status, 'no_date');
  const none = evaluateCommitment(c, [], today);
  assert.deepEqual([none.status, none.reason.startsWith('No linked work yet.')], ['no_date', true]);
  assert.equal(evaluateCommitment(c, [p({}), projectIssue(issue('X-1', { duedate: '2027-02-01' }))], today).status, 'at_risk');
  assert.match(evaluateCommitment(c, [p({ duedate: '2026-12-01' })], today).reason, /exactly on the milestone date/);
});

test('milestone labels', () => {
  assert.deepEqual(STATUS_LABEL, { on_track: 'On track', at_risk: 'At risk', broken: 'Missed', kept: 'Hit', no_date: 'No forecast', cancelled: 'Dropped' });
});

test('alerts: email only when worse (at risk / missed) or hit', () => {
  assert.deepEqual(alertPolicy('on_track', 'at_risk'), { record: true, email: true });
  assert.deepEqual(alertPolicy('at_risk', 'on_track'), { record: true, email: false });
  assert.deepEqual(alertPolicy('on_track', 'no_date'), { record: true, email: false });
  assert.deepEqual(alertPolicy('at_risk', 'kept'), { record: true, email: true });
  assert.deepEqual(alertPolicy('at_risk', 'at_risk'), { record: false, email: false });
  assert.deepEqual(alertPolicy(null, 'at_risk'), { record: false, email: false });
});

test('check a date before committing: yes / risky / no / unknown', () => {
  const today = '2026-11-06';
  const proj = projectIssue(issue('PLAT-142', { duedate: '2026-11-20' }));
  assert.equal(checkPromise({ projection: proj, proposedDate: '2026-12-15', today }).verdict, 'yes');
  const tight = checkPromise({ projection: proj, proposedDate: '2026-11-25', today });
  assert.equal(tight.verdict, 'risky');
  assert.equal(tight.safeDate, '2026-12-04');
  const slipped = checkPromise({ projection: proj, proposedDate: '2026-12-15', today, slipCount: 2 });
  assert.equal(slipped.verdict, 'risky');
  assert.equal(slipped.safeDate, '2026-12-18');
  const no = checkPromise({ projection: proj, proposedDate: '2026-11-15', today, dependents: [{ dueDate: '2026-12-01', status: 'on_track' }] });
  assert.equal(no.verdict, 'no');
  assert.equal(no.reasons.length, 2);
  assert.match(no.reasons[1], /1 other milestone already depend/);
  assert.equal(checkPromise({ projection: projectIssue(issue('A-9', {})), proposedDate: '2026-12-15', today }).verdict, 'unknown');
  assert.equal(checkPromise({ projection: proj, proposedDate: '2026-10-01', today }).verdict, 'no');
  assert.equal(checkPromise({ projection: proj, proposedDate: 'soon', today }).verdict, 'unknown');
});

test('money parsing and formatting', () => {
  assert.equal(parseMoney('$400k'), 400000);
  assert.equal(parseMoney('1.2M'), 1200000);
  assert.equal(parseMoney('400,000'), 400000);
  assert.equal(parseMoney('USD 250k'), 250000);
  assert.equal(parseMoney('lots'), null);
  assert.equal(formatMoney(400000), '$400k');
  assert.equal(formatMoney(1200000), '$1.2M');
  assert.equal(formatMoney(0), '—');
});

test('summary, exposure and ranking', () => {
  const list = [
    { title: 'Acme go-live', customer: 'Acme', status: 'on_track', value: 400000, dueDate: '2026-12-01' },
    { title: 'Globex review', customer: 'Globex', status: 'at_risk', value: 120000, dueDate: '2026-12-06' },
    { title: 'Bulk import', customer: 'Initech', status: 'broken', value: 90000, dueDate: '2026-11-03' },
    { title: 'Push', customer: 'Globex', status: 'kept', value: 60000, dueDate: '2026-11-11' },
    { title: 'Gone', customer: 'Acme', status: 'cancelled', value: 1, dueDate: '2026-11-11' },
    { title: 'Release 4.2', customer: null, status: 'on_track', value: null, dueDate: '2026-12-21' },
  ];
  const s = summarize(list, '2026-11-06');
  assert.equal(s.total, 5);
  assert.equal(s.open, 3);
  assert.equal(s.keptRate, 50);
  assert.equal(s.valueAtRisk, 210000);
  assert.equal(s.dueNext30AtRisk, 1);
  assert.deepEqual(s.customers, ['Acme', 'Globex', 'Initech']);
  const e = exposure('PLAT-142', list);
  assert.equal(e.count, 4);
  assert.equal(e.worstStatus, 'broken');
  assert.equal(e.totalValue, 610000);
  assert.equal(rankByExposure(list)[0].status, 'broken');
  assert.equal(badgeText(exposure('X', [list[0]])), '1 milestone · Acme go-live · next 1 Dec 2026 · $400k at stake');
  assert.equal(badgeText(exposure('X', [list[5]])), '1 milestone · Release 4.2 · next 21 Dec 2026');
  assert.deepEqual(parseIssueKeys('plat-142, PLAT-142 x  ops-7'), ['PLAT-142', 'OPS-7']);
});
