/* York Research Directory — text search: the per-entry search index, tokenizing, spelling variants, scoring and highlighting. */

import { esc, fold, whenIdle } from './util.js';
import { ITEMS } from './data.js';
import { facShort } from './labels.js';

/* ------------------------------------------------------------ search index */
// Built for each entry when a search first needs it, not at page load; warmIndex() does the rest while idle.
export function indexOf(it) {
  return it._s || (it._s = {
    name: fold(it.name),
    kw: fold((it.keywords || []).join(' · ')),
    lead: fold(it.lead),
    org: fold([it.dept, ...(it.faculties || []), ...(it.faculties || []).map(facShort)].join(' ')),
    proj: fold((it.projects || []).join(' · ')),
    desc: fold(it.desc),
  });
}
export function warmIndex(from = 0) {
  const end = Math.min(from + 60, ITEMS.length);
  for (let i = from; i < end; i++) indexOf(ITEMS[i]);
  if (end < ITEMS.length) whenIdle(() => warmIndex(end));
}
const WEIGHTS = { name: 10, kw: 6, lead: 6, org: 3, proj: 2, desc: 1 };

// Words that describe the directory rather than a topic, so "labs studying memory" searches
// for "memory". Dropped only when the query has other words, so "lab" alone still works.
const STOPWORDS = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'on', 'in', 'into', 'for', 'about', 'with', 'at', 'to', 'by',
  'that', 'which', 'who', 'what', 'where', 'how', 'is', 'are', 'do', 'does', 'any', 'some', 'find', 'show', 'me', 'i', 'my',
  'looking', 'want', 'lab', 'labs', 'laboratory', 'laboratories', 'research', 'researching', 'researcher', 'researchers',
  'study', 'studies', 'studying', 'group', 'groups', 'york', 'yorku', 'professor', 'prof', 'dr']);

// Written as one word or two; searched as one, which also finds the other (SPELLINGS).
const SPLIT_WORDS = /\b(well|cyber)[- ](being|security)\b/g;

function tokenize(q) {
  // Anything that isn't a letter or digit separates words, so "machine-learning", "c++ (robotics"
  // and "🧬 genomics" search for their words instead of matching nothing.
  // One letter and a hyphen belong to the word after them: "e-health" isn't a search for "health".
  const all = fold(q).replace(SPLIT_WORDS, '$1$2')
    .match(/(?<![\p{L}\p{N}-])\p{L}-\p{L}{3,}(?![\p{L}\p{N}-])|[\p{L}\p{N}]+/gu) || [];
  const kept = all.filter((t) => !STOPWORDS.has(t) && t.length > 1);
  if (kept.length) return kept;
  // Only single letters ("r&d", "c#"): search for the text as typed rather than every "r" and "d".
  if (all.length && all.every((t) => t.length === 1)) return [fold(q).replace(/\s+/g, '')];
  return all;
}

// Each search word also matches its Canadian/British or American spelling and its singular,
// so "ageing" finds "aging" and "robots" finds "robotics".
const SPELLINGS = [['ageing', 'aging'], ['centre', 'center'], ['theatre', 'theater'], ['programme', 'program'],
  ['defence', 'defense'], ['licence', 'license'], ['paediatric', 'pediatric'], ['anaesthe', 'anesthe'],
  ['haem', 'hem'], ['oesophag', 'esophag'], ['catalogue', 'catalog'], ['analys', 'analyz'],
  ['women', 'woman'], ['children', 'child'], ['healthcare', 'health care'], ['wellbeing', 'well-being'],
  ['cybersecurity', 'cyber security'], ['ehealth', 'e-health']];
// Short forms people type for topics that entries usually spell out. The short form itself still matches too.
const SHORT_FORMS = {
  adhd: ['attention deficit'], ai: ['artificial intelligence'], ar: ['augmented reality'], asd: ['autism'],
  bci: ['brain-computer interface', 'brain computer interface'], edi: ['equity, diversity'],
  gis: ['geographic information'], hci: ['human-computer interaction', 'human computer interaction'],
  iot: ['internet of things'], llm: ['large language model'], ml: ['machine learning'], mri: ['magnetic resonance'],
  nlp: ['natural language processing'], ptsd: ['post-traumatic stress', 'posttraumatic stress'],
  uav: ['unmanned aerial', 'drone'], vr: ['virtual reality'], xr: ['extended reality', 'mixed reality'],
};
const altCache = new Map();
export function alts(t) {
  let out = altCache.get(t);
  if (out) return out;
  const set = new Set([t]);
  if (t.length > 4 && t.endsWith('ies')) set.add(t.slice(0, -3) + 'y');
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) set.add(t.slice(0, -1));
  for (const v of [...set]) for (const long of SHORT_FORMS[v] || []) set.add(long);
  if (/^\p{L}-/u.test(t)) set.add(t.replace('-', ''));                                 // x-ray → xray
  const num = t.match(/^(\p{L}{3,})(\d+)$/u);
  if (num) set.add(`${num[1]}-${num[2]}`).add(`${num[1]} ${num[2]}`);                  // covid19 → covid-19
  for (const v of [...set]) {
    for (const [a, b] of SPELLINGS) {
      if (v.includes(a)) set.add(v.replace(a, b));
      else if (v.includes(b) && b.length > 3) set.add(v.replace(b, a));
    }
    if (v.length >= 6 && /our$/.test(v)) set.add(v.slice(0, -3) + 'or');               // behaviour → behavior
    if (/is(e|es|ed|ing|ation|ations)$/.test(v)) set.add(v.replace(/is(e|es|ed|ing|ation|ations)$/, 'iz$1')); // organise → organize
    if (/iz(e|es|ed|ing|ation|ations)$/.test(v)) set.add(v.replace(/iz(e|es|ed|ing|ation|ations)$/, 'is$1'));
  }
  out = [...set];
  altCache.set(t, out);
  return out;
}

// Where a search word occurs in a folded text: [index, atWordStart], or null. A word matches at the start
// of a word ("robot" finds "robotics"); only a longer word (6+ letters) may also match inside one
// ("chemistry" finds "biochemistry"), so "lab" and "grant" don't match "collaboration" or "immigrant".
// A one- or two-letter word ("ai", "3d", "19") has to be the whole word, so "ai" doesn't find "aims".
const MID_WORD_MIN = 6;
const notWordChar = (c) => c === undefined || /[^\p{L}\p{N}]/u.test(c);
const isWordStart = (hay, i) => notWordChar(hay[i - 1]);
const fits = (hay, i, t) => isWordStart(hay, i) && (t.length > 2 || notWordChar(hay[i + t.length]));
export function findIn(hay, t) {
  const first = hay.indexOf(t);
  for (let i = first; i !== -1; i = hay.indexOf(t, i + 1)) if (fits(hay, i, t)) return [i, true];
  return first !== -1 && t.length >= MID_WORD_MIN ? [first, false] : null;
}

/* Search operators. Words must all match (typing AND changes nothing); OR separates alternatives
   ("robotics OR drones", "machine learning OR computer vision": OR splits the whole query); -word
   leaves out entries containing that word. A hyphen inside a word ("covid-19") is not an operator. */
export function parseQuery(q) {
  const groups = [[]], not = [];
  for (const raw of String(q || '').split(/\s+/)) {
    if (!raw) continue;
    if (/^or$/i.test(raw)) { groups.push([]); continue; }
    if (/^-[\p{L}\p{N}"]/u.test(raw)) { not.push(...tokenize(raw.slice(1))); continue; }
    groups[groups.length - 1].push(raw);
  }
  const g = groups.map((words) => tokenize(words.join(' '))).filter((t) => t.length);
  const tokens = [...new Set(g.flat())];
  return { groups: g, not: [...new Set(not)], tokens, active: g.length > 0 || not.length > 0 };
}
// The current search, parsed, and the words in it (all OR alternatives; not the -excluded ones), for highlighting.
// Kept here, not in state.js, so this module doesn't depend on that one: each importing the other worked or
// failed depending on which loaded first.
export let query = parseQuery('');
export let tokens = query.tokens;
export function setSearch(q) { query = parseQuery(q); tokens = query.tokens; }

// Best score over the OR alternatives, 0 if an excluded word is present (1 if there are only exclusions).
export function runQuery(pq, scoreGroup, has) {
  if (pq.not.some(has)) return 0;
  if (!pq.groups.length) return 1;
  let best = 0;
  for (const g of pq.groups) { const s = scoreGroup(g, g.join(' ')); if (s > best) best = s; }
  return best;
}
const FIELDS = Object.keys(WEIGHTS);
const entryHas = (it) => (t) => alts(t).some((a) => FIELDS.some((f) => findIn(indexOf(it)[f], a)));
export const matchEntry = (it, pq) => runQuery(pq, (g, phrase) => score(it, g, phrase), entryHas(it));

function score(it, tokens, phrase) {
  const s = indexOf(it);
  let total = 0;
  for (const tok of tokens) {
    let best = 0;
    for (const t of alts(tok)) {
      for (const f in WEIGHTS) {
        const hit = findIn(s[f], t);
        if (!hit) continue;
        const w = WEIGHTS[f] * (hit[1] ? 1.5 : 1) * (t === tok ? 1 : 0.95);
        if (w > best) best = w;
      }
    }
    if (!best) return 0;
    total += best;
  }
  if (tokens.length > 1) {
    if (s.name.includes(phrase)) total += 25;
    else if (s.kw.includes(phrase)) total += 12;
    else if (s.desc.includes(phrase)) total += 4;
  }
  if (s.name.startsWith(phrase)) total += 10;
  return total;
}

/* ------------------------------------------------------------ highlighting */
export function highlight(text, toks = tokens) {
  const safe = esc(text);
  if (!toks.length || !text) return safe;
  const folded = fold(text);
  if (folded.length !== text.length) return safe;
  const ranges = [];
  for (const t of toks.flatMap(alts)) {
    for (let i = folded.indexOf(t); i !== -1; i = folded.indexOf(t, i + t.length)) {
      if (t.length >= MID_WORD_MIN || fits(folded, i, t)) ranges.push([i, i + t.length]);
    }
  }
  if (!ranges.length) return safe;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [ranges[0]];
  for (const r of ranges.slice(1)) {
    const last = merged[merged.length - 1];
    // Join matches separated only by spaces, so a phrase like "machine learning" is one highlight.
    if (r[0] <= last[1] || !text.slice(last[1], r[0]).trim()) last[1] = Math.max(last[1], r[1]); else merged.push(r);
  }
  let out = '', pos = 0;
  for (const [s, e] of merged) { out += esc(text.slice(pos, s)) + '<mark>' + esc(text.slice(s, e)) + '</mark>'; pos = e; }
  return out + esc(text.slice(pos));
}

export function snippet(text, max = 220) {
  if (!text || !tokens.length) return text || '';
  const f = fold(text);
  let first = -1;
  for (const t of tokens.flatMap(alts)) { const hit = findIn(f, t); if (hit && (first === -1 || hit[0] < first)) first = hit[0]; }
  if (first < 140) return text;
  let start = text.lastIndexOf(' ', first - 50);
  if (start < 0) start = first - 50;
  return '…' + text.slice(start + 1, start + 1 + max * 2);
}
