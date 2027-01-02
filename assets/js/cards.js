/* York Research Directory — HTML for one entry in the cards and list views. */

import { $$, esc, fold } from './util.js';
import { facCss, facShort, statusBadge, statusText } from './labels.js';
import { alts, findIn, highlight, snippet, tokens } from './search.js';
import { saved, state } from './state.js';
import { openBadge } from './openings.js';

const SAVE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"/></svg>';
// Tooltip names what a click will do, not the current state.
const saveVerb = (on) => (on ? 'Remove from saved' : 'Save');
function saveBtn(it) {
  const on = saved.has(it.id);
  return `<button type="button" class="save-btn" data-save="${esc(it.id)}" aria-pressed="${on}" aria-label="${saveVerb(on)}: ${esc(it.name)}" title="${saveVerb(on)}">${SAVE_SVG}</button>`;
}
// Brings a save button already on the page up to date. The panel's one button serves every entry.
export function syncSaveBtn(b, it) {
  const on = saved.has(it.id);
  b.dataset.save = it.id;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', `${saveVerb(on)}: ${it.name}`);
  b.title = saveVerb(on) + (b.id === 'saveItem' ? ' (S)' : '');
}

/* ------------------------------------------------------------ shared bits */
// Some source rows say "Not stated on site (…)" instead of a department; show the faculty instead.
export const realDept = (it) => (it.dept && !/^not stated/i.test(it.dept) ? it.dept : '');
const bare = (s) => s.replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
// The department or unit to show on one line. Source rows mix in notes ("(organized research unit)",
// "Organized Research Unit - X", "(York link: …)"); those stay in the detail panel's Details list.
const sameOrg = (a, b) => bare(a.replace(/\band\b/gi, '&')) === bare(b.replace(/\band\b/gi, '&'));
const GENERIC_ORG = /^(?:york university|organized research unit|external .*|.* linked .*)$/i;
function unitName(it) {
  if (it.departments && it.departments.length) return it.departments[0];
  const raw = realDept(it).split(';')[0].split('/').pop();
  const d = raw.replace(/\([^)]*\)?/g, ' ').replace(/^\s*(?:Organized Research Unit|University-wide)\s+-\s+/i, '')
    .replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  return d && !GENERIC_ORG.test(d) ? d : '';
}
export function deptLine(it) {
  const d = unitName(it);
  // A centre listed as its own department ("CIFAL York" under CIFAL York) says nothing new; nor does the faculty itself.
  return d && bare(d) !== bare(it.name) && !it.faculties.some((f) => sameOrg(f, d)) ? d : it.faculties.join(', ');
}
function orgLine(it) {
  const d = deptLine(it);
  const f = facShort(it.faculties[0]);
  return d === it.faculties.join(', ') ? f : `${f} · ${d}`;
}

// Lead names without the roles and notes the source adds ("Jane Doe (PI, York University); co-lead John Roe"
// → "Jane Doe; John Roe"). Cards, the list and the panel header show this; the People section shows roles.
const ROLE_PREFIX = /^(?:and |with )?(?:(?:project|consortium|founding) )?(?:co-?)?(?:leads?|led (?:with|by)|directed by|directors?|founders?|applicants include|PIs?|members include)\b:?\s*|^York (?:team )?(?:members?|lead|affiliate|collaborator|co-investigators?):?\s*|^graduate student leads\s*|^founded and developed with\s*|^with\s+/i;
const DROP_PART = /^(?:founded \d{4}\b.*|student leads\b.*|multi-university partners|not designated)$/i;
export function leadNames(lead) {
  const parts = String(lead || '').replace(/\([^)]*\)/g, ' ').replace(/,\s*(?:CFA|MBA|PhD|MD)\b/g, '')
    .replace(/\s+-\s+.*?(?=;|$)/g, '').replace(/\s*,\s*with (?:York faculty )?/g, '; ').replace(/\s+,/g, ',')
    .split(';')
    .map((p) => p.replace(/\s+/g, ' ').trim().replace(ROLE_PREFIX, '').replace(/^Dr\.?\s+/, '').replace(/^[\s,]+|[\s,]+$/g, ''))
    .filter((p) => p && !DROP_PART.test(p));
  return parts.length ? parts.join('; ') : String(lead || '');
}

// The faculty an entry is shown under: the one being filtered on, if the entry spans several.
function facFor(it) {
  if (state.fac.size && it.faculties.length > 1) return it.faculties.find((f) => state.fac.has(f)) || it.faculties[0];
  return it.faculties[0];
}
function facTag(it, f) {
  const more = it.faculties.length - 1;
  const title = more ? ` title="${esc(it.faculties.join(' · '))}"` : ` title="${esc(f)}"`;
  return `<span class="fac-tag"${title}><span class="dot" style="--c:${facCss(f)}"></span><span>${esc(facShort(f))}</span>${
    more ? `<span class="fac-more">+${more}</span>` : ''}<span class="sep">·</span><span>${esc(it.type)}</span></span>`;
}

/* ------------------------------------------------------------ why an entry matched */
const mentionsSearch = (text) => { const f = fold(text); return tokens.flatMap(alts).some((t) => findIn(f, t)); };
// A few topics for the card, those that match the search first.
function topicsFor(it, n) {
  const kws = it.keywords || [];
  if (!tokens.length) return kws.slice(0, n);
  const hits = kws.filter(mentionsSearch);
  return [...hits, ...kws.filter((k) => !hits.includes(k))].slice(0, n);
}
// The project that matched, for when nothing else on the card does.
function projectHit(it) {
  const p = tokens.length && (it.projects || []).find(mentionsSearch);
  return p ? `<p class="card-desc">Project: ${highlight(snippet(p))}</p>` : '';
}

/* ------------------------------------------------------------ cards view */
export function cardHTML(it) {
  const tags = topicsFor(it, 3).map((k) => `<span class="tag" title="${esc(k)}">${highlight(k)}</span>`).join('');
  const desc = snippet(it.desc);
  const f = facFor(it);
  const lead = it.lead ? leadNames(it.lead) : '';
  // Skip the unit when it repeats the lead (a centre that leads its own cluster) or the "Other" tag above.
  const dept = deptLine(it);
  const unit = bare(dept) === bare(lead) || dept === 'University-wide & Other' ? '' : dept;
  const body = `<h3 class="card-title"><a class="card-link" href="#${encodeURIComponent(it.id)}" data-id="${esc(it.id)}"${it.name.length > 110 ? ` title="${esc(it.name)}"` : ''}>${highlight(it.name)}</a></h3>
    <div class="card-meta">
      ${lead ? `<span class="m-lead" title="${esc(it.lead)}">${highlight(lead)}</span>` : ''}
      ${unit ? `<span title="${esc(unit)}">${highlight(unit)}</span>` : ''}
    </div>
    ${openBadge(it)}
    ${desc ? `<p class="card-desc">${highlight(desc)}</p>` : ''}
    ${tags ? `<div class="card-tags">${tags}</div>` : ''}`;
  return `<li><article class="card" style="--c:${facCss(f)}">
    <div class="card-top">
      ${facTag(it, f)}
      <span class="card-actions">${it.status === 'verified' || it.status === 'partial' ? statusText(it.status) : statusBadge(it.status, true)}${saveBtn(it)}</span>
    </div>
    ${body}
    ${body.includes('<mark>') ? '' : projectHit(it)}
  </article></li>`;
}

// "918 entries", or "12 of 918 entries" while something is filtered out.
export const countHTML = (n, total) => (n !== total
  ? `<strong>${n.toLocaleString('en')}</strong><span class="rc-of"> of ${total.toLocaleString('en')}</span> ${total === 1 ? 'entry' : 'entries'}`
  : `<strong>${total.toLocaleString('en')}</strong> ${total === 1 ? 'entry' : 'entries'}`);

/* ------------------------------------------------------------ list view */
export function rowHTML(it) {
  const f = facFor(it);
  const topics = topicsFor(it, 4).join(' · ');
  return `<tr data-id="${esc(it.id)}">
    <td><div class="t-name"><span class="dot" style="--c:${facCss(f)}"></span><div style="min-width:0">
      <a href="#${encodeURIComponent(it.id)}" data-id="${esc(it.id)}">${highlight(it.name)}</a>
      ${topics ? `<span class="t-sub" title="${esc(topics)}">${highlight(topics)}</span>` : ''}
      ${openBadge(it)}
    </div></div></td>
    <td${it.lead ? '' : ' class="t-empty"'}><span class="t-clip"${it.lead ? ` title="${esc(it.lead)}"` : ''}>${it.lead ? highlight(leadNames(it.lead)) : '—'}</span></td>
    <td><span class="t-clip" title="${esc(orgLine(it))}">${highlight(orgLine(it))}</span></td>
    <td><span class="t-type">${esc(it.type)}</span></td>
    <td><span class="t-status">${statusText(it.status)}${saveBtn(it)}</span></td>
  </tr>`;
}

export function syncTableSort() {
  const map = { az: ['name', 'ascending'], za: ['name', 'descending'], faculty: ['faculty', 'ascending'], type: ['type', 'ascending'], lead: ['lead', 'ascending'] };
  const cur = map[state.sort === 'relevance' && !tokens.length ? 'az' : state.sort];
  $$('.table thead th').forEach((th) => {
    const b = th.querySelector('button');
    if (cur && b && b.dataset.sort === cur[0]) th.setAttribute('aria-sort', cur[1]); else th.removeAttribute('aria-sort');
  });
}
