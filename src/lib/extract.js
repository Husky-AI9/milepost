// Finds milestone and promise language in meeting notes and plans ("we'll have SSO ready by
// 1 Dec", "Support will publish the help article by 14 Dec", "Legal signs off the DPA update
// before the 4.2 launch"). Deterministic and explainable: every suggestion carries the
// sentence it came from, and a person must confirm it before it becomes a milestone.
import { toISODate, fromParts, addDays, diffDays, endOfMonth, endOfQuarter, weekday, todayISO } from './dates.js';

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
  dec: 11, december: 11,
};
const WEEKDAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const PROMISE_CUE = /\b(we['’]ll|we will|we['’]re going to|we are going to|we can (?:have|deliver|ship|get)|we commit(?:ted)?|committed to|commit to|promised?|guarantee[ds]?|will (?:be|have|ship|deliver|get|go|land|release|publish|launch|send|sign|start|finish|complete|run|host|close|announce|update|roll out)|should be (?:ready|live|done|available)|(?:ready|live|available|done|in place|fixed|resolved|shipped|delivered) (?:by|before))\b/i;
// Milestone phrasing without promise words: "launches on 9 Feb", "go-live 20 Feb", "fieldwork starts 9 Jan".
const MILESTONE_CUE = /\b(launch(?:es|ing)?|go(?:es)?[- ]live|deadline|due (?:on|by)|fieldwork|goes out|ships?|releases?|signs? off|kick[- ]?off|cut[- ]?over|freeze|starts? on|sends?|publish(?:es)?)\b/i;
// "before the 4.2 launch", "by the Acme go-live": a date taken from a milestone we already track.
const RELATIVE_REF = /\b(before|ahead of|by|in time for)\s+(?:the\s+)?([\w.\- ]{1,40}?)\s+(launch|release|go[- ]?live|ship(?:s|ping)?|cut[- ]?over)\b/i;
const LEAD = /\b(by|before|no later than|on or before|until|in time for|on)\s*$/i;

function inferYear(monthIndex, day, refISO) {
  const refYear = Number(refISO.slice(0, 4));
  const candidate = fromParts(refYear, monthIndex, day);
  if (!candidate) return null;
  // A date more than a month behind the meeting means next year ("by 15 Jan" said in November).
  return diffDays(candidate, refISO) < -30 ? fromParts(refYear + 1, monthIndex, day) : candidate;
}

function nextWeekday(refISO, target, skipWeek) {
  let delta = (target - weekday(refISO) + 7) % 7;
  if (skipWeek) delta += 7;
  return addDays(refISO, delta);
}

/** All date phrases in a string with their positions. */
export function findDates(text, refISO = todayISO()) {
  const out = [];
  const push = (match, iso) => {
    if (iso) out.push({ index: match.index, end: match.index + match[0].length, text: match[0], iso });
  };
  let m;
  const isoRe = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = isoRe.exec(text))) push(m, toISODate(m[0]));

  const dmy = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\.?(?:,?\\s+(\\d{4}))?\\b`, 'gi');
  while ((m = dmy.exec(text))) {
    const mi = MONTHS[m[2].toLowerCase()];
    push(m, m[3] ? fromParts(+m[3], mi, +m[1]) : inferYear(mi, +m[1], refISO));
  }
  const mdy = new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'gi');
  while ((m = mdy.exec(text))) {
    const mi = MONTHS[m[1].toLowerCase()];
    push(m, m[3] ? fromParts(+m[3], mi, +m[2]) : inferYear(mi, +m[2], refISO));
  }
  const slash = /\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g; // US style m/d/y
  while ((m = slash.exec(text))) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    push(m, fromParts(y, +m[1] - 1, +m[2]));
  }
  const eoq = /\b(?:end of\s+)?q([1-4])(?:\s+(?:fy)?(\d{2,4}))?\b/gi;
  while ((m = eoq.exec(text))) {
    let y = m[2] ? (m[2].length === 2 ? 2000 + +m[2] : +m[2]) : Number(refISO.slice(0, 4));
    let iso = endOfQuarter(y, +m[1]);
    if (!m[2] && iso < refISO) iso = endOfQuarter(y + 1, +m[1]);
    push(m, iso);
  }
  const eoPeriod = /\bend of (?:the |this )?(month|quarter|year|week)\b/gi;
  while ((m = eoPeriod.exec(text))) {
    const p = m[1].toLowerCase();
    const y = Number(refISO.slice(0, 4));
    if (p === 'month') push(m, endOfMonth(refISO));
    else if (p === 'year') push(m, `${y}-12-31`);
    else if (p === 'week') push(m, nextWeekday(refISO, 5, false));
    else push(m, endOfQuarter(y, Math.floor((Number(refISO.slice(5, 7)) - 1) / 3) + 1));
  }
  const wd = /\b(next|this)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
  while ((m = wd.exec(text))) {
    push(m, nextWeekday(refISO, WEEKDAYS[m[2].toLowerCase()], (m[1] || '').toLowerCase() === 'next'));
  }
  const rel = /\b(tomorrow|next week|next month)\b/gi;
  while ((m = rel.exec(text))) {
    const r = m[1].toLowerCase();
    push(m, r === 'tomorrow' ? addDays(refISO, 1) : r === 'next week' ? nextWeekday(refISO, 5, true) : endOfMonth(addDays(endOfMonth(refISO), 1)));
  }
  // Drop matches that sit inside a longer match ("Dec 1" inside "1 Dec 2026").
  out.sort((a, b) => a.index - b.index || b.end - a.end);
  return out.filter((d, i) => !out.some((o, j) => j !== i && o.index <= d.index && o.end >= d.end && o.end - o.index > d.end - d.index));
}

export function htmlToText(html) {
  return String(html || '')
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/tr|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(rsquo|lsquo|#39|#8217);/g, '’')
    .replace(/&(rdquo|ldquo|quot|#8220|#8221);/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

export function splitSentences(text) {
  return String(text || '')
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
}

const SUFFIX = '(?:ready|live|available|done|shipped|delivered|deployed|released|launched|in place|fixed|resolved|out|completed|finished|working|supported)';

function tidy(s) {
  let t = String(s || '')
    .replace(/^(?:and|but|so|that|then|also)\s+/i, '')
    .replace(/^(?:we['’]ll|we will|we['’]re going to|we are going to|we can|we|i|they)\s+/i, '')
    .replace(/[\s,;:.\-–—]+$/g, '')
    .replace(/\s+(?:starts?|begins?|launch(?:es)?|ships?|go(?:es)? live|is due|due|kicks? off|goes out|happens?|opens?|closes?)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > 120) t = `${t.slice(0, 117)}…`;
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export function guessTitle(sentence, dateIndex) {
  const before = sentence.slice(0, dateIndex).replace(LEAD, '').trim();
  const willSuffix = `\\s+(?:will|should|is going to|are going to|would)\\s+(?:be\\s+)?${SUFFIX}`;
  const patterns = [
    // "We promised Globex the bulk user import"
    /\b(?:promised?|committed to|commit to|guarantee[ds]?|assured)\s+(?:(?:[A-Z][\w&.\-]*\s+){1,3}(?:that\s+)?)?(?:the\s+|a\s+|an\s+|their\s+|our\s+)?(.+?)(?:\s+(?:will|would)\s+(?:be\s+)?\w+)?$/,
    // "... told Acme that SSO will be ready"
    new RegExp(`\\b(?:that|and)\\s+(?:the\\s+|our\\s+)?([A-Za-z0-9][^,;:]*?)${willSuffix}`, 'i'),
    // "The fix will be deployed" / "SSO should be live"
    new RegExp(`(?:^|[,;:]\\s*)(?:the\\s+|our\\s+)?([A-Za-z0-9][^,;:]*?)${willSuffix}`, 'i'),
    // "Support will publish the SSO help article" / "Marketing will send the launch email"
    /\b(?:will|to)\s+(?:publish|send|launch|ship|release|deliver|finish|complete|sign off|start|run|host|update|announce|roll out|close)\s+(?:the\s+|a\s+|an\s+|our\s+|their\s+)?(.+)$/i,
    // "Marketing sends the launch email" / "Legal signs off the DPA update"
    /\b(?:sends?|publish(?:es)?|ships?|launch(?:es)?|releases?|signs? off|runs?|hosts?|announces?|rolls? out|delivers?|completes?)\s+(?:the\s+|a\s+|an\s+|our\s+|their\s+)?(.+)$/i,
    // "We'll have SSO login ready" / "We can deliver a Salesforce sync v2"
    new RegExp(`\\b(?:have|get|deliver|ship|release|launch|finish|complete|provide|fix|roll out|enable|build|add|support|turn on)\\s+(?:the\\s+|a\\s+|an\\s+|your\\s+|their\\s+|our\\s+)?(.+?)(?:\\s+${SUFFIX})?$`, 'i'),
  ];
  for (const re of patterns) {
    const m = before.match(re);
    if (m && m[1] && m[1].split(' ').length <= 12) {
      const t = tidy(m[1]);
      if (t.length >= 2) return t;
    }
  }
  return tidy(before.split(/[,;:]/).pop()) || tidy(sentence).slice(0, 80);
}

const NOT_CUSTOMERS = new Set(['We', 'I', 'The', 'They', 'Our', 'It', 'This', 'That', 'Engineering', 'Product', 'Sales', 'Support', 'Team']);

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Acme" -> "Acme Corp" when exactly one existing customer starts with that name. */
export function matchKnownCustomer(name, knownCustomers = []) {
  if (!name) return null;
  const n = name.trim().toLowerCase();
  const exact = knownCustomers.find((k) => k && k.toLowerCase() === n);
  if (exact) return exact;
  const prefix = knownCustomers.filter((k) => k && (k.toLowerCase().startsWith(`${n} `) || n.startsWith(`${k.toLowerCase()} `)));
  return prefix.length === 1 ? prefix[0] : null;
}

export function guessCustomer(sentence, knownCustomers = []) {
  for (const name of knownCustomers) {
    if (name && new RegExp(`\\b${escapeRe(name)}\\b`, 'i').test(sentence)) return name;
  }
  // Short form of an existing customer ("Acme" for "Acme Corp"), if it is unambiguous.
  for (const name of knownCustomers) {
    const first = (name || '').split(/\s+/)[0];
    if (first && first.length >= 3 && first !== name && !NOT_CUSTOMERS.has(first)
      && new RegExp(`\\b${escapeRe(first)}\\b`).test(sentence)
      && matchKnownCustomer(first, knownCustomers) === name) return name;
  }
  const corp = sentence.match(/\b([A-Z][\w&\-]*(?:\s+[A-Z][\w&\-]*){0,2})\s+(?:Corp(?:oration)?|Inc|Ltd|LLC|GmbH|Group|Co)\b\.?/);
  if (corp) return corp[0].replace(/\.$/, '');
  const told = sentence.match(/\b(?:told|promised|assured|for|customer)\s+([A-Z][\w&\-]+(?:\s+[A-Z][\w&\-]+){0,2})/);
  if (told && !NOT_CUSTOMERS.has(told[1].split(' ')[0])) return matchKnownCustomer(told[1], knownCustomers) || told[1];
  return null;
}

const TYPE_WORDS = [
  ['release', /\brelease\b|\bversion\b/i],
  ['customer', /\bgo[- ]?live\b|\bonboarding\b/i],
  ['contract', /\bcontract\b|\brenewal\b|\bSOW\b|\bDPA\b/i],
  ['audit', /\baudit\b|\bfieldwork\b|\bSOC ?2\b|\bISO ?27001\b/i],
  ['event', /\btrade show\b|\bconference\b|\bwebinar\b|\bsummit\b|\bevent\b|\bbooth\b/i],
  ['launch', /\blaunch\b|\bannounce/i],
];
const TEAM_WORDS = [
  ['Support', /\bsupport\b|\bhelp (?:article|center|centre)\b|\bservice desk\b/i],
  ['Docs', /\bdocs?\b|\bdocumentation\b|\brelease notes\b/i],
  ['Sales', /\bsales\b|\benablement\b|\bAEs?\b/i],
  ['Marketing', /\bmarketing\b|\blaunch (?:post|email|blog)\b|\bblog\b|\bcampaign\b|\bpress release\b/i],
  ['Legal', /\blegal\b|\bDPA\b|\bcontract\b|\bterms\b/i],
  ['Finance', /\bfinance\b|\bbilling\b|\binvoic|\bpricing\b/i],
  ['Compliance', /\bcompliance\b|\baudit\b|\bSOC ?2\b|\bISO ?27001\b/i],
];
const READINESS_TEAMS = new Set(['Support', 'Docs', 'Sales', 'Marketing']);

export function guessTeam(sentence) {
  const hit = TEAM_WORDS.find(([, re]) => re.test(sentence));
  return hit ? hit[0] : null;
}

/** Keyword map; falls back to customer (a customer is named), launch (a readiness team) or internal. */
export function guessType(sentence, { customer = null, team = null } = {}) {
  const hit = TYPE_WORDS.find(([, re]) => re.test(sentence));
  if (hit) return hit[0];
  if (customer) return 'customer';
  if (team && READINESS_TEAMS.has(team)) return 'launch';
  return 'internal';
}

/** "before the 4.2 launch" -> the tracked milestone it points at, with a working-day offset. */
export function resolveRelative(sentence, knownMilestones = []) {
  const m = sentence.match(RELATIVE_REF);
  if (!m || !knownMilestones.length) return null;
  const ref = m[2].trim().toLowerCase();
  const kind = m[3].toLowerCase().replace(/[- ]/g, '');
  const tokens = ref.split(/\s+/).filter((t) => t.length >= 2 && !['the', 'our', 'their'].includes(t));
  const scored = knownMilestones
    .map((k) => {
      const title = String(k.title || '').toLowerCase();
      const score = tokens.filter((t) => title.includes(t)).length + (title.replace(/[- ]/g, '').includes(kind) ? 0.5 : 0);
      return { k, score };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  const before = /before|ahead of/i.test(m[1]);
  return { milestone: scored[0].k, offsetDays: before ? -1 : 0, text: m[0], index: m.index };
}

/**
 * @returns {Array<{excerpt, title, dueDate, dateText, customer, confidence, type, team, dependsOnId, dependsOnTitle, offsetDays, timing}>}
 */
export function extractPromises(text, { refDate = todayISO(), knownCustomers = [], defaultCustomer = null, knownMilestones = [] } = {}) {
  const results = [];
  const seen = new Set();
  for (const sentence of splitSentences(text)) {
    const cued = PROMISE_CUE.test(sentence) || MILESTONE_CUE.test(sentence);
    if (!cued || sentence.split(/\s+/).length < 4) continue; // headings like "Q1 launch plan"

    const dates = findDates(sentence, refDate);
    const relative = dates.length ? null : resolveRelative(sentence, knownMilestones);
    if (!dates.length && !relative) continue;
    const led = dates.find((d) => LEAD.test(sentence.slice(Math.max(0, d.index - 20), d.index)));
    const date = led || dates[0] || null;
    const index = date ? date.index : relative.index;
    const title = guessTitle(sentence, index);
    const customer = guessCustomer(sentence, knownCustomers) || defaultCustomer;
    const team = guessTeam(sentence);
    const type = guessType(sentence, { customer, team });
    const strong = /\b(we['’]ll|we will|promised?|commit|guarantee|will)\b/i.test(sentence);
    const dueDate = date ? date.iso : relative.milestone.dueDate;
    const key = `${title.toLowerCase()}|${dueDate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      excerpt: sentence.length > 300 ? `${sentence.slice(0, 297)}…` : sentence,
      title,
      dueDate,
      dateText: date ? date.text : relative.text,
      customer,
      confidence: strong && (led || relative) ? 'high' : 'medium',
      type,
      team,
      dependsOnId: relative ? relative.milestone.id : null,
      dependsOnTitle: relative ? relative.milestone.title : null,
      offsetDays: relative ? relative.offsetDays : null,
      timing: 'by',
    });
  }
  return results;
}

export const extractMilestones = extractPromises;

/** Accepts ISO or natural phrases ("1 Dec", "end of Q1") from forms and agents. */
export function normalizeDateInput(value, refDate = todayISO()) {
  const iso = toISODate(value);
  if (iso) return iso;
  const found = findDates(String(value || ''), refDate);
  return found.length ? found[0].iso : null;
}
