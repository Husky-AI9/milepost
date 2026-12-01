// Smoke test of "Milepost for Jira", the Marketplace edition (src/edition.js says 'jira'), against
// the same in-memory fakes. No demo seed and no Confluence: the Jira work is set up directly in the
// fake Jira, and milestones are added the way a customer would (track a release, add milestones).
import assert from 'node:assert/strict';
import { state } from '@forge/api';
import { handler as R } from './src/handlers/resolvers.js';
import * as T from './src/handlers/triggers.js';
import * as A from './src/handlers/actions.js';
import { onGraphConnectionChange } from './src/handlers/graph.js';
import * as repo from './src/db/repo.js';
import { seedJira } from './src/services/seed.js';
import { EDITION, HAS_CONFLUENCE, CAN_SEED_DEMO } from './src/edition.js';
import { todayISO, addDays } from './src/lib/dates.js';
import { dependentDate } from './src/lib/engine.js';

const ME = 'acc-dana';
const JIRA = { accountId: ME, extension: { type: 'jira:globalPage' } };
const D = todayISO();
const ok = (msg) => console.log(`  ✓ ${msg}`);
const section = (msg) => console.log(`\n${msg}`);
async function call(name, payload = {}, context = JIRA) {
  const res = await R[name]({ payload, context });
  if (!res.ok) throw new Error(`${name} failed: ${res.error}`);
  return res.data;
}
async function callError(name, payload = {}, context = JIRA) {
  const res = await R[name]({ payload, context });
  assert.equal(res.ok, false, `${name} should have failed`);
  return res.error;
}
const byTitle = async () => Object.fromEntries((await repo.listMilestones({ limit: 200 })).map((m) => [m.title, m]));

section('Milepost for Jira: edition, install');
assert.equal(EDITION, 'jira');
assert.equal(HAS_CONFLUENCE, false);
assert.equal(CAN_SEED_DEMO, false);
await T.onLifecycle();
await onGraphConnectionChange({ action: 'CREATED', connectionId: 'conn-1' });
assert.match(await callError('seedStep', { step: 'jira', projectKey: 'PLAT' }), /not part of this edition/);
ok('installed; the demo seed is refused');

// Jira work a customer already has (made directly in the fake Jira).
const { version, issues: I } = await seedJira({ projectKey: 'PLAT' }, ME);
const vid = version.id;

section('Track a release and add milestones');
const release = await call('trackRelease', { versionId: vid, team: 'Product' });
assert.equal(release.title, 'Release 4.2');
const support = await call('logMilestone', { title: 'Support ready', type: 'launch', team: 'Support', dependsOnId: release.id, offsetDays: -5, issueKeys: I.support });
const acme = await call('logMilestone', { title: 'Acme Corp go-live', type: 'customer', for: 'Acme Corp', team: 'Customer Success', dueDate: addDays(D, 26), issueKeys: I.sso, value: '400k' });
let M = await byTitle();
assert.equal(M['Support ready'].dueDate, dependentDate(addDays(D, 21), -5));
assert.equal(M['Acme Corp go-live'].status, 'on_track');
ok(`release tracked; Support ready at T−5; Acme Corp go-live ${M['Acme Corp go-live'].status}`);

section('Move the release a week later');
state.versions[vid].releaseDate = addDays(D, 28);
await T.onPlanChanged({ eventType: 'avi:jira:updated:version', version: { id: vid, name: '4.2' } });
M = await byTitle();
assert.equal(M['Release 4.2'].dueDate, addDays(D, 28));
assert.equal(M['Support ready'].dueDate, dependentDate(addDays(D, 28), -5));
assert.equal(M['Acme Corp go-live'].status, 'at_risk');
const page = await call('getPage', {});
const acmeAlert = page.alerts.find((a) => a.milestoneId === acme.id);
assert.ok(acmeAlert && /Dana PM\s*$/.test(acmeAlert.draftBody || ''), 'alert draft signed when shown');
assert.ok(state.notifications.some((n) => /Acme Corp go-live/.test(n.subject)), 'owner emailed');
ok('dependents ripple, Acme turns At risk, owner emailed, draft signed when shown');

section('Rovo actions without Confluence');
const sg = await A.suggestMilestonesAction({ pageId: '12345', text: 'Support will publish the SSO help article by 17 Dec 2026.' });
assert.ok(!sg.error, sg.error);
assert.ok(sg.suggestions.length >= 1);
const noText = await A.suggestMilestonesAction({ pageId: '12345' });
assert.match(noText.error, /Paste the plan or meeting notes/);
const why = await A.whyDidItMoveAction({ milestone: 'Acme' });
assert.match(why.causes[0].text, /Release 4\.2 moved/);
ok('suggestions come from pasted notes (a page id is ignored); why-did-it-move works');

section('Personal data and reset');
state.closedAccounts = [ME];
const pr = await T.privacyReport();
assert.equal(pr.closed, 1);
assert.equal((await repo.storedAccounts()).length, 0);
state.closedAccounts = [];
const writesBefore = state.calls.length;
const reset = await call('resetDemo', { deleteDemoIssues: true });
assert.equal(reset.deletedIssues, 0);
assert.equal(reset.versionDeleted, false);
assert.ok(state.versions[vid], 'the release is untouched');
assert.ok(state.issues[I.sso], 'issues are untouched');
assert.ok(!state.calls.slice(writesBefore).some((c) => /DELETE/.test(JSON.stringify(c))), 'no Jira deletes');
assert.equal((await repo.listMilestones({ limit: 10 })).length, 0);
ok('closed account erased; reset clears Milepost data and never touches Jira');

console.log('\nJira edition smoke test passed.');
