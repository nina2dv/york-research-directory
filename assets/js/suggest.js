/* York Research Directory — search suggestions under the search boxes (entries, topics, people, departments). */

import { $, $$, esc, fold, plural } from './util.js';
import { detailLoaded, entriesOf, ITEMS, onDetail, PEOPLE } from './data.js';
import { facCss, facShort, ICON } from './labels.js';
import { alts, findIn, highlight, matchEntry, parseQuery } from './search.js';
import { setQuery } from './results.js';
import { openItem, openPerson } from './drawer.js';

/* ------------------------------------------------------------ suggestions */
// Worked out on first use (the first search, or opening an entry).
let suggest = null;
// The names in a lead string, without roles in parentheses or titles ("Dr. Jane Doe (PI); John Roe").
export const namesIn = (lead) => (lead || '').replace(/\([^)]*\)/g, ' ').split(/;|\/|,|\s+&\s+|\s+and\s+/)
  .map((s) => s.replace(/^\s*(Dr\.?|Prof\.?|Professor)\s+/i, '').replace(/\s+/g, ' ').trim());
export function suggestions() {
  if (suggest) return suggest;
  const people = new Map(), topics = new Map(), depts = new Map();
  const NOT_PERSON = /\b(centre|center|department|faculty|school|institute|university|lab|laboratory|group|team|network|stated|various|program|unit|office|committee|collective|students?|members?|partners?)\b/i;
  for (const it of ITEMS) {
    for (const p of namesIn(it.lead)) {
      if (p.length < 5 || p.length > 36 || !/\s/.test(p) || NOT_PERSON.test(p) || !/^[A-ZÀ-Ý]/.test(p)) continue;
      const e = people.get(p) || { label: p, count: 0, fac: it.faculties[0] }; e.count++; people.set(p, e);
    }
    for (const k of it.keywords || []) { const key = k.toLowerCase(); const e = topics.get(key) || { label: k, count: 0 }; e.count++; topics.set(key, e); }
    for (const d of it.departments || []) { const e = depts.get(d) || { label: d, count: 0, fac: it.faculties[0] }; e.count++; depts.set(d, e); }
  }
  const prep = (m) => [...m.values()].map((e) => ({ ...e, f: fold(e.label) }));
  return (suggest = { people: prep(people), topics: prep(topics), depts: prep(depts) });
}

// Once the detail file is in, people suggestions come from the people table and open the person.
let peopleSuggest = null;
function personSuggestions() {
  if (!detailLoaded) return suggestions().people;
  if (!peopleSuggest) {
    peopleSuggest = Object.entries(PEOPLE).map(([pid, p]) => {
      const first = entriesOf(pid)[0];
      return { pid, label: p.n, count: p.c || 0, fac: p.f || (first && first.it.faculties[0]) || '', f: fold(p.n) };
    });
  }
  return peopleSuggest;
}

export function matchList(list, toks, n) {
  const out = [];
  for (const e of list) {
    let ok = true, start = false;
    for (const tok of toks) {
      let hit = null;
      for (const t of alts(tok)) { hit = findIn(e.f, t); if (hit) break; }
      if (!hit) { ok = false; break; }
      if (hit[1]) start = true;
    }
    if (ok) out.push({ e, s: (alts(toks[0]).some((t) => e.f.startsWith(t)) ? 100 : start ? 50 : 0) + Math.min(e.count, 40) });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.e);
}

const SG_ICON = {
  entry: '', // a faculty-coloured dot, drawn in CSS
  topic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/></svg>',
  person: ICON.user,
  dept: ICON.building,
};

export function attachSuggest(inp, panel) {
  let opts = [], active = -1;
  const close = () => {
    panel.hidden = true; active = -1;
    inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant');
  };
  function render() {
    const q = inp.value.trim();
    const pq = parseQuery(q);
    // Topics, people and departments are suggested for the part being typed (after the last OR).
    const toks = pq.groups[pq.groups.length - 1] || [];
    if (q.length < 2 || !toks.length) { close(); return; }
    const ents = [];
    for (const it of ITEMS) { const s = matchEntry(it, pq); if (s) ents.push([it, s]); }
    ents.sort((a, b) => b[1] - a[1]);
    const groups = [
      ['Entries', ents.slice(0, 4).map(([it]) => ({ kind: 'entry', id: it.id, label: it.name, meta: `${facShort(it.faculties[0])} · ${it.type}`, c: facCss(it.faculties[0]) }))],
      ['Topics', matchList(suggestions().topics, toks, 3).map((e) => ({ kind: 'topic', q: e.label, label: e.label, meta: plural(e.count, 'entry', 'entries') }))],
      ['People', matchList(personSuggestions(), toks, 3).map((e) => ({ kind: 'person', pid: e.pid, q: e.label, label: e.label, meta: plural(e.count, 'entry', 'entries'), c: facCss(e.fac) }))],
      ['Departments', matchList(suggestions().depts, toks, 2).map((e) => ({ kind: 'dept', q: e.label, label: e.label, meta: facShort(e.fac), c: facCss(e.fac) }))],
    ].filter((g) => g[1].length);
    opts = groups.flatMap((g) => g[1]);
    active = -1;
    if (!opts.length) {
      panel.innerHTML = `<div class="sg-empty">No matches for “${esc(q)}”. Try a broader word.</div>`;
    } else {
      let i = 0;
      panel.innerHTML = groups.map(([title, list]) => `<div class="sg-group" role="group" aria-label="${title}">
          <div class="sg-title">${title}</div>
          ${list.map((o) => { const idx = i++; return `<div class="sg-opt" role="option" id="${panel.id}-o${idx}" data-idx="${idx}" aria-selected="false">
            <span class="sg-ic sg-${o.kind}" style="${o.c ? `--c:${o.c}` : ''}">${SG_ICON[o.kind]}</span>
            <span class="sg-label">${highlight(o.label, toks)}</span>
            <span class="sg-meta">${esc(o.meta)}</span></div>`; }).join('')}
        </div>`).join('') +
        `<div class="sg-foot"><span><kbd class="k">↵</kbd> all ${plural(ents.length, 'result', 'results')}</span><span><kbd class="k">↑</kbd><kbd class="k">↓</kbd> navigate · <kbd class="k">esc</kbd> close</span></div>`;
    }
    panel.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
    inp.removeAttribute('aria-activedescendant');
  }
  function setActive(i) {
    active = i;
    $$('.sg-opt', panel).forEach((el) => el.setAttribute('aria-selected', String(+el.dataset.idx === i)));
    const el = $(`#${panel.id}-o${i}`);
    if (el) { el.scrollIntoView({ block: 'nearest' }); inp.setAttribute('aria-activedescendant', el.id); }
  }
  function choose(o) {
    close();
    if (o.kind === 'entry') openItem(o.id);
    else if (o.pid) { inp.blur(); openPerson(o.pid); }
    else { setQuery(o.q); inp.blur(); }
  }
  // Full text and people arrive late: refresh an open list, unless a choice is already being made in it.
  onDetail(() => { if (!panel.hidden && active < 0) render(); });
  inp.addEventListener('input', render);
  inp.addEventListener('focus', render);
  // Close shortly after focus leaves, but not if it came straight back (a quick re-click or
  // Shift+Tab return would otherwise have its freshly opened list shut on it).
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) close(); }, 100));
  panel.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
  panel.addEventListener('click', (e) => { const el = e.target.closest('.sg-opt'); if (el) choose(opts[+el.dataset.idx]); });
  panel.addEventListener('pointermove', (e) => { const el = e.target.closest('.sg-opt'); if (el && +el.dataset.idx !== active) setActive(+el.dataset.idx); });
  inp.addEventListener('keydown', (e) => {
    if (panel.hidden || !opts.length) {
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      else if (e.key === 'Enter') close();
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % opts.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active <= 0 ? opts.length - 1 : active - 1); }
    else if (e.key === 'Enter' && active > -1) { e.preventDefault(); e.stopImmediatePropagation(); choose(opts[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    else if (e.key === 'Enter') close();
  });
  return { close };
}
