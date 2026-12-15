// Jira global page "Milepost": every milestone, its forecast from the Jira plan, and what
// moves when the plan moves. The hero chart runs in a Frame (static/milepost-frame); the rest
// is UI Kit, including native LineChart / DonutChart / StackBarChart views of the same data.
import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Box, Heading, Text, Strong, Em, Button, Select, Label, Spinner, SectionMessage, Lozenge,
  Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition, Tabs, TabList, Tab, TabPanel, xcss,
} from '@forge/react';
import {
  call, ChartFrame, MilestoneTimeline, TrendChart, StatusDonut, TeamBars, MilestoneTable, MilestoneForm, CheckDateForm, WhatIfForm,
  WhyList, StatusLozenge, TypeLozenge, ErrorBox, ExternalLink, Metric, cardStyle, formatDate, formatShort, formatMoney,
} from './shared.jsx';
import { HAS_CONFLUENCE } from '../edition.js';

const filterBox = xcss({ minWidth: '200px' });
const half = xcss({ width: '48%', minWidth: '320px' });

const WINDOWS = [
  { label: 'Any time', value: 'all' },
  { label: 'Next 30 days', value: '30' },
  { label: 'Next 90 days', value: '90' },
  { label: 'This quarter', value: 'quarter' },
];

const Lines = ({ text }) => (
  <Stack space="space.050">
    {String(text || '').split('\n').map((line, i) => <Text key={`l${i}`}>{line || ' '}</Text>)}
  </Stack>
);

const DraftCard = ({ draft, title }) => (draft ? (
  <Box xcss={cardStyle}>
    <Stack space="space.100">
      <Text><Strong>{title}</Strong> (edit before sending; Milepost never sends it)</Text>
      <Text><Em>{`Subject: ${draft.subject}`}</Em></Text>
      <Lines text={draft.body} />
    </Stack>
  </Box>
) : null);

const moved = (m) => (m.movedDays ? `first set for ${formatShort(m.baselineDate)} (${m.movedDays > 0 ? '+' : '−'}${Math.abs(m.movedDays)} days)` : 'has not moved');

const DetailModal = ({ id, onClose, onChanged, onOpen }) => {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setD(null);
    call('getDetail', { id }).then(setD).catch((e) => setError(e.message));
  }, [id]);
  const act = async (name) => {
    setBusy(true);
    setError(null);
    try {
      await call(name, { id });
      onChanged();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const m = d?.milestone;
  const closed = m && (m.status === 'kept' || m.status === 'cancelled');
  return (
    <Modal onClose={onClose} width="x-large">
      <ModalHeader><ModalTitle>{m ? m.title : 'Milestone'}</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <ErrorBox error={error} />
          {!m && !error ? <Spinner label="Loading the milestone" /> : null}
          {m ? (
            <Stack space="space.200">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <TypeLozenge type={m.type} />
                <StatusLozenge status={m.status} />
                {m.team ? <Lozenge>{m.team}</Lozenge> : null}
                <Text>{m.why || ''}</Text>
              </Inline>
              <Inline space="space.200" shouldWrap>
                <Metric label="Milestone date" value={formatShort(m.dueDate)} sub={moved(m)} />
                <Metric label="Forecast" value={m.projectedDate ? formatShort(m.projectedDate) : '—'} sub="from the Jira plan" />
                <Metric label="Slack" value={m.slack === null ? '—' : `${m.slack > 0 ? '+' : ''}${m.slack}d`} sub={m.slackText} />
                {m.value ? <Metric label="At stake" value={m.valueText} sub={m.customer || ''} /> : null}
              </Inline>
              <Text>{`Delivered by ${(m.issueKeys || []).join(', ') || 'no linked work'}${m.customer ? ` · for ${m.customer}` : ''}${m.owner ? ` · owner ${m.owner}` : ''}`}</Text>
              {d.parent ? (
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <Text><Strong>Follows</Strong></Text>
                  <Button appearance="subtle" spacing="compact" onClick={() => onOpen(d.parent.id)}>{d.parent.title}</Button>
                  <Text>{`${m.offsetLabel ? `${m.offsetLabel} · ` : ''}${m.timing === 'not_before' ? 'not before the parent ships' : 'done by its date'}`}</Text>
                  <StatusLozenge status={d.parent.status} />
                </Inline>
              ) : null}
              {d.dependents.length ? (
                <Stack space="space.075">
                  <Text><Strong>{`Moves with this milestone (${d.dependents.length})`}</Strong></Text>
                  {d.dependents.map((x) => (
                    <Inline key={x.id} space="space.100" alignBlock="center" shouldWrap>
                      <StatusLozenge status={x.status} />
                      <Button appearance="subtle" spacing="compact" onClick={() => onOpen(x.id)}>{x.title}</Button>
                      <Text>{`${x.offsetLabel || ''} · ${formatShort(x.dueDate)} · ${x.slackText}`}</Text>
                    </Inline>
                  ))}
                </Stack>
              ) : null}
              <Stack space="space.075">
                <Heading as="h4" size="xsmall">Why did it move?</Heading>
                <WhyList causes={d.causes} />
              </Stack>
              {m.sourceUrl ? <ExternalLink href={m.sourceUrl}>{`Source: ${m.source}`}</ExternalLink> : null}
              <DraftCard draft={d.draft} title={m.customer ? `Drafted update to ${m.customer}` : 'Drafted stakeholder update'} />
            </Stack>
          ) : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        {m && !closed ? <Button appearance="subtle" onClick={() => act('dropMilestone')} isDisabled={busy}>Drop milestone</Button> : null}
        {m && !closed ? <Button onClick={() => act('markHit')} isDisabled={busy}>Mark as hit</Button> : null}
        <Button appearance="primary" onClick={onClose}>Close</Button>
      </ModalFooter>
    </Modal>
  );
};

const Suggestion = ({ s, pickers, customers, teamOffsets, onDone }) => {
  const [confirming, setConfirming] = useState(false);
  const reject = async () => {
    await call('rejectSuggestion', { id: s.id });
    onDone();
  };
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={s.confidence === 'high' ? 'inprogress' : 'default'}>{`${s.confidence} confidence`}</Lozenge>
          {s.type ? <TypeLozenge type={s.type} /> : null}
          <Text><Strong>{s.customer ? `${s.title} · for ${s.customer}` : s.title}</Strong></Text>
          <Text>{s.dependsOnTitle ? `${s.offsetDays ? `${Math.abs(s.offsetDays)} working day${Math.abs(s.offsetDays) === 1 ? '' : 's'} ${s.offsetDays < 0 ? 'before' : 'after'}` : 'with'} ${s.dependsOnTitle}` : s.dueDate ? `on ${formatDate(s.dueDate)}` : `date: "${s.dateText}"`}</Text>
        </Inline>
        <Text><Em>{`“${s.excerpt}”`}</Em></Text>
        {s.sourceRef ? <ExternalLink href={s.sourceUrl}>{s.sourceRef}</ExternalLink> : null}
        {confirming ? (
          <MilestoneForm
            pickers={pickers}
            customers={customers}
            teamOffsets={teamOffsets}
            initial={{
              title: s.title, customer: s.customer || '', dueDate: s.dueDate || '', type: s.type || undefined, team: s.team || '',
              dependsOnId: s.dependsOnId || '', offsetDays: s.offsetDays, timing: s.timing, excerpt: s.excerpt,
            }}
            extra={{ suggestionId: s.id, pageId: s.pageId || undefined, sourceRef: s.sourceRef, sourceUrl: s.sourceUrl, sourceType: 'suggestion' }}
            submitLabel="Confirm milestone"
            onSaved={onDone}
          />
        ) : (
          <Inline space="space.100">
            <Button appearance="primary" onClick={() => setConfirming(true)}>Review and confirm…</Button>
            <Button appearance="subtle" onClick={reject}>Not a milestone</Button>
          </Inline>
        )}
      </Stack>
    </Box>
  );
};

// The model carries a fresh generatedAt on every load; compare everything else so an
// unchanged refresh doesn't redraw the charts or clear the "changed" highlight.
const signature = (d) => JSON.stringify({ ...d, model: { ...d.model, generatedAt: null } });

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState({ team: null, type: null, window: 'all' });
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [alertDraft, setAlertDraft] = useState(null);
  const [update, setUpdate] = useState(null);
  const [teamOffsets, setTeamOffsets] = useState({});
  const filtersRef = useRef(filters);
  const sigRef = useRef(null);
  filtersRef.current = filters;

  const load = async (f = filtersRef.current) => {
    try {
      const d = await call('getPage', f);
      const sig = signature(d);
      if (sig !== sigRef.current) {
        sigRef.current = sig;
        setData(d);
      }
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    load();
    call('getTeamOffsets').then(setTeamOffsets).catch(() => {});
    // Keep the page live: forecasts change whenever engineering moves a date or a release.
    // Every 30 s ask one cheap question ("has anything changed?") and reload only then, plus a
    // full reload every 15 minutes. Nothing while the tab is hidden.
    let stamp = null;
    let lastFull = Date.now();
    const timer = setInterval(async () => {
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
      } catch {
        // no document in this runtime: keep polling
      }
      try {
        const next = await call('getChangeStamp');
        const stale = Date.now() - lastFull > 15 * 60000;
        if ((stamp !== null && next !== stamp) || stale) {
          lastFull = Date.now();
          await load();
        }
        stamp = next;
      } catch {
        // a failed check is retried on the next tick
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  const setFilter = (key, value) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    load(next);
  };

  const recheck = async () => {
    setBusy(true);
    try {
      await call('recheckAll');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const ack = async (id) => {
    await call('acknowledgeAlert', { id });
    load();
  };
  const openUpdate = async () => {
    setUpdate({ loading: true });
    try {
      setUpdate(await call('getStakeholderUpdate', { team: filters.team }));
    } catch (e) {
      setUpdate({ error: e.message });
    }
  };

  if (!data && !error) return <Spinner label="Loading milestones" />;
  if (!data) return <ErrorBox error={error} />;

  const s = data.summary;
  const teamOptions = data.teams.map((t) => ({ label: t, value: t }));
  const typeOptions = data.types.map((t) => ({ label: t.label, value: t.value }));
  const empty = data.all.length === 0;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Text>Milestones that forecast themselves from the Jira plan, and show what moves when a date moves.</Text>
        <Inline space="space.100">
          <Button onClick={openUpdate}>Stakeholder update</Button>
          <Button onClick={recheck} isDisabled={busy}>{busy ? 'Re-forecasting…' : 'Re-forecast now'}</Button>
        </Inline>
      </Inline>

      <ErrorBox error={error} />

      <Inline space="space.200" shouldWrap>
        <Metric label="Open" value={s.open} sub={`${s.onTrack} on track`} />
        <Metric label="At risk" value={s.atRisk} sub={s.valueAtRisk ? `${formatMoney(s.valueAtRisk)} at stake` : s.noDate ? `+ ${s.noDate} with no forecast` : 'forecast past the date'} />
        <Metric label="Missed" value={s.broken} sub="date passed, work not done" />
        <Metric label="Slipped this week" value={s.slippedThisWeek} sub="forecast moved later" />
        <Metric label={`Hit in ${s.quarter.label}`} value={s.hitThisQuarter} sub={s.hitRate === null ? 'none resolved yet' : `${s.hitRate}% hit rate`} />
      </Inline>

      <Inline space="space.200" shouldWrap alignBlock="end">
        <Box xcss={filterBox}>
          <Label labelFor="mp-filter-team">Team</Label>
          <Select id="mp-filter-team" isClearable placeholder="All teams" options={teamOptions} value={teamOptions.find((o) => o.value === filters.team) || null} onChange={(o) => setFilter('team', o ? o.value : null)} />
        </Box>
        <Box xcss={filterBox}>
          <Label labelFor="mp-filter-type">Type</Label>
          <Select id="mp-filter-type" isClearable placeholder="All types" options={typeOptions} value={typeOptions.find((o) => o.value === filters.type) || null} onChange={(o) => setFilter('type', o ? o.value : null)} />
        </Box>
        <Box xcss={filterBox}>
          <Label labelFor="mp-filter-window">Due</Label>
          <Select id="mp-filter-window" options={WINDOWS} value={WINDOWS.find((o) => o.value === filters.window)} onChange={(o) => setFilter('window', o ? o.value : 'all')} />
        </Box>
      </Inline>

      {empty ? (
        <SectionMessage appearance="information" title="No milestones yet">
          <Text>Add one below, track a Jira release from Apps → Manage apps → Milepost setup, or seed the demo there to see a full launch plan.</Text>
        </SectionMessage>
      ) : (
        <ChartFrame
          model={data.model}
          mode="full"
          onSelect={setSelected}
          fallback={<MilestoneTimeline timeline={data.timeline} onSelect={setSelected} />}
        />
      )}

      <Tabs id="mp-page-tabs">
        <TabList>
          <Tab>Timeline</Tab>
          <Tab>Trend</Tab>
          <Tab>{`Needs attention (${data.attention.length})`}</Tab>
          <Tab>{`Alerts (${data.alerts.length})`}</Tab>
          <Tab>What if?</Tab>
          <Tab>{`Suggested (${data.suggestions.length})`}</Tab>
          <Tab>Can we commit?</Tab>
          <Tab>Add a milestone</Tab>
          <Tab>{`All (${data.all.length})`}</Tab>
        </TabList>

        <TabPanel>
          <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
            <MilestoneTimeline timeline={data.timeline} onSelect={setSelected} />
          </Box>
        </TabPanel>

        <TabPanel>
          <Stack space="space.300">
            <TrendChart trend={data.trend} />
            <Inline space="space.200" shouldWrap>
              <Box xcss={half}><StatusDonut mix={data.statusMix} /></Box>
              <Box xcss={half}><TeamBars rows={data.byTeam} /></Box>
            </Inline>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            {data.attention.length
              ? <MilestoneTable rows={data.attention} onSelect={setSelected} />
              : <SectionMessage appearance="success" title="Nothing needs attention"><Text>Every open milestone is forecast to land on time.</Text></SectionMessage>}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            {data.alerts.length ? data.alerts.map((a) => (
              <Box key={a.id} xcss={cardStyle}>
                <Stack space="space.100">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <StatusLozenge status={a.oldStatus} />
                    <Text>→</Text>
                    <StatusLozenge status={a.newStatus} />
                    <Text><Strong>{a.subject}</Strong></Text>
                  </Inline>
                  <Lines text={a.message} />
                  <Text><Em>{`${formatDate(String(a.createdAt).slice(0, 10))}, ${String(a.createdAt).slice(11, 16)} UTC${a.emailed ? ' · owner emailed' : ''}`}</Em></Text>
                  <Inline space="space.100">
                    {a.milestoneId ? <Button onClick={() => setSelected(a.milestoneId)}>Open milestone</Button> : null}
                    {a.draftBody ? <Button onClick={() => setAlertDraft(a)}>Drafted update</Button> : null}
                    <Button appearance="subtle" onClick={() => ack(a.id)}>Dismiss</Button>
                  </Inline>
                </Stack>
              </Box>
            )) : <Text>No unread alerts. When a milestone's status changes, its owner gets an alert here (and by email) with an update already drafted.</Text>}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Text>The chart above has a visual what-if: switch it to "What if?" and pick a new date. This is the same preview as a list.</Text>
            <WhatIfForm pickers={data.pickers} />
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Text>{HAS_CONFLUENCE ? 'Possible milestones found in Confluence pages. Nothing becomes a milestone until a person confirms it.' : 'Possible milestones found in notes shared with the Milepost agent in Rovo. Nothing becomes a milestone until a person confirms it.'}</Text>
            {data.suggestions.length
              ? data.suggestions.map((sg) => <Suggestion key={sg.id} s={sg} pickers={data.pickers} customers={s.customers} teamOffsets={teamOffsets} onDone={() => load()} />)
              : <Text>{HAS_CONFLUENCE ? 'No pending suggestions. In Confluence, choose "Scan page for milestones" from a page\'s ••• menu, or ask the Milepost agent in Rovo.' : 'No pending suggestions. Paste plan or meeting notes into a chat with the Milepost agent in Rovo and ask it to find the dates.'}</Text>}
          </Stack>
        </TabPanel>

        <TabPanel>
          <CheckDateForm />
        </TabPanel>

        <TabPanel>
          <MilestoneForm pickers={data.pickers} customers={s.customers} teamOffsets={teamOffsets} onSaved={() => load()} />
        </TabPanel>

        <TabPanel>
          <MilestoneTable rows={data.all} onSelect={setSelected} />
        </TabPanel>
      </Tabs>

      <ModalTransition>
        {selected ? <DetailModal id={selected} onClose={() => setSelected(null)} onChanged={() => load()} onOpen={setSelected} /> : null}
        {alertDraft ? (
          <Modal onClose={() => setAlertDraft(null)} width="large">
            <ModalHeader><ModalTitle>{alertDraft.draftSubject || 'Drafted update'}</ModalTitle></ModalHeader>
            <ModalBody><Lines text={alertDraft.draftBody} /></ModalBody>
            <ModalFooter><Button appearance="primary" onClick={() => setAlertDraft(null)}>Close</Button></ModalFooter>
          </Modal>
        ) : null}
        {update ? (
          <Modal onClose={() => setUpdate(null)} width="large">
            <ModalHeader><ModalTitle>{update.draft ? update.draft.subject : 'Stakeholder update'}</ModalTitle></ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                {update.loading ? <Spinner label="Drafting" /> : null}
                <ErrorBox error={update.error} />
                {update.draft ? <Text><Em>{update.summary}</Em></Text> : null}
                {update.draft ? <Lines text={update.draft.body} /> : null}
              </Stack>
            </ModalBody>
            <ModalFooter><Button appearance="primary" onClick={() => setUpdate(null)}>Close</Button></ModalFooter>
          </Modal>
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
