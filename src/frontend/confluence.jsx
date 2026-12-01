// Confluence surfaces:
//  - mp-capture (context menu "Add as milestone"): highlight a sentence in a plan → a milestone
//  - mp-scan (content action "Scan page for milestones"): find dated commitments → confirm each
//  - mp-byline ("Milestones"): milestones already captured from this page, with their status
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Box, Text, Strong, Em, Button, Spinner, SectionMessage, Lozenge, useProductContext,
} from '@forge/react';
import { call, MilestoneForm, ErrorBox, StatusLozenge, TypeLozenge, cardStyle, formatDate, formatShort } from './shared.jsx';

function usePlanHelpers() {
  const [pickers, setPickers] = useState([]);
  const [teamOffsets, setTeamOffsets] = useState({});
  useEffect(() => {
    call('getPickers').then(setPickers).catch(() => {});
    call('getTeamOffsets').then(setTeamOffsets).catch(() => {});
  }, []);
  return { pickers, teamOffsets };
}

const relation = (s) => {
  if (!s.dependsOnTitle) return s.dueDate ? `on ${formatDate(s.dueDate)}` : s.dateText ? `date: "${s.dateText}"` : '';
  const n = s.offsetDays || 0;
  return n ? `${Math.abs(n)} working day${Math.abs(n) === 1 ? '' : 's'} ${n < 0 ? 'before' : 'after'} ${s.dependsOnTitle}` : `with ${s.dependsOnTitle}`;
};

const Capture = ({ pageId, selectedText }) => {
  const [prefill, setPrefill] = useState(null);
  const [error, setError] = useState(null);
  const { pickers, teamOffsets } = usePlanHelpers();
  useEffect(() => {
    call('extractSelection', { text: selectedText || '' }).then(setPrefill).catch((e) => setError(e.message));
  }, [selectedText]);
  if (error) return <ErrorBox error={error} />;
  if (!prefill) return <Spinner label="Reading the selection" />;
  return (
    <Stack space="space.150">
      <Text><Strong>Add as milestone</Strong></Text>
      {prefill.dependsOnTitle ? <Text>{`Found a link to ${prefill.dependsOnTitle}: the date will follow it.`}</Text> : null}
      <MilestoneForm
        pickers={pickers}
        teamOffsets={teamOffsets}
        customers={prefill.customers}
        initial={{
          customer: prefill.customer || '', title: prefill.title, dueDate: prefill.dueDate || '', type: prefill.type || undefined,
          team: prefill.team || '', dependsOnId: prefill.dependsOnId || '', offsetDays: prefill.offsetDays, excerpt: prefill.excerpt,
        }}
        extra={{ pageId, sourceType: 'confluence' }}
      />
    </Stack>
  );
};

const Scan = ({ pageId }) => {
  const [out, setOut] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [added, setAdded] = useState([]);
  const [customers, setCustomers] = useState([]);
  const { pickers, teamOffsets } = usePlanHelpers();
  const scan = () => call('scanPage', { pageId }).then(setOut).catch((e) => setError(e.message));
  useEffect(() => {
    scan();
    call('getCustomers').then(setCustomers).catch(() => {});
  }, [pageId]);
  const reject = async (id) => {
    await call('rejectSuggestion', { id });
    scan();
  };
  if (error) return <ErrorBox error={error} />;
  if (!out) return <Spinner label="Scanning the page for milestones" />;
  return (
    <Stack space="space.200">
      <Text>{`Found ${out.found} possible milestone${out.found === 1 ? '' : 's'} on "${out.page.title}". Confirm the real ones; nothing is added until you do.`}</Text>
      {added.length ? (
        <SectionMessage appearance="success" title={`Added ${added.length} milestone${added.length === 1 ? '' : 's'}`}>
          <Stack space="space.050">
            {added.map((m) => (
              <Inline key={m.id} space="space.100" alignBlock="center">
                <StatusLozenge status={m.status} />
                <Text>{`${m.title} · ${formatDate(m.dueDate)}`}</Text>
              </Inline>
            ))}
          </Stack>
        </SectionMessage>
      ) : null}
      {out.pending.length ? out.pending.map((s) => (
        <Box key={s.id} xcss={cardStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={s.confidence === 'high' ? 'inprogress' : 'default'}>{s.confidence}</Lozenge>
              {s.type ? <TypeLozenge type={s.type} /> : null}
              <Text><Strong>{s.customer ? `${s.title} · for ${s.customer}` : s.title}</Strong></Text>
              <Text>{relation(s)}</Text>
              {s.team ? <Lozenge>{s.team}</Lozenge> : null}
            </Inline>
            <Text><Em>{`“${s.excerpt}”`}</Em></Text>
            {open === s.id ? (
              <MilestoneForm
                pickers={pickers}
                teamOffsets={teamOffsets}
                customers={customers}
                initial={{
                  customer: s.customer || '', title: s.title, dueDate: s.dueDate || '', type: s.type || undefined, team: s.team || '',
                  dependsOnId: s.dependsOnId || '', offsetDays: s.offsetDays, timing: s.timing, excerpt: s.excerpt,
                }}
                extra={{ suggestionId: s.id, pageId, sourceType: 'suggestion' }}
                submitLabel="Confirm milestone"
                onSaved={(m) => { if (m) setAdded((list) => [...list, m]); setOpen(null); scan(); }}
              />
            ) : (
              <Inline space="space.100">
                <Button appearance="primary" onClick={() => setOpen(s.id)}>Review and confirm…</Button>
                <Button appearance="subtle" onClick={() => reject(s.id)}>Not a milestone</Button>
              </Inline>
            )}
          </Stack>
        </Box>
      )) : <SectionMessage appearance="information"><Text>Nothing left to review on this page.</Text></SectionMessage>}
    </Stack>
  );
};

const Byline = ({ pageId }) => {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    call('getPageMilestones', { pageId }).then(setRows).catch((e) => setError(e.message));
  }, [pageId]);
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Spinner />;
  if (!rows.length) return <Text>No milestones captured from this page yet. Highlight a sentence and choose "Add as milestone", or use "Scan page for milestones" from the ••• menu.</Text>;
  return (
    <Stack space="space.100">
      {rows.map((m) => (
        <Inline key={m.id} space="space.100" alignBlock="center" shouldWrap>
          <StatusLozenge status={m.status} />
          <Text>{`${m.title} · ${formatShort(m.dueDate)}${m.projectedDate ? ` · forecast ${formatShort(m.projectedDate)}` : ''}${m.issueKeys.length ? ` · ${m.issueKeys.join(', ')}` : ''}`}</Text>
        </Inline>
      ))}
    </Stack>
  );
};

const App = () => {
  const ctx = useProductContext();
  if (!ctx) return <Spinner />;
  const pageId = ctx.extension?.content?.id;
  if (ctx.moduleKey === 'mp-capture') return <Capture pageId={pageId} selectedText={ctx.extension?.selectedText} />;
  if (ctx.moduleKey === 'mp-scan') return <Scan pageId={pageId} />;
  return <Byline pageId={pageId} />;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
