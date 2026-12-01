// Maps a milestone to a Teamwork Graph document so Rovo Search and Chat can answer
// "what's at risk this quarter?" alongside the Jira work it depends on.
import { formatDate } from './dates.js';
import { STATUS_LABEL, TYPE_LABEL, formatMoney, offsetLabel, slackDays, describeSlack } from './engine.js';

export function milestoneToGraphObject(m, { baseUrl = '', now = Date.now(), parentTitle = null, today } = {}) {
  const issues = (m.issueKeys || []).join(', ') || 'none linked';
  const firstIssue = (m.issueKeys || [])[0];
  const url = firstIssue && baseUrl ? `${baseUrl}/browse/${firstIssue}` : m.sourceUrl || baseUrl || 'https://www.atlassian.com';
  const status = STATUS_LABEL[m.status] || m.status;
  const slack = slackDays(m, today);
  const text = [
    `Milestone: ${m.title}.`,
    `Type: ${TYPE_LABEL[m.milestoneType] || 'Milestone'}${m.team ? `. Team: ${m.team}` : ''}.`,
    m.customer ? `For: ${m.customer}.` : null,
    `Milestone date: ${formatDate(m.dueDate)}.`,
    m.projectedDate ? `Forecast: ${formatDate(m.projectedDate)} (${describeSlack(slack)}).` : 'Forecast: none yet.',
    `Status: ${status}. ${m.statusReason || ''}`.trim(),
    parentTitle ? `Follows ${parentTitle}${offsetLabel(m.offsetDays) ? ` at ${offsetLabel(m.offsetDays)} working days` : ''}${m.timing === 'not_before' ? ', not before it ships' : ''}.` : null,
    m.baselineDate && m.baselineDate !== m.dueDate ? `First set for ${formatDate(m.baselineDate)}.` : null,
    Number(m.value) ? `Value at stake: ${formatMoney(m.value)}${m.valueNote ? ` (${m.valueNote})` : ''}.` : null,
    `Delivered by Jira work: ${issues}.`,
    m.sourceRef ? `Source: ${m.sourceRef}.` : null,
  ].filter(Boolean).join('\n');
  return {
    schemaVersion: '1.0',
    id: `milestone-${m.id}`,
    updateSequenceNumber: now,
    displayName: `Milestone: ${m.title} (${status}) · ${formatDate(m.dueDate)}`,
    description: `${TYPE_LABEL[m.milestoneType] || 'Milestone'}${m.team ? ` · ${m.team}` : ''} · ${status}${m.projectedDate ? ` · forecast ${formatDate(m.projectedDate)}` : ''}`,
    url,
    createdAt: toRfc3339(m.createdAt) || new Date(now).toISOString(),
    lastUpdatedAt: toRfc3339(m.updatedAt) || new Date(now).toISOString(),
    permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }],
    'atlassian:document': {
      // Teamwork Graph's DocumentCategory enum is upper case ('document' is rejected with a 400).
      type: { category: 'DOCUMENT', mimeType: 'text/plain' },
      content: { mimeType: 'text/plain', text },
    },
  };
}

function toRfc3339(v) {
  if (!v) return null;
  const s = String(v).replace(' ', 'T');
  const d = new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
