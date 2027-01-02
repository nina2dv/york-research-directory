/* York Research Directory — the landing page: popular topics, browse-by-faculty tiles, and the About dialog. */

import { $, esc, plural } from './util.js';
import { FAC_SHORT, ITEMS } from './data.js';
import { facCss, STATUS, STATUS_ORDER, statusBadge, TYPE_DESC } from './labels.js';
import { facetOrder } from './state.js';

// Topics are counted without case, and shown in their most common spelling ("COVID-19", not "covid-19").
function countTopics(items, maxLen) {
  const seen = new Map();
  for (const it of items) for (const k of it.keywords || []) {
    const key = k.toLowerCase();
    if (key.length > maxLen || GENERIC_TOPICS.has(key)) continue;
    const e = seen.get(key) || { n: 0, spellings: new Map() };
    e.n++;
    e.spellings.set(k, (e.spellings.get(k) || 0) + 1);
    seen.set(key, e);
  }
  return [...seen.values()].sort((a, b) => b.n - a.n)
    .map((e) => [...e.spellings].sort((a, b) => b[1] - a[1])[0][0]);
}

/* ------------------------------------------------------------ browse by faculty */
export function browseHTML() {
  return facetOrder.fac.map((f) => {
    const items = ITEMS.filter((it) => it.faculties.includes(f));
    const top = countTopics(items, 26).slice(0, 3);
    const labs = items.filter((it) => it.type === 'Lab').length;
    return `<button type="button" class="tile" data-browse="${esc(f)}" style="--c:${facCss(f)}">
        <span class="tile-top"><span class="dot"></span><span class="tile-name">${esc(f)}</span><span class="tile-count">${items.length}</span></span>
        <span class="tile-meta">${labs ? `${plural(labs, 'lab', 'labs')}${top.length ? ' · ' : ''}` : ''}${esc(top.join(', '))}</span>
      </button>`;
  }).join('');
}
// The tiles never change, and index.html already has them (scripts/prerender.mjs).
export function renderBrowse() {
  const grid = $('#browseGrid');
  if (!grid.children.length) grid.innerHTML = browseHTML();
}

/* ------------------------------------------------------------ popular topics */
const GENERIC_TOPICS = new Set(['interdisciplinary research', 'knowledge mobilization', 'community engagement',
  'experiential learning', 'research-creation', 'community-based research', 'partnership', 'research']);
export function renderTopics() {
  if ($('#popularTopics').children.length) return; // already in index.html (scripts/build_data.py)
  const top = countTopics(ITEMS, 28).slice(0, 8);
  $('#popularTopics').innerHTML = top.map((k) => `<button type="button" class="topic-link" data-topic="${esc(k)}">${esc(k)}</button>`).join('');
}

/* ------------------------------------------------------------ about */
// Filled in when first opened.
export function openAbout() {
  if (!$('#aboutBody').children.length) renderAbout();
  $('#about').showModal();
}
function renderAbout() {
  const topics = new Set(ITEMS.flatMap((i) => (i.keywords || []).map((k) => k.toLowerCase()))).size;
  const verified = ITEMS.filter((i) => i.status === 'verified').length;
  $('#aboutBody').innerHTML = `
    <p>${ITEMS.length.toLocaleString()} research labs, groups, centres, networks and projects at York University, compiled from public York pages and lab websites and tagged with ${topics.toLocaleString()} topics. ${verified.toLocaleString()} are verified against an official source.</p>
    <p><b>Unofficial.</b> An independent project, not affiliated with or endorsed by York University.</p>
    <div>
      <h3>Searching</h3>
      <div class="legend">
        <div><b class="legend-k">robotics health</b><span>Entries matching every word. Typing AND between words does the same.</span></div>
        <div><b class="legend-k">robotics OR drones</b><span>Entries matching either side. OR splits the whole search, so <i>machine learning OR computer vision</i> works.</span></div>
        <div><b class="legend-k">health -nursing</b><span>Leaves out entries that mention a word.</span></div>
      </div>
    </div>
    <div>
      <h3>Views</h3>
      <p><b>Cards</b> show a summary of each entry, <b>List</b> is a sortable table, and <b>Graph</b> shows a <i>network</i> of entries linked by shared topics or leads, or the <i>faculty structure</i>. Each faculty has its own colour. In the graph you can drag dots to move them.</p>
    </div>
    <div>
      <h3>Taking students</h3>
      <p>Shown only when a lab or professor says so on their own page or York profile, with the date it was checked. A lab with no statement of its own uses its lead’s. No badge means we don’t know, not that they aren’t taking anyone. It comes off after a year without a recheck.</p>
    </div>
    <div>
      <h3>Verification status</h3>
      <div class="legend">
        ${STATUS_ORDER.map((s) => `<div>${statusBadge(s)}<span>${esc(STATUS[s].desc)}</span></div>`).join('')}
      </div>
    </div>
    <div>
      <h3>Types</h3>
      <div class="legend">
        ${facetOrder.type.map((t) => `<div><b class="legend-k">${esc(t)}</b><span>${esc(TYPE_DESC[t] || '')}</span></div>`).join('')}
      </div>
    </div>
    <div>
      <h3>Faculty abbreviations</h3>
      <div class="legend">
        ${Object.entries(FAC_SHORT).filter(([full, short]) => !full.includes(short)).map(([full, short]) =>
          `<div><b class="legend-k">${esc(short)}</b><span>${esc(full)}</span></div>`).join('')}
      </div>
      <p class="legend-note">ORU stands for Organized Research Unit.</p>
    </div>
    <div class="about-keys">
      <h3>Shortcuts</h3>
      <p><kbd class="k">/</kbd> search · <kbd class="k">1</kbd> <kbd class="k">2</kbd> <kbd class="k">3</kbd> switch view · <kbd class="k">←</kbd> <kbd class="k">→</kbd> step through entries · <kbd class="k">S</kbd> save the open entry · <kbd class="k">Esc</kbd> close · <kbd class="k">?</kbd> this help</p>
    </div>
    <div>
      <h3>Corrections and feedback</h3>
      <p>Spotted a mistake or a missing lab? Open the entry and choose <i>Suggest a correction</i>, or <button type="button" class="link-btn" data-feedback="missing">suggest a missing lab</button> or <button type="button" class="link-btn" data-feedback="feedback">send feedback</button>.</p>
    </div>
    <div>
      <h3>Privacy</h3>
      <p>Visits are counted with Cloudflare Web Analytics, which uses no cookies and doesn’t track you across sites. Feedback you send is anonymous, stored privately and only used to improve the directory.</p>
    </div>`;
}
