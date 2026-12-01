// Jira admin page "Milepost setup": track Jira releases as milestones, set team lead times,
// seed the demo launch plan in three steps, reset, and check the Teamwork Graph connection.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Heading, Text, Strong, Em, Box, Label, Textfield, Button, Checkbox, SectionMessage, Spinner, HelperMessage,
  DynamicTable, Lozenge, xcss,
} from '@forge/react';
import { call, ErrorBox, StatusLozenge, cardStyle, formatDate } from './shared.jsx';
import { CAN_SEED_DEMO, HAS_CONFLUENCE } from '../edition.js';

const narrow = xcss({ maxWidth: '120px' });

const STEPS = [
  { step: 'jira', label: 'Create Jira release 4.2, its epics and the team tasks' },
  { step: 'milestones', label: 'Add the release milestone, its four dependents and five more milestones' },
  { step: 'finish', label: HAS_CONFLUENCE ? 'Backfill five weeks of history, write the Confluence plan page, re-forecast' : 'Backfill five weeks of history, re-forecast' },
];

const STEP_LOZENGE = { running: ['inprogress', 'Running'], done: ['success', 'Done'], failed: ['removed', 'Failed'], waiting: ['default', 'Waiting'] };

function noteFor(r) {
  if (r.step === 'jira') return `Release ${r.version.name}${r.version.created ? ' created' : ' reused'} · ${Object.values(r.issues).length} issues (${Object.values(r.issues).join(', ')})${r.warnings.length ? ` · ${r.warnings.length} warning(s)` : ''}`;
  if (r.step === 'milestones') return `${r.milestones} milestones`;
  return `${r.milestones.length} milestones forecast${r.page?.url ? ' · plan page created' : ''}`;
}

const Seed = ({ status, onDone }) => {
  const [projectKey, setProjectKey] = useState(status?.demo?.projectKey || '');
  const [versionId, setVersionId] = useState('');
  const [spaceKey, setSpaceKey] = useState('');
  const [steps, setSteps] = useState(STEPS.map((s) => ({ ...s, state: 'waiting', note: '' })));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    const log = STEPS.map((s) => ({ ...s, state: 'waiting', note: '' }));
    const mark = (i, state, note = '') => {
      log[i] = { ...log[i], state, note };
      setSteps([...log]);
    };
    let i = 0;
    try {
      for (; i < STEPS.length; i += 1) {
        mark(i, 'running');
        const r = await call('seedStep', { step: STEPS[i].step, projectKey, versionId: versionId || null, spaceKey: spaceKey || null });
        mark(i, 'done', noteFor(r));
        if (r.step === 'finish') setResult(r);
      }
      onDone();
    } catch (e) {
      mark(i, 'failed', e.message);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150">
        <Heading as="h3" size="small">Seed the demo launch plan</Heading>
        <Text>Creates Jira release 4.2 (three weeks out) with SSO and Salesforce sync, team tasks for Sales, Support, Docs and Marketing, and ten milestones: the release, four launch milestones that follow it (T−10, T−5, T−3, and a launch post that can't go out before it), two customer go-lives, a security review, a SOC 2 audit and a trade show. Dates are relative to today, so every status shows up.</Text>
        <Inline space="space.200" shouldWrap alignBlock="end">
          <Box>
            <Label labelFor="mp-project">Jira project key</Label>
            <Textfield id="mp-project" name="projectKey" value={projectKey} placeholder="PLAT" onChange={(e) => setProjectKey(e.target.value)} />
          </Box>
          <Box>
            <Label labelFor="mp-version">Existing release id (optional)</Label>
            <Textfield id="mp-version" name="versionId" value={versionId} placeholder="10001" onChange={(e) => setVersionId(e.target.value)} />
          </Box>
          {HAS_CONFLUENCE ? (
            <Box>
              <Label labelFor="mp-space">Confluence space key (optional)</Label>
              <Textfield id="mp-space" name="spaceKey" value={spaceKey} placeholder="LAUNCH" onChange={(e) => setSpaceKey(e.target.value)} />
            </Box>
          ) : null}
          <Button appearance="primary" isDisabled={busy || !projectKey || !status?.isAdmin} onClick={run}>{busy ? 'Seeding…' : 'Seed demo'}</Button>
        </Inline>
        <HelperMessage>Creating a release needs project admin rights; without them, create a release with a date in Jira and enter its id. With a space key, a "Q1 launch plan" page is created to try "Scan page for milestones".</HelperMessage>
        <Stack space="space.075">
          {steps.map((s, i) => (
            <Inline key={s.step} space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={STEP_LOZENGE[s.state][0]}>{STEP_LOZENGE[s.state][1]}</Lozenge>
              <Text><Strong>{`${i + 1}. ${s.label}`}</Strong></Text>
              {s.note ? <Text>{s.note}</Text> : null}
            </Inline>
          ))}
        </Stack>
        <ErrorBox error={error} />
        {result ? (
          <SectionMessage appearance="success" title="Demo ready">
            <Stack space="space.100">
              <DynamicTable
                head={{ cells: [{ key: 't', content: 'Milestone' }, { key: 'd', content: 'Date' }, { key: 'f', content: 'Forecast' }, { key: 's', content: 'Status' }] }}
                rows={result.milestones.map((m, i) => ({
                  key: `r${i}`,
                  cells: [
                    { key: 't', content: m.title },
                    { key: 'd', content: formatDate(m.dueDate) },
                    { key: 'f', content: m.projectedDate ? formatDate(m.projectedDate) : '—' },
                    { key: 's', content: <StatusLozenge status={m.status} /> },
                  ],
                }))}
              />
              {result.page?.url ? <Text>{`Plan page: ${result.page.url}`}</Text> : null}
              {result.page?.error ? <Text>{`Plan page not created: ${result.page.error}`}</Text> : null}
              {result.warnings.map((w, i) => <Text key={`w${i}`}><Em>{w}</Em></Text>)}
              <Text><Strong>Try it:</Strong>{` open Releases in ${projectKey.toUpperCase()} and move ${result.version.name}'s release date out by a week. Within seconds Support ready, Docs ready and the launch post move with it, Acme Corp go-live turns At risk, and Apps → Milepost redraws.`}</Text>
            </Stack>
          </SectionMessage>
        ) : null}
      </Stack>
    </Box>
  );
};

const Releases = () => {
  const [projectKey, setProjectKey] = useState('');
  const [team, setTeam] = useState('Product');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const find = async () => {
    setBusy(true);
    setError(null);
    try {
      setRows(await call('listReleases', { projectKey }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const track = async (versionId) => {
    setError(null);
    try {
      await call('trackRelease', { versionId, team });
      await find();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150">
        <Heading as="h3" size="small">Track Jira releases</Heading>
        <Text>A tracked release becomes a milestone that follows the release date in Jira and forecasts from the work in it. Change the date, release or unrelease it in Jira and Milepost follows.</Text>
        <Inline space="space.200" shouldWrap alignBlock="end">
          <Box>
            <Label labelFor="mp-rel-project">Jira project key</Label>
            <Textfield id="mp-rel-project" name="relProject" value={projectKey} placeholder="PLAT" onChange={(e) => setProjectKey(e.target.value)} />
          </Box>
          <Box>
            <Label labelFor="mp-rel-team">Team</Label>
            <Textfield id="mp-rel-team" name="relTeam" value={team} onChange={(e) => setTeam(e.target.value)} />
          </Box>
          <Button onClick={find} isDisabled={busy || !projectKey}>{busy ? 'Looking…' : 'Find releases'}</Button>
        </Inline>
        <ErrorBox error={error} />
        {rows && !rows.length ? <Text>No releases in that project.</Text> : null}
        {rows && rows.length ? (
          <DynamicTable
            head={{ cells: [{ key: 'n', content: 'Release' }, { key: 'd', content: 'Release date' }, { key: 's', content: 'State' }, { key: 'a', content: '' }] }}
            rows={rows.map((r) => ({
              key: r.id,
              cells: [
                { key: 'n', content: r.name },
                { key: 'd', content: r.releaseDate ? formatDate(r.releaseDate) : 'No date' },
                { key: 's', content: <Lozenge appearance={r.released ? 'success' : 'inprogress'}>{r.released ? 'Released' : 'Unreleased'}</Lozenge> },
                { key: 'a', content: r.tracked ? <Lozenge appearance="new">Tracked</Lozenge> : <Button onClick={() => track(r.id)} isDisabled={!r.releaseDate}>Track</Button> },
              ],
            }))}
          />
        ) : null}
      </Stack>
    </Box>
  );
};

const LeadTimes = ({ initial, onSaved }) => {
  const [rows, setRows] = useState(Object.entries(initial || {}).map(([team, v]) => [team, String(v)]));
  const [newTeam, setNewTeam] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const setValue = (i, v) => {
    setSaved(false);
    setRows(rows.map((r, j) => (j === i ? [r[0], v] : r)));
  };
  const save = async () => {
    setError(null);
    try {
      const clean = await call('setTeamOffsets', { offsets: Object.fromEntries(rows) });
      setRows(Object.entries(clean).map(([team, v]) => [team, String(v)]));
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150">
        <Heading as="h3" size="small">Team lead times</Heading>
        <Text>How many working days before a release each team usually needs to be ready. New launch milestones that follow a release start with these offsets (you can change each one). Negative means before.</Text>
        <DynamicTable
          head={{ cells: [{ key: 't', content: 'Team' }, { key: 'o', content: 'Working days from the release' }, { key: 'x', content: '' }] }}
          rows={rows.map(([team, v], i) => ({
            key: `t${i}`,
            cells: [
              { key: 't', content: team },
              { key: 'o', content: <Box xcss={narrow}><Textfield name={`offset-${i}`} value={v} onChange={(e) => setValue(i, e.target.value)} /></Box> },
              { key: 'x', content: <Button appearance="subtle" onClick={() => { setSaved(false); setRows(rows.filter((_, j) => j !== i)); }}>Remove</Button> },
            ],
          }))}
        />
        <Inline space="space.100" alignBlock="end" shouldWrap>
          <Box>
            <Label labelFor="mp-new-team">Add a team</Label>
            <Textfield id="mp-new-team" name="newTeam" value={newTeam} placeholder="Customer Success" onChange={(e) => setNewTeam(e.target.value)} />
          </Box>
          <Button isDisabled={!newTeam.trim()} onClick={() => { setRows([...rows, [newTeam.trim(), '-5']]); setNewTeam(''); setSaved(false); }}>Add</Button>
          <Button appearance="primary" onClick={save}>Save lead times</Button>
          {saved ? <Lozenge appearance="success">Saved</Lozenge> : null}
        </Inline>
        <ErrorBox error={error} />
      </Stack>
    </Box>
  );
};

const App = () => {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [deleteIssues, setDeleteIssues] = useState(false);
  const [resetResult, setResetResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => call('getAdminStatus').then(setStatus).catch((e) => setError(e.message));
  useEffect(() => { refresh(); }, []);

  const reset = async () => {
    setBusy(true);
    setError(null);
    setResetResult(null);
    try {
      setResetResult(await call('resetDemo', { deleteDemoIssues: deleteIssues }));
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!status && !error) return <Spinner label="Loading" />;
  const demoIssues = Object.values(status?.demo?.issues || {});

  return (
    <Stack space="space.300">
      <Text>Milestones for Jira that forecast themselves.</Text>
      <ErrorBox error={error} />
      {status && !status.isAdmin ? <SectionMessage appearance="warning"><Text>Only Jira admins can change these settings.</Text></SectionMessage> : null}

      {status && !CAN_SEED_DEMO ? (
        <SectionMessage appearance="information" title="Getting started">
          <Text>Track a Jira release below, or open Apps → Milepost and add a milestone. Link each milestone to the Jira work that delivers it (a release, an epic or issues), or to the milestone it follows, and Milepost forecasts it from that work and alerts its owner when it slips. Milepost only reads Jira; it never changes your issues or releases.</Text>
        </SectionMessage>
      ) : null}
      {status ? <Releases /> : null}
      {status ? <LeadTimes initial={status.teamOffsets} onSaved={refresh} /> : null}
      {status && CAN_SEED_DEMO ? <Seed status={status} onDone={refresh} /> : null}

      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Heading as="h3" size="small">Reset</Heading>
          <Text>Deletes every milestone, its history, alerts and suggestions. Team lead times and the Teamwork Graph connection are kept.</Text>
          {CAN_SEED_DEMO ? (
            <Checkbox
              label={`Also delete the demo issues${demoIssues.length ? ` (${demoIssues.join(', ')})` : ''} and the demo release`}
              isChecked={deleteIssues}
              onChange={(e) => setDeleteIssues(e.target.checked)}
            />
          ) : null}
          <Inline><Button appearance="danger" isDisabled={busy || !status?.isAdmin} onClick={reset}>{busy ? 'Resetting…' : 'Reset Milepost data'}</Button></Inline>
          {resetResult ? <SectionMessage appearance="success" title="Reset done"><Text>{CAN_SEED_DEMO ? `Milepost data cleared. ${resetResult.deletedIssues} demo issue${resetResult.deletedIssues === 1 ? '' : 's'} deleted${resetResult.versionDeleted ? ', demo release deleted' : ''}.` : 'Milepost data cleared. Nothing in Jira was changed.'}</Text></SectionMessage> : null}
        </Stack>
      </Box>

      <Box xcss={cardStyle}>
        <Stack space="space.100">
          <Heading as="h3" size="small">Teamwork Graph</Heading>
          <Text>
            {status?.graphConnected
              ? 'Connected. Every milestone is pushed into Teamwork Graph, so Rovo Search and Chat find milestones by name alongside the Jira work.'
              : 'Not connected yet. In Atlassian Administration open Apps → Sites → your site → Connected apps → Milepost → Connections, and select Connect.'}
          </Text>
        </Stack>
      </Box>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
