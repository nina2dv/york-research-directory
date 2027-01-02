/* York Research Directory — search and filter state, the URL that mirrors it, and computing the filtered, sorted results. */

import { compare, store } from './util.js';
import { BY_ID, ITEMS, PAGE, SORTS, VIEWS } from './data.js';
import { STATUS_ORDER } from './labels.js';
import { matchEntry, query, setSearch, tokens } from './search.js';
import { takesStudents } from './openings.js';

/* ------------------------------------------------------------ state */
const savedView = store.get('view');
export const state = {
  q: '',
  fac: new Set(),
  type: new Set(),
  status: new Set(),
  web: false,
  open: false, // only entries (and people) that say they're taking students
  sort: 'relevance',
  view: VIEWS.includes(savedView) ? savedView : 'cards',
  // Graph: 'structure', or the Network linking entries through 'topics' or 'people'. With topics,
  // gpeople adds people too (linked to entries they lead and to topics in their interests).
  gmode: 'topics',
  gpeople: false,
  gshared: false, // people only: just people on two or more entries in view
  savedOnly: false,
  shared: null, // a Set of entry ids from a shared-list link (?list=…), or null
  shown: PAGE,
};
export let results = [];

// Saved entries live in this browser only (a personal shortlist).
export const saved = new Set();
// Another tab may have changed the list since, so read it again before every change; otherwise the last tab
// to save would undo what the others did. Returns whether anything changed here.
export function readSaved() {
  let ids = [];
  try { ids = JSON.parse(store.get('saved') || '[]').filter((id) => BY_ID.has(id)); } catch (e) { /* damaged: start again */ }
  if (ids.length === saved.size && ids.every((id) => saved.has(id))) return false;
  saved.clear();
  ids.forEach((id) => saved.add(id));
  return true;
}
readSaved();
export function setSaved(ids, on) {
  if (store.get('saved') !== null) readSaved(); // null: nothing stored yet, or storage is blocked
  ids.forEach((id) => (on ? saved.add(id) : saved.delete(id)));
  store.set('saved', JSON.stringify([...saved]));
}

// fromHistory: called on back/forward, where a missing param means its default.
export function readURL(fromHistory) {
  const p = new URLSearchParams(location.search);
  // Drop unknown values so a stale or hand-edited link can't break the page.
  const known = (key, allowed) => new Set(p.getAll(key).filter((v) => allowed.includes(v)));
  state.q = (p.get('q') || '').trim();
  state.fac = known('fac', facetOrder.fac);
  state.type = known('type', facetOrder.type);
  state.status = known('status', facetOrder.status);
  state.web = p.get('web') === '1';
  state.open = p.get('open') === '1';
  state.sort = SORTS.includes(p.get('sort')) ? p.get('sort') : 'relevance';
  state.savedOnly = p.get('saved') === '1';
  // Unknown ids (renamed or removed entries) are dropped; an all-stale list means no list.
  const list = (p.get('list') || '').split(',').filter((id) => BY_ID.has(id));
  state.shared = list.length ? new Set(list) : null;
  if (VIEWS.includes(p.get('view'))) state.view = p.get('view');
  else if (fromHistory) state.view = 'cards';
  state.gmode = ['structure', 'people'].includes(p.get('g')) ? p.get('g') : 'topics';
  state.gpeople = p.get('gp') === '1';
  state.gshared = p.get('gs') === '1';
}

// Discrete changes (a filter, the view, the sort) get their own history entry so Back undoes
// them; typing replaces the entry it started, so Back doesn't step through every keystroke.
export function writeURL(mode = 'push') {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  state.fac.forEach((v) => p.append('fac', v));
  state.type.forEach((v) => p.append('type', v));
  state.status.forEach((v) => p.append('status', v));
  if (state.web) p.set('web', '1');
  if (state.open) p.set('open', '1');
  if (state.savedOnly) p.set('saved', '1');
  if (state.shared) p.set('list', [...state.shared].join(','));
  if (state.sort !== 'relevance') p.set('sort', state.sort);
  if (state.view !== 'cards') p.set('view', state.view);
  if (state.view === 'graph' && state.gmode !== 'topics') p.set('g', state.gmode);
  if (state.view === 'graph' && state.gmode === 'topics' && state.gpeople) p.set('gp', '1');
  if (state.view === 'graph' && state.gmode === 'people' && state.gshared) p.set('gs', '1');
  const qs = p.toString();
  const search = qs ? '?' + qs : '';
  if (mode === 'push' && search !== location.search) history.pushState(null, '', location.pathname + search + location.hash);
  else history.replaceState(history.state, '', location.pathname + search + location.hash);
}

/* ------------------------------------------------------------ filtering */
// Each entry's place in the A–Z list (ignoring punctuation before the name), so later sorts compare numbers.
ITEMS.map((it) => [it.name.replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase(), it])
  .sort((a, b) => compare(a[0], b[0])).forEach(([, it], i) => { it._az = i; });

function passes(it, skip) {
  if (skip !== 'open' && state.open && !takesStudents(it)) return false;
  if (skip !== 'fac' && state.fac.size && !it.faculties.some((f) => state.fac.has(f))) return false;
  if (skip !== 'type' && state.type.size && !state.type.has(it.type)) return false;
  if (skip !== 'status' && state.status.size && !state.status.has(it.status)) return false;
  return true;
}

export function compute() {
  setSearch(state.q);
  const base = [];
  for (const it of ITEMS) {
    if (state.web && !it.url) continue;
    if (state.savedOnly && !saved.has(it.id)) continue;
    if (state.shared && !state.shared.has(it.id)) continue;
    if (query.active) {
      const s = matchEntry(it, query);
      if (!s) continue;
      it._score = s;
    } else it._score = 0;
    base.push(it);
  }

  const counts = { fac: {}, type: {}, status: {}, open: 0 };
  for (const it of base) {
    if (takesStudents(it) && passes(it, 'open')) counts.open++;
    if (passes(it, 'fac')) for (const f of it.faculties) counts.fac[f] = (counts.fac[f] || 0) + 1;
    if (passes(it, 'type')) counts.type[it.type] = (counts.type[it.type] || 0) + 1;
    if (passes(it, 'status')) counts.status[it.status] = (counts.status[it.status] || 0) + 1;
  }

  results = base.filter((it) => passes(it));
  const byName = (a, b) => a._az - b._az;
  const sort = state.sort === 'relevance' && !tokens.length ? 'az' : state.sort;
  const cmp = {
    relevance: (a, b) => b._score - a._score || byName(a, b),
    za: (a, b) => byName(b, a),
    faculty: (a, b) => compare(a.faculties[0], b.faculties[0]) || compare(a.departments?.[0] || '', b.departments?.[0] || '') || byName(a, b),
    type: (a, b) => compare(a.type, b.type) || byName(a, b),
    lead: (a, b) => (!a.lead) - (!b.lead) || compare(a.lead || '', b.lead || '') || byName(a, b),
    az: byName,
  }[sort] || byName;
  results.sort(cmp);
  return counts;
}

/* ------------------------------------------------------------ facets */
const tally = (fn) => ITEMS.reduce((m, it) => { [].concat(fn(it)).forEach((v) => (m[v] = (m[v] || 0) + 1)); return m; }, {});
const byCount = (m, last) => {
  const keys = Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  for (const l of last) { const i = keys.indexOf(l); if (i > -1) keys.push(...keys.splice(i, 1)); }
  return keys;
};
export const facetOrder = {
  fac: byCount(tally((it) => it.faculties), ['University-wide & Other']),
  type: byCount(tally((it) => it.type), ['Other']),
  status: STATUS_ORDER.filter((s) => ITEMS.some((it) => it.status === s)),
};

export function filterCount() {
  return state.fac.size + state.type.size + state.status.size + (state.web ? 1 : 0) + (state.open ? 1 : 0) + (state.savedOnly ? 1 : 0) + (state.shared ? 1 : 0);
}

export function clearFilters() {
  state.fac.clear(); state.type.clear(); state.status.clear(); state.web = false; state.open = false; state.savedOnly = false; state.shared = null;
}
// Clearing several filters at once is easy to do by accident and tedious to rebuild, so offer Undo.
export const snapshot = () => ({ q: state.q, fac: [...state.fac], type: [...state.type], status: [...state.status], web: state.web, open: state.open, savedOnly: state.savedOnly, shared: state.shared && [...state.shared] });
export function restoreSnapshot(s) {
  Object.assign(state, { q: s.q, fac: new Set(s.fac), type: new Set(s.type), status: new Set(s.status), web: s.web, open: s.open, savedOnly: s.savedOnly, shared: s.shared && new Set(s.shared) });
}
// Removes one active filter: key and value as on its button (data-remove, data-value).
export function removeFilter(key, value) {
  if (key === 'q') state.q = '';
  else if (key === 'web' || key === 'open') state[key] = false;
  else if (key === 'saved') state.savedOnly = false;
  else if (key === 'shared') state.shared = null;
  else state[key].delete(value);
}
