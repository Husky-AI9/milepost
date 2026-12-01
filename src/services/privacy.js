// Personal data reporting (Atlassian's user privacy guidelines for apps).
//
// Milepost keeps Atlassian account IDs (a milestone's owner, who created it, who confirmed or
// dismissed a suggestion), and a drafted update is signed with the owner's display name. Once a
// week it reports those account IDs to Atlassian. For a closed account it erases what it holds:
// the ID goes and drafted updates that carry the person's name are cleared. For an updated
// account it clears those drafts too (the name in them may be out of date); the milestone view
// drafts afresh from live data whenever it is opened.
import { privacy } from '@forge/api';
import * as repo from '../db/repo.js';
import { nowSQL } from '../lib/dates.js';

const CYCLE_MS = 7 * 24 * 3600 * 1000;
const SLACK_MS = 12 * 3600 * 1000; // a scheduled run can fire a little early

/** "2026-12-01 10:03:00" (UTC, from SQL) -> "2026-12-01T10:03:00.000Z" (RFC 3339). */
export function rfc3339(sqlDateTime) {
  const s = String(sqlDateTime || '').trim();
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export async function reportPersonalData({ force = false, now = Date.now() } = {}) {
  const last = Number(await repo.getSetting('privacy_last_report')) || 0;
  if (!force && last && now - last < CYCLE_MS - SLACK_MS) {
    return { skipped: true, reason: 'reported less than a week ago' };
  }
  const accounts = (await repo.storedAccounts())
    .filter((a) => a.accountId && a.accountId !== 'unknown')
    .map((a) => ({ accountId: a.accountId, updatedAt: rfc3339(a.updatedAt) }));
  if (!accounts.length) {
    await repo.setSetting('privacy_last_report', String(now));
    return { reported: 0, closed: 0, updated: 0 };
  }
  const updates = await privacy.reportPersonalData(accounts);
  const closed = updates.filter((u) => u.status === 'closed').map((u) => u.accountId);
  const updated = updates.filter((u) => u.status === 'updated').map((u) => u.accountId);
  if (closed.length || updated.length) await repo.clearDraftsForOwners([...closed, ...updated]);
  if (closed.length) await repo.eraseAccounts(closed);
  await repo.setSetting('privacy_last_report', String(now));
  await repo.setSetting('privacy_last_result', JSON.stringify({ at: nowSQL(), reported: accounts.length, closed: closed.length, updated: updated.length }));
  return { reported: accounts.length, closed: closed.length, updated: updated.length };
}
