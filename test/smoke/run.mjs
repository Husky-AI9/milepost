// End-to-end smoke test of the backend against in-memory fakes of Forge SQL (SQLite),
// Jira, Confluence, Teamwork Graph and the resolver. No Atlassian site needed.
// Usage: npm run smoke   (Node 22.5+; node:sqlite is used for the fake database)
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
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
  cpSync(join(here, 'smoke.mjs'), join(dir, 'smoke.mjs'));
  for (const p of ['sql', 'api', 'resolver', 'teamwork-graph']) {
    const target = join(dir, 'node_modules', '@forge', p);
    mkdirSync(target, { recursive: true });
    cpSync(join(here, 'fakes', p, 'index.js'), join(target, 'index.js'));
    writeFileSync(join(target, 'package.json'), JSON.stringify({ name: `@forge/${p}`, type: 'module', main: 'index.js' }));
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  const r = spawnSync(process.execPath, ['--no-warnings', 'smoke.mjs'], { cwd: dir, stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
