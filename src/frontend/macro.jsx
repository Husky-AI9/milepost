// Confluence macro "Milepost timeline": a live, read-only milestone timeline on any page —
// a launch plan, a quarterly review, a status report. It redraws from the Jira plan every
// time the page is viewed, and only shows milestones the viewer can see in Jira.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Strong, Em, Spinner, Label, Textfield, Select, useConfig, useProductContext,
} from '@forge/react';
import { call, ChartFrame, MilestoneTimeline, ErrorBox } from './shared.jsx';
import { MILESTONE_TYPES, TYPE_LABEL } from '../lib/engine.js';

const WINDOWS = [
  { label: 'Any time', value: 'all' },
  { label: 'Next 30 days', value: '30' },
  { label: 'Next 90 days', value: '90' },
  { label: 'This quarter', value: 'quarter' },
];
const TYPES = [{ label: 'All types', value: '' }, ...MILESTONE_TYPES.map((t) => ({ label: TYPE_LABEL[t], value: t }))];

// Config values may come back as the option or as its value, depending on the host.
const val = (x) => (x && typeof x === 'object' ? x.value : x) || '';

const Config = () => (
  <>
    <Label labelFor="team">Team (optional)</Label>
    <Textfield id="team" name="team" placeholder="All teams" />
    <Label labelFor="type">Type</Label>
    <Select id="type" name="type" options={TYPES} />
    <Label labelFor="window">Due</Label>
    <Select id="window" name="window" options={WINDOWS} />
  </>
);

const App = () => {
  const config = useConfig() || {};
  const ctx = useProductContext();
  const team = String(val(config.team)).trim();
  const type = val(config.type);
  const window = val(config.window) || 'all';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setData(null);
    call('getTimeline', { team: team || null, type: type || null, window })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [team, type, window]);

  if (error) return <ErrorBox error={error} />;
  if (!data || !ctx) return <Spinner label="Loading the milestone timeline" />;

  const s = data.summary;
  const scope = [team || 'All teams', type ? TYPE_LABEL[type] : null, WINDOWS.find((w) => w.value === window)?.label].filter(Boolean).join(' · ');
  const late = s.atRisk + s.broken + s.noDate;
  const empty = !data.model.milestones.length;

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text><Strong>Milestones</Strong></Text>
        <Text>{`${scope} · ${s.open} open · ${late} need${late === 1 ? 's' : ''} attention`}</Text>
      </Inline>
      {empty ? (
        <Text>No milestones to show here yet.</Text>
      ) : (
        <ChartFrame
          model={data.model}
          mode="readonly"
          instance={ctx.localId || null}
          fallback={<MilestoneTimeline timeline={data.timeline} />}
        />
      )}
      {data.hidden ? <Text><Em>{`${data.hidden} milestone${data.hidden === 1 ? ' is' : 's are'} hidden because you can't see the Jira work behind ${data.hidden === 1 ? 'it' : 'them'}.`}</Em></Text> : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
ForgeReconciler.addConfig(<Config />);
