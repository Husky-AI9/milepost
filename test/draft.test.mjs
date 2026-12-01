import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftCustomerUpdate, draftStakeholderUpdate, ownerAlert, alertEmailHtml } from '../src/lib/draft.js';
import { milestoneToGraphObject } from '../src/lib/graphObject.js';

const m = { id: 'c1', customer: 'Acme Corp', title: 'Acme Corp go-live', dueDate: '2026-12-25', value: 400000, issueKeys: ['PLAT-1'], status: 'at_risk', milestoneType: 'customer', team: 'Customer Success', createdAt: '2026-11-01 10:00:00', updatedAt: '2026-11-06 10:00:00' };

test('customer draft states the new date and the gap honestly', () => {
  const d = draftCustomerUpdate({ milestone: m, evaluation: { status: 'at_risk', projectedDate: '2026-12-28' }, senderName: 'Dana', today: '2026-11-30' });
  assert.match(d.subject, /revised timing/);
  assert.match(d.body, /current forecast is 28 Dec 2026, about 3 days later than we said/);
  assert.match(d.body, /next update by 7 Dec 2026/);
  assert.match(d.body, /Dana$/);
  for (const status of ['on_track', 'at_risk', 'broken', 'no_date', 'kept']) {
    const x = draftCustomerUpdate({ milestone: m, evaluation: { status, projectedDate: '2026-12-20' }, today: '2026-11-30' });
    assert.ok(x.subject && x.body.length > 40, status);
  }
});

test('stakeholder update: what needs attention, what moved, what was hit', () => {
  const ms = [
    { id: 'r', title: 'Release 4.2', dueDate: '2026-12-28', projectedDate: '2026-12-28', status: 'on_track', statusReason: 'Forecast 28 Dec 2026, exactly on the milestone date.' },
    { ...m, projectedDate: '2026-12-28', statusReason: 'PLAT-1 now lands 28 Dec 2026 (fix version), 3 days after the milestone date 25 Dec 2026.' },
    { id: 's', title: 'Sales enablement', dueDate: '2026-12-07', projectedDate: '2026-11-27', status: 'kept' },
  ];
  const history = [{ milestoneId: 'r', snapDay: '2026-11-23', milestoneDate: '2026-12-21', slackDays: -1 }, { milestoneId: 'c1', snapDay: '2026-11-23', milestoneDate: '2026-12-25', slackDays: 2 }];
  const d = draftStakeholderUpdate({ milestones: ms, history, since: '2026-11-23', today: '2026-11-30', senderName: 'Sam' });
  assert.equal(d.subject, 'Milestones update — week of 30 Nov 2026');
  assert.match(d.body, /Needs attention \(1\)\n• Acme Corp go-live \(Acme Corp\) — 25 Dec, forecast 28 Dec \(3 days late\)\n {4}Why: PLAT-1 now lands/);
  assert.match(d.body, /Moved since 23 Nov \(1\)\n• Release 4.2: 21 Dec → 28 Dec/);
  assert.match(d.body, /Hit \(1\)\n• Sales enablement — delivered 27 Nov/);
  assert.deepEqual(d.counts, { atRisk: 1, moved: 1, slipped: 0, hit: 1, onTrack: 0 });
});

test('owner alert wording, the ripple line, and escaped email html', () => {
  const a = ownerAlert({ milestone: { ...m, title: 'Go-live <b>' }, oldStatus: 'on_track', evaluation: { status: 'at_risk', reason: 'PLAT-1 moved' }, trigger: 'Release 4.2 moved 21 Dec → 28 Dec' });
  assert.equal(a.subject, 'Your milestone Go-live <b> for Acme Corp is now At risk ($400k at stake)');
  const dep = ownerAlert({ milestone: { id: 'd', title: 'Docs ready', dueDate: '2026-12-23', status: 'on_track' }, oldStatus: 'at_risk', evaluation: { status: 'on_track', reason: 'ok' }, parentTitle: 'Release 4.2', movedFrom: '2026-12-16' });
  assert.match(dep.text, /It follows Release 4.2, so its date moved 16 Dec 2026 → 23 Dec 2026\./);
  // The title already names the customer, so the subject doesn't repeat it.
  assert.equal(ownerAlert({ milestone: m, oldStatus: 'at_risk', evaluation: { status: 'kept', reason: 'x' } }).subject, 'Milestone hit: Acme Corp go-live');
  const html = alertEmailHtml(a, { subject: 'Update <x>', body: '<script>alert(1)</script>' });
  assert.ok(html.includes('&lt;script&gt;') && html.includes('Update &lt;x&gt;') && !html.includes('<script>'));
});

test('teamwork graph object has the documented shape', () => {
  const o = milestoneToGraphObject({ ...m, projectedDate: '2026-12-28', baselineDate: '2026-12-25', dependsOnId: null }, { baseUrl: 'https://x.atlassian.net', now: 5, today: '2026-11-30' });
  assert.equal(o.id, 'milestone-c1');
  assert.equal(o.url, 'https://x.atlassian.net/browse/PLAT-1');
  assert.equal(o.displayName, 'Milestone: Acme Corp go-live (At risk) · 25 Dec 2026');
  assert.equal(o.createdAt, '2026-11-01T10:00:00.000Z');
  assert.equal(o['atlassian:document'].type.category, 'document');
  assert.match(o['atlassian:document'].content.text, /Milestone: Acme Corp go-live\.\nType: Customer\. Team: Customer Success\.\nFor: Acme Corp\./);
  assert.match(o['atlassian:document'].content.text, /Forecast: 28 Dec 2026 \(3 days late\)\./);
  const dep = milestoneToGraphObject({ ...m, id: 'd', customer: null, milestoneType: 'launch', offsetDays: -5, dependsOnId: 'r' }, { parentTitle: 'Release 4.2' });
  assert.match(dep['atlassian:document'].content.text, /Follows Release 4.2 at T−5 working days\./);
});
