// Release milestones (decision D5): the date comes from a Jira version, and the linked work
// is the issues in that version. The Jira release date stays the only source of truth.
import * as repo from '../db/repo.js';
import * as jira from '../atlassian/jira.js';
import { toISODate, formatDate } from '../lib/dates.js';
import * as svc from './milestones.js';

export async function trackRelease({ versionId, team = 'Product', ownerAccountId, createdAt }, actor, opts = {}) {
  let v;
  try {
    v = await jira.getVersion(versionId);
  } catch (err) {
    if (err.status === 404) throw new svc.UserError('That Jira release was not found.');
    throw err;
  }
  if (!toISODate(v?.releaseDate)) throw new svc.UserError(`Give ${v?.name || 'that release'} a release date in Jira first.`);
  const existing = await repo.getMilestoneByVersion(String(v.id));
  if (existing) return existing;
  return svc.createMilestone({
    type: 'release',
    title: `Release ${v.name}`,
    dueDate: toISODate(v.releaseDate),
    versionId: String(v.id),
    team,
    issueKeys: opts.issueKeys || (await jira.issueKeysInVersion(v.id)),
    ownerAccountId: ownerAccountId || actor,
    sourceType: 'jira-version',
    sourceRef: `Jira release ${v.name}`,
    createdAt,
  }, actor, { skipIssueCheck: true, ...opts, issueKeys: undefined });
}

/** Returns null when the version isn't tracked, so the caller can fall back to recomputeOpen. */
export async function syncRelease(versionId, trigger) {
  const m = await repo.getMilestoneByVersion(String(versionId));
  if (!m) return null;
  let v = null;
  try {
    v = await jira.getVersion(versionId);
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  if (!v) return svc.dropMilestone(m.id, 'Release deleted in Jira');
  let cause = trigger;
  const date = toISODate(v.releaseDate);
  if (date && date !== m.dueDate) {
    await repo.updateMilestoneDate(m.id, date);
    cause = `Release ${v.name} moved ${formatDate(m.dueDate)} → ${formatDate(date)}`;
  }
  const keys = await jira.issueKeysInVersion(v.id);
  await repo.setLinks(m.id, keys);
  const result = await svc.recomputeMilestone(m.id, { trigger: cause }); // ripples to dependents
  await svc.recomputeForIssues(keys, cause); // customer milestones on that work
  return result;
}

/** Unreleased versions of a project, each flagged if Milepost already tracks it. */
export async function listReleases(projectKey) {
  const key = String(projectKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new svc.UserError('Enter a Jira project key, like PLAT.');
  const versions = await jira.listVersions(key);
  const out = [];
  for (const v of versions) {
    const tracked = await repo.getMilestoneByVersion(String(v.id));
    out.push({ id: String(v.id), name: v.name, releaseDate: toISODate(v.releaseDate), released: !!v.released, tracked: !!tracked, milestoneId: tracked?.id || null });
  }
  return out;
}
