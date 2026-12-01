// Jira issue panel ("Milestones") and issue context badge. Engineering sees which milestones
// move before they move a date; support (JSM) agents promise a date tied to the real fix;
// anyone can check a date before committing to it.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Box, Text, Strong, SectionMessage, Spinner, Tabs, TabList, Tab, TabPanel, Button, useProductContext,
} from '@forge/react';
import { events } from '@forge/bridge';
import {
  call, ChartFrame, MilestoneTimeline, MilestoneTable, MilestoneForm, CheckDateForm, StatusLozenge, TypeLozenge, ErrorBox, cardStyle, formatDate, formatShort,
} from './shared.jsx';

const Focus = ({ m, onClose }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <TypeLozenge type={m.type} />
        <StatusLozenge status={m.status} />
        <Text><Strong>{m.title}</Strong></Text>
      </Inline>
      <Text>{`Milestone ${formatShort(m.dueDate)} · forecast ${m.projectedDate ? formatShort(m.projectedDate) : 'none'} · ${m.slackText}`}</Text>
      {m.parentTitle ? <Text>{`Follows ${m.parentTitle}${m.offsetLabel ? ` (${m.offsetLabel})` : ''}`}</Text> : null}
      {m.why ? <Text>{m.why}</Text> : null}
      <Inline><Button appearance="subtle" onClick={onClose}>Close</Button></Inline>
    </Stack>
  </Box>
);

const App = () => {
  const ctx = useProductContext();
  const issueKey = ctx?.extension?.issue?.key;
  const compact = ctx?.moduleKey === 'mp-issue-context';
  const isServiceDesk = ctx?.extension?.project?.type === 'service_desk';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [pickers, setPickers] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [teamOffsets, setTeamOffsets] = useState({});
  const [focus, setFocus] = useState(null);

  const load = async () => {
    try {
      setData(await call('getIssueView', { issueKey }));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    if (!issueKey) return undefined;
    load();
    if (!compact) {
      call('getPickers').then(setPickers).catch(() => {});
      call('getCustomers').then(setCustomers).catch(() => {});
      call('getTeamOffsets').then(setTeamOffsets).catch(() => {});
    }
    // When someone edits this issue (moves its due date, changes its release), the trigger
    // re-forecasts within seconds; reload twice so the chart redraws without a page refresh.
    let live = true;
    let sub = null;
    const timers = [];
    events.on('JIRA_ISSUE_CHANGED', () => {
      timers.push(setTimeout(load, 3000), setTimeout(load, 9000));
    }).then((s) => {
      if (live) sub = s;
      else if (s && s.unsubscribe) s.unsubscribe();
    }).catch(() => {});
    return () => {
      live = false;
      timers.forEach(clearTimeout);
      if (sub && sub.unsubscribe) sub.unsubscribe();
    };
  }, [issueKey]);

  if (!ctx || (!data && !error)) return <Spinner label="Loading milestones" />;
  if (!data) return <ErrorBox error={error} />;

  const exp = data.exposure;
  const p = data.projection;
  const tone = exp.worstStatus === 'broken' ? 'error' : exp.worstStatus === 'at_risk' ? 'warning' : 'information';
  const late = exp.milestones.filter((m) => m.status === 'at_risk' || m.status === 'broken').map((m) => `${m.title} (${m.slackText})`);
  const plan = p?.projectedDate
    ? `Current plan: ${formatDate(p.projectedDate)} (${p.dateSource})`
    : p?.done ? `Delivered ${formatDate(p.doneDate)}` : 'Current plan: no date set';
  const focused = focus ? exp.milestones.find((m) => m.id === focus) : null;

  return (
    <Stack space="space.200">
      <ErrorBox error={error} />
      {exp.count ? (
        <SectionMessage appearance={tone} title={exp.badge}>
          <Stack space="space.050">
            <Text>{compact ? plan : `Moving this date moves these milestones. ${plan}.`}</Text>
            {late.length ? <Text><Strong>{`Now late: ${late.join(' · ')}`}</Strong></Text> : null}
          </Stack>
        </SectionMessage>
      ) : (
        <Text>{`No milestones depend on ${issueKey}. ${plan}.`}</Text>
      )}
      {compact ? <MilestoneTable rows={exp.milestones} compact /> : null}
      {compact ? null : (
        <Tabs id="mp-issue-tabs">
          <TabList>
            <Tab>{`On this work (${exp.count})`}</Tab>
            <Tab>{isServiceDesk ? 'Promise a date' : 'Add a milestone'}</Tab>
            <Tab>Can we commit to a date?</Tab>
          </TabList>
          <TabPanel>
            <Stack space="space.200">
              {exp.count ? (
                <ChartFrame
                  model={data.model}
                  mode="issue"
                  onSelect={setFocus}
                  fallback={<MilestoneTimeline timeline={data.timeline} showLegend={false} />}
                />
              ) : null}
              {focused ? <Focus m={focused} onClose={() => setFocus(null)} /> : null}
              {exp.count ? <MilestoneTable rows={exp.milestones} compact /> : <Text>Add a milestone to see its forecast here.</Text>}
              {data.madeHere && data.madeHere.length ? (
                <Stack space="space.100">
                  <Text><Strong>Dates promised on this request</Strong></Text>
                  <MilestoneTable rows={data.madeHere} compact />
                </Stack>
              ) : null}
            </Stack>
          </TabPanel>
          <TabPanel>
            <MilestoneForm
              pickers={pickers}
              customers={customers}
              teamOffsets={teamOffsets}
              initial={isServiceDesk ? { type: 'customer', issueKeys: '' } : { issueKeys: issueKey }}
              extra={isServiceDesk ? { jsmRequestKey: issueKey } : {}}
              issueHelp={isServiceDesk ? 'The Jira issue or epic that fixes this request (not the request itself).' : undefined}
              submitLabel={isServiceDesk ? 'Promise this date' : 'Add milestone'}
              onSaved={load}
            />
          </TabPanel>
          <TabPanel>
            <CheckDateForm issueKey={isServiceDesk ? '' : issueKey} />
          </TabPanel>
        </Tabs>
      )}
      {compact ? null : <Inline><Button appearance="subtle" onClick={load}>Refresh</Button></Inline>}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
