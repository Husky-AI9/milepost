// In-memory Jira + Confluence, good enough to drive every REST call Milepost makes:
// issues (with epics, children and fix versions), versions, projects, search with
// nextPageToken paging, transitions, notifications, permissions and Confluence pages.
export const state = {
  issues: {},
  versions: {},
  projects: { PLAT: { id: '10000', key: 'PLAT', name: 'Platform' } },
  spaces: { LAUNCH: { id: '500', key: 'LAUNCH' } },
  pages: {},
  next: 1,
  nextVersion: 10001,
  nextPage: 9001,
  notifications: [],
  calls: [],
  isAdmin: true,
  // personal data reporting: what was reported, and which accounts Atlassian says are closed
  privacyReports: [],
  closedAccounts: [],
  updatedAccounts: [],
  isJiraUser: true,
  userCanSee: () => true,
  types: [
    { id: '10000', name: 'Epic', subtask: false, hierarchyLevel: 1 },
    { id: '10001', name: 'Story', subtask: false, hierarchyLevel: 0 },
    { id: '10002', name: 'Task', subtask: false, hierarchyLevel: 0 },
    { id: '10003', name: 'Subtask', subtask: true, hierarchyLevel: -1 },
  ],
};

export function route(strings, ...vals) {
  return strings.reduce((a, s, i) => a + s + (i < vals.length ? encodeURIComponent(vals[i]) : ''), '');
}

const reply = (status, body) => ({
  ok: status < 400,
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
  json: async () => body,
});
const SPRINT = 'customfield_10020';

/** What Jira returns for an issue: fix versions expanded from the live version records. */
export function viewIssue(i) {
  const f = i.fields;
  return {
    key: i.key,
    fields: {
      summary: f.summary,
      status: f.status,
      duedate: f.duedate || null,
      resolutiondate: f.resolutiondate || null,
      issuetype: { name: f.type.name, hierarchyLevel: f.type.hierarchyLevel },
      ...(f.parent ? { parent: { key: f.parent } } : {}),
      project: { key: f.project },
      labels: f.labels || [],
      fixVersions: (f.fixVersions || []).map((id) => state.versions[id]).filter(Boolean)
        .map((v) => ({ id: v.id, name: v.name, releaseDate: v.releaseDate, released: !!v.released })),
      [SPRINT]: f.sprints || null,
    },
  };
}

function setFields(issue, fields) {
  const f = issue.fields;
  if ('summary' in fields) f.summary = fields.summary;
  if ('duedate' in fields) f.duedate = fields.duedate || null;
  if ('labels' in fields) f.labels = fields.labels || [];
  if ('parent' in fields) f.parent = fields.parent?.key || null;
  if ('fixVersions' in fields) f.fixVersions = (fields.fixVersions || []).map((v) => String(v.id));
}

function search(body) {
  const jql = String(body.jql || '');
  let list = Object.values(state.issues);
  const parent = (jql.match(/parent = "([^"]+)"/) || [])[1];
  const version = (jql.match(/fixVersion = (\d+)/) || [])[1];
  if (parent) list = list.filter((i) => i.fields.parent === parent);
  else if (version) list = list.filter((i) => (i.fields.fixVersions || []).includes(version));
  else list = [];
  list.sort((a, b) => (a.key < b.key ? -1 : 1));
  // Small pages, so the app's nextPageToken loop is exercised.
  const start = Number(body.nextPageToken || 0);
  const size = Math.min(Number(body.maxResults) || 50, 2);
  const page = list.slice(start, start + size).map(viewIssue);
  return { issues: page, ...(start + size < list.length ? { nextPageToken: String(start + size) } : {}) };
}

function jira(asUser) {
  return async (path, opts = {}) => {
    const url = new URL(path, 'https://x.atlassian.net');
    const p = decodeURIComponent(url.pathname);
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    state.calls.push(`${asUser ? 'user' : 'app'} ${method} ${p}`);
    let m;
    if (p === '/rest/api/3/field') return reply(200, [{ id: SPRINT, schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } }]);
    if (p === '/rest/api/3/serverInfo') return reply(200, { baseUrl: 'https://x.atlassian.net' });
    if (p === '/rest/api/3/user') return reply(200, { accountId: url.searchParams.get('accountId'), displayName: 'Dana PM' });
    if (p === '/rest/api/3/myself') return asUser && !state.isJiraUser ? reply(403, {}) : reply(200, { accountId: 'acc-dana', displayName: 'Dana PM' });
    if (p === '/rest/api/3/mypermissions') {
      const key = url.searchParams.get('permissions');
      const have = !asUser || (key === 'ADMINISTER' ? state.isAdmin : state.isJiraUser);
      return reply(200, { permissions: { [key]: { havePermission: have } } });
    }
    if ((m = p.match(/^\/rest\/api\/3\/project\/(\w+)$/))) return state.projects[m[1]] ? reply(200, state.projects[m[1]]) : reply(404, {});
    if ((m = p.match(/^\/rest\/api\/3\/project\/(\w+)\/version$/))) {
      const proj = state.projects[m[1]];
      if (!proj) return reply(404, {});
      const values = Object.values(state.versions).filter((v) => v.projectId === proj.id && !v.released)
        .sort((a, b) => String(a.releaseDate).localeCompare(String(b.releaseDate)));
      return reply(200, { values, isLast: true });
    }
    if (p === '/rest/api/3/version' && method === 'POST') {
      if (Object.values(state.versions).some((v) => v.projectId === String(body.projectId) && v.name === body.name)) {
        return reply(400, { errors: { name: 'A version with this name already exists in this project.' } });
      }
      const v = { id: String(state.nextVersion++), name: body.name, releaseDate: body.releaseDate, projectId: String(body.projectId), released: false };
      state.versions[v.id] = v;
      return reply(201, v);
    }
    if ((m = p.match(/^\/rest\/api\/3\/version\/(\d+)$/))) {
      const v = state.versions[m[1]];
      if (!v) return reply(404, { errorMessages: ['Could not find version'] });
      if (method === 'DELETE') {
        delete state.versions[m[1]];
        for (const i of Object.values(state.issues)) i.fields.fixVersions = (i.fields.fixVersions || []).filter((id) => id !== m[1]);
        return reply(204);
      }
      return reply(200, { ...v });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/createmeta\/(\w+)\/issuetypes$/))) return reply(200, { issueTypes: state.types, total: state.types.length });
    if (p === '/rest/api/3/issue' && method === 'POST') {
      const f = body.fields;
      const type = state.types.find((t) => t.id === f.issuetype.id) || state.types[0];
      const key = `${f.project.key}-${state.next++}`;
      const issue = { key, fields: { summary: f.summary, project: f.project.key, type, status: { name: 'To Do', statusCategory: { key: 'new' } }, fixVersions: [], labels: [] } };
      setFields(issue, f);
      state.issues[key] = issue;
      return reply(201, { id: String(state.next), key });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\/transitions$/))) {
      const issue = state.issues[m[1]];
      if (!issue) return reply(404, {});
      if (method === 'POST') {
        issue.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
        issue.fields.resolutiondate = `${new Date().toISOString().slice(0, 10)}T09:00:00.000+0000`;
        return reply(204);
      }
      return reply(200, { transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\/notify$/))) {
      state.notifications.push({ key: m[1], ...body });
      return reply(204);
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)$/))) {
      const issue = state.issues[m[1]];
      if (method === 'DELETE') {
        if (!issue) return reply(404, {});
        delete state.issues[m[1]];
        return reply(204);
      }
      if (!issue || (asUser && !state.userCanSee(m[1]))) return reply(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });
      if (method === 'PUT') {
        setFields(issue, body.fields || {});
        return reply(204);
      }
      return reply(200, viewIssue(issue));
    }
    if (p === '/rest/api/3/search/jql') return reply(200, search(body));
    return reply(404, { error: `unmocked ${method} ${p}` });
  };
}

function confluence() {
  return async (path, opts = {}) => {
    const url = new URL(path, 'https://x.atlassian.net');
    const p = decodeURIComponent(url.pathname);
    const method = opts.method || 'GET';
    let m;
    if (p === '/wiki/api/v2/spaces') {
      const s = state.spaces[url.searchParams.get('keys')];
      return reply(200, { results: s ? [s] : [] });
    }
    if (p === '/wiki/api/v2/pages' && method === 'POST') {
      const body = JSON.parse(opts.body);
      const id = String(state.nextPage++);
      state.pages[id] = {
        id, title: body.title, spaceId: body.spaceId, createdAt: new Date().toISOString(),
        body: { storage: { value: body.body.value } }, _links: { base: 'https://x.atlassian.net/wiki', webui: `/spaces/LAUNCH/pages/${id}/plan` },
      };
      return reply(200, state.pages[id]);
    }
    if ((m = p.match(/^\/wiki\/api\/v2\/pages\/(\d+)$/)) && state.pages[m[1]]) return reply(200, state.pages[m[1]]);
    return reply(404, {});
  };
}

const client = (asUser) => ({ requestJira: jira(asUser), requestConfluence: confluence() });
export default { asApp: () => client(false), asUser: () => client(true) };

// @forge/api's privacy.reportPersonalData: POST /app/report-accounts, 90 accounts at a time.
export const privacy = {
  reportPersonalData: async (accounts) => {
    for (const a of accounts) {
      if (!a.accountId || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(a.updatedAt)) throw new Error(`bad account report ${JSON.stringify(a)}`);
    }
    state.privacyReports.push(accounts);
    return accounts
      .filter((a) => state.closedAccounts.includes(a.accountId) || state.updatedAccounts.includes(a.accountId))
      .map((a) => ({ accountId: a.accountId, status: state.closedAccounts.includes(a.accountId) ? 'closed' : 'updated' }));
  },
};
