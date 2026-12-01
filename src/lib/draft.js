// Updates and alerts. Deterministic templates that state the facts honestly; the owner (or
// the Rovo agent) edits tone before sending. Milepost never sends anything to a customer.
import { formatDate, formatShort, addDays, diffDays, todayISO, minDate } from './dates.js';
import { STATUS, STATUS_LABEL, OPEN_STATUSES, formatMoney, slackDays, describeSlack } from './engine.js';

/** An update to the customer a milestone is for. */
export function draftCustomerUpdate({ milestone: m, evaluation, senderName = '', today = todayISO() }) {
  const status = evaluation?.status || m.status;
  const projected = evaluation?.projectedDate || m.projectedDate;
  const due = formatDate(m.dueDate);
  const nextUpdate = formatDate(minDate([addDays(today, 7), projected && projected > today ? projected : null]));
  const sign = `\n\nBest,\n${senderName || '[your name]'}`;
  const greet = `Hi ${m.customer || 'team'}${m.customer ? ' team' : ''},\n\n`;
  let subject;
  let body;
  if (status === STATUS.AT_RISK) {
    const late = projected ? diffDays(projected, m.dueDate) : null;
    subject = `Update on ${m.title}: revised timing`;
    body = `${greet}I want to give you an early, honest update on ${m.title}, which we committed to for ${due}.\n\n`
      + `Our engineering plan has changed and the current forecast is ${formatDate(projected)}${late ? `, about ${late} days later than we said` : ''}. `
      + `I'd rather you hear this from us now than discover it on the day.\n\n`
      + `I'm working with the team on what we can bring forward, and I'll send the next update by ${nextUpdate}. `
      + `If this timing affects your plans, reply here and we'll work through the options together.`;
  } else if (status === STATUS.BROKEN) {
    subject = `${m.title}: we missed the date we gave you`;
    body = `${greet}We committed to ${m.title} by ${due}, and we did not meet that date. I'm sorry.\n\n`
      + (projected ? `The work is still in progress and the current forecast is ${formatDate(projected)}. ` : 'The team is confirming a new date now. ')
      + `I'll keep you updated at least weekly, with the next update by ${nextUpdate}. `
      + `If the delay is causing problems on your side, let's talk this week about how we can help.`;
  } else if (status === STATUS.NO_DATE) {
    subject = `Checking in on ${m.title}`;
    body = `${greet}A quick check-in on ${m.title}, which we committed to for ${due}. `
      + `I'm confirming the delivery plan with our engineering team and will send you a firm update by ${nextUpdate}.`;
  } else if (status === STATUS.KEPT) {
    subject = `${m.title} is ready`;
    body = `${greet}Good news: ${m.title} is delivered${projected ? ` as of ${formatDate(projected)}` : ''}, in line with our commitment for ${due}. `
      + `Let me know if you'd like a walkthrough with your team.`;
  } else {
    subject = `${m.title}: on track for ${due}`;
    body = `${greet}A quick update: ${m.title} remains on track for ${due}. I'll let you know right away if anything changes.`;
  }
  return { subject, body: body + sign, status, audience: 'customer', isDraft: true };
}

const line = (m, today) => {
  const s = slackDays(m, today);
  const forecast = m.projectedDate ? `forecast ${formatShort(m.projectedDate)}` : 'no forecast';
  return `• ${m.title}${m.customer ? ` (${m.customer})` : ''} — ${formatShort(m.dueDate)}, ${forecast}${s === null ? '' : ` (${describeSlack(s)})`}`;
};

/**
 * Weekly stakeholder note: what moved, what's at risk and why, what was hit.
 * @param {{milestones: object[], history?: object[], since?: string, today?: string, senderName?: string, scope?: string}} p
 */
export function draftStakeholderUpdate({ milestones, history = [], since, today = todayISO(), senderName = '', scope = '' }) {
  const from = since || addDays(today, -7);
  const live = milestones.filter((m) => m.status !== STATUS.CANCELLED);
  const firstAfter = new Map();
  for (const h of [...history].sort((a, b) => (a.snapDay < b.snapDay ? -1 : 1))) {
    if (h.snapDay <= from) firstAfter.set(h.milestoneId, h); // last row on or before `from`
  }
  const atRisk = live.filter((m) => m.status === STATUS.AT_RISK || m.status === STATUS.BROKEN || m.status === STATUS.NO_DATE);
  // The date a week ago: from history, or (for a milestone set up since then) the date it was first set.
  const dateThen = (m) => firstAfter.get(m.id)?.milestoneDate || m.baselineDate || null;
  const moved = live.filter((m) => {
    const then = dateThen(m);
    return then && m.dueDate && then !== m.dueDate;
  });
  const slipped = live.filter((m) => {
    const then = firstAfter.get(m.id);
    const now = slackDays(m, today);
    return then && then.slackDays !== null && now !== null && now < then.slackDays && !moved.includes(m) && !atRisk.includes(m);
  });
  const hit = live.filter((m) => m.status === STATUS.KEPT && (m.projectedDate || m.dueDate) >= from);
  const onTrack = live.filter((m) => m.status === STATUS.ON_TRACK && !moved.includes(m));
  const sections = [];
  if (atRisk.length) {
    sections.push(`Needs attention (${atRisk.length})\n${atRisk.map((m) => `${line(m, today)}${m.statusReason ? `\n    Why: ${m.statusReason}` : ''}`).join('\n')}`);
  }
  if (moved.length) {
    sections.push(`Moved since ${formatShort(from)} (${moved.length})\n${moved.map((m) => `• ${m.title}: ${formatShort(dateThen(m))} → ${formatShort(m.dueDate)}${m.status === STATUS.ON_TRACK ? ', on track' : ''}`).join('\n')}`);
  }
  if (slipped.length) sections.push(`Less room than last week (${slipped.length})\n${slipped.map((m) => line(m, today)).join('\n')}`);
  if (hit.length) sections.push(`Hit (${hit.length})\n${hit.map((m) => `• ${m.title} — delivered ${formatShort(m.projectedDate || m.dueDate)}`).join('\n')}`);
  if (onTrack.length) sections.push(`On track (${onTrack.length})\n${onTrack.map((m) => line(m, today)).join('\n')}`);
  const subject = `Milestones update${scope ? ` — ${scope}` : ''} — week of ${formatDate(today)}`;
  const intro = atRisk.length
    ? `${atRisk.length} milestone${atRisk.length === 1 ? ' needs' : 's need'} attention this week.`
    : 'Every open milestone is on track this week.';
  const body = `Hi all,\n\nHere's where our milestones stand as of ${formatDate(today)}. ${intro} Dates and forecasts come straight from the Jira plan.\n\n`
    + `${sections.join('\n\n') || 'No milestones yet.'}\n\nNext update: ${formatDate(addDays(today, 7))}.\n\nThanks,\n${senderName || '[your name]'}`;
  return { subject, body, audience: 'stakeholders', isDraft: true, counts: { atRisk: atRisk.length, moved: moved.length, slipped: slipped.length, hit: hit.length, onTrack: onTrack.length } };
}

/** Owner alert: "Your milestone … is now At risk", plus the ripple when it moved with its parent. */
export function ownerAlert({ milestone: m, oldStatus, evaluation, trigger, parentTitle = null, movedFrom = null }) {
  const value = Number(m.value) ? ` (${formatMoney(m.value)} at stake)` : '';
  // "Acme Corp go-live" already names Acme Corp.
  const forWho = m.customer && !String(m.title || '').toLowerCase().includes(String(m.customer).toLowerCase()) ? ` for ${m.customer}` : '';
  const subject = evaluation.status === STATUS.KEPT
    ? `Milestone hit: ${m.title}${forWho}`
    : `Your milestone ${m.title}${forWho} is now ${STATUS_LABEL[evaluation.status]}${value}`;
  const lines = [
    `Status changed from ${STATUS_LABEL[oldStatus] || oldStatus} to ${STATUS_LABEL[evaluation.status]}.`,
    evaluation.reason,
    trigger ? `What changed: ${trigger}.` : null,
    parentTitle && movedFrom && movedFrom !== m.dueDate ? `It follows ${parentTitle}, so its date moved ${formatDate(movedFrom)} → ${formatDate(m.dueDate)}.` : null,
    `Milestone date: ${formatDate(m.dueDate)}.`,
  ].filter(Boolean);
  return { subject, text: lines.join('\n') };
}

export function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function alertEmailHtml(alert, draft) {
  const p = (t) => `<p>${escapeHtml(t).replace(/\n/g, '<br/>')}</p>`;
  return `${p(alert.text)}${draft ? `<p><strong>Drafted update (edit before sending):</strong></p><p><em>Subject: ${escapeHtml(draft.subject)}</em></p>${p(draft.body)}` : ''}`
    + '<p>Open Milepost in Jira (Apps menu) to see the timeline and everything this affects.</p>';
}

export const isOpen = (m) => OPEN_STATUSES.includes(m.status);
