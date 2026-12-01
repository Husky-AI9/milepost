// Writes the demo chart models and a what-if result as JSON for the frame harness.
import { writeFileSync, mkdirSync } from 'node:fs';
import { demoModel, demoScenario } from '../fixtures/demo.mjs';
import { whatIfMove } from '../../src/lib/whatif.js';
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const before = demoModel('before');
const after = demoModel('after');
const s = demoScenario();
const rel = s.milestones.find((m) => m.id === 'rel');
const run = (days) => whatIfMove({
  target: rel, newDate: new Date(Date.UTC(2026, 11, 21 + days)).toISOString().slice(0, 10),
  dependents: s.milestones.filter((m) => m.dependsOnId === 'rel'),
  related: s.milestones.filter((m) => m.id !== 'rel' && m.dependsOnId !== 'rel' && (m.issueKeys || []).some((k) => rel.issueKeys.includes(k))),
  projectionsById: s.projectionsById, today: s.today,
});
writeFileSync(`${out}/data.json`, JSON.stringify({ before: before.model, after: after.model, whatIf: { 7: run(7), 14: run(14), [-7]: run(-7) } }));
console.log('data written');
