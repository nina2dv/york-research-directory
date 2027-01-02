/* York Research Directory — shared UI pieces: the mobile filters sheet, toasts, and the light/dark theme. */

import { $, $$, fadeOut, show } from './util.js';
import { readFacColors } from './labels.js';
import { drawer } from './drawer.js';

/* ------------------------------------------------------------ mobile filters */
export const filtersEl = $('#filters');
// The sheet is modal: keep keyboard and screen-reader focus out of the page behind it.
const setPageInert = (on) => ['.site-header', '.hero', '#results', '.site-footer'].forEach((s) => { $(s).inert = on; });
function openFilters() {
  filtersEl.classList.add('is-open');
  show($('#filtersScrim'));
  document.body.classList.add('no-scroll');
  $('#openFilters').setAttribute('aria-expanded', 'true');
  setPageInert(true);
  // Only if it's still open: closing within these 50ms must leave focus on the trigger.
  setTimeout(() => { if (filtersEl.classList.contains('is-open')) $('#closeFilters').focus(); }, 50);
}
export function closeFilters() {
  if (!filtersEl.classList.contains('is-open')) return;
  filtersEl.classList.remove('is-open');
  fadeOut($('#filtersScrim')); // matches the sheet sliding away instead of vanishing under it
  if (drawer.hidden) document.body.classList.remove('no-scroll');
  $('#openFilters').setAttribute('aria-expanded', 'false');
  setPageInert(false);
  $('#openFilters').focus();
}

/* ------------------------------------------------------------ dialogs */
// Clicking the backdrop closes a dialog, if `allow` agrees. Clicks on its own scrollbar also target the dialog, so
// check the position.
export function closeOnBackdrop(dlg, allow = () => true) {
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (outside && allow()) dlg.close();
  });
}

/* ------------------------------------------------------------ toast */
let toastTimer;
let toastDelay = 0;
const hideToast = () => fadeOut($('#toast'));
// Hovering or focusing the toast holds it open, so there's time to reach its Undo.
['pointerenter', 'focusin'].forEach((ev) => $('#toast').addEventListener(ev, () => clearTimeout(toastTimer)));
['pointerleave', 'focusout'].forEach((ev) => $('#toast').addEventListener(ev, () => {
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, toastDelay);
}));
// `action` ({ label, run }) adds a button such as Undo; the toast then stays up longer.
export function toast(msg, action) {
  const t = $('#toast');
  t.textContent = msg;
  // Announced from a region that is always on the page: many screen readers miss text in one that was just shown.
  $('#toastLive').textContent = '';
  setTimeout(() => { $('#toastLive').textContent = action ? `${msg}. ${action.label} is available.` : msg; }, 50);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-action'; b.textContent = action.label;
    b.addEventListener('click', () => {
      t.hidden = true;
      action.run();
      // The button is gone, so move the focus on, unless the action already did. (Browsers differ in how soon
      // they drop the focus from a hidden button.)
      if ([b, document.body].includes(document.activeElement)) (drawer.hidden ? $('#results') : $('#drawerTitle')).focus({ preventScroll: true });
    });
    t.append(b);
  }
  show(t);
  clearTimeout(toastTimer);
  toastDelay = action ? 8000 : 2600;
  toastTimer = setTimeout(hideToast, toastDelay);
}

$('#openFilters').addEventListener('click', openFilters);
$('#closeFilters').addEventListener('click', closeFilters);
$('#filtersScrim').addEventListener('click', closeFilters);
$('#applyFilters').addEventListener('click', closeFilters);
// Widening past the breakpoint turns the sheet back into the sidebar; don't leave the page scroll-locked.
matchMedia('(min-width: 961px)').addEventListener('change', (e) => { if (e.matches) closeFilters(); });

/* ------------------------------------------------------------ theme */
export function currentTheme() {
  const t = document.documentElement.dataset.theme;
  if (t) return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
// Name what the button will do, so its state is clear without seeing the icon.
export function syncThemeLabel() {
  const label = currentTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  $('#themeToggle').setAttribute('aria-label', label);
  $('#themeToggle').title = label;
}
// Browser chrome (mobile address bar) matches the page, including a manually chosen theme.
export function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (bg) $$('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg));
}
const onThemeChange = () => { readFacColors(); syncThemeLabel(); syncThemeColor(); };
new MutationObserver(onThemeChange).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onThemeChange);
