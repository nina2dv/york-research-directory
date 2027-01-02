/* York Research Directory — labels, descriptions, colours and icons for faculties, types and verification status. */

import { esc } from './util.js';
import { FAC_SHORT } from './data.js';

/* ------------------------------------------------------------ labels & colours */
export const STATUS = {
  verified:     { label: 'Verified',                    short: 'Verified',     desc: 'Checked against official York or lab sources.' },
  partial:      { label: 'Partially verified',          short: 'Partial',      desc: 'Some details could not be confirmed from a primary source.' },
  flagged:      { label: 'May be inactive or not York-based', short: 'May be inactive', desc: 'Possibly defunct, or based outside York with only a York affiliation.' },
  unverifiable: { label: 'Unverified',                  short: 'Unverified',   desc: 'No current source could be found to confirm this entry.' },
};
export const STATUS_ORDER = ['verified', 'partial', 'flagged', 'unverifiable'];

// What each type means. Types are assigned from the source category by TYPE_RULES in
// scripts/build_data.py; keep these in step with it.
export const TYPE_DESC = {
  'Lab': 'A lab, laboratory or collaboratory, usually led by one or more faculty members.',
  'Centre / Institute': 'A research centre, institute, Organized Research Unit (ORU) or museum.',
  'Network / Cluster': 'A network, cluster, consortium, partnership or working group spanning several researchers or institutions.',
  'Research Group': 'A research group, team or unit.',
  'Project': 'A specific project, research-creation work, archive, repository or podcast.',
  'Facility / Hub': 'Shared research infrastructure: a facility, station, observatory, studio or hub.',
  'Program / Initiative': 'A program, clinic, initiative, research chair, training program or office.',
  'Other': 'Entries that don’t fit the types above.',
};

// One colour per faculty, used in every view. Fixed by entity (never by rank).
const FAC_VAR = {
  'Lassonde School of Engineering': '--f1',
  'Faculty of Health': '--f2',
  'Faculty of Science': '--f3',
  'Faculty of Liberal Arts & Professional Studies': '--f4',
  'School of the Arts, Media, Performance & Design': '--f5',
  'Faculty of Environmental & Urban Change': '--f6',
  'Research Centres & Institutes': '--f7',
  'Schulich School of Business': '--f8',
  'Osgoode Hall Law School': '--f9',
  'Faculty of Education': '--f10',
  'Glendon College': '--f11',
};
export const facVar = (f) => FAC_VAR[f] || '--f0';
export const facCss = (f) => `var(${facVar(f)})`;
export const facShort = (f) => FAC_SHORT[f] || f;
// Filter-panel names: one line each, still clear to someone who doesn't know the abbreviations.
const FAC_FILTER = {
  'Lassonde School of Engineering': 'Lassonde (Engineering)',
  'Research Centres & Institutes': 'Research Centres & ORUs',
  'Faculty of Liberal Arts & Professional Studies': 'LA&PS (Liberal Arts)',
  'Faculty of Environmental & Urban Change': 'EUC (Environment)',
  'School of the Arts, Media, Performance & Design': 'AMPD (Arts & Design)',
  'Osgoode Hall Law School': 'Osgoode (Law)',
  'Schulich School of Business': 'Schulich (Business)',
};
export const facFilterName = (f) => FAC_FILTER[f] || f.replace(/^Faculty of /, '');
export let facHex = {};
export function readFacColors() {
  const cs = getComputedStyle(document.documentElement);
  facHex = {};
  for (let i = 0; i <= 11; i++) facHex['--f' + i] = cs.getPropertyValue('--f' + i).trim();
}

/* ------------------------------------------------------------ icons */
export const ICON = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  half: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/></svg>',
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  question: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 0 1 4.8.8c0 1.7-2.4 2.2-2.4 3.7M12 17h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  building: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17a3.5 3.5 0 0 1 7 0M15 9h3M15 13h3"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};
// Each status gets its own shape (not just colour), so they stay distinguishable as bare icons.
export const STATUS_ICON = { verified: ICON.check, partial: ICON.half, flagged: ICON.alert, unverifiable: ICON.question };

export function statusBadge(status, compact) {
  const s = STATUS[status];
  if (!s) return '';
  return `<span class="status status-${status}" title="${esc(s.desc)}">${STATUS_ICON[status]}${esc(compact ? s.short : s.label)}</span>`;
}
// Icon and word, in cards and the list. A bare tick had to be looked up, and a phone has no tooltip to look it up in.
export function statusText(status) {
  const s = STATUS[status];
  return `<span class="t-verif" title="${esc(`${s.label}: ${s.desc}`)}"><span class="status-icon status-${status}" aria-hidden="true">${STATUS_ICON[status]}</span><span class="t-verif-text">${esc(s.short)}</span></span>`;
}
