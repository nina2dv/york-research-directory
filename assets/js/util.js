/* York Research Directory — small helpers shared by every module: DOM lookup, escaping, text folding, storage, formatting. */

/* ------------------------------------------------------------ utils */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Alphabetical order. One collator, as it is many times faster than localeCompare; a fixed language, so the page
// built ahead of time (scripts/prerender.mjs) lists entries in the same order as the browser.
export const compare = new Intl.Collator('en').compare;
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
};
export const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; } };
export const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const NEW_TAB = '<span class="sr-only"> (opens in a new tab)</span>';
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Runs fn when the browser has nothing better to do.
export const whenIdle = (fn) => (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(fn, { timeout: 2000 });

// Copies text; resolves to whether it worked.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* not allowed here: try the old way */ }
  const ta = document.createElement('textarea');
  const before = document.activeElement;
  ta.value = text; document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* ok stays false */ }
  ta.remove();
  before?.focus({ preventScroll: true });
  return ok;
}

// A <script> tag rather than fetch(), so it also works when index.html is opened from disk.
export const loadScript = (src, integrity) => new Promise((resolve, reject) => {
  const s = document.createElement('script');
  if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
  s.src = src; s.async = true; s.onload = resolve;
  s.onerror = () => { s.remove(); reject(new Error('Failed to load ' + src)); };
  document.head.append(s);
});

// Exit fade for elements hidden with [hidden] (which is display:none, so it can't transition):
// fade first, then hide. Showing again mid-fade cancels it and reverses from where it is.
const LEAVE_MS = 180;
export function fadeOut(el) {
  if (el.hidden || el.classList.contains('is-leaving')) return;
  el.classList.add('is-leaving');
  clearTimeout(el._leave);
  el._leave = setTimeout(() => { el.hidden = true; el.classList.remove('is-leaving'); }, LEAVE_MS);
}
export function show(el) { clearTimeout(el._leave); el.classList.remove('is-leaving'); el.hidden = false; }
