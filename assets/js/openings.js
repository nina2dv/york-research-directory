/* York Research Directory — "taking students": who says so, for which levels, and how recently that was checked. */

import { esc, hostOf, NEW_TAB } from './util.js';
import { ICON } from './labels.js';

// open = { y: levels taken, n: levels not taken, u: source page, d: date checked, p: leads who said it }.
// Openings change every year, so a statement nobody has rechecked for a year is no longer shown.
const MAX_AGE = 365 * 864e5;
const current = (o) => !!o && Date.now() - Date.parse(o.d) < MAX_AGE;
export const openingOf = (x) => (x && current(x.open) ? x.open : null); // an entry or a person
export const takesStudents = (x) => !!(openingOf(x) || {}).y;

const LEVEL = { undergrad: 'undergraduate', graduate: 'graduate', masters: 'master’s', phd: 'PhD' };
const students = (levels, or = 'and') => (levels.includes('any') ? 'students'
  : `${levels.map((l) => LEVEL[l]).join(` ${or} `)} students`);
const MONTH = new Intl.DateTimeFormat('en-CA', { month: 'short', year: 'numeric' });
const monthOf = (d) => MONTH.format(new Date(d + 'T12:00'));

// Cards, list and people results: only a yes gets a badge.
export function openBadge(x) {
  const o = openingOf(x);
  if (!o || !o.y) return '';
  const who = o.p ? 'A lead' : x.n ? 'This person' : 'The lab';
  return `<span class="open-badge" title="${esc(`${who} says they are taking ${students(o.y)}. Checked ${monthOf(o.d)}; confirm before applying.`)}">Taking students<span class="open-date"> · checked ${esc(monthOf(o.d))}</span></span>`;
}

// Detail panel: what was said, by whom, where and when. leads: [{ id, n }] for an entry that relies on them.
export function openingHTML(x, leads = []) {
  const o = openingOf(x);
  if (!o) return '';
  const yes = o.y ? `Taking ${students(o.y)}` : '';
  const no = o.n ? `${yes ? 'not' : 'Not'} taking ${students(o.n, 'or')}` : '';
  const said = o.p ? leads.filter((p) => o.p.includes(p.id)).map((p) => `<button type="button" class="link-btn" data-person="${esc(p.id)}">${esc(p.n)}</button>`).join(', ') : '';
  const source = o.u ? `<a href="${esc(o.u)}" target="_blank" rel="noopener">${esc(hostOf(o.u))}${NEW_TAB}</a>` : said ? `${said}’s profile` : 'a lead’s profile';
  return `<section class="d-section"><div class="callout ${yes ? 'callout-ok' : 'callout-off'}">${yes ? ICON.check : ICON.x}<div>
    <b>${esc([yes, no].filter(Boolean).join('; '))}</b>
    <span class="open-src">From ${source}, checked ${esc(monthOf(o.d))}.${yes ? ' Confirm before applying.' : ''}</span></div></div></section>`;
}
