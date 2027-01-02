/* York Research Directory — HTML for the filter checkboxes. (No DOM here: scripts/prerender.mjs runs it too.) */

import { esc } from './util.js';
import { facCss, facFilterName, STATUS, STATUS_ICON, TYPE_DESC } from './labels.js';
import { facetOrder, state } from './state.js';

// One checkbox row. Picking an option with no matches would only lead to an empty page, so it's
// disabled (unless already ticked, so it can still be unticked).
function facetRow({ id, attrs, label, tip, mark = '', n, on }) {
  const dead = !n && !on;
  return `<label class="check${n ? '' : ' is-zero'}${dead ? ' is-disabled' : ''}" for="${id}" title="${esc(dead ? `${label}: no matches with the current search and filters` : tip)}">
      <input type="checkbox" id="${id}" ${attrs}${on ? ' checked' : ''}${dead ? ' disabled' : ''}><span class="check-box" aria-hidden="true"></span>
      ${mark}<span class="check-label">${esc(label)}</span><span class="check-count">${n}</span>
    </label>`;
}

// What differs between the three facets: the name shown, the tooltip, and the mark before the name.
// The marks match the results (faculty colour, status icon), so the sidebar doubles as their legend.
const FACETS = {
  fac: { label: facFilterName, tip: facFilterName, mark: (v) => `<span class="dot" style="--c:${facCss(v)}"></span>` },
  type: { label: (v) => v, tip: (v) => (TYPE_DESC[v] ? `${v}: ${TYPE_DESC[v]}` : v) },
  status: {
    label: (v) => STATUS[v].short, tip: (v) => `${STATUS[v].label}: ${STATUS[v].desc}`,
    mark: (v) => `<span class="facet-ic status-${v}" aria-hidden="true">${STATUS_ICON[v]}</span>`,
  },
};

export function facetHTML(name, counts) {
  const { label, tip, mark } = FACETS[name];
  return facetOrder[name].map((v) => facetRow({
    id: `f-${name}-${v.replace(/\W+/g, '-')}`, attrs: `data-facet="${name}" value="${esc(v)}"`,
    label: label(v), tip: tip(v), mark: mark && mark(v), n: counts[v] || 0, on: state[name].has(v),
  })).join('');
}

export function openFilterHTML(n) {
  return facetRow({
    id: 'f-open', attrs: 'data-flag="open"', label: 'Taking students', n, on: state.open,
    tip: 'The lab or its lead says they are taking students. Most say nothing either way.',
  });
}
