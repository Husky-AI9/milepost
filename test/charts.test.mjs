import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderRoadmap, renderSlipChart, renderWhatIf } from '../src/lib/charts/index.js';
import { orderMilestones, buildTimeline } from '../src/lib/timeline.js';
import { demoModel } from './fixtures/demo.mjs';

/** Minimal well-formedness check: every tag closes, in order. */
function assertWellFormed(svg) {
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, name, , self] = m;
    if (self) continue;
    if (closing) assert.equal(stack.pop(), name, `unbalanced </${name}>`);
    else stack.push(name);
  }
  assert.deepEqual(stack, [], 'unclosed tags');
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
}
const count = (svg, re) => (svg.match(re) || []).length;

test('roadmap orders families into their root team lane', () => {
  const { model } = demoModel('before');
  const lanes = orderMilestones(model.milestones, { groupBy: 'team' });
  assert.deepEqual(lanes.map((l) => l.label), ['Product', 'Marketing', 'Customer Success', 'Legal', 'Compliance']);
  assert.deepEqual(lanes[0].rows.map((r) => [r.m.title, r.depth]), [
    ['Release 4.2', 0], ['Sales enablement', 1], ['Support ready', 1], ['Docs ready', 1], ['Launch post', 1],
  ]);
  const byType = orderMilestones(model.milestones, { groupBy: 'type' });
  assert.equal(byType[0].label, 'Release');
});

test('roadmap before the move: rows, connectors, the not_before violation, no moves yet', () => {
  const { model } = demoModel('before');
  const svg = renderRoadmap(model);
  assertWellFormed(svg);
  assert.equal(count(svg, /class="mp-row /g), 10);
  assert.equal(count(svg, /class="mp-link mp-link-/g), 4);
  assert.equal(count(svg, /mp-link-late/g), 1); // the launch post would go out before the work
  assert.equal(count(svg, /class="mp-move"/g), 0);
  assert.match(svg, /2d before the work/);
  assert.match(svg, /class="mp-today"/);
  assert.match(svg, /<desc id="mp-d">10 milestones in 5 lanes/);
});

test('roadmap after moving Release 4.2: ghosts and arrows for everything that moved', () => {
  const { model, scenario } = demoModel('after');
  const highlight = scenario.whatIf.items.filter((i) => i.moved || i.change !== 'same').map((i) => i.id);
  const svg = renderRoadmap(model, { highlight });
  assertWellFormed(svg);
  assert.equal(count(svg, /class="mp-move"/g), 4); // release + support + docs + launch post
  assert.equal(count(svg, /mp-link-late/g), 0);
  assert.equal(count(svg, /mp-rowbg mp-flash/g), highlight.length);
  assert.match(svg, />\+7d</);
  assert.match(svg, />3d late</); // Acme
});

test('user text is escaped everywhere', () => {
  const { model } = demoModel('before');
  const evil = { ...model, milestones: model.milestones.map((m, i) => (i ? m : { ...m, title: '<script>alert(1)</script>', name: '<img src=x onerror=alert(1)>', customer: '"><b>' })) };
  for (const svg of [renderRoadmap(evil), renderSlipChart(evil)]) {
    assertWellFormed(svg);
    assert.ok(!svg.includes('<script>') && !svg.includes('<img'), 'raw markup leaked');
  }
});

test('slip chart draws one line per milestone with history', () => {
  const { model } = demoModel('after');
  const svg = renderSlipChart(model);
  assertWellFormed(svg);
  assert.equal(count(svg, /<polyline/g), 5);
  assert.match(svg, /Globex security review slipped the most: 20 days/);
  const empty = renderSlipChart({ ...model, history: [] });
  assert.match(empty, /Not enough history yet/);
});

test('what-if chart tints breaks and gains', () => {
  const { scenario } = demoModel('after');
  const svg = renderWhatIf(scenario.whatIf, { today: scenario.today });
  assertWellFormed(svg);
  assert.equal(count(svg, /mp-change-breaks/g), 1);
  assert.equal(count(svg, /mp-change-gains/g), 4);
  assert.match(svg, /AT RISK<\/text><\/g><text[^>]*>→<\/text>|ON TRACK/);
  assert.match(renderWhatIf(null), /Pick a milestone/);
});

test('native fallback timeline keeps lanes, depth and captions', () => {
  const { model } = demoModel('before');
  const t = buildTimeline(model.milestones, { today: model.today });
  assert.equal(t.rows.length, 10);
  const docs = t.rows.find((r) => r.title === 'Docs ready');
  assert.deepEqual([docs.depth, docs.lane, docs.label], [1, 'Product', '└ Docs ready · T−3']);
  assert.equal(docs.caption, 'Milestone 16 Dec · forecast 17 Dec · 1 day late');
  assert.equal(t.rows.find((r) => r.title === 'Acme Corp go-live').caption, 'Milestone 25 Dec · forecast 23 Dec · 2 days to spare');
});
