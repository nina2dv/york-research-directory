/* York Research Directory — people search: researchers matching the search by name, research interests, department or profile. */

import { compare, fold } from './util.js';
import { detailFailed, detailLoaded, entriesOf, PEOPLE } from './data.js';
import { alts, findIn, query, runQuery } from './search.js';
import { state } from './state.js';
import { takesStudents } from './openings.js';

/* ------------------------------------------------------------ people search */
// Researchers matching the search by name, research interests, department or profile, including people who
// aren't linked to any entry. Faculty filters apply; entry-only filters (type, status, saved…) hide it.
const P_WEIGHTS = { name: 10, kw: 6, dept: 3, title: 1, st: 1 };
let PEOPLE_S = null;
function peopleIndex() {
  if (!PEOPLE_S) {
    PEOPLE_S = Object.entries(PEOPLE).map(([pid, p]) => ({
      pid, p, fac: p.f || ((entriesOf(pid)[0] || {}).it || { faculties: [''] }).faculties[0],
      s: { name: fold(p.n), kw: fold((p.k || []).join(' · ')), dept: fold(p.d || ''), title: fold(p.t || ''), st: fold(p.s || '') },
    }));
  }
  return PEOPLE_S;
}
function personScore(e, toks, phrase) {
  let total = 0;
  for (const tok of toks) {
    let best = 0;
    for (const t of alts(tok)) for (const f in P_WEIGHTS) {
      const hit = findIn(e.s[f], t);
      if (!hit) continue;
      const w = P_WEIGHTS[f] * (hit[1] ? 1.5 : 1);
      if (w > best) best = w;
    }
    if (!best) return 0;
    total += best;
  }
  if (toks.length > 1 && (e.s.name.includes(phrase) || e.s.kw.includes(phrase))) total += 15;
  return total;
}
// People arrive with the detail file, a moment after the first results.
export const peoplePending = () => !detailLoaded && !detailFailed && !entryOnlyFilters();
const entryOnlyFilters = () => state.type.size || state.status.size || state.web || state.savedOnly || state.shared;
// People who pass the current search and faculty filters (all of them when there is no search).
export function matchingPeople() {
  if (!detailLoaded || entryOnlyFilters()) return [];
  const out = [];
  const fields = Object.keys(P_WEIGHTS);
  for (const e of peopleIndex()) {
    if (state.fac.size && !state.fac.has(e.fac)) continue;
    if (state.open && !takesStudents(e.p)) continue;
    const has = (t) => alts(t).some((a) => fields.some((f) => findIn(e.s[f], a)));
    const sc = query.active ? runQuery(query, (g, phrase) => personScore(e, g, phrase), has) : 1;
    if (sc) out.push([e, sc]);
  }
  return out.sort((a, b) => b[1] - a[1] || compare(a[0].p.n, b[0].p.n)).map(([e]) => e);
}
