// Thin Jira REST client. Reads run as the app (triggers have no user); anything
// returned to a person is permission-checked as that user first.
import api, { route } from '@forge/api';
import { projectIssue, combineWithChildren, isIssueKey } from '../lib/engine.js';

export class JiraError extends Error {
  constructor(status, body) {
    super(`Jira responded ${status}: ${String(body).slice(0, 300)}`);
    this.status = status;
  }
}

async function call(asUser, path, options) {
  const client = asUser ? api.asUser() : api.asApp();
  const res = await client.requestJira(path, {
    ...options,
    headers: { Accept: 'application/json', ...(options?.body ? { 'Content-Type': 'application/json' } : {}), ...(options?.headers || {}) },
  });
  if (!res.ok) throw new JiraError(res.status, await res.text());
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

let sprintFieldId;
export async function getSprintFieldId() {
  if (sprintFieldId !== undefined) return sprintFieldId;
  try {
    const fields = await call(false, route`/rest/api/3/field`);
    const f = (fields || []).find((x) => x.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint');
    sprintFieldId = f ? f.id : null;
  } catch {
    sprintFieldId = null;
  }
  return sprintFieldId;
}

const FIELDS = ['summary', 'status', 'duedate', 'fixVersions', 'resolutiondate', 'statuscategorychangedate', 'issuetype', 'parent', 'project'];

async function fieldList() {
  const sf = await getSprintFieldId();
  return sf ? [...FIELDS, sf] : FIELDS;
}

export async function getIssue(key, { asUser = false } = {}) {
  const fields = (await fieldList()).join(',');
  return call(asUser, route`/rest/api/3/issue/${key}?fields=${fields}`);
}

export async function searchJql(jql, fields, maxResults = 100) {
  const issues = [];
  let nextPageToken;
  // Paginates with nextPageToken until `maxResults` issues are collected.
  do {
    const out = await call(false, route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify({ jql, fields, maxResults: Math.min(100, maxResults - issues.length), ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    issues.push(...(out?.issues || []));
    nextPageToken = out?.nextPageToken;
  } while (nextPageToken && issues.length < maxResults);
  return issues;
}

/**
 * Projection for an issue, folding in child work for epics/parents.
 * `memo` dedupes Jira calls within one invocation.
 */
export async function getProjection(key, memo = new Map()) {
  if (memo.has(key)) return memo.get(key);
  const promise = (async () => {
    if (!isIssueKey(key)) return null;
    let issue;
    try {
      issue = await getIssue(key);
    } catch (err) {
      if (err.status === 404) return { key, missing: true, done: false, projectedDate: null, dateSource: null, summary: `${key} (not found)` };
      throw err;
    }
    const sprintField = await getSprintFieldId();
    const projection = projectIssue(issue, { sprintFieldId: sprintField });
    if ((issue.fields?.issuetype?.hierarchyLevel ?? 0) >= 1) {
      const children = await searchJql(`parent = "${key}" ORDER BY duedate DESC`, await fieldList(), 100);
      return combineWithChildren(projection, children.map((c) => projectIssue(c, { sprintFieldId: sprintField })));
    }
    return projection;
  })();
  memo.set(key, promise);
  return promise;
}

/** True if the invoking user can browse at least one Jira project (used for milestones without linked work). Fails closed. */
export async function userIsJiraUser() {
  try {
    const out = await call(true, route`/rest/api/3/mypermissions?permissions=BROWSE_PROJECTS`);
    return !!out?.permissions?.BROWSE_PROJECTS?.havePermission;
  } catch {
    return false;
  }
}

/** True if the invoking user can see the issue. Fails closed. */
export async function userCanSeeIssue(key) {
  try {
    await call(true, route`/rest/api/3/issue/${key}?fields=summary`);
    return true;
  } catch {
    return false;
  }
}

export async function notifyUser(issueKey, accountId, subject, textBody, htmlBody) {
  await call(false, route`/rest/api/3/issue/${issueKey}/notify`, {
    method: 'POST',
    body: JSON.stringify({ subject, textBody, htmlBody, to: { users: [{ accountId }], reporter: false, assignee: false, watchers: false, voters: false } }),
  });
}

export async function getUserName(accountId) {
  if (!accountId) return null;
  try {
    const u = await call(false, route`/rest/api/3/user?accountId=${accountId}`);
    return u?.displayName || null;
  } catch {
    return null;
  }
}

export async function getBaseUrl() {
  try {
    const info = await call(false, route`/rest/api/3/serverInfo`);
    return info?.baseUrl || '';
  } catch {
    return '';
  }
}

export async function isSiteAdmin() {
  try {
    const out = await call(true, route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    return !!out?.permissions?.ADMINISTER?.havePermission;
  } catch {
    return false;
  }
}

// ---------- versions (release milestones) ----------

export async function getVersion(id) {
  return call(false, route`/rest/api/3/version/${String(id)}`);
}

export async function listVersions(projectKey) {
  const out = await call(false, route`/rest/api/3/project/${projectKey}/version?status=unreleased&orderBy=releaseDate&maxResults=50`);
  return out?.values || [];
}

export async function issueKeysInVersion(id) {
  const issues = await searchJql(`fixVersion = ${Number(id)} ORDER BY key`, ['summary'], 500);
  return issues.map((i) => i.key);
}

// ---------- used only by the demo seeder ----------

export async function getProject(projectKey) {
  return call(false, route`/rest/api/3/project/${projectKey}`);
}

export async function createVersion({ projectId, name, releaseDate }) {
  return call(false, route`/rest/api/3/version`, { method: 'POST', body: JSON.stringify({ projectId: Number(projectId), name, releaseDate }) });
}

export async function deleteVersion(id) {
  await call(false, route`/rest/api/3/version/${String(id)}`, { method: 'DELETE' });
}

export async function editIssue(key, fields) {
  await call(false, route`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields }) });
}

export async function getIssueTypes(projectKey) {
  const out = await call(false, route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  return out?.issueTypes || out?.values || [];
}

export async function createIssue(fields) {
  return call(false, route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
}

export async function transitionToDone(key) {
  const out = await call(false, route`/rest/api/3/issue/${key}/transitions`);
  const t = (out?.transitions || []).find((x) => x.to?.statusCategory?.key === 'done');
  if (!t) return false;
  await call(false, route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
  return true;
}

export async function deleteIssue(key) {
  await call(false, route`/rest/api/3/issue/${key}?deleteSubtasks=true`, { method: 'DELETE' });
}
