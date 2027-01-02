/* York Research Directory — entry point: checks the data loaded, wires page-level events and
 * runs the first render. Each feature lives in its own module next to this file. */

import { $, $$, fold, reduceMotion, store, whenIdle } from './util.js';
import { DATA_OK, loadDetail, onDetail, PAGE } from './data.js';
import { readFacColors } from './labels.js';
import { tokens, warmIndex } from './search.js';
import { readURL, removeFilter, results, state } from './state.js';
import { clearWithUndo, input, input2, INPUTS, keepFocus, lastSearch, renderPaged, refresh, renderPeopleResults, resetAll, runSearch, scrollToResults, setQuery, setView, syncInputs, update } from './results.js';
import { exportCSV, saveShared, shareSaved, toggleSave } from './saved.js';
import { openAbout, renderBrowse, renderTopics } from './home.js';
import { closeItem, openItem, openPerson, syncFromHash } from './drawer.js';
import { closeOnBackdrop, currentTheme, syncThemeColor, syncThemeLabel } from './ui.js';
import { attachSuggest } from './suggest.js';
import { watchHeaderSearch } from './header-search.js';
import './shortcuts.js';
import './feedback.js';

if (DATA_OK) start();
else showLoadError();

// labs.js is missing or invalid: say so instead of showing an empty page.
function showLoadError() {
  document.documentElement.classList.remove('deep');
  document.getElementById('cards').innerHTML =
    '<li class="empty"><h3>The directory couldn’t load</h3><p>Check your connection, then try again.</p>' +
    '<div class="empty-actions"><button type="button" class="btn btn-secondary" onclick="location.reload()">Try again</button></div></li>';
  document.getElementById('cards').removeAttribute('aria-busy');
  document.getElementById('resultsHeading').textContent = 'No entries loaded';
  console.error('York Research Directory: assets/data/labs.js is missing or invalid. Run python3 scripts/build_data.py to generate it.');
}

function start() {
  wireSearch();
  wireFilters();
  wireResults();
  wirePage();
  wireHistory();
  wireHelpAndTheme();
  firstRender();
}

/* ------------------------------------------------------------ events */
function wireSearch() {
  // Search boxes: typing searches; each box has its own suggestions panel.
  for (const inp of INPUTS) {
    attachSuggest(inp, inp.parentElement.querySelector('.suggest'));
    inp.addEventListener('input', () => runSearch(inp));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && inp.value) { e.preventDefault(); setQuery('', { scroll: false }); }
      if (e.key === 'Enter') { e.preventDefault(); state.q = inp.value.trim(); syncInputs(inp); update(); scrollToResults(); }
    });
  }
  $('#clearSearch').addEventListener('click', () => { setQuery('', { scroll: false }); input.focus(); });
  $('#clearSearch2').addEventListener('click', () => { setQuery('', { scroll: false }); input2.focus(); });

  watchHeaderSearch();
}

function wireFilters() {
  $('#filters').addEventListener('change', (e) => {
    const t = e.target;
    const f = t.dataset.facet;
    if (!f && !t.dataset.flag) return;
    if (t.dataset.flag) state[t.dataset.flag] = t.checked;
    else t.checked ? state[f].add(t.value) : state[f].delete(t.value);
    const id = t.id;
    refresh();
    const again = document.getElementById(id);
    if (again) again.focus({ preventScroll: true });
  });
  $('#clearAllSide').addEventListener('click', () => clearWithUndo(true));
  $('#savedToggle').addEventListener('click', () => {
    state.savedOnly = !state.savedOnly;
    refresh();
    scrollToResults();
  });
  $('#exportCsv').addEventListener('click', exportCSV);

  $('#browseGrid').addEventListener('click', (e) => {
    const t = e.target.closest('[data-browse]');
    if (!t) return;
    state.fac.add(t.dataset.browse);
    refresh();
    scrollToResults();
    $('#results').focus({ preventScroll: true });
  });

  $('#activeFilters').addEventListener('click', (e) => {
    if (e.target.closest('[data-share-saved]')) { shareSaved(); return; }
    if (e.target.closest('[data-save-shared]')) { saveShared(); return; }
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const k = b.dataset.remove;
    const at = $$('#activeFilters .pill-remove').indexOf(b);
    if (k === 'all') return resetAll();
    removeFilter(k, b.dataset.value);
    if (k === 'q') syncInputs(null);
    refresh();
    const pills = $$('#activeFilters .pill-remove');
    keepFocus(pills[Math.min(at, pills.length - 1)]); // the next filter, so several can be removed in a row
  });
}

function wireResults() {
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; update(); });

  $$('.views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  // Table header sorting
  $('.table thead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    const s = b.dataset.sort;
    const cur = state.sort === 'relevance' && !tokens.length ? 'az' : state.sort;
    state.sort = s === 'name' ? (cur === 'az' ? 'za' : 'az') : s;
    update();
  });
  // Whole row is clickable; the link inside keeps keyboard + new-tab behaviour.
  $('#tableBody').addEventListener('click', (e) => {
    if (e.target.closest('[data-save]')) return;
    const a = e.target.closest('a[data-id]');
    if (a && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return;
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    e.preventDefault();
    openItem(tr.dataset.id);
  });

  // The link's overlay makes the whole card clickable; the status badge sits above it (for its
  // tooltip), so clicks there are routed to the card too.
  $('#cards').addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card || e.target.closest('[data-save]')) return;
    if (e.target.closest('.card-link') && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return;
    e.preventDefault();
    openItem(card.querySelector('.card-link').dataset.id);
  });

  // Scrolling loads a few pages by itself, then waits for the button. Loading without end kept pushing the
  // footer (feedback, privacy) out of reach until all 900 entries were in.
  const AUTO_PAGES = 3;
  let autoUpTo = PAGE * (1 + AUTO_PAGES);
  $('#loadMore').addEventListener('click', () => {
    const from = state.shown;
    state.shown += PAGE; autoUpTo = state.shown + PAGE * AUTO_PAGES;
    renderPaged(false);
    keepFocus($$(state.view === 'cards' ? '.card-link' : '#tableBody a[data-id]')[from]); // the button goes with the last page
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      if (state.shown <= PAGE) autoUpTo = PAGE * (1 + AUTO_PAGES); // a new list starts over
      if (entries.some((en) => en.isIntersecting) && state.view !== 'graph' && state.shown < Math.min(results.length, autoUpTo)) {
        state.shown += PAGE; renderPaged(false);
      }
    }, { rootMargin: '700px 0px' }).observe($('#loadMoreWrap'));
  }

  $('#emptyReset').addEventListener('click', resetAll);
  $('#emptyKeepQuery').addEventListener('click', () => clearWithUndo(true));
}

// Buttons that can appear anywhere: in cards, rows, the panel, dialogs and the header.
function wirePage() {
  const toTop = $('#toTop');
  addEventListener('scroll', () => { const hide = scrollY < 1400; if (toTop.hidden !== hide) toTop.hidden = hide; }, { passive: true });
  toTop.addEventListener('click', (e) => {
    scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    // Keyboard users land in the search box; for mouse/touch, focusing it would pop the
    // suggestions panel (and the on-screen keyboard on phones) unasked.
    if (e.detail === 0) input.focus({ preventScroll: true }); else toTop.blur();
  });

  document.addEventListener('click', (e) => {
    const sv = e.target.closest('[data-save]');
    if (sv) { e.preventDefault(); toggleSave(sv.dataset.save); return; }
    const unfold = e.target.closest('.d-unfold');
    if (unfold) {
      const box = document.getElementById(unfold.getAttribute('aria-controls'));
      const open = box.classList.toggle('is-folded') === false;
      unfold.setAttribute('aria-expanded', String(open));
      unfold.textContent = open ? 'Show less' : 'Show more';
      return;
    }
    const more = e.target.closest('[data-more-topics]');
    if (more) {
      const box = more.parentElement;
      const open = box.classList.toggle('is-collapsed') === false;
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open ? 'Show fewer' : `Show all ${box.querySelectorAll('[data-topic]').length}`;
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) { openItem(open.dataset.open, { replace: true }); return; }
    const person = e.target.closest('[data-person]');
    if (person) { openPerson(person.dataset.person); return; }
    const topic = e.target.closest('[data-topic]');
    if (topic) {
      const q = topic.dataset.topic;
      if (topic.closest('#drawer')) closeItem(() => setQuery(q));
      else if (fold(state.q) === fold(q)) setQuery('', { scroll: false });
      else setQuery(q);
    }
  });
}

function wireHistory() {
  // Back/forward between filter states: rebuild from the URL. (Closing the drawer also fires
  // popstate, but there only the hash changes.)
  window.addEventListener('popstate', () => {
    if (location.search !== lastSearch) {
      readURL(true);
      syncInputs(null);
      refresh({ url: false });
    }
    syncFromHash();
  });
  window.addEventListener('hashchange', syncFromHash);
}

function wireHelpAndTheme() {
  const about = $('#about');
  $$('[data-open-about]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openAbout(); }));
  $$('[data-close-about]').forEach((b) => b.addEventListener('click', () => about.close()));
  closeOnBackdrop(about);

  $('#themeToggle').addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('theme', next);
  });
}

/* ------------------------------------------------------------ first render */
function firstRender() {
  document.documentElement.classList.remove('deep'); // see index.html: the page is about to show the right entries
  readURL();
  syncInputs(null);
  readFacColors();
  syncThemeLabel();
  syncThemeColor();
  renderTopics();
  renderBrowse();
  update({ url: 'replace', reveal: false });
  syncFromHash();
  onDetail(() => { if (tokens.length || state.open) update({ url: false, resetPage: false, reveal: false }); });
  whenIdle(() => loadDetail().catch(renderPeopleResults).then(() => whenIdle(() => warmIndex())));

  // index.html shows the first entries and filters before this script arrives. A click on one of its controls
  // in that time is remembered there, and done now. (Entry links need no help: they set the #hash.)
  const early = window.earlyClick;
  if (early) (early.id ? document.getElementById(early.id) : early).click();
  window.earlyClick = false;
}
