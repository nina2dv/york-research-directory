/* York Research Directory — keyboard shortcuts for the page, the detail panel and the filters sheet.
 * The About dialog (home.js) lists them. */

import { $, $$ } from './util.js';
import { VIEWS } from './data.js';
import { input, input2, setView } from './results.js';
import { toggleSave } from './saved.js';
import { closeItem, currentId, drawer, step } from './drawer.js';
import { openAbout } from './home.js';
import { closeFilters, filtersEl } from './ui.js';

const PANEL_KEYS = {
  Escape: () => closeItem(),
  ArrowLeft: () => step(-1),
  ArrowRight: () => step(1),
  s: () => toggleSave(currentId),
};

// Tab stays inside the open panel.
function trapFocus(e) {
  const f = $$('a[href], button:not([disabled]), summary, [tabindex="0"]', drawer).filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const el = document.activeElement, first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (el === first || !drawer.contains(el))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && el === last) { e.preventDefault(); first.focus(); }
}

function panelKey(e, typing) {
  if (e.key === 'Tab') { trapFocus(e); return; }
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const run = PANEL_KEYS[key];
  if (!run || (typing && key !== 'Escape') || (key === 's' && (e.metaKey || e.ctrlKey))) return;
  e.preventDefault();
  run();
}

function pageKey(e) {
  const view = VIEWS[Number(e.key) - 1]; // 1, 2, 3
  if (e.key === '/') {
    e.preventDefault();
    const target = document.body.classList.contains('show-hsearch') ? input2 : input;
    target.focus(); target.select();
  } else if (view) setView(view);
  else if (e.key === '?') { e.preventDefault(); openAbout(); }
}

document.addEventListener('keydown', (e) => {
  const el = document.activeElement;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
  if ($('#feedback').open) return; // its own Esc and focus handling, even over the drawer
  if (!drawer.hidden) { panelKey(e, typing); return; }
  if (filtersEl.classList.contains('is-open')) { if (e.key === 'Escape') closeFilters(); return; }
  if (typing || $('#about').open || e.metaKey || e.ctrlKey || e.altKey) return;
  pageKey(e);
});
