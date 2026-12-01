// End-to-end smoke test of the backend against in-memory fakes of Forge SQL (SQLite),
// Jira, Confluence, Teamwork Graph and the resolver. No Atlassian site needed.
// Usage: npm run smoke   (Node 22.5+; node:sqlite is used for the fake database)
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

try {
  await import('node:sqlite');
} catch {
  console.log('Smoke test skipped: it needs node:sqlite (Node 22.13 or newer). Unit tests still ran.');
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'mp-smoke-'));
try {
  cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true });
  // Which edition to test: `node test/smoke/run.mjs jira`, or whatever src/edition.js says.
  const editionFile = join(dir, 'src', 'edition.js');
  const editionSrc = readFileSync(editionFile, 'utf8');
  const edition = process.argv[2] || (/^export const EDITION = 'jira';$/m.test(editionSrc) ? 'jira' : 'full');
  if (edition === 'jira') writeFileSync(editionFile, editionSrc.replace(/^export const EDITION = '[a-z]+';$/m, "export const EDITION = 'jira';"));
  var script = edition === 'jira' ? 'smoke-jira.mjs' : 'smoke.mjs';
  cpSync(join(here, script), join(dir, script));
  for (const p of ['sql', 'api', 'resolver', 'teamwork-graph']) {
    const target = join(dir, 'node_modules', '@forge', p);
    mkdirSync(target, { recursive: true });
    cpSync(join(here, 'fakes', p, 'index.js'), join(target, 'index.js'));
    writeFileSync(join(target, 'package.json'), JSON.stringify({ name: `@forge/${p}`, type: 'module', main: 'index.js' }));
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  const r = spawnSync(process.execPath, ['--no-warnings', script], { cwd: dir, stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
