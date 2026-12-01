// Milepost chart frame: runs inside a UI Kit <Frame> on the Milestones page, the issue panel
// and the Confluence timeline macro. The UI Kit side sends the chart model over the Forge
// events bridge; this script draws it with the same pure SVG generators the tests cover.
// Built into static/milepost-frame/frame.js by `npm run build` (esbuild).
import { events, invoke, view } from '@forge/bridge';
import { renderRoadmap, renderSlipChart, renderWhatIf } from '../lib/charts/index.js';
import { slackLabel } from '../lib/charts/roadmap.js';
import { STATUS_LABEL, TYPE_LABEL, formatMoney } from '../lib/engine.js';
import { formatDate, addDays, toISODate } from '../lib/dates.js';

const $ = (sel) => document.querySelector(sel);
const app = $('#mp-app');
const chart = $('#mp-chart');
const summary = $('#mp-summary');
const tip = $('#mp-tip');

const state = {
  model: null,
  mode: 'full', // full | readonly | issue
  view: 'roadmap',
  groupBy: 'team',
  showMoves: true,
  changed: [],
  whatIf: null,
  whatIfError: null,
  target: '',
  date: '',
  instance: null,
  width: 0,
};

// ------------------------------------------------------------------ helpers

function el(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  if (text !== null) node.textContent = text;
  return node;
}

const byId = () => new Map((state.model?.milestones || []).map((m) => [m.id, m]));

function changedIds(prev, next) {
  if (!prev) return [];
  const before = new Map(prev.milestones.map((m) => [m.id, m]));
  return next.milestones
    .filter((m) => {
      const b = before.get(m.id);
      return !b || b.dueDate !== m.dueDate || b.projectedDate !== m.projectedDate || b.status !== m.status;
    })
    .map((m) => m.id);
}

/** The milestone, everything it depends on, and everything that depends on it. */
function chain(id) {
  const ms = state.model?.milestones || [];
  const ids = new Set([id]);
  const map = byId();
  for (let cur = map.get(id); cur && cur.dependsOnId && !ids.has(cur.dependsOnId); cur = map.get(cur.dependsOnId)) ids.add(cur.dependsOnId);
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of ms) if (m.dependsOnId && ids.has(m.dependsOnId) && !ids.has(m.id)) { ids.add(m.id); grew = true; }
  }
  return ids;
}

// ------------------------------------------------------------------ summary chips

function chip(text, cls = '', dot = null) {
  const c = el('span', { class: `mp-chip ${cls}`.trim() });
  if (dot) c.appendChild(el('i', { class: `mp-dot-${dot}`, 'aria-hidden': 'true' }));
  c.appendChild(document.createTextNode(text));
  return c;
}

function renderSummary() {
  summary.replaceChildren();
  const ms = state.model?.milestones || [];
  if (state.view === 'whatif') {
    if (state.whatIfError) {
      summary.appendChild(el('span', { class: 'mp-sentence' }, state.whatIfError));
      return;
    }
    const r = state.whatIf;
    if (!r) {
      summary.appendChild(el('span', { class: 'mp-sentence' }, 'Pick a milestone and a new date. Nothing changes in Jira: this is a preview.'));
      return;
    }
    summary.appendChild(chip(`Breaks ${r.breaks.length}`, 'break'));
    summary.appendChild(chip(`Gains room ${r.gains.length}`, 'gain'));
    if (r.tighter && r.tighter.length) summary.appendChild(chip(`Less room ${r.tighter.length}`, 'tight'));
    summary.appendChild(chip(`Unchanged ${r.same.length}`));
    summary.appendChild(el('span', { class: 'mp-sentence' }, r.summary));
    return;
  }
  const count = (s) => ms.filter((m) => m.status === s).length;
  for (const s of ['at_risk', 'broken', 'no_date', 'on_track', 'kept']) {
    const n = count(s);
    if (n) summary.appendChild(chip(`${STATUS_LABEL[s]} ${n}`, '', s));
  }
  if (state.view === 'slip') {
    summary.appendChild(el('span', { class: 'mp-sentence' }, 'Each line is one milestone’s forecast at every weekly check. A rising line means it is slipping.'));
  } else if (state.changed.length) {
    summary.appendChild(el('span', { class: 'mp-sentence' }, `${state.changed.length} milestone${state.changed.length === 1 ? '' : 's'} changed since the last update — highlighted below.`));
  } else if (state.model?.generatedAt) {
    summary.appendChild(el('span', { class: 'mp-sentence' }, `Forecast from live Jira data, as of ${formatDate(state.model.today)}.`));
  }
}

// ------------------------------------------------------------------ tooltip and highlight

function showTip(row, x, y) {
  const m = byId().get(row.getAttribute('data-id'));
  if (!m) return;
  tip.replaceChildren();
  tip.appendChild(el('strong', {}, m.name || m.title));
  const meta = [TYPE_LABEL[m.type] || 'Milestone', m.team, m.customer, m.value ? formatMoney(m.value) : null].filter(Boolean).join(' · ');
  tip.appendChild(el('div', {}, meta));
  tip.appendChild(el('span', { class: 'mp-tip-status' }, `${STATUS_LABEL[m.status] || m.status} · ${slackLabel(m, state.model.today).text}`));
  tip.appendChild(el('div', {}, `Milestone ${formatDate(m.dueDate)} · forecast ${m.projectedDate ? formatDate(m.projectedDate) : 'none'}`));
  if (m.baselineDate && m.baselineDate !== m.dueDate) tip.appendChild(el('div', {}, `First set for ${formatDate(m.baselineDate)}`));
  if (m.offsetLabel) tip.appendChild(el('div', {}, `Follows its parent at ${m.offsetLabel} working days${m.timing === 'not_before' ? ', not before it ships' : ''}`));
  if (m.issueKeys?.length) tip.appendChild(el('div', {}, `Work: ${m.issueKeys.join(', ')}`));
  if (m.reason) tip.appendChild(el('div', { class: 'mp-tip-why' }, m.reason));
  tip.hidden = false;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const left = Math.min(Math.max(8, x + 16), window.innerWidth - w - 8);
  const top = y + h + 24 > window.innerHeight ? Math.max(8, y - h - 12) : y + 16;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideTip() {
  tip.hidden = true;
}

function focusChain(svg, id) {
  const ids = chain(id);
  svg.classList.add('mp-dim');
  svg.querySelectorAll('.mp-row').forEach((r) => r.classList.toggle('mp-on', ids.has(r.getAttribute('data-id'))));
  svg.querySelectorAll('.mp-link').forEach((l) => l.classList.toggle('mp-on', ids.has(l.getAttribute('data-from')) && ids.has(l.getAttribute('data-to'))));
}

function clearChain(svg) {
  svg.classList.remove('mp-dim');
  svg.querySelectorAll('.mp-on').forEach((n) => n.classList.remove('mp-on'));
}

function wire(svg) {
  svg.querySelectorAll('.mp-row').forEach((row, idx) => {
    row.style.setProperty('--i', String(Number(row.getAttribute('data-i') ?? idx)));
    const t = row.querySelector(':scope > title');
    if (t) {
      row.setAttribute('aria-label', t.textContent);
      t.remove(); // the styled tooltip replaces the native one
    }
    const id = row.getAttribute('data-id');
    if (!id || state.view === 'whatif') return;
    row.addEventListener('mouseenter', (e) => { if (state.view === 'roadmap') focusChain(svg, id); showTip(row, e.clientX, e.clientY); });
    row.addEventListener('mousemove', (e) => showTip(row, e.clientX, e.clientY));
    row.addEventListener('mouseleave', () => { clearChain(svg); hideTip(); });
    row.addEventListener('focus', () => {
      if (state.view === 'roadmap') focusChain(svg, id);
      const r = row.getBoundingClientRect();
      showTip(row, r.left + 40, r.top + 10);
    });
    row.addEventListener('blur', () => { clearChain(svg); hideTip(); });
    const select = () => { if (state.mode !== 'readonly') events.emit('milepost:select', { id, instance: state.instance }).catch(() => {}); };
    row.addEventListener('click', select);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } });
  });
}

// ------------------------------------------------------------------ rendering

function chartWidth() {
  const w = chart.clientWidth || 1200;
  return Math.max(state.mode === 'issue' ? 720 : 880, Math.min(1600, Math.round(w)));
}

function render({ animate = false, changes = false } = {}) {
  hideTip();
  if (!state.model) return;
  const width = chartWidth();
  state.width = width;
  let svg;
  if (state.view === 'slip') {
    svg = renderSlipChart(state.model, { width, height: Math.round(Math.min(620, Math.max(460, width * 0.45))) });
  } else if (state.view === 'whatif') {
    svg = renderWhatIf(state.whatIf, { width, today: state.model.today });
  } else {
    svg = renderRoadmap(state.model, {
      width,
      groupBy: state.groupBy,
      showMoves: state.showMoves,
      highlight: state.changed,
      compact: state.mode === 'issue',
      legend: state.mode !== 'issue',
    });
  }
  // Safe: every label is escaped by the generators, and the frame's CSP blocks inline script.
  chart.innerHTML = svg;
  const node = chart.querySelector('svg');
  if (node) {
    if (animate) node.classList.add('mp-animate');
    if (changes) node.classList.add('mp-changes');
    wire(node);
  }
  chart.setAttribute('aria-labelledby', `mp-tab-${state.view}`);
  renderSummary();
}

function setView(v) {
  state.view = v;
  document.querySelectorAll('.mp-tabs [role="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute('data-view') === v)));
  document.querySelectorAll('.mp-controls').forEach((c) => { c.hidden = c.getAttribute('data-for') !== v; });
  if (v === 'whatif') fillTargets();
  render({ animate: true });
}

// ------------------------------------------------------------------ what-if

function fillTargets() {
  const sel = $('#mp-target');
  const ms = (state.model?.milestones || []).filter((m) => !(m.dependsOnId && Number.isInteger(m.offsetDays)) && m.status !== 'kept');
  const current = state.target || ms.find((m) => m.type === 'release')?.id || ms[0]?.id || '';
  sel.replaceChildren(...ms.map((m) => {
    const o = el('option', { value: m.id }, `${m.name || m.title} (${formatDate(m.dueDate)})`);
    if (m.id === current) o.selected = true;
    return o;
  }));
  if (current && current !== state.target) {
    state.target = current;
    const m = byId().get(current);
    state.date = m ? addDays(m.dueDate, 7) : '';
    $('#mp-date').value = state.date;
    runWhatIf();
  }
}

// The frame asks the module's resolver directly; if that isn't reachable from the frame (or
// hangs), it asks the UI Kit host page over the events bridge, which always can.
const pending = new Map();
const FAILED = { ok: false, error: 'The what-if could not run.' };

function relayWhatIf(payload) {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve(FAILED);
    }, 15000);
    pending.set(requestId, (result) => {
      clearTimeout(timer);
      resolve(result || FAILED);
    });
    events.emit('milepost:whatif-request', { requestId, instance: state.instance, ...payload }).catch(() => {});
  });
}

function onWhatIfResult(p) {
  const done = p && pending.get(p.requestId);
  if (!done) return;
  pending.delete(p.requestId);
  done(p.result);
}

async function askWhatIf(payload) {
  try {
    const res = await Promise.race([
      invoke('whatIf', payload),
      new Promise((resolve) => { setTimeout(() => resolve(null), 6000); }),
    ]);
    if (res && typeof res.ok === 'boolean') return res;
  } catch {
    /* fall through to the host */
  }
  return relayWhatIf(payload);
}

let whatIfTimer = null;
let whatIfSeq = 0;
function runWhatIf() {
  clearTimeout(whatIfTimer);
  whatIfTimer = setTimeout(async () => {
    if (!state.target || !toISODate(state.date)) return;
    const seq = (whatIfSeq += 1);
    summary.replaceChildren(el('span', { class: 'mp-sentence' }, 'Working out the ripple…'));
    try {
      const res = await askWhatIf({ milestoneId: state.target, newDate: state.date });
      if (seq !== whatIfSeq) return;
      if (res && res.ok) {
        state.whatIf = res.data;
        state.whatIfError = null;
      } else {
        state.whatIf = null;
        state.whatIfError = res?.error || 'The what-if could not run.';
      }
    } catch (err) {
      state.whatIfError = 'The what-if could not run.';
    }
    if (state.view === 'whatif') render({ animate: true });
  }, 250);
}

// ------------------------------------------------------------------ wiring

function onData(payload) {
  if (!payload || !payload.model) return;
  if (payload.instance && state.instance && payload.instance !== state.instance) return;
  const prev = state.model;
  state.model = payload.model;
  if (payload.mode && payload.mode !== state.mode) {
    state.mode = payload.mode;
    app.setAttribute('data-mode', state.mode);
    if (state.mode !== 'full' && state.view === 'whatif') state.view = 'roadmap';
  }
  state.changed = changedIds(prev, payload.model);
  if (payload.view && payload.view !== state.view && !prev) state.view = payload.view;
  if (state.view === 'whatif' && state.target) runWhatIf();
  render({ animate: !prev, changes: !!prev && state.changed.length > 0 });
}

function bindControls() {
  document.querySelectorAll('.mp-tabs [role="tab"]').forEach((b) => b.addEventListener('click', () => setView(b.getAttribute('data-view'))));
  $('#mp-group').addEventListener('change', (e) => { state.groupBy = e.target.value; render({ animate: true }); });
  $('#mp-moves').addEventListener('change', (e) => { state.showMoves = e.target.checked; render(); });
  $('#mp-replay').addEventListener('click', () => { state.changed = []; render({ animate: true }); });
  $('#mp-target').addEventListener('change', (e) => {
    state.target = e.target.value;
    const m = byId().get(state.target);
    state.date = m ? addDays(m.dueDate, 7) : state.date;
    $('#mp-date').value = state.date;
    runWhatIf();
  });
  $('#mp-date').addEventListener('change', (e) => { state.date = e.target.value; runWhatIf(); });
  document.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => {
    const m = byId().get(state.target);
    if (!m) return;
    state.date = addDays(m.dueDate, Number(b.getAttribute('data-shift')));
    $('#mp-date').value = state.date;
    runWhatIf();
  }));
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.model && Math.abs(chartWidth() - state.width) > 40) render(); }, 200);
  });
}

async function init() {
  bindControls();
  try {
    await view.theme.enable();
  } catch {
    /* light theme */
  }
  try {
    const ctx = await view.getContext();
    state.instance = ctx?.localId || ctx?.extension?.localId || null;
  } catch {
    /* single instance */
  }
  await events.on('milepost:data', onData);
  await events.on('milepost:whatif-result', onWhatIfResult);
  const hello = () => events.emit('milepost:frame-ready', { instance: state.instance }).catch(() => {});
  hello();
  // The UI Kit side may mount after us: say hello again until data arrives.
  for (const ms of [800, 2000, 4000]) setTimeout(() => { if (!state.model) hello(); }, ms);
}

init();
