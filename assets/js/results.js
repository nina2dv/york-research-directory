/* York Research Directory — the results area: update() recomputes and redraws facets, filters, counts and the current view. */

import { $, $$, debounce, esc, fold, plural, reduceMotion, store } from './util.js';
import { entriesOf, ITEMS, PAGE, VIEWS } from './data.js';
import { facCss, facShort, ICON, STATUS } from './labels.js';
import { facetHTML, openFilterHTML } from './facets.js';
import { alts, highlight, matchEntry, query, tokens } from './search.js';
import { clearFilters, compute, filterCount, restoreSnapshot, results, saved, snapshot, state, writeURL } from './state.js';
import { cardHTML, countHTML, rowHTML, syncTableSort } from './cards.js';
import { matchingPeople, peoplePending } from './people.js';
import { syncSavedUI } from './saved.js';
import { graph, graphEl, renderGraph } from './graph-view.js';
import { drawer, openPerson, updateDrawerNav } from './drawer.js';
import { toast } from './ui.js';
import { matchList, suggestions } from './suggest.js';
import { openBadge } from './openings.js';

// The pills row scrolls sideways without a scrollbar; fade whichever edge has more pills beyond it,
// so a cut-off button doesn't look like the end of the row.
function syncFilterFade() {
  const el = $('#activeFilters');
  const max = el.scrollWidth - el.clientWidth;
  el.classList.toggle('fade-end', max > 1 && el.scrollLeft < max - 1);
  el.classList.toggle('fade-start', max > 1 && el.scrollLeft > 1);
}
$('#activeFilters').addEventListener('scroll', syncFilterFade, { passive: true });
new ResizeObserver(syncFilterFade).observe($('#activeFilters'));

function renderActiveFilters() {
  const pills = [];
  const pill = (key, val, label, prefix) =>
    `<button type="button" class="pill-remove" data-remove="${key}" data-value="${esc(val)}" aria-label="Remove filter: ${prefix ? esc(prefix) + ' ' : ''}${esc(label)}">
       ${prefix ? `<span class="k">${esc(prefix)}</span>` : ''}<span class="pill-label" title="${esc(label)}">${esc(label)}</span>${ICON.x}</button>`;
  if (state.q) pills.push(pill('q', '', `“${state.q}”`, 'Search'));
  state.fac.forEach((v) => pills.push(pill('fac', v, facShort(v))));
  state.type.forEach((v) => pills.push(pill('type', v, v)));
  state.status.forEach((v) => pills.push(pill('status', v, STATUS[v].label)));
  if (state.web) pills.push(pill('web', '', 'Has website'));
  if (state.open) pills.push(pill('open', '', 'Taking students'));
  if (state.savedOnly) pills.push(pill('saved', '', 'Saved only'));
  if (state.shared) pills.push(pill('shared', '', plural(state.shared.size, 'entry', 'entries'), 'Shared list'));
  const n = filterCount();
  const el = $('#activeFilters');
  // Saved view can be shared as a link; a shared list can be added to your own saved list.
  const unsavedShared = state.shared ? [...state.shared].filter((id) => !saved.has(id)).length : 0;
  const actions = [
    state.savedOnly && saved.size ? `<button type="button" class="link-btn" data-share-saved title="Copy a link to this list">Share this list</button>` : '',
    unsavedShared ? `<button type="button" class="link-btn" data-save-shared>Save ${plural(unsavedShared, 'entry', 'entries')} to my list</button>` : '',
  ].join('');
  el.hidden = !pills.length;
  el.innerHTML = pills.join('') + (pills.length > 1 ? '<button type="button" class="link-btn" data-remove="all">Clear all</button>' : '') + actions;
  syncFilterFade();
  $('#filterCount').hidden = !n;
  $('#filterCount').textContent = n;
  $('#clearAllSide').hidden = !n;
}

/* ------------------------------------------------------------ paging render */
export function renderPaged(reset) {
  const isCards = state.view === 'cards';
  const list = isCards ? $('#cards') : $('#tableBody');
  const end = Math.min(state.shown, results.length);
  const html = isCards ? cardHTML : rowHTML;
  if (reset) { list.innerHTML = results.slice(0, end).map(html).join(''); list.removeAttribute('aria-busy'); }
  else {
    const from = list.children.length;
    list.insertAdjacentHTML('beforeend', results.slice(from, end).map(html).join(''));
  }
  $('#loadMoreWrap').hidden = end >= results.length;
  $('#loadMore').textContent = `Show more · ${(results.length - end).toLocaleString()} remaining`;
}

// Printing shows what's rendered, so render the rest of the results first (cards and list).
addEventListener('beforeprint', () => {
  if (state.view !== 'graph' && drawer.hidden && state.shown < results.length) { state.shown = results.length; renderPaged(false); }
});

/* ------------------------------------------------------------ main render */
const announce = debounce((msg) => { $('#resultsLive').textContent = msg; }, 700);
function renderCount() {
  const n = results.length, total = ITEMS.length;
  announce(n ? `${plural(n, 'entry', 'entries')} found` : 'No entries found');
  $('#resultsHeading').innerHTML = countHTML(n, total);
  $('#applyFilters').textContent = `Show ${plural(n, 'result', 'results')}`;
}

function renderTopicsActive() {
  const q = fold(state.q).trim();
  $$('#popularTopics .topic-link').forEach((c) => c.classList.toggle('is-active', fold(c.dataset.topic) === q));
}

function applyView() {
  const v = state.view;
  const empty = results.length === 0;
  $$('.views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  $('#cards').hidden = v !== 'cards' || empty;
  $('#tableWrap').hidden = v !== 'list' || empty;
  graphEl.hidden = v !== 'graph' || empty;
  if (graph && graphEl.hidden) graph.pause(); // don't keep settling a graph nobody sees
  $('#sortWrap').hidden = $('#sortLabel').hidden = v === 'graph';
  $('#toolbar').classList.toggle('is-graph', v === 'graph');
  $('#browse').hidden = !!state.q || filterCount() > 0 || v === 'graph';
  $('#empty').hidden = !empty;
  if (empty) $('#loadMoreWrap').hidden = true;
}

// Names the second list when there are two.
const entriesHead = () => (results.length ? `<h3 class="pr-entries">Entries <span class="d-count">${results.length.toLocaleString()}</span></h3>` : '');
// A short preview, so the entries below it are in sight (on a phone, six people filled the whole screen).
const PEOPLE_PREVIEW = 3;
let peopleExpanded = false;
export function renderPeopleResults() {
  const box = $('#peopleResults');
  // The people list is above the entries; hold its place while it loads, so it doesn't push them down.
  if ((tokens.length || state.open) && state.view !== 'graph' && peoplePending()) {
    box.hidden = false;
    box.innerHTML = `<div class="pr-head"><h3>People</h3><p>Finding people who match…</p></div>
      <ul class="pr-list" aria-hidden="true">${'<li class="pr-skel"></li>'.repeat(PEOPLE_PREVIEW)}</ul>${entriesHead()}`;
    return;
  }
  const list = (tokens.length || state.open) && state.view !== 'graph' ? matchingPeople() : [];
  box.hidden = !list.length;
  if (!list.length) { box.innerHTML = ''; return; }
  const shown = peopleExpanded ? list.slice(0, 60) : list.slice(0, PEOPLE_PREVIEW);
  const hitKw = (e) => (e.p.k || []).filter((k) => query.groups.some((g) => g.every((t) => alts(t).some((a) => fold(k).includes(a))))).slice(0, 2);
  const words = tokens.flatMap(alts);
  const hits = (folded) => words.some((a) => folded.includes(a));
  // Why this person matched, when it isn't their name or a research interest: the department, or a
  // few words of their profile around the match (otherwise a profile-only match looks random).
  const why = (e, n) => {
    const kws = hitKw(e);
    if (kws.length) return kws.map((k) => highlight(k, tokens)).join(' · ');
    if (!hits(e.s.name) && e.p.d && hits(e.s.dept)) return highlight(e.p.d, tokens);
    const st = e.p.s || '';
    if (!hits(e.s.name) && st && fold(st).length === st.length) {
      const at = Math.min(...words.map((a) => e.s.st.indexOf(a)).filter((i) => i >= 0));
      if (Number.isFinite(at)) {
        let a = Math.max(0, at - 18), b = Math.min(st.length, at + 70); // the line is one row, so keep the match near its start
        if (a) a = st.indexOf(' ', a) + 1 || a;
        if (b < st.length) b = st.lastIndexOf(' ', b) > at ? st.lastIndexOf(' ', b) : b;
        const bit = st.slice(a, b).replace(/\s+/g, ' ').trim();
        return `Profile: ${a ? '…' : ''}${highlight(bit, tokens)}${b < st.length ? '…' : ''}`;
      }
    }
    return n ? plural(n, 'entry', 'entries') : 'No linked entries';
  };
  box.innerHTML = `<div class="pr-head"><h3>People <span class="d-count">${list.length.toLocaleString()}</span></h3>
      <p>${state.open ? 'They say they’re taking students. ' : ''}Includes researchers with no entry of their own.</p></div>
    <ul class="pr-list">${shown.map((e) => {
      const n = entriesOf(e.pid).length;
      const sub = [e.p.t, e.fac && facShort(e.fac)].filter(Boolean).join('\u00a0· '); // the dot never starts a line
      return `<li><button type="button" data-person="${esc(e.pid)}" style="--c:${facCss(e.fac)}">
        <span class="pr-name"><span class="dot"></span><span>${highlight(e.p.n, tokens)}</span></span>
        ${sub ? `<span class="pr-sub">${esc(sub)}</span>` : ''}
        <span class="pr-why">${why(e, n)}</span>
        ${openBadge(e.p)}
      </button></li>`; }).join('')}</ul>
    ${list.length > PEOPLE_PREVIEW ? `<button type="button" class="link-btn pr-more" id="peopleMore">${peopleExpanded
      ? (list.length > 60 ? `Showing 60 of ${list.length.toLocaleString()}. Refine the search to see others` : 'Show fewer')
      : `Show ${Math.min(list.length, 60) - PEOPLE_PREVIEW} more ${list.length - PEOPLE_PREVIEW === 1 ? 'person' : 'people'}`}</button>` : ''}${entriesHead()}`;
}

// url: 'push' (default), 'replace', or false.
// The graph is rebuilt just after the next paint, so a filter click shows its tick, counts and pills
// straight away; several changes before then (e.g. Clear all) rebuild it once.
let graphQueued = false;
function queueGraph() {
  if (graphQueued) return;
  graphQueued = true;
  requestAnimationFrame(() => setTimeout(() => {
    graphQueued = false;
    if (state.view === 'graph' && results.length) renderGraph();
  }));
}

export function update({ resetPage = true, url = 'push', reveal = resetPage } = {}) {
  if (resetPage) state.shown = PAGE;
  const counts = compute();
  for (const name of ['fac', 'type', 'status']) $('#facet-' + name).innerHTML = facetHTML(name, counts[name]);
  $('#facet-open').innerHTML = openFilterHTML(counts.open);
  renderActiveFilters();
  renderCount();
  applyView();
  if (results.length) {
    if (state.view === 'graph') { $('#loadMoreWrap').hidden = true; queueGraph(); }
    else renderPaged(true);
  }
  if (state.view === 'list') syncTableSort();
  renderTopicsActive();
  if (resetPage) peopleExpanded = false;
  renderPeopleResults();
  // "Best match" only means something with a search; without one, show the A–Z order actually used.
  $('#sort option[value="relevance"]').disabled = !tokens.length;
  $('#sort').value = state.sort === 'relevance' && !tokens.length ? 'az' : state.sort;
  syncSavedUI();
  if (!results.length) renderEmpty();
  // With every filter switched off there is nothing in the sidebar to tab to, so make the list itself scrollable by keyboard.
  const options = $('.filters-body');
  if (options.querySelector('input:enabled')) options.removeAttribute('tabindex'); else options.tabIndex = 0;
  $('#clearSearch').hidden = !state.q;
  $('#clearSearch2').hidden = !state.q;
  $('#searchHint').hidden = !!state.q;
  if (url) writeURL(url);
  lastSearch = location.search;
  updateDrawerNav();
  if (reveal) revealResultsStart();
}

// After a change to what is listed: redraw, and have the graph zoom to fit what's left.
export function refresh(opts) {
  if (graph) graph.refit();
  update(opts);
}

// Say what caused the empty result and offer the smallest fix first.
function renderEmpty() {
  const nf = filterCount();
  const q = state.q;
  // Only offer "Search all entries" when dropping the filters would actually find something.
  const qHits = q && nf ? ITEMS.filter((it) => !query.active || matchEntry(it, query)).length : 0;
  let title, text, reset = 'Clear search and filters', keepQuery = false;
  if (state.savedOnly && !saved.size) {
    title = 'Nothing saved yet';
    text = 'Use the bookmark on any card, row or entry to build a shortlist. It stays in this browser.';
    reset = 'Show all entries';
  } else if (qHits) {
    title = `No results for “${q}” with these filters`;
    text = `${plural(nf, 'filter is', 'filters are')} hiding ${plural(qHits, 'match', 'matches')}. Search all entries, or remove a filter above.`;
    keepQuery = true;
  } else if (q && !$('#peopleResults').hidden) {
    // People matched (listed above) but no entry did: don't say "no results" under a list of results.
    title = `No entries mention “${q}”`;
    text = 'The people above match. Open one to see their profile and any entries they lead.';
    if (!nf) reset = 'Clear search';
  } else if (q) {
    title = `No results for “${q}”`;
    text = 'Check the spelling, use fewer words, or try a broader topic or a surname.';
    if (!nf) reset = 'Clear search';
  } else {
    title = 'No entries match these filters';
    text = 'Remove a filter above to see more entries.';
    reset = 'Clear filters';
  }
  $('#emptyTitle').textContent = title;
  $('#emptyText').textContent = text;
  $('#emptyReset').textContent = reset;
  $('#emptyKeepQuery').hidden = !keepQuery;
  $('#emptyMissing').hidden = !q || !!qHits || (state.savedOnly && !saved.size);
  // Nearby topics and people, matched on the start of each word (catches typos at the end).
  const tries = [];
  if (q && !qHits && !(state.savedOnly && !saved.size)) {
    for (const tok of tokens) {
      for (const stem of [tok, tok.slice(0, Math.max(4, Math.ceil(tok.length * 0.6)))]) {
        if (stem.length < 3) continue;
        for (const e of [...matchList(suggestions().topics, [stem], 3), ...matchList(suggestions().people, [stem], 2)]) {
          if (!tries.some((x) => fold(x) === fold(e.label))) tries.push(e.label);
        }
        if (tries.length >= 4) break;
      }
    }
  }
  const box = $('#emptySuggest');
  box.hidden = !tries.length;
  box.innerHTML = tries.length ? `<span class="empty-try">Try</span>${tries.slice(0, 5).map((t) =>
    `<button type="button" class="topic-link" data-topic="${esc(t)}">${esc(t)}</button>`).join('')}` : '';
}

// Redrawing can remove the button that was just pressed; without this the keyboard position falls back to the
// top of the page.
export function keepFocus(next) {
  const a = document.activeElement;
  if (a && a !== document.body && a.offsetParent) return;
  (next || $('#results')).focus({ preventScroll: true });
}

function restore(s) {
  restoreSnapshot(s);
  syncInputs(null);
  refresh();
}
export function clearWithUndo(keepQuery) {
  const before = snapshot();
  const n = filterCount() + (!keepQuery && state.q ? 1 : 0);
  if (!keepQuery) { state.q = ''; syncInputs(null); }
  clearFilters();
  refresh();
  keepFocus();
  if (n > 1) toast(keepQuery ? `Removed ${n} filters` : 'Cleared search and filters', { label: 'Undo', run: () => restore(before) });
}

export function setView(v) {
  if (!VIEWS.includes(v) || v === state.view) return;
  state.view = v;
  store.set('view', v);
  refresh();
}

/* ------------------------------------------------------------ events */
export const input = $('#q');
export const input2 = $('#q2');
export const INPUTS = [input, input2];
export const syncInputs = (except) => INPUTS.forEach((i) => { if (i !== except) i.value = state.q; });
// The first keystroke of a search adds a history entry; the rest of the typing updates it.
let typing = false;
export const runSearch = debounce((src) => {
  state.q = src.value.trim(); syncInputs(src);
  refresh({ url: typing ? 'replace' : 'push' });
  typing = true;
}, 160);
INPUTS.forEach((i) => i.addEventListener('blur', () => { typing = false; }));

const resultsTop = () => $('#results').getBoundingClientRect().top + scrollY - 70;
export function scrollToResults() {
  const top = resultsTop();
  if (scrollY < top - 10) scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
}
// A rebuilt list starts at its first entry; don't leave the page scrolled into the middle of it.
function revealResultsStart() {
  const top = resultsTop();
  if (scrollY > top + 1) scrollTo({ top });
}
export function setQuery(q, { scroll = true } = {}) {
  state.q = q;
  syncInputs(null);
  refresh();
  if (scroll) scrollToResults();
}
export const resetAll = () => clearWithUndo(false);

$('#peopleResults').addEventListener('click', (e) => {
  if (e.target.closest('#peopleMore')) {
    peopleExpanded = !peopleExpanded;
    renderPeopleResults();
    keepFocus(peopleExpanded ? $$('#peopleResults [data-person]')[PEOPLE_PREVIEW] : $('#peopleMore')); // on to the first new person
    return;
  }
  const b = e.target.closest('[data-person]');
  if (b) openPerson(b.dataset.person);
});

// The query string update() last wrote; popstate compares against it.
export let lastSearch = location.search;
