// All SQL lives here. Every value is bound as a parameter.
// The SQL tables keep their original names (decision D1): `commitments` holds milestones.
import { sql } from '@forge/sql';
import { randomUUID } from 'node:crypto';
import { ensureSchema } from './schema.js';
import { toISODate, nowSQL } from '../lib/dates.js';

// Tables are created on install and upgrade (lifecycle trigger). Queries don't check the schema
// first, which would cost SQL requests on every call: only a "missing table/column" error runs
// the migrations and retries once.
const MISSING_SCHEMA = /doesn't exist|does not exist|no such table|no such column|unknown column/i;

async function run(query, params) {
  const stmt = sql.prepare(query);
  const res = await (params.length ? stmt.bindParams(...params) : stmt).execute();
  return res.rows || [];
}

async function q(query, ...params) {
  try {
    return await run(query, params);
  } catch (err) {
    if (!MISSING_SCHEMA.test(String(err?.message || err))) throw err;
    await ensureSchema();
    return run(query, params);
  }
}

const placeholders = (n) => new Array(n).fill('?').join(', ');
const intOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export function newId() {
  return randomUUID();
}

function mapMilestone(r) {
  return {
    id: r.id,
    customer: r.customer || null, // '' for milestones that aren't for a customer (D3)
    title: r.title,
    dueDate: toISODate(r.due_date),
    value: r.value_amount === null || r.value_amount === undefined ? null : Number(r.value_amount),
    valueNote: r.value_note || null,
    renewalDate: toISODate(r.renewal_date),
    ownerAccountId: r.owner_account_id || null,
    sourceType: r.source_type,
    sourceRef: r.source_ref || null,
    sourceUrl: r.source_url || null,
    sourceExcerpt: r.source_excerpt || null,
    status: r.status,
    projectedDate: toISODate(r.projected_date),
    statusReason: r.status_reason || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at ? String(r.created_at) : null,
    updatedAt: r.updated_at ? String(r.updated_at) : null,
    statusChangedAt: r.status_changed_at ? String(r.status_changed_at) : null,
    milestoneType: r.milestone_type || 'customer',
    team: r.team || null,
    dependsOnId: r.depends_on_id || null,
    offsetDays: intOrNull(r.offset_days),
    timing: r.timing || 'by',
    versionId: r.version_id || null,
    baselineDate: toISODate(r.baseline_date) || toISODate(r.due_date),
    issueKeys: [],
  };
}

async function attachLinks(list) {
  if (!list.length) return list;
  const rows = await q(
    `SELECT commitment_id, issue_key FROM commitment_links WHERE commitment_id IN (${placeholders(list.length)})`,
    ...list.map((c) => c.id),
  );
  const byId = new Map(list.map((c) => [c.id, c]));
  for (const r of rows) byId.get(r.commitment_id)?.issueKeys.push(r.issue_key);
  list.forEach((c) => c.issueKeys.sort());
  return list;
}

// ---------- milestones ----------

export async function insertMilestone(m) {
  const now = nowSQL();
  await q(
    `INSERT INTO commitments (id, customer, title, due_date, value_amount, value_note, renewal_date, owner_account_id,
      source_type, source_ref, source_url, source_excerpt, status, projected_date, status_reason, created_by,
      created_at, updated_at, status_changed_at,
      milestone_type, team, depends_on_id, offset_days, timing, version_id, baseline_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    m.id, m.customer || '', m.title, m.dueDate, m.value ?? null, m.valueNote ?? null, m.renewalDate ?? null,
    m.ownerAccountId ?? null, m.sourceType, m.sourceRef ?? null, m.sourceUrl ?? null, m.sourceExcerpt ?? null,
    m.status, m.projectedDate ?? null, m.statusReason ?? null, m.createdBy ?? null, m.createdAt || now, now, now,
    m.milestoneType || 'internal', m.team ?? null, m.dependsOnId ?? null, intOrNull(m.offsetDays), m.timing || 'by',
    m.versionId ? String(m.versionId) : null, m.baselineDate || m.dueDate,
  );
  for (const key of m.issueKeys || []) {
    await q('INSERT INTO commitment_links (commitment_id, issue_key) VALUES (?, ?)', m.id, key);
  }
}

export async function getMilestone(id) {
  if (!id) return null;
  const rows = await q('SELECT * FROM commitments WHERE id = ?', id);
  if (!rows.length) return null;
  return (await attachLinks([mapMilestone(rows[0])]))[0];
}

/**
 * @param {{customer?: string, statuses?: string[], issueKey?: string, dueOnOrBefore?: string, dueFrom?: string,
 *          dueTo?: string, types?: string[], team?: string, dependsOnId?: string, versionId?: string,
 *          sourceRefLike?: string, limit?: number}} f
 */
export async function listMilestones(f = {}) {
  const where = [];
  const params = [];
  if (f.customer) {
    where.push('LOWER(c.customer) LIKE ?');
    params.push(`%${String(f.customer).toLowerCase()}%`);
  }
  if (f.statuses && f.statuses.length) {
    where.push(`c.status IN (${placeholders(f.statuses.length)})`);
    params.push(...f.statuses);
  }
  if (f.types && f.types.length) {
    where.push(`c.milestone_type IN (${placeholders(f.types.length)})`);
    params.push(...f.types);
  }
  if (f.team) {
    where.push('LOWER(c.team) = ?');
    params.push(String(f.team).toLowerCase());
  }
  if (f.issueKey) {
    where.push('c.id IN (SELECT l.commitment_id FROM commitment_links l WHERE l.issue_key = ?)');
    params.push(f.issueKey);
  }
  if (f.dueOnOrBefore) {
    where.push('c.due_date <= ?');
    params.push(f.dueOnOrBefore);
  }
  if (f.dueFrom) {
    where.push('c.due_date >= ?');
    params.push(f.dueFrom);
  }
  if (f.dueTo) {
    where.push('c.due_date <= ?');
    params.push(f.dueTo);
  }
  if (f.dependsOnId) {
    where.push('c.depends_on_id = ?');
    params.push(f.dependsOnId);
  }
  if (f.versionId) {
    where.push('c.version_id = ?');
    params.push(String(f.versionId));
  }
  if (f.sourceRefLike) {
    where.push('c.source_url LIKE ?');
    params.push(`%${f.sourceRefLike}%`);
  }
  const limit = Math.min(Math.max(Number(f.limit) || 500, 1), 1000);
  const rows = await q(
    `SELECT c.* FROM commitments c ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.due_date ASC LIMIT ${limit}`,
    ...params,
  );
  return attachLinks(rows.map(mapMilestone));
}

export async function listDependents(parentId) {
  return listMilestones({ dependsOnId: parentId });
}

export async function getMilestoneByVersion(versionId) {
  if (!versionId) return null;
  const rows = await q(
    "SELECT * FROM commitments WHERE version_id = ? AND status <> 'cancelled' ORDER BY created_at ASC LIMIT 1",
    String(versionId),
  );
  return rows.length ? (await attachLinks([mapMilestone(rows[0])]))[0] : null;
}

export async function milestoneIdsForIssues(keys) {
  if (!keys.length) return [];
  const rows = await q(
    `SELECT DISTINCT commitment_id FROM commitment_links WHERE issue_key IN (${placeholders(keys.length)})`,
    ...keys,
  );
  return rows.map((r) => r.commitment_id);
}

export async function updateEvaluation(id, { status, projectedDate, reason }, statusChanged) {
  const now = nowSQL();
  await q(
    `UPDATE commitments SET status = ?, projected_date = ?, status_reason = ?, updated_at = ?${statusChanged ? ', status_changed_at = ?' : ''} WHERE id = ?`,
    ...[status, projectedDate ?? null, (reason || '').slice(0, 1024), now, ...(statusChanged ? [now] : []), id],
  );
}

export async function updateMilestoneDate(id, date) {
  await q('UPDATE commitments SET due_date = ?, updated_at = ? WHERE id = ?', date, nowSQL(), id);
}

export async function setLinks(id, keys) {
  await q('DELETE FROM commitment_links WHERE commitment_id = ?', id);
  for (const key of keys) await q('INSERT INTO commitment_links (commitment_id, issue_key) VALUES (?, ?)', id, key);
}

export async function distinctCustomers() {
  const rows = await q("SELECT DISTINCT customer FROM commitments WHERE customer <> '' ORDER BY customer");
  return rows.map((r) => r.customer);
}

export async function distinctTeams() {
  const rows = await q('SELECT DISTINCT team FROM commitments WHERE team IS NOT NULL ORDER BY team');
  return rows.map((r) => r.team).filter(Boolean);
}

// ---------- history (one row per milestone per day) ----------

export async function upsertHistory(h) {
  await q(
    `INSERT INTO milestone_history (milestone_id, snap_day, milestone_date, forecast_date, slack_days, status, cause, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE milestone_date = VALUES(milestone_date), forecast_date = VALUES(forecast_date),
       slack_days = VALUES(slack_days), status = VALUES(status),
       cause = COALESCE(VALUES(cause), cause), recorded_at = VALUES(recorded_at)`,
    h.milestoneId, h.snapDay, h.milestoneDate, h.forecastDate ?? null, h.slackDays ?? null, h.status,
    h.cause ? String(h.cause).slice(0, 512) : null, nowSQL(),
  );
}

export async function listHistory({ ids = null, since = null, limit = 5000 } = {}) {
  const where = [];
  const params = [];
  if (ids) {
    if (!ids.length) return [];
    where.push(`milestone_id IN (${placeholders(ids.length)})`);
    params.push(...ids);
  }
  if (since) {
    where.push('snap_day >= ?');
    params.push(since);
  }
  const rows = await q(
    `SELECT * FROM milestone_history ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY snap_day ASC LIMIT ${Math.min(Number(limit) || 5000, 10000)}`,
    ...params,
  );
  return rows.map((r) => ({
    milestoneId: r.milestone_id,
    snapDay: toISODate(r.snap_day),
    milestoneDate: toISODate(r.milestone_date),
    forecastDate: toISODate(r.forecast_date),
    slackDays: r.slack_days === null || r.slack_days === undefined ? null : Number(r.slack_days),
    status: r.status,
    cause: r.cause || null,
  }));
}

// ---------- alerts ----------

export async function insertAlert(a) {
  await q(
    `INSERT INTO alerts (id, commitment_id, old_status, new_status, subject, message, draft_subject, draft_body, trigger_ref, emailed, acknowledged, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    a.id, a.milestoneId, a.oldStatus, a.newStatus, a.subject.slice(0, 512), a.message.slice(0, 2048),
    a.draftSubject ?? null, a.draftBody ?? null, (a.triggerRef || '').slice(0, 512), a.emailed ? 1 : 0, nowSQL(),
  );
}

function mapAlert(r) {
  return {
    id: r.id,
    milestoneId: r.commitment_id,
    customer: r.customer || null,
    title: r.title,
    oldStatus: r.old_status,
    newStatus: r.new_status,
    subject: r.subject,
    message: r.message,
    draftSubject: r.draft_subject,
    draftBody: r.draft_body,
    ownerAccountId: r.owner_account_id || null,
    triggerRef: r.trigger_ref,
    emailed: !!Number(r.emailed),
    acknowledged: !!Number(r.acknowledged),
    createdAt: String(r.created_at),
  };
}

export async function listAlerts({ limit = 20, includeAcknowledged = false, milestoneId = null } = {}) {
  const where = [];
  const params = [];
  if (!includeAcknowledged) where.push('a.acknowledged = 0');
  if (milestoneId) {
    where.push('a.commitment_id = ?');
    params.push(milestoneId);
  }
  const rows = await q(
    `SELECT a.*, c.customer, c.title, c.owner_account_id FROM alerts a LEFT JOIN commitments c ON c.id = a.commitment_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.created_at DESC LIMIT ${Math.min(Number(limit) || 20, 100)}`,
    ...params,
  );
  return rows.map(mapAlert);
}

export async function acknowledgeAlert(id) {
  await q('UPDATE alerts SET acknowledged = 1 WHERE id = ?', id);
}

// ---------- suggestions ----------

export async function insertSuggestion(s) {
  await q(
    `INSERT INTO suggestions (id, customer, title, due_date, date_text, excerpt, confidence, page_id, source_ref, source_url, state, created_at, extra)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    s.id, s.customer ?? null, s.title.slice(0, 512), s.dueDate ?? null, (s.dateText || '').slice(0, 128), s.excerpt ?? null,
    s.confidence ?? null, s.pageId ?? null, (s.sourceRef || '').slice(0, 512) || null, (s.sourceUrl || '').slice(0, 1024) || null, nowSQL(),
    JSON.stringify({ type: s.type || null, team: s.team || null, dependsOnId: s.dependsOnId || null, dependsOnTitle: s.dependsOnTitle || null, offsetDays: Number.isInteger(s.offsetDays) ? s.offsetDays : null, timing: s.timing || 'by' }),
  );
}

function parseExtra(raw) {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function mapSuggestion(r) {
  const extra = parseExtra(r.extra);
  return {
    type: extra.type || null,
    team: extra.team || null,
    dependsOnId: extra.dependsOnId || null,
    dependsOnTitle: extra.dependsOnTitle || null,
    offsetDays: Number.isInteger(extra.offsetDays) ? extra.offsetDays : null,
    timing: extra.timing || 'by',
    id: r.id,
    customer: r.customer,
    title: r.title,
    dueDate: toISODate(r.due_date),
    dateText: r.date_text,
    excerpt: r.excerpt,
    confidence: r.confidence,
    pageId: r.page_id,
    sourceRef: r.source_ref,
    sourceUrl: r.source_url,
    state: r.state,
    milestoneId: r.commitment_id,
  };
}

export async function listSuggestions({ state = 'pending', pageId = null } = {}) {
  const rows = pageId
    ? await q('SELECT * FROM suggestions WHERE state = ? AND page_id = ? ORDER BY created_at DESC LIMIT 100', state, pageId)
    : await q('SELECT * FROM suggestions WHERE state = ? ORDER BY created_at DESC LIMIT 100', state);
  return rows.map(mapSuggestion);
}

export async function getSuggestion(id) {
  const rows = await q('SELECT * FROM suggestions WHERE id = ?', id);
  return rows.length ? mapSuggestion(rows[0]) : null;
}

export async function suggestionExists(pageId, title, dueDate) {
  const rows = await q(
    'SELECT id FROM suggestions WHERE page_id = ? AND title = ? AND ((due_date IS NULL AND ? IS NULL) OR due_date = ?) LIMIT 1',
    pageId, title, dueDate, dueDate,
  );
  return rows.length > 0;
}

export async function decideSuggestion(id, state, accountId, milestoneId = null) {
  await q(
    'UPDATE suggestions SET state = ?, decided_by = ?, decided_at = ?, commitment_id = ? WHERE id = ?',
    state, accountId ?? null, nowSQL(), milestoneId, id,
  );
}

// ---------- issue snapshots (slip history per Jira issue) ----------

/** Snapshots for many issues in one query: Map key -> snapshot, or null when there is none yet. */
export async function getSnapshots(keys) {
  const out = new Map();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    chunk.forEach((k) => out.set(k, null));
    const rows = await q(`SELECT * FROM issue_snapshots WHERE issue_key IN (${placeholders(chunk.length)})`, ...chunk);
    for (const r of rows) {
      out.set(r.issue_key, { issueKey: r.issue_key, projectedDate: toISODate(r.projected_date), done: !!Number(r.done), slipCount: Number(r.slip_count) || 0 });
    }
  }
  return out;
}

export async function getSnapshot(key) {
  const rows = await q('SELECT * FROM issue_snapshots WHERE issue_key = ?', key);
  if (!rows.length) return null;
  return { issueKey: key, projectedDate: toISODate(rows[0].projected_date), done: !!Number(rows[0].done), slipCount: Number(rows[0].slip_count) || 0 };
}

/** Records the latest projection and counts a slip whenever the date moves later. */
export async function recordProjection(projection, known) {
  // `known` is a snapshot read earlier in the same run (or null for "none yet"); undefined = look it up.
  const prev = known === undefined ? await getSnapshot(projection.key) : known;
  const slipped = !!(prev && prev.projectedDate && projection.projectedDate && projection.projectedDate > prev.projectedDate && !projection.done);
  const slipCount = (prev?.slipCount || 0) + (slipped ? 1 : 0);
  const next = { issueKey: projection.key, projectedDate: projection.projectedDate ?? null, done: !!projection.done, slipCount };
  if (prev && (prev.projectedDate ?? null) === next.projectedDate && prev.done === next.done) {
    return { slipped: false, slipCount: prev.slipCount, previousDate: prev.projectedDate || null, snapshot: prev }; // nothing to write
  }
  if (prev) {
    await q(
      'UPDATE issue_snapshots SET projected_date = ?, done = ?, slip_count = ?, updated_at = ? WHERE issue_key = ?',
      projection.projectedDate ?? null, projection.done ? 1 : 0, slipCount, nowSQL(), projection.key,
    );
  } else {
    await q(
      'INSERT INTO issue_snapshots (issue_key, projected_date, done, slip_count, updated_at) VALUES (?, ?, ?, 0, ?)',
      projection.key, projection.projectedDate ?? null, projection.done ? 1 : 0, nowSQL(),
    );
  }
  return { slipped, slipCount, previousDate: prev?.projectedDate || null, snapshot: next };
}

/** One cheap query the Milepost page polls: it reloads only when this changes. */
export async function changeStamp() {
  const rows = await q(
    `SELECT (SELECT COUNT(*) FROM commitments) AS n, (SELECT MAX(updated_at) FROM commitments) AS u,
            (SELECT COUNT(*) FROM alerts) AS a, (SELECT SUM(acknowledged) FROM alerts) AS k,
            (SELECT COUNT(*) FROM suggestions) AS s, (SELECT MAX(decided_at) FROM suggestions) AS d`,
  );
  const r = rows[0] || {};
  return [r.n, r.u, r.a, r.k, r.s, r.d].map((v) => (v === null || v === undefined ? '' : String(v))).join('|');
}

// ---------- settings ----------

export async function getSetting(k) {
  const rows = await q('SELECT v FROM settings WHERE k = ?', k);
  return rows.length ? rows[0].v : null;
}

export async function setSetting(k, v) {
  await q('DELETE FROM settings WHERE k = ?', k);
  if (v !== null && v !== undefined) await q('INSERT INTO settings (k, v) VALUES (?, ?)', k, String(v));
}

export async function getJsonSetting(k, fallback) {
  try {
    const raw = await getSetting(k);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// ---------- personal data (see services/privacy.js) ----------

/** Every Atlassian account id Milepost keeps, with when it was last stored. */
export async function storedAccounts() {
  const seen = new Map();
  const add = (rows) => {
    for (const r of rows) {
      const id = r.account_id;
      if (!id) continue;
      const at = String(r.at || '');
      if (!seen.has(id) || at > seen.get(id)) seen.set(id, at);
    }
  };
  add(await q("SELECT owner_account_id AS account_id, MAX(updated_at) AS at FROM commitments WHERE owner_account_id IS NOT NULL AND owner_account_id <> '' GROUP BY owner_account_id"));
  add(await q("SELECT created_by AS account_id, MAX(updated_at) AS at FROM commitments WHERE created_by IS NOT NULL AND created_by <> '' GROUP BY created_by"));
  add(await q("SELECT decided_by AS account_id, MAX(decided_at) AS at FROM suggestions WHERE decided_by IS NOT NULL AND decided_by <> '' GROUP BY decided_by"));
  return [...seen].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}

/** Clears drafted updates on milestones these people own (older drafts were signed with the owner's name). */
export async function clearDraftsForOwners(accountIds) {
  for (let i = 0; i < accountIds.length; i += 50) {
    const ids = accountIds.slice(i, i + 50);
    await q(
      `UPDATE alerts SET draft_subject = NULL, draft_body = NULL
       WHERE commitment_id IN (SELECT id FROM commitments WHERE owner_account_id IN (${placeholders(ids.length)}))`,
      ...ids,
    );
  }
}

/** Erases closed accounts: their ids go from milestones and suggestions. */
export async function eraseAccounts(accountIds) {
  for (let i = 0; i < accountIds.length; i += 50) {
    const ids = accountIds.slice(i, i + 50);
    const list = placeholders(ids.length);
    await q(`UPDATE commitments SET owner_account_id = NULL WHERE owner_account_id IN (${list})`, ...ids);
    await q(`UPDATE commitments SET created_by = NULL WHERE created_by IN (${list})`, ...ids);
    await q(`UPDATE suggestions SET decided_by = NULL WHERE decided_by IN (${list})`, ...ids);
  }
}

// ---------- demo reset ----------

export async function deleteAllAppData() {
  for (const t of ['commitment_links', 'alerts', 'suggestions', 'issue_snapshots', 'milestone_history', 'commitments']) {
    // Chunked so large tables stay under the DML timeout.
    for (let i = 0; i < 50; i += 1) {
      const rows = await q(`SELECT COUNT(*) AS n FROM ${t}`);
      if (!Number(rows[0]?.n)) break;
      await q(`DELETE FROM ${t} LIMIT 500`);
    }
  }
}
