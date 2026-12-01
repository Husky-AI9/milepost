// "What happens if <milestone> moves to <date>?" — pure, so the UI, Rovo and MCP all get
// the same answer. Dependents with an offset follow the move; for a release, work dated
// only by the Jira version moves with it; every affected milestone is re-evaluated.
import { toISODate, diffDays, formatDate } from './dates.js';
import { STATUS, SEVERITY, evaluateMilestone, dependentDate, pinFixVersion, slackDays, STATUS_LABEL } from './engine.js';

const get = (mapOrObj, id) => (mapOrObj instanceof Map ? mapOrObj.get(id) : mapOrObj?.[id]);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listNames = (items) => items.map((i) => i.title).join(', ');

/**
 * @param {object} p
 * @param {object} p.target            the milestone being moved
 * @param {string} p.newDate           ISO date
 * @param {object[]} [p.dependents]    its dependents, any depth (linked by dependsOnId)
 * @param {object[]} [p.related]       other milestones on the same work (e.g. customer milestones on a release's issues)
 * @param {Map|object} p.projectionsById  milestone id -> current projections of its linked work
 * @param {Map|object} [p.parentsById] milestone id -> milestone, for parents outside the moved set
 */
export function whatIfMove({ target, newDate, dependents = [], related = [], projectionsById = {}, parentsById = {}, today }) {
  const date = toISODate(newDate);
  if (!target || !date) throw new Error('whatIfMove needs a target milestone and a valid date.');
  const isRelease = target.milestoneType === 'release';
  const projections = (m) => {
    const p = get(projectionsById, m.id) || [];
    return isRelease ? pinFixVersion(p, date, { versionId: target.versionId }) : p;
  };
  const frozen = (m) => m.status === STATUS.KEPT || m.status === STATUS.CANCELLED;
  const after = new Map();
  const depth = new Map([[target.id, 0]]);
  const role = new Map([[target.id, 'target']]);

  const evaluate = (m, dueDate, parent) => {
    if (frozen(m)) return { ...m };
    const moved = { ...m, dueDate };
    const ev = evaluateMilestone(moved, projections(m), { parent, today });
    return { ...moved, status: ev.status, projectedDate: ev.projectedDate, statusReason: ev.reason };
  };

  const targetParent = target.dependsOnId ? get(parentsById, target.dependsOnId) || null : null;
  after.set(target.id, evaluate({ ...target }, date, targetParent));

  // Dependents, parents before children (max depth 3, like the live ripple).
  const byParent = new Map();
  for (const d of dependents) {
    if (!byParent.has(d.dependsOnId)) byParent.set(d.dependsOnId, []);
    byParent.get(d.dependsOnId).push(d);
  }
  const queue = [target.id];
  while (queue.length) {
    const pid = queue.shift();
    const parentAfter = after.get(pid);
    if ((depth.get(pid) || 0) >= 3) continue;
    for (const child of byParent.get(pid) || []) {
      if (after.has(child.id)) continue;
      const childDate = Number.isInteger(child.offsetDays) && !frozen(child)
        ? dependentDate(parentAfter.dueDate, child.offsetDays) : child.dueDate;
      after.set(child.id, evaluate(child, childDate, parentAfter));
      depth.set(child.id, (depth.get(pid) || 0) + 1);
      role.set(child.id, 'dependent');
      queue.push(child.id);
    }
  }

  for (const r of related) {
    if (after.has(r.id)) continue;
    const parent = r.dependsOnId ? after.get(r.dependsOnId) || get(parentsById, r.dependsOnId) || null : null;
    after.set(r.id, evaluate(r, r.dueDate, parent));
    depth.set(r.id, 0);
    role.set(r.id, 'related');
  }

  const originals = new Map([[target.id, target], ...dependents.map((d) => [d.id, d]), ...related.map((r) => [r.id, r])]);
  const items = [...after.values()].map((a) => {
    const b = originals.get(a.id);
    const before = { dueDate: b.dueDate, projectedDate: b.projectedDate || null, status: b.status, slack: slackDays(b, today) };
    const next = { dueDate: a.dueDate, projectedDate: a.projectedDate || null, status: a.status, slack: slackDays(a, today), reason: a.statusReason || null };
    const sevUp = (SEVERITY[next.status] ?? 0) > (SEVERITY[before.status] ?? 0);
    const sevDown = (SEVERITY[next.status] ?? 0) < (SEVERITY[before.status] ?? 0);
    const slackUp = before.slack !== null && next.slack !== null && next.slack > before.slack;
    const slackDown = before.slack !== null && next.slack !== null && next.slack < before.slack;
    let change = 'same';
    if (sevUp) change = 'breaks';
    else if (sevDown || slackUp) change = 'gains';
    else if (slackDown) change = 'tighter';
    return {
      id: a.id,
      title: a.title,
      type: a.milestoneType,
      team: a.team || null,
      customer: a.customer || null,
      role: role.get(a.id),
      depth: depth.get(a.id) || 0,
      offsetDays: Number.isInteger(a.offsetDays) ? a.offsetDays : null,
      before,
      after: next,
      moved: before.dueDate !== next.dueDate,
      movedDays: before.dueDate && next.dueDate ? diffDays(next.dueDate, before.dueDate) : 0,
      change,
      transition: before.status === next.status ? STATUS_LABEL[next.status] : `${STATUS_LABEL[before.status]} → ${STATUS_LABEL[next.status]}`,
    };
  });

  const breaks = items.filter((i) => i.change === 'breaks');
  const gains = items.filter((i) => i.change === 'gains');
  const tighter = items.filter((i) => i.change === 'tighter');
  const same = items.filter((i) => i.change === 'same');
  const movedDependents = items.filter((i) => i.role === 'dependent' && i.moved);
  const fromDate = target.dueDate;
  const parts = [
    breaks.length ? `breaks ${plural(breaks.length, 'milestone')} (${listNames(breaks)})` : 'breaks nothing',
    gains.length ? `gives ${plural(gains.length, 'milestone')} more room (${listNames(gains)})` : null,
    tighter.length ? `leaves ${plural(tighter.length, 'milestone')} with less room (${listNames(tighter)})` : null,
    movedDependents.length ? `moves ${plural(movedDependents.length, 'dependent milestone')} with it` : null,
  ].filter(Boolean);
  const summary = `Moving ${target.title} from ${formatDate(fromDate)} to ${formatDate(date)} ${parts.join(', ')}.`;

  return {
    target: { id: target.id, title: target.title, type: target.milestoneType, fromDate, toDate: date, movedDays: diffDays(date, fromDate) },
    newDate: date,
    items: items.sort((a, b) => {
      const rank = (i) => (i.role === 'target' ? 0 : i.role === 'dependent' ? 1 : 2);
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.role === 'dependent') return (a.depth - b.depth) || String(a.before.dueDate).localeCompare(String(b.before.dueDate));
      const sev = (i) => (i.change === 'breaks' ? 0 : i.change === 'gains' ? 1 : 2);
      return (sev(a) - sev(b)) || String(a.before.dueDate).localeCompare(String(b.before.dueDate));
    }),
    breaks,
    gains,
    tighter,
    same,
    summary,
  };
}
