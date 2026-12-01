// Demo seed (plan §12). All dates are relative to the seed day D, so every status shows up
// whenever it's run. Runs in three short steps (each well under Forge's 25s resolver limit):
//   1. jira        – a Jira release "4.2", epics, a child story and team tasks
//   2. milestones  – the release milestone, its four dependents and five other milestones
//   3. finish      – five weeks of backfilled history, the Confluence plan page, a re-forecast
import * as repo from '../db/repo.js';
import * as jira from '../atlassian/jira.js';
import * as confluence from '../atlassian/confluence.js';
import { addDays, todayISO, formatDate } from '../lib/dates.js';
import { dependentDate } from '../lib/engine.js';
import { createMilestone, recomputeOpen, UserError } from './milestones.js';
import { trackRelease } from './releases.js';
import { syncAll } from './graph.js';

const STATE = 'demo_state';
const LABEL = 'milepost-demo';
export const DEFAULT_TEAM_OFFSETS = { Sales: -10, Support: -5, Docs: -3, Legal: -1, Marketing: 0 };

async function state() {
  return repo.getJsonSetting(STATE, null);
}

async function save(s) {
  await repo.setSetting(STATE, JSON.stringify(s));
  await repo.setSetting('demo_issue_keys', JSON.stringify(Object.values(s.issues || {})));
}

/** Creates an issue; if a field isn't on the project's create screen, retries without it and sets it by edit. */
async function createIssueResilient(fields, warnings) {
  const optional = ['fixVersions', 'duedate', 'parent', 'labels'];
  try {
    return (await jira.createIssue(fields)).key;
  } catch (err) {
    if (err.status !== 400) throw err;
    const base = Object.fromEntries(Object.entries(fields).filter(([k]) => !optional.includes(k)));
    const key = (await jira.createIssue(base)).key;
    for (const k of optional) {
      if (fields[k] === undefined) continue;
      try {
        await jira.editIssue(key, { [k]: fields[k] });
      } catch {
        warnings.push(`${key}: couldn't set ${k} (not on this project's screens).`);
      }
    }
    return key;
  }
}

export async function seedJira({ projectKey, versionId = null }, actor) {
  const key = String(projectKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new UserError('Enter a Jira project key, like PLAT.');
  const D = todayISO();
  const warnings = [];
  const project = await jira.getProject(key);
  const types = await jira.getIssueTypes(key);
  const epicType = types.find((t) => /^epic$/i.test(t.name)) || types.find((t) => !t.subtask);
  const storyType = types.find((t) => /^story$/i.test(t.name)) || types.find((t) => /^task$/i.test(t.name)) || types.find((t) => !t.subtask && t.id !== epicType?.id) || epicType;
  const taskType = types.find((t) => /^task$/i.test(t.name)) || storyType;
  if (!epicType) throw new UserError(`No usable issue type in ${key}.`);

  let version = null;
  let versionCreated = false;
  if (versionId) {
    version = await jira.getVersion(versionId);
  } else {
    for (const name of ['4.2', '4.2 (Milepost demo)', `4.2-${D.slice(5)}`]) {
      try {
        version = await jira.createVersion({ projectId: project.id, name, releaseDate: addDays(D, 21) });
        versionCreated = true;
        break;
      } catch (err) {
        if (err.status === 403 || err.status === 401) {
          throw new UserError(`Milepost couldn't create a Jira release in ${key} (that needs project admin rights). Create a release with a date in Jira and enter its id here instead.`);
        }
      }
    }
    if (!version) throw new UserError(`Couldn't create a release in ${key}. Create one in Jira and enter its id here instead.`);
  }
  const ver = [{ id: String(version.id) }];
  const supportDate = dependentDate(version.releaseDate || addDays(D, 21), -5);
  const docsDate = dependentDate(version.releaseDate || addDays(D, 21), -3);
  const make = (summary, type, extra = {}) => createIssueResilient({ project: { key }, issuetype: { id: type.id }, summary, labels: [LABEL], ...extra }, warnings);

  const issues = {};
  issues.sso = await make('SSO (SAML) login', epicType, { fixVersions: ver });
  issues.ssoStory = await make('SAML assertion signing', storyType, { parent: { key: issues.sso }, duedate: addDays(D, 23) });
  issues.sfdc = await make('Salesforce sync v2', epicType, { fixVersions: ver, duedate: addDays(D, 10) });
  issues.audit = await make('Audit log export', epicType, { duedate: addDays(D, 45) });
  issues.soc2 = await make('SOC 2 evidence collection', epicType, { duedate: addDays(D, 35) });
  issues.sales = await make('Sales enablement deck', taskType);
  issues.support = await make('SSO help article', taskType, { duedate: addDays(supportDate, -3) });
  issues.docs = await make('SSO admin guide', taskType, { duedate: addDays(docsDate, 1) });
  issues.marketing = await make('Launch blog post', taskType, { duedate: addDays(D, 18) });
  issues.events = await make('Trade show booth logistics', taskType);
  for (const k of ['sales', 'events']) {
    if (!(await jira.transitionToDone(issues[k]))) warnings.push(`${issues[k]}: no transition to Done found.`);
  }
  await save({ D, projectKey: key, versionId: String(version.id), versionName: version.name, versionCreated, issues, milestones: {}, warnings });
  return { step: 'jira', version: { id: String(version.id), name: version.name, created: versionCreated }, issues, warnings };
}

export async function seedMilestones(actor) {
  const s = await state();
  if (!s?.issues) throw new UserError('Run the first seed step first.');
  const { D, issues } = s;
  const memo = new Map();
  const opts = { memo, skipGraph: true, skipHistory: true, skipIssueCheck: true };
  const ids = {};
  const rel = await trackRelease({ versionId: s.versionId, team: 'Product', ownerAccountId: actor, createdAt: `${addDays(D, -35)} 09:00:00` }, actor, { ...opts, issueKeys: [issues.sso, issues.sfdc] });
  ids.release = rel.id;
  const dep = (title, team, offsetDays, timing, key) => createMilestone({
    title, type: 'launch', team, dependsOnId: rel.id, offsetDays, timing, issueKeys: [key], ownerAccountId: actor, createdAt: `${addDays(D, -21)} 09:00:00`,
    sourceRef: 'Milepost demo',
  }, actor, opts);
  ids.sales = (await dep('Sales enablement', 'Sales', -10, 'by', issues.sales)).id;
  ids.support = (await dep('Support ready', 'Support', -5, 'by', issues.support)).id;
  ids.docs = (await dep('Docs ready', 'Docs', -3, 'by', issues.docs)).id;
  ids.post = (await dep('Launch post', 'Marketing', 0, 'not_before', issues.marketing)).id;
  const one = (input, created = -35) => createMilestone({ ownerAccountId: actor, createdAt: `${addDays(D, created)} 09:00:00`, sourceRef: 'Milepost demo', ...input }, actor, opts);
  ids.acme = (await one({ title: 'Acme Corp go-live', type: 'customer', team: 'Customer Success', customer: 'Acme Corp', value: 400000, valueNote: 'Renewal', renewalDate: addDays(D, 60), dueDate: addDays(D, 25), issueKeys: [issues.sso] })).id;
  ids.initech = (await one({ title: 'Initech go-live', type: 'customer', team: 'Customer Success', customer: 'Initech', value: 250000, dueDate: addDays(D, 14), issueKeys: [issues.sfdc] })).id;
  ids.globex = (await one({ title: 'Globex security review', type: 'contract', team: 'Legal', customer: 'Globex', value: 120000, dueDate: addDays(D, 30), issueKeys: [issues.audit] })).id;
  ids.soc2 = (await one({ title: 'SOC 2 fieldwork', type: 'audit', team: 'Compliance', dueDate: addDays(D, 40), issueKeys: [issues.soc2] })).id;
  ids.booth = (await one({ title: 'Trade show booth', type: 'event', team: 'Marketing', dueDate: addDays(D, 10), issueKeys: [issues.events] }, -28)).id;
  await save({ ...s, milestones: ids });
  return { step: 'milestones', milestones: Object.keys(ids).length };
}

// Weekly slack (days to spare) for D−35 … D−7, from the plan's table. Today's real row comes from the re-forecast.
const BACKFILL = { release: [6, 6, 3, 3, -1], acme: [9, 7, 7, 4, 2], globex: [5, 2, 0, -6, -12], soc2: [6, 6, 5, 6, 5], initech: [6, 5, 5, 4, 4] };

function planPage(D, versionName) {
  const d = (n) => formatDate(addDays(D, n));
  return `<h2>Q1 launch plan</h2>
<p>Release ${versionName} ships single sign-on (SAML) and Salesforce sync v2. This page is the plan of record for launch readiness.</p>
<h3>Readiness</h3>
<ul>
<li>Support will publish the SSO help article by ${d(16)}.</li>
<li>Legal signs off the DPA update before the ${versionName} launch.</li>
<li>Docs will update the SSO admin guide by ${d(18)}.</li>
<li>Marketing will send the launch email on ${d(21)}.</li>
</ul>
<h3>Customers</h3>
<ul>
<li>We promised Initech the Salesforce sync go-live by ${d(14)}.</li>
<li>Acme Corp asked about mobile push notifications; no date was given.</li>
</ul>
<p>Next review in two weeks.</p>`;
}

export async function seedFinish({ spaceKey = null }) {
  const s = await state();
  if (!s?.milestones?.release) throw new UserError('Run the earlier seed steps first.');
  const { D } = s;
  for (const [name, slacks] of Object.entries(BACKFILL)) {
    const m = await repo.getMilestone(s.milestones[name]);
    if (!m) continue;
    for (let i = 0; i < slacks.length; i += 1) {
      await repo.upsertHistory({
        milestoneId: m.id, snapDay: addDays(D, -35 + 7 * i), milestoneDate: m.baselineDate, forecastDate: addDays(m.baselineDate, -slacks[i]),
        slackDays: slacks[i], status: slacks[i] < 0 ? 'at_risk' : 'on_track', cause: 'Weekly check (demo history)',
      });
    }
  }
  let page = null;
  if (spaceKey) {
    try {
      page = await confluence.createPage(String(spaceKey).trim(), `Q1 launch plan (Milepost demo, ${formatDate(D)})`, planPage(D, s.versionName || '4.2'));
    } catch (err) {
      page = { error: err.message };
    }
  }
  await recomputeOpen('Demo seed');
  await syncAll();
  if (!(await repo.getSetting('team_offsets'))) await repo.setSetting('team_offsets', JSON.stringify(DEFAULT_TEAM_OFFSETS));
  const all = await repo.listMilestones({ limit: 100 });
  await save({ ...s, page });
  return {
    step: 'finish',
    page,
    warnings: s.warnings || [],
    version: { id: s.versionId, name: s.versionName },
    issues: s.issues,
    milestones: all.map((m) => ({ title: m.title, status: m.status, dueDate: m.dueDate, projectedDate: m.projectedDate })),
  };
}

export async function resetDemo({ deleteDemoIssues }) {
  const s = await state();
  const keys = JSON.parse((await repo.getSetting('demo_issue_keys')) || '[]');
  let deleted = 0;
  let versionDeleted = false;
  if (deleteDemoIssues) {
    for (const k of keys) {
      try {
        await jira.deleteIssue(k);
        deleted += 1;
      } catch (err) {
        console.warn(`Could not delete ${k}`, err.message);
      }
    }
    if (s?.versionCreated && s.versionId) {
      try {
        await jira.deleteVersion(s.versionId);
        versionDeleted = true;
      } catch (err) {
        console.warn('Could not delete the demo release', err.message);
      }
    }
  }
  const keep = {};
  for (const k of ['twg_connection_id', 'team_offsets']) keep[k] = await repo.getSetting(k);
  await repo.deleteAllAppData();
  for (const [k, v] of Object.entries(keep)) if (v) await repo.setSetting(k, v);
  if (!deleteDemoIssues) await repo.setSetting('demo_issue_keys', JSON.stringify(keys));
  return { deletedIssues: deleted, versionDeleted };
}
