import React, { useEffect, useRef, useState } from 'react';
import {
  Box, Stack, Inline, Text, Strong, Em, Lozenge, Tag, Button, Textfield, DatePicker, UserPicker, Select, RadioGroup, Label,
  DynamicTable, SectionMessage, HelperMessage, Link, Heading, Frame, LineChart, DonutChart, StackBarChart, xcss,
} from '@forge/react';
import { invoke, events } from '@forge/bridge';
import { formatDate, formatShort, diffDays, addDays } from '../lib/dates.js';
import { formatMoney, STATUS_LABEL, TYPE_LABEL, MILESTONE_TYPES, dependentDate } from '../lib/engine.js';

export { formatDate, formatShort, formatMoney, diffDays };

export async function call(name, payload = {}) {
  const res = await invoke(name, payload);
  if (!res || !res.ok) throw new Error((res && res.error) || 'Request failed');
  return res.data;
}

// ---------------------------------------------------------------- lozenges and tags

const STATUS_APPEARANCE = { on_track: 'success', at_risk: 'moved', broken: 'removed', kept: 'new', no_date: 'default', cancelled: 'default' };

export const StatusLozenge = ({ status }) => (
  <Lozenge appearance={STATUS_APPEARANCE[status] || 'default'} isBold={status === 'at_risk' || status === 'broken'}>
    {STATUS_LABEL[status] || status}
  </Lozenge>
);

const TYPE_TAG = {
  release: 'purpleLight', launch: 'magentaLight', customer: 'blueLight', contract: 'orangeLight', audit: 'tealLight', event: 'limeLight', internal: 'greyLight',
};
export const TypeLozenge = ({ type }) => <Tag text={TYPE_LABEL[type] || 'Milestone'} color={TYPE_TAG[type] || 'greyLight'} />;

export const cardStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.neutral.subtle',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
});

export const ErrorBox = ({ error }) => (error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null);

export const ExternalLink = ({ href, children }) => (href ? <Link href={href} openNewTab>{children}</Link> : <Text>{children}</Text>);

const slackText = (s) => (s === null || s === undefined ? '—' : s === 0 ? 'On the day' : s > 0 ? `${s}d to spare` : `${-s}d late`);

// ---------------------------------------------------------------- the chart frame

/**
 * Hosts the interactive SVG charts (static/milepost-frame). Sends the chart model over the
 * events bridge once the frame says hello; if it never does (for example the frame bundle
 * wasn't built), falls back to `fallback` so the page still works.
 */
export const ChartFrame = ({ model, mode = 'full', instance = null, onSelect, fallback = null }) => {
  const [ready, setReady] = useState(null);
  const latest = useRef(model);
  const selectRef = useRef(onSelect);
  const inst = useRef(instance);
  latest.current = model;
  selectRef.current = onSelect;
  const emit = () => {
    if (latest.current) events.emit('milepost:data', { model: latest.current, mode, instance: inst.current }).catch(() => {});
  };
  useEffect(() => {
    let live = true;
    let mineSeen = false;
    let foreign = null;
    const subs = [];
    const keep = (s) => (live ? subs.push(s) : s && s.unsubscribe && s.unsubscribe());
    const mine = (p) => !inst.current || !p || !p.instance || p.instance === inst.current;
    const timers = [
      // If the only frame that says hello reports another instance id, the platform gave the
      // frame a different id than the macro: adopt it rather than lose the chart.
      setTimeout(() => {
        if (live && !mineSeen && foreign) {
          inst.current = foreign;
          mineSeen = true;
          setReady(true);
          emit();
        }
      }, 2500),
      setTimeout(() => live && setReady((r) => (r === null ? false : r)), 10000),
    ];
    events.on('milepost:frame-ready', (p) => {
      if (!mine(p)) {
        if (!foreign) foreign = p.instance;
        return;
      }
      mineSeen = true;
      setReady(true);
      emit();
    }).then(keep).catch(() => {});
    events.on('milepost:select', (p) => {
      if (mine(p) && p && p.id && selectRef.current) selectRef.current(p.id);
    }).then(keep).catch(() => {});
    // The frame's what-if goes through this page when the frame can't reach the resolver itself.
    events.on('milepost:whatif-request', async (p) => {
      if (!p || !p.requestId || !mine(p)) return;
      let result;
      try {
        result = await invoke('whatIf', { milestoneId: p.milestoneId, newDate: p.newDate });
      } catch {
        result = { ok: false, error: 'The what-if could not run.' };
      }
      events.emit('milepost:whatif-result', { requestId: p.requestId, instance: inst.current, result }).catch(() => {});
    }).then(keep).catch(() => {});
    return () => {
      live = false;
      timers.forEach(clearTimeout);
      subs.forEach((s) => s && s.unsubscribe && s.unsubscribe());
    };
  }, []);
  useEffect(() => {
    if (ready) emit();
  }, [model, ready]);
  if (ready === false) return fallback;
  return <Frame resource='milepost-frame' />;
};

// ---------------------------------------------------------------- native timeline (fallback and list view)

const SEGMENT_COLOR = {
  track: 'color.background.information.bold',
  done: 'color.background.discovery.bold',
  late: 'color.background.danger.bold',
  marker: 'color.background.neutral.bold',
};
const labelCol = xcss({ width: '34%' });
const trackCol = xcss({ width: '64%' });
const swatch = (kind) => xcss({ width: kind === 'marker' ? '3px' : '16px', height: kind === 'marker' ? '16px' : '10px', backgroundColor: SEGMENT_COLOR[kind], borderRadius: 'border.radius' });
const segmentStyle = (s) => (s.kind === 'marker'
  ? xcss({ width: '3px', minWidth: '3px', height: '26px', backgroundColor: SEGMENT_COLOR.marker })
  : xcss({ width: `${s.widthPct}%`, height: '14px', ...(s.kind === 'gap' ? {} : { backgroundColor: SEGMENT_COLOR[s.kind], borderRadius: 'border.radius' }) }));

const Legend = () => (
  <Inline space="space.200" shouldWrap alignBlock="center">
    {[['track', 'Planned work'], ['late', 'Forecast past the date'], ['marker', 'Milestone date'], ['done', 'Hit']].map(([k, label]) => (
      <Inline key={k} space="space.075" alignBlock="center"><Box xcss={swatch(k)} /><Text>{label}</Text></Inline>
    ))}
  </Inline>
);

/** Lanes of milestones, each parent followed by its dependents. Built server-side by lib/timeline.js. */
export const MilestoneTimeline = ({ timeline, onSelect, showLegend = true }) => {
  const t = timeline;
  if (!t || !t.rows || !t.rows.length) return <Text>No milestones to show yet.</Text>;
  let lastLane = null;
  return (
    <Stack space="space.100">
      {showLegend ? <Legend /> : null}
      <Inline space="space.100" alignBlock="end">
        <Box xcss={labelCol}><Text><Strong>Milestone</Strong></Text></Box>
        <Box xcss={trackCol}>
          <Stack space="space.050">
            <Inline space="space.0">
              {t.months.map((m, i) => <Box key={`m${i}`} xcss={xcss({ width: `${m.widthPct}%` })}><Text>{m.label}</Text></Box>)}
            </Inline>
            <Inline space="space.0" alignBlock="center">
              <Box xcss={xcss({ width: `${t.todayPct}%` })} />
              <Lozenge appearance="inprogress">Today</Lozenge>
            </Inline>
          </Stack>
        </Box>
      </Inline>
      {t.rows.map((r) => {
        const laneHeading = r.lane !== lastLane ? r.lane : null;
        lastLane = r.lane;
        return (
          <Stack key={r.id} space="space.050">
            {laneHeading ? <Text><Strong>{laneHeading.toUpperCase()}</Strong></Text> : null}
            <Inline space="space.100" alignBlock="center">
              <Box xcss={labelCol}>
                <Stack space="space.0">
                  {onSelect
                    ? <Button appearance="subtle" spacing="compact" onClick={() => onSelect(r.id)}>{r.label}</Button>
                    : <Text><Strong>{r.label}</Strong></Text>}
                  <Inline space="space.075" alignBlock="center" shouldWrap>
                    <StatusLozenge status={r.status} />
                    <Text>{r.caption}</Text>
                  </Inline>
                </Stack>
              </Box>
              <Box xcss={trackCol}>
                <Inline space="space.0" alignBlock="center">
                  {r.segments.map((s, i) => <Box key={`${r.id}-${i}`} xcss={segmentStyle(s)} />)}
                </Inline>
              </Box>
            </Inline>
          </Stack>
        );
      })}
    </Stack>
  );
};

// ---------------------------------------------------------------- native charts

const STATUS_PALETTE = [
  { key: 'At risk', value: '#E56910' }, { key: 'Missed', value: '#C9372C' }, { key: 'No forecast', value: '#758195' },
  { key: 'On track', value: '#1F845A' }, { key: 'Hit', value: '#6E5DC6' },
];

export const TrendChart = ({ trend }) => {
  const points = trend?.points || [];
  const table = trend?.table;
  if (!points.length) return <Text>No history yet. Milepost records every milestone once a day, so the trend fills in from tomorrow.</Text>;
  return (
    <Stack space="space.200">
      <LineChart
        data={points}
        xAccessor={0}
        yAccessor={1}
        colorAccessor={2}
        height={320}
        title="Days to spare, week by week"
        subtitle="Below 0 means the forecast misses the milestone"
      />
      {table && table.rows.length ? (
        <DynamicTable
          head={{ cells: [{ key: 'm', content: 'Milestone' }, ...table.columns.map((c, i) => ({ key: `c${i}`, content: c }))] }}
          rows={table.rows.map((r) => ({
            key: r.id,
            cells: [
              { key: 'm', content: `${r.name}${r.demo ? ' (demo)' : ''}` },
              ...r.cells.map((v, i) => ({ key: `c${i}`, content: v === null ? '—' : v > 0 ? `+${v}` : `${v}` })),
            ],
          }))}
        />
      ) : null}
    </Stack>
  );
};

export const StatusDonut = ({ mix }) => (mix && mix.length ? (
  <DonutChart
    data={mix.map(([, label, n]) => [label, label, n])}
    colorAccessor={0}
    labelAccessor={1}
    valueAccessor={2}
    colorPalette={STATUS_PALETTE}
    height={280}
    showMarkLabels
    title="Where milestones stand"
    subtitle="Number of milestones by status (the centre shows the total)"
  />
) : null);

export const TeamBars = ({ rows }) => (rows && rows.length ? (
  <StackBarChart
    data={rows}
    xAccessor={0}
    yAccessor={1}
    colorAccessor={2}
    colorPalette={STATUS_PALETTE}
    height={280}
    title="Milestones by team"
  />
) : null);

// ---------------------------------------------------------------- tables

export const MilestoneTable = ({ rows, compact = false, onSelect }) => {
  if (!rows || !rows.length) return null;
  const head = {
    cells: [
      { key: 'name', content: 'Milestone' },
      { key: 'type', content: 'Type' },
      ...(compact ? [] : [{ key: 'for', content: 'For / team' }]),
      { key: 'date', content: 'Date' },
      { key: 'forecast', content: 'Forecast' },
      { key: 'slack', content: 'Slack' },
      { key: 'status', content: 'Status' },
      ...(compact ? [] : [{ key: 'work', content: 'Work' }, { key: 'owner', content: 'Owner' }]),
      ...(onSelect ? [{ key: 'act', content: '' }] : []),
    ],
  };
  const tableRows = rows.map((m) => ({
    key: m.id,
    cells: [
      { key: 'name', content: <Stack space="space.0"><Strong>{m.title}</Strong>{m.parentTitle ? <Text>{`Follows ${m.parentTitle}${m.offsetLabel ? ` · ${m.offsetLabel}` : ''}`}</Text> : null}</Stack> },
      { key: 'type', content: <TypeLozenge type={m.type} /> },
      ...(compact ? [] : [{ key: 'for', content: [m.customer, m.team].filter(Boolean).join(' · ') || '—' }]),
      { key: 'date', content: formatDate(m.dueDate) },
      { key: 'forecast', content: m.projectedDate ? formatDate(m.projectedDate) : '—' },
      { key: 'slack', content: slackText(m.slack) },
      { key: 'status', content: <StatusLozenge status={m.status} /> },
      ...(compact ? [] : [{ key: 'work', content: (m.issueKeys || []).join(', ') || '—' }, { key: 'owner', content: m.owner || '—' }]),
      ...(onSelect ? [{ key: 'act', content: <Button appearance="subtle" onClick={() => onSelect(m.id)}>Details</Button> }] : []),
    ],
  }));
  return <DynamicTable head={head} rows={tableRows} rowsPerPage={compact ? 6 : 12} />;
};

export const WhyList = ({ causes }) => (causes && causes.length ? (
  <Stack space="space.050">
    {causes.map((c, i) => <Text key={`why${i}`}>{`• ${c.text}`}</Text>)}
  </Stack>
) : <Text>Nothing has moved this milestone yet.</Text>);

// ---------------------------------------------------------------- forms

const TYPE_OPTIONS = MILESTONE_TYPES.map((t) => ({ label: TYPE_LABEL[t], value: t }));
const TIMING_OPTIONS = [
  { name: 'timing', value: 'by', label: 'Done by its date' },
  { name: 'timing', value: 'not_before', label: "Not before the parent ships (announcements, emails, pricing pages)" },
];

/** Add a milestone. Used on the Milestones page, the issue panel, JSM, Confluence and suggestion confirmation. */
export const MilestoneForm = ({ initial = {}, extra = {}, pickers = [], teamOffsets = {}, customers = [], onSaved, submitLabel = 'Add milestone', issueHelp }) => {
  const [title, setTitle] = useState(initial.title || '');
  const [type, setType] = useState(initial.type || (initial.customer ? 'customer' : 'internal'));
  const [team, setTeam] = useState(initial.team || '');
  const [dueDate, setDueDate] = useState(initial.dueDate || '');
  const [customer, setCustomer] = useState(initial.customer || '');
  const [value, setValue] = useState(initial.value || '');
  const [issueKeys, setIssueKeys] = useState(initial.issueKeys || '');
  const [dependsOnId, setDependsOnId] = useState(initial.dependsOnId || '');
  const [offsetDays, setOffsetDays] = useState(initial.offsetDays === null || initial.offsetDays === undefined ? '' : String(initial.offsetDays));
  const [timing, setTiming] = useState(initial.timing || 'by');
  const [owner, setOwner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);

  const parentOptions = pickers.map((p) => ({ label: `${p.title} (${formatShort(p.dueDate)})`, value: p.id }));
  const chooseTeam = (t) => {
    setTeam(t);
    if (dependsOnId && offsetDays === '' && Number.isInteger(teamOffsets[t])) setOffsetDays(String(teamOffsets[t]));
  };
  const chooseParent = (opt) => {
    setDependsOnId(opt ? opt.value : '');
    if (opt && offsetDays === '' && Number.isInteger(teamOffsets[team])) setOffsetDays(String(teamOffsets[team]));
  };
  const follows = !!dependsOnId && offsetDays !== '';
  // A dependent's date comes from its parent: show the date it will get, not a stale one.
  const parentPick = pickers.find((p) => p.id === dependsOnId);
  const offsetNum = Number.parseInt(offsetDays, 10);
  const shownDate = follows && parentPick?.dueDate && Number.isInteger(offsetNum) ? dependentDate(parentPick.dueDate, offsetNum) : dueDate;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const m = await call('logMilestone', {
        title, type, team, dueDate: follows ? null : dueDate, customer: customer || null, value: value || null, issueKeys,
        dependsOnId: dependsOnId || null, offsetDays: dependsOnId && offsetDays !== '' ? offsetDays : null, timing: dependsOnId ? timing : 'by',
        ownerAccountId: owner || null, sourceExcerpt: initial.excerpt || null, ...extra,
      });
      setSaved(m);
      if (onSaved) onSaved(m);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <SectionMessage appearance="success" title={`Added: ${saved.title} · ${formatDate(saved.dueDate)}`}>
        <Inline space="space.100" alignBlock="center"><StatusLozenge status={saved.status} /><Text>{saved.statusReason}</Text></Inline>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.150">
      <Box>
        <Label labelFor="mp-title">Milestone</Label>
        <Textfield id="mp-title" name="title" value={title} placeholder="Release 4.2 · Acme go-live · SOC 2 fieldwork" onChange={(e) => setTitle(e.target.value)} />
      </Box>
      <Inline space="space.200" shouldWrap>
        <Box xcss={xcss({ minWidth: '180px' })}>
          <Label labelFor="mp-type">Type</Label>
          <Select id="mp-type" options={TYPE_OPTIONS} value={TYPE_OPTIONS.find((o) => o.value === type)} onChange={(o) => setType(o ? o.value : 'internal')} />
        </Box>
        <Box>
          <Label labelFor="mp-team">Team</Label>
          <Textfield id="mp-team" name="team" value={team} placeholder="Support" onChange={(e) => chooseTeam(e.target.value)} />
        </Box>
        <Box>
          <Label labelFor="mp-date">Date</Label>
          <DatePicker id="mp-date" name="dueDate" value={shownDate} placeholder="Pick a date" onChange={(v) => setDueDate(v)} isDisabled={follows} />
          {follows ? <HelperMessage>Set by the milestone it depends on.</HelperMessage> : null}
        </Box>
      </Inline>
      <Inline space="space.200" shouldWrap>
        <Box xcss={xcss({ minWidth: '260px' })}>
          <Label labelFor="mp-parent">Depends on (optional)</Label>
          <Select id="mp-parent" isClearable placeholder="None" options={parentOptions} value={parentOptions.find((o) => o.value === dependsOnId) || null} onChange={chooseParent} />
        </Box>
        {dependsOnId ? (
          <Box>
            <Label labelFor="mp-offset">Working days from it</Label>
            <Textfield id="mp-offset" name="offsetDays" value={offsetDays} placeholder="-5" onChange={(e) => setOffsetDays(e.target.value)} />
            <HelperMessage>-5 = five working days before. Leave empty to keep your own date.</HelperMessage>
          </Box>
        ) : null}
      </Inline>
      {dependsOnId ? <RadioGroup name="timing" options={TIMING_OPTIONS} value={timing} onChange={(e) => setTiming(e.target.value)} /> : null}
      <Inline space="space.200" shouldWrap>
        <Box>
          <Label labelFor="mp-for">For (optional)</Label>
          <Textfield id="mp-for" name="customer" value={customer} placeholder="A customer, the board, a regulator…" onChange={(e) => setCustomer(e.target.value)} />
          {customers.length ? <HelperMessage>{`Known: ${customers.slice(0, 5).join(', ')}`}</HelperMessage> : null}
        </Box>
        {type === 'customer' || type === 'contract' || customer ? (
          <Box>
            <Label labelFor="mp-value">Value at stake</Label>
            <Textfield id="mp-value" name="value" value={value} placeholder="$400k" onChange={(e) => setValue(e.target.value)} />
          </Box>
        ) : null}
      </Inline>
      <Box>
        <Label labelFor="mp-issues">Delivered by (Jira issue keys)</Label>
        <Textfield id="mp-issues" name="issueKeys" value={issueKeys} placeholder="PLAT-142, PLAT-150" onChange={(e) => setIssueKeys(e.target.value)} />
        <HelperMessage>{issueHelp || 'The forecast comes from this work. Optional: without it, mark the milestone as hit when it happens.'}</HelperMessage>
      </Box>
      <UserPicker label="Owner (alerted when it slips; defaults to you)" name="owner" onChange={(u) => setOwner(u ? u.id : null)} />
      {initial.excerpt ? <Text>{`Source: “${initial.excerpt.slice(0, 200)}”`}</Text> : null}
      <ErrorBox error={error} />
      <Inline>
        <Button appearance="primary" onClick={submit} isDisabled={busy || !title || (!dueDate && !follows)}>{busy ? 'Saving…' : submitLabel}</Button>
      </Inline>
    </Stack>
  );
};

const VERDICT = {
  yes: { label: 'Safe to commit', appearance: 'success', section: 'success' },
  risky: { label: 'Risky', appearance: 'moved', section: 'warning' },
  no: { label: "Don't commit to this", appearance: 'removed', section: 'error' },
  unknown: { label: 'Unknown', appearance: 'default', section: 'information' },
};

/** "Can we commit to a date?" — checked against the current plan before anyone says it out loud. */
export const CheckDateForm = ({ issueKey: initialKey = '' }) => {
  const [issueKey, setIssueKey] = useState(initialKey);
  const [date, setDate] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await call('checkDate', { issueKey, proposedDate: date }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const v = result ? VERDICT[result.verdict] || VERDICT.unknown : null;
  return (
    <Stack space="space.150">
      <Text>Before anyone gives a date to a customer or the board, check it against the current plan.</Text>
      <Inline space="space.200" shouldWrap alignBlock="end">
        <Box>
          <Label labelFor="mp-check-issue">Work that would deliver it</Label>
          <Textfield id="mp-check-issue" name="checkIssue" value={issueKey} placeholder="PLAT-142" onChange={(e) => setIssueKey(e.target.value)} />
        </Box>
        <Box>
          <Label labelFor="mp-check-date">Date you want to commit to</Label>
          <DatePicker id="mp-check-date" name="checkDate" value={date} placeholder="Pick a date" onChange={(d) => setDate(d)} />
        </Box>
        <Button appearance="primary" onClick={run} isDisabled={busy || !issueKey || !date}>{busy ? 'Checking…' : 'Check'}</Button>
      </Inline>
      <ErrorBox error={error} />
      {result ? (
        <SectionMessage appearance={v.section} title={result.headline}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={v.appearance} isBold>{v.label}</Lozenge>
              <Text>{result.projectedDate ? `Plan: ${formatDate(result.projectedDate)} (${result.dateSource})` : 'Plan: no date'}</Text>
            </Inline>
            {result.reasons.map((r, i) => <Text key={`r${i}`}>{`• ${r}`}</Text>)}
            {result.safeDate && result.verdict !== 'yes' ? <Text><Strong>{`Safer date to offer: ${formatDate(result.safeDate)}`}</Strong></Text> : null}
          </Stack>
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

const ChangeList = ({ title, items, tone }) => (items.length ? (
  <Stack space="space.075">
    <Heading as="h4" size="xsmall">{`${title} (${items.length})`}</Heading>
    {items.map((i) => (
      <Inline key={i.id} space="space.100" alignBlock="center" shouldWrap>
        <StatusLozenge status={i.after.status} />
        <Text>
          <Strong>{i.title}</Strong>
          {` — ${i.transition}; ${i.before.dueDate === i.after.dueDate ? formatShort(i.after.dueDate) : `${formatShort(i.before.dueDate)} → ${formatShort(i.after.dueDate)}`}`}
          {i.after.projectedDate ? `, forecast ${formatShort(i.after.projectedDate)}` : ''}
          {tone === 'break' && i.after.reason ? `. ${i.after.reason}` : ''}
        </Text>
      </Inline>
    ))}
  </Stack>
) : null);

/** Native what-if (the chart frame has the visual one). */
export const WhatIfForm = ({ pickers = [] }) => {
  const options = pickers.filter((p) => !p.follows).map((p) => ({ label: `${p.title} (${formatShort(p.dueDate)})`, value: p.id, dueDate: p.dueDate }));
  const first = options.find((o) => /^Release/.test(o.label)) || options[0] || null;
  const [targetId, setTargetId] = useState(first ? first.value : null);
  // Look the option up by id each render, so its label follows the data when a date moves.
  const target = options.find((o) => o.value === targetId) || null;
  const [date, setDate] = useState(first?.dueDate ? addDays(first.dueDate, 7) : '');
  const pick = (o) => {
    setTargetId(o ? o.value : null);
    if (o?.dueDate) setDate(addDays(o.dueDate, 7));
  };
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await call('whatIf', { milestoneId: target.value, newDate: date }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack space="space.200">
      <Text>Preview what moving a milestone does to everything that depends on it. Nothing changes in Jira.</Text>
      <Inline space="space.200" shouldWrap alignBlock="end">
        <Box xcss={xcss({ minWidth: '280px' })}>
          <Label labelFor="mp-wi-target">Milestone</Label>
          <Select id="mp-wi-target" options={options} value={target} onChange={pick} />
        </Box>
        <Box>
          <Label labelFor="mp-wi-date">New date</Label>
          <DatePicker id="mp-wi-date" name="whatIfDate" value={date} placeholder="Pick a date" onChange={(d) => setDate(d)} />
        </Box>
        <Button appearance="primary" onClick={run} isDisabled={busy || !target || !date}>{busy ? 'Working it out…' : 'Preview'}</Button>
      </Inline>
      <ErrorBox error={error} />
      {result ? (
        <Stack space="space.200">
          <SectionMessage appearance={result.breaks.length ? 'warning' : 'success'} title={result.breaks.length ? `Breaks ${result.breaks.length}` : 'Breaks nothing'}>
            <Text>{result.summary}</Text>
          </SectionMessage>
          <ChangeList title="Breaks" items={result.breaks} tone="break" />
          <ChangeList title="Gains room" items={result.gains} />
          <ChangeList title="Less room" items={result.tighter || []} />
          <ChangeList title="No change" items={result.same} />
        </Stack>
      ) : null}
    </Stack>
  );
};

export const Metric = ({ label, value, sub }) => (
  <Box xcss={xcss({ padding: 'space.200', borderRadius: 'border.radius', backgroundColor: 'color.background.neutral', minWidth: '150px' })}>
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading as="h2" size="large">{String(value)}</Heading>
      {sub ? <Text><Em>{sub}</Em></Text> : null}
    </Stack>
  </Box>
);
