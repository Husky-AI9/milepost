// Teamwork Graph connector: pushes milestones into the graph as documents so Rovo Search
// and Chat can find them next to the Jira work they depend on.
import { graph } from '@forge/teamwork-graph';
import * as repo from '../db/repo.js';
import { getBaseUrl } from '../atlassian/jira.js';
import { milestoneToGraphObject } from '../lib/graphObject.js';

const CONNECTION_KEY = 'twg_connection_id';

export async function getConnectionId() {
  return repo.getSetting(CONNECTION_KEY);
}

export async function setConnectionId(id) {
  await repo.setSetting(CONNECTION_KEY, id);
}

/** Best effort: the graph is a mirror, never the source of truth. */
export async function pushToGraph(milestones) {
  const connectionId = await getConnectionId();
  const list = (milestones || []).filter(Boolean);
  if (!connectionId || !list.length) return { pushed: 0, skipped: !connectionId };
  const baseUrl = await getBaseUrl();
  const titles = new Map(list.map((m) => [m.id, m.title]));
  for (const m of list) {
    if (m.dependsOnId && !titles.has(m.dependsOnId)) {
      const parent = await repo.getMilestone(m.dependsOnId);
      if (parent) titles.set(parent.id, parent.title);
    }
  }
  let pushed = 0;
  for (let i = 0; i < list.length; i += 100) {
    const objects = list.slice(i, i + 100).map((m) => milestoneToGraphObject(m, { baseUrl, parentTitle: m.dependsOnId ? titles.get(m.dependsOnId) : null }));
    try {
      const res = await graph.setObjects({ objects, connectionId, properties: { source: 'milepost' } });
      pushed += res?.results?.accepted?.length || 0;
      for (const r of res?.results?.rejected || []) {
        console.warn('Teamwork Graph rejected', r.key?.entityId, JSON.stringify(r.errors));
      }
      if (!res?.success) console.warn('Teamwork Graph setObjects failed', res?.error);
    } catch (err) {
      console.warn('Teamwork Graph push failed', err.message);
    }
  }
  return { pushed };
}

export async function syncAll() {
  const all = await repo.listMilestones({ limit: 1000 });
  return pushToGraph(all);
}
