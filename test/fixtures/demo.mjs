// The plan's §12 demo scenario as pure data, with every status computed by the real engine.
// Used by the chart tests, the README chart previews (npm run charts) and the frame dev page.
import { addDays, diffDays, toISODate } from '../../src/lib/dates.js';
import { projectIssue, combineWithChildren, evaluateMilestone, pinFixVersion, dependentDate, slackDays } from '../../src/lib/engine.js';
import { buildChartModel } from '../../src/lib/history.js';
import { whatIfMove } from '../../src/lib/whatif.js';

const OPEN = { name: 'To Do', statusCategory: { key: 'new' } };
const DONE = { name: 'Done', statusCategory: { key: 'done' } };
const iss = (key, fields, epic = false) => ({ key, fields: { summary: key, status: OPEN, issuetype: { name: epic ? 'Epic' : 'Task', hierarchyLevel: epic ? 1 : 0 }, ...fields } });
const doneIss = (key, day) => iss(key, { status: DONE, resolutiondate: `${day}T10:00:00.000+0000` });

export function demoScenario(D = '2026-11-30', { versionDate = addDays(D, 21) } = {}) {
  const V = '10042';
  const ver = [{ id: V, name: '4.2', releaseDate: versionDate }];
  const sso = combineWithChildren(projectIssue(iss('PLAT-1', { fixVersions: ver }, true)), [projectIssue(iss('PLAT-7', { duedate: addDays(D, 23) }))]);
  const sfdc = projectIssue(iss('PLAT-2', { duedate: addDays(D, 10), fixVersions: ver }, true));
  const audit = projectIssue(iss('PLAT-3', { duedate: addDays(D, 45) }, true));
  const soc2 = projectIssue(iss('PLAT-4', { duedate: addDays(D, 35) }, true));
  const rel = { id: 'rel', title: 'Release 4.2', milestoneType: 'release', team: 'Product', versionId: V, dueDate: versionDate, baselineDate: addDays(D, 21), issueKeys: ['PLAT-1', 'PLAT-2'], createdAt: `${addDays(D, -35)} 09:00:00` };
  const dep = (id, title, team, offsetDays, timing, extra) => ({
    id, title, milestoneType: 'launch', team, dependsOnId: 'rel', offsetDays, timing,
    dueDate: dependentDate(rel.dueDate, offsetDays), baselineDate: dependentDate(addDays(D, 21), offsetDays), createdAt: `${addDays(D, -21)} 09:00:00`, ...extra,
  });
  const supportDate = dependentDate(addDays(D, 21), -5);
  const docsDate = dependentDate(addDays(D, 21), -3);
  const list = [
    rel,
    dep('sales', 'Sales enablement', 'Sales', -10, 'by', { issueKeys: ['SAL-1'] }),
    dep('support', 'Support ready', 'Support', -5, 'by', { issueKeys: ['SUP-1'] }),
    dep('docs', 'Docs ready', 'Docs', -3, 'by', { issueKeys: ['DOC-1'] }),
    dep('post', 'Launch post', 'Marketing', 0, 'not_before', { issueKeys: ['MKT-1'] }),
    { id: 'acme', title: 'Acme Corp go-live', milestoneType: 'customer', team: 'Customer Success', customer: 'Acme Corp', value: 400000, dueDate: addDays(D, 25), baselineDate: addDays(D, 25), issueKeys: ['PLAT-1'], createdAt: `${addDays(D, -35)} 09:00:00` },
    { id: 'initech', title: 'Initech go-live', milestoneType: 'customer', team: 'Customer Success', customer: 'Initech', value: 250000, dueDate: addDays(D, 14), baselineDate: addDays(D, 14), issueKeys: ['PLAT-2'], createdAt: `${addDays(D, -35)} 09:00:00` },
    { id: 'globex', title: 'Globex security review', milestoneType: 'contract', team: 'Legal', customer: 'Globex', value: 120000, dueDate: addDays(D, 30), baselineDate: addDays(D, 30), issueKeys: ['PLAT-3'], createdAt: `${addDays(D, -35)} 09:00:00` },
    { id: 'soc2', title: 'SOC 2 fieldwork', milestoneType: 'audit', team: 'Compliance', dueDate: addDays(D, 40), baselineDate: addDays(D, 40), issueKeys: ['PLAT-4'], createdAt: `${addDays(D, -35)} 09:00:00` },
    { id: 'booth', title: 'Trade show booth', milestoneType: 'event', team: 'Marketing', dueDate: addDays(D, 10), baselineDate: addDays(D, 10), issueKeys: ['EVT-1'], createdAt: `${addDays(D, -28)} 09:00:00` },
  ];
  const projectionsById = {
    rel: [sso, sfdc],
    sales: [projectIssue(doneIss('SAL-1', addDays(D, -3)))],
    support: [projectIssue(iss('SUP-1', { duedate: addDays(supportDate, -3) }))],
    docs: [projectIssue(iss('DOC-1', { duedate: addDays(docsDate, 1) }))],
    post: [projectIssue(iss('MKT-1', { duedate: addDays(D, 18) }))],
    acme: [sso],
    initech: [sfdc],
    globex: [audit],
    soc2: [soc2],
    booth: [projectIssue(doneIss('EVT-1', addDays(D, -2)))],
  };
  // Evaluate parents first so a not_before dependent sees its parent's forecast.
  const byId = new Map();
  for (const m of list) {
    const parent = m.dependsOnId ? byId.get(m.dependsOnId) : null;
    const proj = m.milestoneType === 'release' ? pinFixVersion(projectionsById[m.id], m.dueDate, { versionId: m.versionId }) : projectionsById[m.id];
    const ev = evaluateMilestone({ ...m, status: 'on_track' }, proj, { parent, today: D });
    byId.set(m.id, { ...m, status: ev.status, projectedDate: ev.projectedDate, statusReason: ev.reason });
  }
  const milestones = [...byId.values()];

  // History backfill from the plan's table (D−35 … D−7), then today's real row.
  const table = { rel: [6, 6, 3, 3, -1], acme: [9, 7, 7, 4, 2], globex: [5, 2, 0, -6, -12], soc2: [6, 6, 5, 6, 5], initech: [6, 5, 5, 4, 4] };
  const history = [];
  for (const [id, slacks] of Object.entries(table)) {
    const m = byId.get(id);
    slacks.forEach((s, i) => history.push({
      milestoneId: id, snapDay: addDays(D, -35 + 7 * i), milestoneDate: m.baselineDate, forecastDate: addDays(m.baselineDate, -s),
      slackDays: s, status: s < 0 ? 'at_risk' : 'on_track', cause: 'Demo history',
    }));
  }
  for (const m of milestones) {
    history.push({ milestoneId: m.id, snapDay: D, milestoneDate: m.dueDate, forecastDate: m.projectedDate, slackDays: slackDays(m, D), status: m.status, cause: null });
  }
  return { today: D, milestones, history, projectionsById, versionId: V };
}

/** The live beat: Release 4.2 moves from D+21 to D+28 in Jira. */
export function demoAfterMove(D = '2026-11-30') {
  const before = demoScenario(D);
  const rel = before.milestones.find((m) => m.id === 'rel');
  const result = whatIfMove({
    target: rel,
    newDate: addDays(D, 28),
    dependents: before.milestones.filter((m) => m.dependsOnId === 'rel'),
    related: before.milestones.filter((m) => m.id !== 'rel' && m.dependsOnId !== 'rel' && (m.issueKeys || []).some((k) => rel.issueKeys.includes(k))),
    projectionsById: before.projectionsById,
    today: D,
  });
  const after = new Map(result.items.map((i) => [i.id, i]));
  const milestones = before.milestones.map((m) => {
    const it = after.get(m.id);
    return it ? { ...m, dueDate: it.after.dueDate, projectedDate: it.after.projectedDate, status: it.after.status, statusReason: it.after.reason || m.statusReason } : m;
  });
  const history = before.history.filter((h) => h.snapDay !== D).concat(milestones.map((m) => ({
    milestoneId: m.id, snapDay: D, milestoneDate: m.dueDate, forecastDate: m.projectedDate, slackDays: slackDays(m, D), status: m.status,
    cause: after.get(m.id) ? 'Release 4.2 moved 21 Dec → 28 Dec' : null,
  })));
  return { ...before, milestones, history, whatIf: result };
}

export const demoModel = (state = 'before', D = '2026-11-30') => {
  const s = state === 'after' ? demoAfterMove(D) : demoScenario(D);
  return { model: buildChartModel(s.milestones, s.history, { today: D, weeks: 6 }), scenario: s };
};

export const daysBetween = (a, b) => diffDays(toISODate(a), toISODate(b));
