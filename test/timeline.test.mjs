import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../src/lib/timeline.js';

const today = '2026-11-06';
const base = { createdAt: '2026-11-01 10:00:00' };
const sum = (row) => row.segments.reduce((t, s) => t + s.widthPct, 0);

test('on-time milestone: bar to forecast, gap, then milestone marker', () => {
  const t = buildTimeline([{ ...base, id: 'a', title: 'SSO', dueDate: '2026-12-01', projectedDate: '2026-11-26', status: 'on_track' }], { today });
  assert.deepEqual(t.rows[0].segments.map((s) => s.kind), ['gap', 'track', 'gap', 'marker']);
  assert.equal(t.rows[0].lateDays, 0);
  assert.equal(t.rows[0].caption, 'Milestone 1 Dec · forecast 26 Nov · 5 days to spare');
  assert.ok(sum(t.rows[0]) <= 100.5);
});

test('slipped milestone: red segment runs past the milestone marker', () => {
  const t = buildTimeline([{ ...base, id: 'a', title: 'SSO', dueDate: '2026-12-01', projectedDate: '2027-01-15', status: 'at_risk' }], { today });
  const r = t.rows[0];
  assert.deepEqual(r.segments.map((s) => s.kind), ['gap', 'track', 'marker', 'late']);
  assert.equal(r.lateDays, 45);
  assert.equal(r.caption, 'Milestone 1 Dec · forecast 15 Jan · 45 days late');
  assert.ok(r.segments.find((s) => s.kind === 'late').widthPct > r.segments.find((s) => s.kind === 'track').widthPct);
});

test('moving the date regenerates a different picture', () => {
  const c = { ...base, id: 'a', title: 'SSO', dueDate: '2026-12-01', status: 'on_track' };
  const before = buildTimeline([{ ...c, projectedDate: '2026-11-26' }], { today });
  const after = buildTimeline([{ ...c, projectedDate: '2027-01-15', status: 'at_risk' }], { today });
  assert.notDeepEqual(before.rows[0].segments, after.rows[0].segments);
  assert.ok(after.axisEnd > before.axisEnd);
});

test('no forecast, hit, missed and dropped milestones', () => {
  const t = buildTimeline([
    { ...base, id: 'u', title: 'Roles', team: 'A', dueDate: '2026-12-10', projectedDate: null, status: 'no_date' },
    { ...base, id: 'k', title: 'Push', team: 'B', dueDate: '2026-11-11', projectedDate: '2026-11-04', status: 'kept' },
    { createdAt: '2026-11-06 09:00:00', id: 'b', title: 'Bulk', team: 'C', dueDate: '2026-11-03', projectedDate: '2026-10-27', status: 'broken' },
    { ...base, id: 'x', title: 'Gone', team: 'D', dueDate: '2026-12-01', status: 'cancelled' },
  ], { today, groupBy: 'none' });
  assert.equal(t.rows.length, 3);
  const by = Object.fromEntries(t.rows.map((r) => [r.id, r]));
  assert.deepEqual(by.u.segments.map((s) => s.kind), ['gap', 'gap', 'marker']);
  assert.equal(by.u.caption, 'Milestone 10 Dec · no forecast');
  assert.ok(by.k.segments.some((s) => s.kind === 'done'));
  assert.deepEqual(by.b.segments.filter((x) => x.kind !== 'gap').map((x) => x.kind), ['marker', 'late']);
  assert.equal(by.b.caption, 'Milestone 3 Nov · still open · 3 days overdue');
  for (const r of t.rows) assert.ok(sum(r) <= 100.5, `${r.id} fits`);
});

test('month ticks cover the axis and today sits inside it', () => {
  const t = buildTimeline([{ ...base, id: 'a', title: 'SSO', dueDate: '2027-02-01', projectedDate: '2027-03-15', status: 'at_risk' }], { today });
  const labelled = t.months.filter((m) => m.label);
  assert.equal(labelled[0].label, 'Nov 2026');
  assert.ok(t.months.some((m) => m.label === 'Jan 2027'));
  const total = t.months.reduce((s, m) => s + m.widthPct, 0);
  assert.ok(total > 99 && total < 101, `months sum ${total}`);
  assert.ok(t.todayPct > 0 && t.todayPct < 100);
});

test('milestone delivered late reads as delivered, not still open', () => {
  const t = buildTimeline([{ ...base, id: 'd', title: 'X', dueDate: '2026-11-02', projectedDate: '2026-11-04', status: 'broken', reason: 'Delivered 4 Nov 2026, 2 days after the milestone date 2 Nov 2026.' }], { today });
  assert.equal(t.rows[0].caption, 'Milestone 2 Nov · delivered 4 Nov · 2 days late');
});

test('dependents are indented under their parent with their offset', () => {
  const t = buildTimeline([
    { ...base, id: 'r', title: 'Release 4.2', team: 'Product', dueDate: '2026-12-21', projectedDate: '2026-12-23', status: 'at_risk' },
    { ...base, id: 's', title: 'Support ready', team: 'Support', dependsOnId: 'r', offsetDays: -5, dueDate: '2026-12-14', projectedDate: '2026-12-11', status: 'on_track' },
  ], { today });
  assert.deepEqual(t.rows.map((r) => [r.label, r.lane, r.depth]), [['Release 4.2', 'Product', 0], ['└ Support ready · T−5', 'Product', 1]]);
  assert.deepEqual(t.lanes, ['Product']);
});

test('empty input', () => {
  assert.deepEqual(buildTimeline([], { today }).rows, []);
});
