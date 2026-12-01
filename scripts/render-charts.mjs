// Renders Milepost's charts from the demo scenario into docs/charts/*.svg (README images,
// Devpost screenshots). Pure Node, no dependencies:  npm run charts
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderRoadmap, renderSlipChart, renderWhatIf } from '../src/lib/charts/index.js';
import { demoModel, demoScenario } from '../test/fixtures/demo.mjs';
import { whatIfMove } from '../src/lib/whatif.js';
import { addDays } from '../src/lib/dates.js';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'charts');
mkdirSync(out, { recursive: true });
const D = process.argv[2] || '2026-11-30';

const before = demoModel('before', D);
const after = demoModel('after', D);
const s = demoScenario(D);
const rel = s.milestones.find((m) => m.id === 'rel');
const wi = whatIfMove({
  target: rel,
  newDate: addDays(D, 28),
  dependents: s.milestones.filter((m) => m.dependsOnId === 'rel'),
  related: s.milestones.filter((m) => m.id !== 'rel' && m.dependsOnId !== 'rel' && (m.issueKeys || []).some((k) => rel.issueKeys.includes(k))),
  projectionsById: s.projectionsById,
  today: D,
});

const files = {
  'roadmap.svg': renderRoadmap(before.model),
  'roadmap-after-move.svg': renderRoadmap(after.model, { highlight: after.scenario.whatIf.items.filter((i) => i.moved || i.change !== 'same').map((i) => i.id) }),
  'roadmap-by-type.svg': renderRoadmap(before.model, { groupBy: 'type' }),
  'roadmap-compact.svg': renderRoadmap(after.model, { compact: true, width: 900 }),
  'slip-chart.svg': renderSlipChart(after.model),
  'what-if.svg': renderWhatIf(wi, { today: D }),
};
for (const [name, svg] of Object.entries(files)) {
  writeFileSync(join(out, name), svg);
  console.log(`${name.padEnd(26)} ${(svg.length / 1024).toFixed(1)} KB`);
}
console.log(wi.summary);
