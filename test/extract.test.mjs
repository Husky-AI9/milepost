import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPromises, findDates, guessTitle, guessCustomer, matchKnownCustomer, htmlToText, normalizeDateInput } from '../src/lib/extract.js';

const ref = '2026-09-12'; // a Saturday

test('finds date phrases in many forms', () => {
  const iso = (s) => findDates(s, ref).map((d) => d.iso);
  assert.deepEqual(iso('by 1 December'), ['2026-12-01']);
  assert.deepEqual(iso('by December 1st, 2027'), ['2027-12-01']);
  assert.deepEqual(iso('before Dec 15'), ['2026-12-15']);
  assert.deepEqual(iso('by 2026-11-30'), ['2026-11-30']);
  assert.deepEqual(iso('by 15 Jan'), ['2027-01-15']);
  assert.deepEqual(iso('by end of Q1'), ['2027-03-31']);
  assert.deepEqual(iso('by end of month'), ['2026-09-30']);
  assert.deepEqual(iso('by Friday'), ['2026-09-18']);
  assert.deepEqual(iso('by next Friday'), ['2026-09-25']);
  assert.deepEqual(iso('by 12/01/2026'), ['2026-12-01']);
});

test('extracts promises from QBR notes and ignores non-promises', () => {
  const notes = `Acme QBR — 12 Sep
  Attendees: Dana (AE), Priya (Acme IT).
  Dana told Acme that SSO will be ready by 1 December.
  We'll have the audit log export live before Dec 15 for Acme Corp.
  The renewal is due in January.
  Acme asked about mobile apps; no commitment made.
  We promised Globex the bulk user import by end of Q1.`;
  const found = extractPromises(notes, { refDate: ref, knownCustomers: ['Acme', 'Globex'] });
  assert.equal(found.length, 3);
  assert.deepEqual(found.map((f) => [f.title, f.dueDate, f.customer]), [
    ['SSO', '2026-12-01', 'Acme'],
    ['Audit log export', '2026-12-15', 'Acme'],
    ['Bulk user import', '2027-03-31', 'Globex'],
  ]);
  assert.equal(found[1].confidence, 'high');
});

test('title heuristics', () => {
  const t = (s) => guessTitle(s, s.search(/by|before/));
  assert.equal(t("We'll have SSO login ready by 1 December"), 'SSO login');
  assert.equal(t('The fix will be deployed by Friday'), 'Fix');
  assert.equal(t('We can deliver a Salesforce sync v2 by Nov 20'), 'Salesforce sync v2');
});

test('html and natural date inputs', () => {
  assert.equal(htmlToText('<p>We&rsquo;ll ship it&nbsp;by <strong>1 Dec</strong></p><p>Next</p>'), 'We’ll ship it by 1 Dec\nNext');
  assert.equal(normalizeDateInput('2026-12-01'), '2026-12-01');
  assert.equal(normalizeDateInput('1 Dec 2026'), '2026-12-01');
  assert.equal(normalizeDateInput('whenever'), null);
});

test('short customer names match existing customers', () => {
  const known = ['Acme Corp', 'Globex', 'Initech'];
  assert.equal(guessCustomer('Dana told Acme that SSO will be ready by 1 Dec 2026.', known), 'Acme Corp');
  assert.equal(guessCustomer('We promised Globex the import by Friday.', known), 'Globex');
  assert.equal(guessCustomer('Dana told Hooli we would ship by Friday.', known), 'Hooli');
  assert.equal(matchKnownCustomer('acme', known), 'Acme Corp');
  assert.equal(matchKnownCustomer('Acme', ['Acme Corp', 'Acme Labs']), null, 'ambiguous stays unmatched');
  assert.equal(guessCustomer('Dana told Acme that SSO will be ready by 1 Dec.', ['Acme Corp', 'Acme Labs']), 'Acme');
});

test('milestone phrasing, type and team, and references to tracked milestones', async () => {
  const { guessType, guessTeam } = await import('../src/lib/extract.js');
  const plan = `Q1 launch plan
  Support will publish the SSO help article by 14 Dec.
  Legal signs off the DPA update before the 4.2 launch.
  Marketing sends the launch email on 28 Dec.
  SOC 2 fieldwork starts 9 Jan.
  The team discussed lunch options.`;
  const known = [{ id: 'rel', title: 'Release 4.2', dueDate: '2026-12-21' }, { id: 'acme', title: 'Acme Corp go-live', dueDate: '2026-12-25' }];
  const found = extractPromises(plan, { refDate: '2026-11-30', knownCustomers: ['Acme Corp'], knownMilestones: known });
  assert.deepEqual(found.map((f) => [f.title, f.dueDate, f.team, f.type]), [
    ['SSO help article', '2026-12-14', 'Support', 'launch'],
    ['DPA update', '2026-12-21', 'Legal', 'contract'],
    ['Launch email', '2026-12-28', 'Marketing', 'launch'],
    ['SOC 2 fieldwork', '2027-01-09', 'Compliance', 'audit'],
  ]);
  assert.deepEqual([found[1].dependsOnId, found[1].offsetDays, found[1].dateText], ['rel', -1, 'before the 4.2 launch']);
  assert.equal(guessType('Acme go-live on 20 Feb', { customer: 'Acme' }), 'customer');
  assert.equal(guessType('Booth at the trade show on 10 Dec'), 'event');
  assert.equal(guessTeam('Docs will update the release notes'), 'Docs');
});
