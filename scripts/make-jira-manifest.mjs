// Writes editions/jira/manifest.yml, the manifest of "Milepost for Jira" (the Marketplace edition),
// from manifest.yml. Usage: npm run edition:jira
//
// The Marketplace edition is Jira only: no Confluence modules or scopes (Forge apps for more than
// one Atlassian app can only be listed as paid apps), and no demo seed, so the Jira scopes are
// read-only plus notifications. scripts/marketplace.ps1 builds that edition from the same source.
// Each edit below checks that the text it expects is there, so a manifest change can't slip by.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PLACEHOLDER_ID = 'ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000';

function cut(s, from, to, replacement = '') {
  const a = s.indexOf(from);
  if (a < 0) throw new Error(`manifest.yml: can't find ${JSON.stringify(from.slice(0, 60))}`);
  const b = s.indexOf(to, a + from.length);
  if (b < 0) throw new Error(`manifest.yml: can't find ${JSON.stringify(to.slice(0, 60))} after ${JSON.stringify(from.slice(0, 40))}`);
  return s.slice(0, a) + replacement + s.slice(b);
}
function replace(s, from, to) {
  if (!s.includes(from)) throw new Error(`manifest.yml: can't find ${JSON.stringify(from.slice(0, 60))}`);
  return s.replace(from, to);
}

export function jiraManifest(src) {
  let s = src.replace(/\r\n/g, '\n');
  s = replace(s, '# Milepost — Codegeist 2026 (Apps for Business Teams)\n# Milestones for Jira that forecast themselves.\n',
    '# Milepost for Jira: the Marketplace edition. Milestones for Jira that forecast themselves.\n'
    + '# Generated from manifest.yml by scripts/make-jira-manifest.mjs (npm run edition:jira). Edit manifest.yml, not this file.\n');
  // Confluence modules
  s = cut(s, '  # ---------------------------------------------------------------- Confluence (optional product)\n',
    '  # ---------------------------------------------------------------- Forecast engine\n');
  // Conversation starters without the demo's names
  s = cut(s, '      conversationStarters:\n', '      actions:\n',
    '      conversationStarters:\n'
    + '        - Which milestones are at risk this quarter?\n'
    + '        - Why did our next release move?\n'
    + '        - What if we move the next release a week?\n'
    + "        - Draft this week's stakeholder update.\n");
  // Suggestions come from pasted notes only
  s = cut(s, '    - key: suggest-milestones\n', '\n  # ---------------------------------------------------------------- MCP',
    '    - key: suggest-milestones\n'
    + '      name: Suggest milestones\n'
    + '      function: act-suggest\n'
    + '      actionVerb: CREATE\n'
    + '      description: |\n'
    + '        Scans pasted plan or meeting notes for dated commitments like "Support will publish the help article by\n'
    + '        16 Dec" or "before the 4.2 launch" and creates suggestions. Suggestions are never added automatically; a\n'
    + '        person confirms each one in Milepost.\n'
    + '      inputs:\n'
    + '        text:\n'
    + '          title: Notes text\n'
    + '          type: string\n'
    + '          required: true\n'
    + '          description: The plan or meeting notes to scan.\n');
  // Resources only the Confluence modules use
  s = replace(s, '  - key: confluence-ui\n    path: src/frontend/confluence.jsx\n', '');
  s = replace(s, '  - key: macro-ui\n    path: src/frontend/macro.jsx\n', '');
  // Scopes: read-only Jira (no demo seed), no Confluence
  s = replace(s, '    - write:jira-work\n', '');
  s = replace(s, '    # Creating and deleting the demo release (POST/DELETE /rest/api/3/version) needs project admin.\n    - manage:jira-project\n', '');
  for (const scope of ['read:page:confluence', 'write:page:confluence', 'read:space:confluence']) s = replace(s, `    - ${scope}\n`, '');
  // A new app: scripts/marketplace.ps1 registers it on first run and keeps its id afterwards
  s = s.replace(/  id: ari:cloud:ecosystem::app\/[0-9a-f-]{36}\n/, `  id: ${PLACEHOLDER_ID}\n`);
  if (!s.includes(`  id: ${PLACEHOLDER_ID}\n`)) throw new Error("manifest.yml: can't find app.id");
  // Jira only
  s = replace(s, '  compatibility:\n    jira:\n      required: true\n    confluence:\n      required: false\n', '');
  // Its own short tag, so its tools aren't confused with the Codegeist app's on a site that has both.
  s = replace(s, '    tag: milepost\n', '    tag: mpjira\n');
  return s;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(root, 'editions', 'jira', 'manifest.yml');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, jiraManifest(readFileSync(join(root, 'manifest.yml'), 'utf8')));
  console.log(`wrote ${out}`);
}
