// The Marketplace edition's manifest is generated from manifest.yml; it must not drift, and it
// must stay Jira only with read-only Jira scopes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { jiraManifest, PLACEHOLDER_ID } from '../scripts/make-jira-manifest.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('editions/jira/manifest.yml is up to date (npm run edition:jira)', () => {
  assert.equal(read('editions/jira/manifest.yml'), jiraManifest(read('manifest.yml')));
});

test('the Jira edition has no Confluence and no write access to Jira work', () => {
  const m = read('editions/jira/manifest.yml');
  assert.doesNotMatch(m, /^\s{2}confluence:/m);
  assert.doesNotMatch(m, /^\s{2}macro:/m);
  assert.doesNotMatch(m, /confluence-ui|macro-ui/);
  for (const scope of ['write:jira-work', 'manage:jira-project', 'read:page:confluence', 'write:page:confluence', 'read:space:confluence']) {
    assert.doesNotMatch(m, new RegExp(`- ${scope}\\n`), scope);
  }
  for (const scope of ['read:jira-work', 'read:jira-user', 'send:notification:jira', 'storage:app', 'report:personal-data']) {
    assert.match(m, new RegExp(`- ${scope}\\n`), scope);
  }
  assert.doesNotMatch(m, /compatibility:/);
  assert.match(m, new RegExp(`id: ${PLACEHOLDER_ID.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\n`));
  assert.doesNotMatch(m, /Initech|pageId/);
});

test('both editions report personal data weekly', () => {
  for (const p of ['manifest.yml', 'editions/jira/manifest.yml']) {
    const m = read(p);
    assert.match(m, /key: mp-privacy-report\n\s+function: privacy-report\n\s+interval: week\n/, p);
    assert.match(m, /key: privacy-report\n\s+handler: index\.privacyReport\n/, p);
  }
});

test('src/edition.js keeps EDITION on one line (scripts/marketplace.ps1 rewrites it)', () => {
  assert.match(read('src/edition.js'), /^export const EDITION = 'full';$/m);
});
