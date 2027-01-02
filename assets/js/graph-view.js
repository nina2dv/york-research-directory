/* York Research Directory — the Graph view: loads d3 and graph.js on first use, renders the graph and wires its controls. */

import { $, $$, esc, loadScript, plural, whenIdle } from './util.js';
import { detailLoaded, entriesOf, ITEMS, loadDetail, PEOPLE } from './data.js';
import { facHex, facShort, facVar, readFacColors } from './labels.js';
import { facetOrder, results, state } from './state.js';
import { matchingPeople } from './people.js';
import { refresh, setQuery, setView, update } from './results.js';
import { openItem, openPerson } from './drawer.js';
import { toast } from './ui.js';

// Resolved through the import map in index.html, so they carry each file's version.
const GRAPH_SRC = import.meta.resolve('./graph.js');
const MODEL_SRC = import.meta.resolve('./graph-model.js');
const PHYSICS_SRC = import.meta.resolve('./graph-physics.js');
// The parts of d3 the graph uses. The version is in the file name.
const D3_VIEW_SRC = import.meta.resolve('../vendor/d3-view-7.9.0.min.js');
const D3_FORCE_SRC = import.meta.resolve('../vendor/d3-force-7.9.0.min.js');
// Finished layouts of the unfiltered graphs (scripts/prerender.mjs), so they show without a wait.
const LAYOUT_SRC = {
  topics: import.meta.resolve('../data/graph-layout-topics.js'),
  'topics-people': import.meta.resolve('../data/graph-layout-topics-people.js'),
  people: import.meta.resolve('../data/graph-layout-people.js'),
  structure: import.meta.resolve('../data/graph-layout-structure.js'),
};

/* ------------------------------------------------------------ graph view */
export let graph = null;
export const graphEl = $('#graphView');

// The layout physics runs in a Web Worker. If that fails, or the worker doesn't answer, the physics script
// runs on the page instead (slower on the biggest graphs, but it works). Resolves to the worker, or null.
let physics = null;
async function startPhysics() {
  try {
    const worker = new Worker(PHYSICS_SRC);
    await new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error('no answer')), 8000);
      worker.onmessage = (e) => { if (e.data.type === 'pong') { clearTimeout(t); ok(); } };
      worker.onerror = (e) => { clearTimeout(t); worker.terminate(); fail(e); };
      worker.postMessage({ type: 'ping' });
    });
    worker.onerror = null;
    return worker;
  } catch {
    await Promise.all([loadScript(PHYSICS_SRC), loadScript(D3_FORCE_SRC)]);
    return null;
  }
}

// d3 and the graph scripts (~35 KB) load only when the Graph view is first needed. The physics worker starts
// at the same time, but the first drawing doesn't wait for it.
let graphLibs = null;
function loadGraphLibs() {
  if (!graphLibs) {
    physics ||= startPhysics();
    physics.catch(() => { physics = null; });
    graphLibs = Promise.all([D3_VIEW_SRC, MODEL_SRC, GRAPH_SRC].map((src) => loadScript(src)))
      .catch((err) => { graphLibs = null; throw err; });
  }
  return graphLibs;
}

// name → { key, xy }, or null if it couldn't be loaded (the graph is then laid out here, as a filtered one is).
const layouts = new Map();
const layoutName = () => (state.gmode === 'topics' && state.gpeople ? 'topics-people' : state.gmode);
function loadLayout(name) {
  if (!layouts.has(name)) {
    layouts.set(name, loadScript(LAYOUT_SRC[name]).then(() => window.GRAPH_LAYOUTS[name], () => null)
      .then((layout) => { layouts.set(name, layout); return layout; }));
  }
  return layouts.get(name);
}
function ensureGraph() {
  if (graph) return true;
  if (!window.ResearchGraph || !window.GraphModel || !window.d3) {
    $('#graphLoading').hidden = false;
    $('#graphFallback').hidden = true;
    loadGraphLibs().then(
      () => { $('#graphLoading').hidden = true; if (state.view === 'graph' && results.length) renderGraph(); },
      () => { $('#graphLoading').hidden = true; $('#graphFallback').hidden = false; },
    );
    return false;
  }
  readFacColors();
  graph = window.ResearchGraph.create(graphEl, {
    worker: (physics ||= startPhysics()),
    onPhysicsError: () => { physics = null; graph = null; lastKey = ''; $('#graphFallback').hidden = false; },
    facultyColor: (f) => facHex[facVar(f)] || '#999',
    facultyShort: facShort,
    escape: esc,
    // The drawer lives outside the graph, so it would open hidden behind full screen.
    onOpen: (id) => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); openItem(id); },
    onTopic: (t) => { setQuery(t, { scroll: false }); toast(`Showing entries about “${t}”`); },
    onFaculty: (f) => { state.fac.has(f) ? state.fac.delete(f) : state.fac.add(f); refresh(); },
    onPerson: (pid) => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); openPerson(pid); },
    people: () => PEOPLE,
    // Researchers with no entry at all (lab leads come in through their entries), passing the search
    // and faculty filters.
    extraPeople: () => matchingPeople().filter((e) => !entriesOf(e.pid).length).map((e) => e.pid),
  });
  return true;
}

let lastKey = '', lastMeta = null;
export function renderGraph() {
  if (!ensureGraph()) return;
  const network = state.gmode !== 'structure';
  const topicsOn = state.gmode === 'topics';
  const withPeople = topicsOn && state.gpeople;
  const peopleOn = state.gmode === 'people' || withPeople;
  $$('[data-gmode]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.gmode === 'network') === network)));
  $('#graphLayers').hidden = !network;
  syncLayer($('#graphTopics'), topicsOn, !peopleOn, 'Link entries that share a research topic', 'People');
  syncLayer($('#graphPeople'), peopleOn, !topicsOn,
    topicsOn ? 'Add the people who lead these entries, linked to the topics in their research interests' : 'Link entries to the people who lead them', 'Topics');
  $('#graphShared').hidden = state.gmode !== 'people';
  $('#graphShared').setAttribute('aria-pressed', String(state.gshared));
  // Who leads each entry, and their interests, arrive with the detail file.
  if ((state.gmode === 'people' || withPeople) && !detailLoaded) {
    $('#graphLoading').hidden = false;
    loadDetail().then(() => { $('#graphLoading').hidden = true; if (state.view === 'graph') renderGraph(); },
      () => { $('#graphLoading').hidden = true; toast('Couldn’t load people. Reload the page to try again.'); });
    return;
  }
  // Only the unfiltered graphs have a stored layout (and "only people on 2+ entries" is a filter too).
  const stored = results.length === ITEMS.length && !state.q && !(state.gmode === 'people' && state.gshared);
  const layout = stored ? loadLayout(layoutName()) : null;
  if (layout instanceof Promise) {
    $('#graphLoading').hidden = false;
    layout.then(() => { $('#graphLoading').hidden = true; if (state.view === 'graph' && results.length) renderGraph(); });
    return;
  }
  graph.resize(); // the view may have been resized while hidden
  // Re-running the same search (e.g. once full details load) shouldn't rebuild a graph that's settling.
  // (People matching the search text can appear too, so the text is part of the key.)
  const key = [state.gmode, withPeople, state.gshared, peopleOn ? state.q : '', results.map((it) => it.id).join()].join('|');
  if (key === lastKey && lastMeta && !graph.fitPending()) return;
  const meta = graph.setData(results, state.gmode, { people: withPeople, sharedOnly: state.gshared, layout });
  lastKey = key; lastMeta = meta;
  $('#graphEmpty').hidden = !(state.gmode !== 'structure' && !meta.entries);
  $('#graphEmptyText').textContent = state.gmode === 'people'
    ? 'No York researchers are linked to these entries yet.'
    : results.length === 1
      ? 'A single entry has no shared topics to connect. Broaden the search, or see where it sits in its faculty.'
      : 'None of these entries share a research topic, so there is nothing to connect.';

  // Legend: faculties present, plus the topic marker in topics mode
  const present = [...new Set(results.map((it) => it.faculties[0]))];
  present.sort((a, b) => facetOrder.fac.indexOf(a) - facetOrder.fac.indexOf(b));
  const groups = new Map();
  for (const f of present) {
    const key = facVar(f);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  $('#graphLegend').innerHTML = [...groups].map(([v, fs]) => {
    const label = v === '--f0' ? (fs.length === 1 ? facShort(fs[0]) : 'Other faculties') : facShort(fs[0]);
    const on = fs.every((f) => state.fac.has(f));
    return `<button type="button" class="${on ? 'is-on' : ''}" aria-pressed="${on}" data-legend="${esc(fs.join('||'))}" title="${esc(fs.join(', '))}"><span class="dot" style="--c:var(${v})"></span>${esc(label)}</button>`;
  }).join('') + (state.gmode === 'topics' ? '<span class="lg-item"><span class="lg-topic"></span>Topic</span>'
    : '') + (state.gmode === 'people' || withPeople ? '<span class="lg-item"><span class="lg-person"></span>Person</span>' : '');

  // Entries and people with nothing to connect to sit in the outer ring.
  const ring = (e, p) => {
    const parts = [e ? plural(e, 'entry', 'entries') : '', p ? plural(p, 'person', 'people') : ''].filter(Boolean);
    return parts.length ? `\n${parts.join(' and ')} unconnected (outer ring)` : '';
  };
  const hint = state.gmode === 'topics'
    ? `${plural(meta.entries, 'entry', 'entries')} · ${plural(meta.topics, 'shared topic', 'shared topics')}${withPeople ? ` · ${plural(meta.people, 'person', 'people')}` : ''}${ring(meta.isolated, meta.isoPeople)}`
    : state.gmode === 'people'
      ? meta.min > 1
        ? `${plural(meta.people, 'person on 2+ entries', 'people on 2+ entries')} · ${plural(meta.entries, 'entry', 'entries')}${meta.hidden ? ` · ${meta.hidden.toLocaleString()} hidden` : ''}`
        : `${plural(meta.people, 'person', 'people')} · ${plural(meta.entries, 'entry', 'entries')}${ring(meta.isolated, meta.isoPeople)}`
      : `${plural(meta.faculties, 'faculty', 'faculties')} · ${plural(meta.depts, 'department', 'departments')} · ${plural(meta.entries, 'entry', 'entries')}`;
  // The counts stay on one line where they fit; the outer-ring note gets its own line (white-space: pre-line).
  $('#graphHint').textContent = hint;
  // The other graphs' layouts are small; have them ready for a switch.
  whenIdle(() => Object.keys(LAYOUT_SRC).forEach(loadLayout));
}

const graphBtn = $('.views [data-view="graph"]');
['pointerenter', 'focus'].forEach((ev) => graphBtn.addEventListener(ev, () => {
  loadGraphLibs().catch(() => {});
  loadLayout(layoutName());
}, { once: true }));

// A Topics/People switch. The one left on can't be turned off (the network needs something to link
// through); it says so instead of silently doing nothing.
function syncLayer(b, on, only, title, other) {
  b.setAttribute('aria-pressed', String(on));
  if (on && only) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  b.title = on && only ? `Turn on ${other} to hide this` : title;
}

// Graph controls. Network remembers whether it linked through topics or people.
let lastNetwork = 'topics';
const setGraphMode = (m) => {
  if (m === 'network') m = lastNetwork;
  if (state.gmode === m) return;
  if (state.gmode !== 'structure') lastNetwork = state.gmode;
  state.gmode = m;
  refresh({ resetPage: false });
};
const layerLocked = (b) => b.getAttribute('aria-disabled') === 'true' && (toast(b.title), true);
$$('[data-gmode]').forEach((b) => b.addEventListener('click', () => setGraphMode(b.dataset.gmode)));
$('#graphTopics').addEventListener('click', (e) => {
  if (layerLocked(e.currentTarget)) return;
  if (state.gmode === 'topics') { state.gpeople = false; setGraphMode('people'); } // topics off: people only
  else { state.gpeople = true; setGraphMode('topics'); } // topics on, keeping people
});
$('#graphPeople').addEventListener('click', (e) => {
  if (layerLocked(e.currentTarget)) return;
  state.gpeople = !state.gpeople; // only reachable with topics on
  update({ resetPage: false });
});
$('#graphShared').addEventListener('click', () => { state.gshared = !state.gshared; refresh({ resetPage: false }); });
$('#graphEmptyStructure').addEventListener('click', () => setGraphMode('structure'));
$('#graphFallbackList').addEventListener('click', () => setView('list'));
// iPhone Safari has no element full screen, so there the button expands the graph to fill the window
// instead (position: fixed), with the page behind it locked. Entries open on top of it, as usual.
const realFullscreen = !!document.fullscreenEnabled;
function setFullLabel(full) {
  const b = $('[data-gzoom="full"]');
  b.setAttribute('aria-label', full ? 'Exit full screen' : 'Full screen');
  b.title = full ? 'Exit full screen' : 'Full screen';
  b.setAttribute('aria-pressed', String(full));
}
let expandScroll = 0;
function setExpanded(on) {
  if (graphEl.classList.contains('is-expanded') === on) return;
  // Taking the graph out of the page shortens it, so remember the scroll and go back to it on close.
  if (on) expandScroll = scrollY;
  graphEl.classList.toggle('is-expanded', on);
  document.body.classList.toggle('graph-expanded', on);
  if (!on) scrollTo(0, expandScroll);
  setFullLabel(on);
  if (graph) setTimeout(() => graph.fit(), 120);
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && graphEl.classList.contains('is-expanded') && $('#drawer').hidden) setExpanded(false);
});
// Leaving the Graph view (by any route) ends the expanded mode, so the page isn't left locked.
new MutationObserver(() => { if (graphEl.hidden) setExpanded(false); }).observe(graphEl, { attributes: true, attributeFilter: ['hidden'] });
$('#graphLegendToggle').addEventListener('click', (e) => {
  const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
  e.currentTarget.setAttribute('aria-expanded', String(open));
  $('#graphBottom').classList.toggle('is-legend-open', open);
});
graphEl.addEventListener('click', (e) => {
  const z = e.target.closest('[data-gzoom]');
  if (z && graph) {
    const a = z.dataset.gzoom;
    if (a === 'in') graph.zoomIn(); else if (a === 'out') graph.zoomOut(); else if (a === 'fit') graph.fit();
    else if (a === 'full') {
      if (graphEl.classList.contains('is-expanded')) setExpanded(false);
      else if (!realFullscreen) setExpanded(true);
      else if (document.fullscreenElement) document.exitFullscreen();
      else graphEl.requestFullscreen().catch(() => setExpanded(true));
    }
  }
  const lg = e.target.closest('[data-legend]');
  if (lg) {
    const fs = lg.dataset.legend.split('||');
    const allOn = fs.every((f) => state.fac.has(f));
    fs.forEach((f) => (allOn ? state.fac.delete(f) : state.fac.add(f)));
    if (graph) graph.highlightFaculty(null);
    refresh({ resetPage: false });
  }
});
document.addEventListener('fullscreenchange', () => {
  setFullLabel(!!document.fullscreenElement);
  if (graph) setTimeout(() => graph.fit(), 120);
});
$('#graphLegend').addEventListener('pointerover', (e) => {
  const lg = e.target.closest('[data-legend]');
  if (graph) graph.highlightFaculty(lg ? lg.dataset.legend.split('||')[0] : null);
});
$('#graphLegend').addEventListener('pointerleave', () => graph && graph.highlightFaculty(null));
