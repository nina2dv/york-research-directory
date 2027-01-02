/* York Research Directory — the directory data: entries from labs.js, plus the detail file (descriptions, projects, people)
 * loaded after the first render. */

import { loadScript } from './util.js';

const DATA = window.LABS_DATA;
export const DATA_OK = !!(DATA && Array.isArray(DATA.items));

// The detail data shares labs.js's version, so a new build is never mixed with a cached one.
const scriptSrc = (name) => { const el = document.querySelector(`script[src*="${name}"]`); return el ? el.getAttribute('src') : ''; };
const DETAIL_SRC = scriptSrc('labs.js').replace('labs.js', 'labs-detail.js') || 'assets/data/labs-detail.js';

export const ITEMS = DATA_OK ? DATA.items : [];
export const BY_ID = new Map(ITEMS.map((it) => [it.id, it]));
export const FAC_SHORT = (DATA_OK && DATA.meta.facultyShort) || {};
export const PAGE = 24;
export const TOPICS_SHOWN = 15; // detail panel: research areas shown before "Show all"
export const VIEWS = ['cards', 'list', 'graph'];
export const SORTS = ['relevance', 'az', 'za', 'faculty', 'type', 'lead'];

// Detail-only fields (full descriptions, projects, people…) arrive in a second file after the
// first render. Until then the detail panel shows what labs.js has, and search skips projects.
export let detailLoaded = false;
export let detailFailed = false;
let detailPromise = null;
// person_id → { n: name, t: title, f: faculty, d: department, u: York profile URL, c: entry count,
//   k: research interests listed on that page, s: written research statement from that page
//   (paragraphs separated by blank lines) }.
// Arrives with labs-detail.js; entries list their people as [[person_id, role?], …].
export let PEOPLE = {};
const detailListeners = [];
export function loadDetail() {
  if (detailPromise) return detailPromise;
  detailPromise = (window.LABS_DETAIL ? Promise.resolve() : loadScript(DETAIL_SRC)).then(() => {
    const D = window.LABS_DETAIL || {};
    PEOPLE = window.LABS_PEOPLE || {};
    for (const id in D) {
      const it = BY_ID.get(id);
      if (!it) continue;
      Object.assign(it, D[id]);
      it._s = null; // search.js indexes the full text when it next needs it
    }
    detailLoaded = true;
    detailListeners.splice(0).forEach((fn) => fn());
  }, (err) => { detailPromise = null; detailFailed = true; throw err; }); // allow a retry later
  return detailPromise;
}
export const onDetail = (fn) => (detailLoaded ? fn() : detailListeners.push(fn));
// Opening an entry retries a failed load.
export function clearDetailFailed() { if (!detailLoaded) detailFailed = false; }

// Entries a person is linked to, from entry_people.csv (not a text search), in directory order.
let ENTRIES_OF = null;
export function entriesOf(pid) {
  if (!ENTRIES_OF) {
    ENTRIES_OF = new Map();
    for (const it of ITEMS) for (const [id, role] of it.people || []) {
      if (!ENTRIES_OF.has(id)) ENTRIES_OF.set(id, []);
      ENTRIES_OF.get(id).push({ it, role });
    }
  }
  return ENTRIES_OF.get(pid) || [];
}
