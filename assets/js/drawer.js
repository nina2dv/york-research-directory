/* York Research Directory — the detail drawer: an entry's full details, or a person's profile (#person/<id>), and navigation. */

import { $, $$, copyText, esc, hostOf, NEW_TAB, plural } from './util.js';
import { BY_ID, clearDetailFailed, detailFailed, detailLoaded, entriesOf, ITEMS, loadDetail, onDetail, PEOPLE, TOPICS_SHOWN } from './data.js';
import { facCss, facShort, ICON, STATUS, STATUS_ICON, statusBadge } from './labels.js';
import { results, state } from './state.js';
import { deptLine, leadNames, realDept, syncSaveBtn } from './cards.js';
import { renderPaged } from './results.js';
import { toast } from './ui.js';
import { namesIn, suggestions } from './suggest.js';
import { openFeedback } from './feedback.js';
import { openBadge, openingHTML } from './openings.js';

/* ------------------------------------------------------------ drawer */
// The page title from index.html; entry and person titles are prefixed to it.
const SITE_TITLE = document.title;
export const drawer = $('#drawer');
export let currentId = null;
let openedId = null;
// Person view (#person/<id>) uses the same drawer. personFrom is the entry it was opened from,
// for the "Back to" link; null when the person link was opened directly.
let personId = null;
let personFrom = null;
let lastFocus = null;

const topicSet = (it) => it._kw || (it._kw = new Set((it.keywords || []).map((k) => k.toLowerCase())));
function related(it, n = 5) {
  const mine = topicSet(it);
  if (!mine.size) return [];
  const out = [];
  for (const o of ITEMS) {
    const theirs = topicSet(o);
    if (o === it || !theirs.size) continue;
    const shared = [];
    for (const k of mine) if (theirs.has(k)) shared.push(k);
    if (!shared.length) continue;
    const sameLead = it.lead && o.lead && it.lead === o.lead ? 1 : 0;
    out.push({ o, shared, s: shared.length / Math.sqrt(theirs.size * mine.size) + sameLead * 0.3 });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, n);
}

// The first real person named in a lead string ("Jane Doe (PI); John Roe" → Jane Doe's suggestion).
function primaryPerson(lead) {
  const known = suggestions().people;
  for (const name of namesIn(lead)) { const e = known.find((x) => x.label === name); if (e) return e; }
  return null;
}
function leadHTML(it) {
  if (!it.lead) return '';
  if (peopleOf(it).length) return `<b>${esc(leadNames(it.lead))}</b>`; // the People section links each person and shows roles
  const p = primaryPerson(it.lead);
  return `<b>${esc(it.lead)}</b>${p && p.count > 1
    ? ` <button type="button" class="link-btn lead-more" data-topic="${esc(p.label)}">All ${p.count} entries with ${esc(p.label)}</button>` : ''}`;
}

// Roles as the source wrote them vary in case and number ("lead", "Co-Leads", "co-directors" for one
// person); show each as one person's role with a capital first letter.
const roleText = (r) => capFirst(String(r || '').replace(
  /^((?:York |founding )?(?:co-?)?(?:lead|founder|director|investigator|PI|member|applicant|supervisor)s)\b/i, (m) => m.slice(0, -1)));

const peopleOf = (it) => (it.people || []).filter(([id]) => PEOPLE[id]).map(([id, role]) => ({ id, role, ...PEOPLE[id] }));

function peopleHTML(it) {
  const ps = peopleOf(it);
  if (!ps.length) return '';
  return `<section class="d-section"><h3>People${ps.length > 1 ? ` <span class="d-count">${ps.length}</span>` : ''}</h3><ul class="d-people">${
    ps.map((p) => {
      const sub = [p.t, p.d || (p.f && facShort(p.f))].filter(Boolean).join('\u00a0· ');
      const actions = [
        p.c > 1 ? `<button type="button" class="link-btn" data-person="${esc(p.id)}">All ${p.c} entries<span class="sr-only"> with ${esc(p.n)}</span></button>` : '',
        p.u ? `<a class="link-btn" href="${esc(p.u)}" target="_blank" rel="noopener">York profile${NEW_TAB}</a>` : '',
      ].filter(Boolean).join('');
      return `<li>
        <div class="p-who"><button type="button" class="p-name" data-person="${esc(p.id)}">${esc(p.n)}</button>${p.role ? ` <span class="p-role">${esc(roleText(p.role))}</span>` : ''} ${openBadge(p)}</div>
        ${sub ? `<div class="p-sub">${esc(sub)}</div>` : ''}
        ${actions ? `<div class="p-actions">${actions}</div>` : ''}
      </li>`;
    }).join('')}</ul></section>`;
}

// The full statement from their York page, one paragraph per paragraph there. Long ones start
// folded to a few lines with a "Show more" button.
function statementHTML(text) {
  const long = text.length > 650;
  return `<div class="d-statement${long ? ' is-folded' : ''}" id="personStatement">${
    text.split(/\n{2,}/).map((x) => `<p class="d-desc">${esc(x)}</p>`).join('')}</div>${long
    ? '<button type="button" class="link-btn d-unfold" aria-expanded="false" aria-controls="personStatement">Show more</button>' : ''}`;
}

// Topics as links that search, like the popular ones under the search box. Past `max`, the rest wait for "Show all".
function topicsHTML(topics, max = Infinity) {
  const more = topics.length > max;
  return `<div class="d-topics${more ? ' is-collapsed' : ''}">${
    topics.map((k, i) => `<button type="button" class="topic-link${i < max ? '' : ' topic-extra'}" data-topic="${esc(k)}">${esc(k)}</button>`).join('')}${
    more ? `<button type="button" class="link-btn" data-more-topics aria-expanded="false">Show all ${topics.length}</button>` : ''}</div>`;
}

// Entries as a ruled list of buttons. note: what to say at the end of the line.
const entryList = (rows) => `<div class="related">${rows.map(({ it, note }) => `<button type="button" data-open="${esc(it.id)}">
    <span class="dot" style="--c:${facCss(it.faculties[0])}"></span>
    <span class="r-name">${esc(it.name)}</span>
    ${note ? `<span class="r-why" title="${esc(note)}">${esc(note)}</span>` : ''}</button>`).join('')}</div>`;

function personHTML(pid) {
  const p = PEOPLE[pid];
  const list = entriesOf(pid);
  const fac = p.f || (list[0] && list[0].it.faculties[0]) || '';
  const from = personFrom && BY_ID.get(personFrom);
  const back = from ? `<button type="button" class="link-btn d-back" data-open="${esc(from.id)}">← Back to ${esc(from.name)}</button>` : '';
  // Some profiles give the faculty as the department ("Faculty of Environmental and Urban Change").
  const where = [/^faculty of\b/i.test(p.d || '') ? '' : p.d, p.f].filter(Boolean).join('\u00a0· ');
  const kws = p.k || [];
  return `
    <div class="d-hero" style="--c:${facCss(fac)}">
      <div class="d-head">
        ${back}
        <div class="d-badges">
          <span class="fac-tag">${fac ? `<span class="dot" style="--c:${facCss(fac)}"></span><span>${esc(facShort(fac))}</span><span class="sep">·</span>` : ''}<span>Person</span></span>
        </div>
        <h2 class="d-title" id="drawerTitle" tabindex="-1">${esc(p.n)}</h2>
        <div class="d-meta">
          ${p.t ? `<div class="row"><b>${esc(p.t)}</b></div>` : ''}
          ${where ? `<div class="row">${esc(where)}</div>` : ''}
          ${!p.u && !p.t ? `<div class="row muted">No York profile found. May be a collaborator from another institution.</div>` : ''}
        </div>
        ${p.u ? `<div class="d-actions"><a class="btn btn-secondary" href="${esc(p.u)}" target="_blank" rel="noopener">${ICON.profile} York profile${NEW_TAB}</a></div>` : ''}
      </div>
    </div>
    <div class="d-content" style="--c:${facCss(fac)}">
      ${openingHTML(p)}
      <section class="d-section"><h3>Entries${list.length ? ` <span class="d-count">${list.length}</span>` : ''}</h3>${list.length
        ? entryList(list.map(({ it, role }) => ({ it, note: roleText(role) })))
        : '<p class="muted">Not linked to a lab, group or project in this directory yet.</p>'}</section>
      ${kws.length || p.s ? `<section class="d-section"><h3>Research interests${kws.length ? ` <span class="d-count">${kws.length}</span>` : ''}</h3>${
        p.s ? statementHTML(p.s) : ''}${
        kws.length ? topicsHTML(kws) : ''}
        <p class="d-note muted">From their York profile${p.u ? ` (${esc(hostOf(p.u))})` : ''}, collected April–December 2026.</p></section>` : ''}
      ${correctionHTML}
    </div>`;
}

// Shown at the end of an entry or person: opens the feedback dialog with it filled in.
const correctionHTML = `<p class="d-note d-feedback">Something wrong or out of date? <button type="button" class="link-btn" data-feedback="correction">Suggest a correction</button></p>`;

// "molecular mechanisms…" → "Molecular mechanisms…", but leave "mRNA…" and "eHealth…" alone.
const capFirst = (s) => (/^[a-z][a-z\s]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s);

function detailHTML(it) {
  const facts = [];
  const fact = (k, v) => v && facts.push(`<dt>${k}</dt><dd>${v}</dd>`);
  // Lead is in the drawer header (with its "All N entries" link), so it isn't repeated here.
  fact(it.faculties.length > 1 ? 'Faculties / units' : 'Faculty / unit', esc(it.faculties.join(', ')));
  fact('Department', esc(realDept(it)));
  // The category is often just the type in lower case ("lab"); show it only when it says more.
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  if (it.category && !norm(it.type).includes(norm(it.category))) fact('Category', esc(capFirst(it.category)));
  fact('Scope', esc(capFirst(it.scope || '')));
  fact('Location', esc(capFirst(it.location || '')));
  if (it.url) fact('Website', `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(hostOf(it.url))}${NEW_TAB}</a>`);

  // The status itself is named by the badge beside the type; this says what it means.
  let callout = '';
  if (it.status === 'flagged' || it.status === 'unverifiable') {
    callout = `<div class="callout callout-bad">${STATUS_ICON[it.status]}<div>${esc(STATUS[it.status].desc)} Confirm details on the official site before relying on them.</div></div>`;
  } else if (it.status === 'partial') {
    callout = `<div class="callout callout-warn">${ICON.half}<div>${esc(STATUS.partial.desc)}</div></div>`;
  }

  const rel = related(it);
  const relHTML = rel.length ? `<section class="d-section"><h3>Related research</h3>${
    entryList(rel.map(({ o, shared }) => ({ it: o, note: plural(shared.length, 'shared topic', 'shared topics') })))}</section>` : '';

  const f = it.faculties[0];
  const pending = detailLoaded ? ''
    : (detailFailed ? detailRetry(it.id).outerHTML : `<p class="d-loading" role="status">Loading the full description and projects…</p>`);
  return `
    <div class="d-hero" style="--c:${facCss(f)}">
      <div class="d-head">
        <div class="d-badges">
          <span class="fac-tag"><span class="dot" style="--c:${facCss(f)}"></span><span>${esc(facShort(f))}</span><span class="sep">·</span><span>${esc(it.type)}</span></span>
          ${statusBadge(it.status)}
        </div>
        <h2 class="d-title" id="drawerTitle" tabindex="-1">${esc(it.name)}</h2>
        <div class="d-meta">
          ${it.lead ? `<div class="row">${leadHTML(it)}</div>` : ''}
          <div class="row">${esc(deptLine(it))}</div>
        </div>
        <div class="d-actions">
          ${it.url ? `<a class="btn btn-primary" href="${esc(it.url)}" target="_blank" rel="noopener">Visit website ${ICON.external}${NEW_TAB}</a>` : ''}
          ${it.profile ? `<a class="btn btn-secondary" href="${esc(it.profile)}" target="_blank" rel="noopener">${ICON.profile} Faculty profile${NEW_TAB}</a>` : ''}
        </div>
      </div>
    </div>
    <div class="d-content" style="--c:${facCss(f)}">
      ${pending}
      ${callout ? `<div class="d-section">${callout}</div>` : ''}
      ${openingHTML(it, peopleOf(it))}
      ${it.desc ? `<section class="d-section"><h3>Overview</h3><p class="d-desc">${esc(it.desc)}</p></section>` : ''}
      ${peopleHTML(it)}
      ${it.keywords && it.keywords.length ? `<section class="d-section"><h3>Research areas <span class="d-count">${it.keywords.length}</span></h3>${topicsHTML(it.keywords, TOPICS_SHOWN)}</section>` : ''}
      ${it.projects && it.projects.length ? `<section class="d-section"><h3>Projects</h3><ul class="d-projects">${
        it.projects.map((p) => `<li>${esc(capFirst(p))}</li>`).join('')}</ul></section>` : ''}
      ${relHTML}
      <section class="d-section"><h3>Details</h3><dl class="d-facts">${facts.join('')}</dl></section>
      ${correctionHTML}
    </div>`;
}

// Shown in the drawer when labs-detail.js fails; the button retries in place.
function detailRetry(id) {
  const p = document.createElement('p');
  p.className = 'd-loading'; p.setAttribute('role', 'status');
  p.innerHTML = `Couldn’t load the full description and projects. <button type="button" class="link-btn" data-retry-detail="${esc(id)}">Try again</button>`;
  return p;
}

function showDrawer(id) {
  const it = BY_ID.get(id);
  if (!it) { hideDrawer(); return; }
  if (drawer.hidden) { lastFocus = document.activeElement; openedId = id; }
  currentId = id;
  personId = null;
  if (personFrom === id) personFrom = null;
  $('#saveItem').hidden = false;
  syncSaveBtn($('#saveItem'), it);
  clearDetailFailed();
  $('#drawerBody').innerHTML = detailHTML(it);
  $('#drawerBody').scrollTop = 0;
  if (!detailLoaded) {
    loadDetail().catch(() => {
      if (currentId === id && !drawer.hidden) $('#drawerBody').querySelector('.d-loading')?.replaceWith(detailRetry(id));
    });
    onDetail(() => {
      if (currentId !== id || drawer.hidden) return;
      const body = $('#drawerBody'), top = body.scrollTop, hadFocus = body.contains(document.activeElement);
      body.innerHTML = detailHTML(it);
      body.scrollTop = top;
      if (hadFocus) $('#drawerTitle').focus({ preventScroll: true });
    });
  }
  drawer.hidden = false;
  $('#drawerScrim').hidden = false;
  document.body.classList.add('no-scroll');
  document.title = `${it.name} · ${SITE_TITLE}`;
  updateDrawerNav();
  $('#drawerTitle').focus({ preventScroll: true });
}

function showPerson(pid, from = null) {
  if (drawer.hidden) { lastFocus = document.activeElement; openedId = null; }
  personId = pid;
  personFrom = from;
  currentId = null;
  $('#saveItem').hidden = true;
  const body = $('#drawerBody');
  const render = () => {
    if (personId !== pid || drawer.hidden) return;
    if (!PEOPLE[pid]) {
      history.replaceState(history.state, '', location.pathname + location.search);
      hideDrawer();
      toast('That person isn’t in the directory any more.');
      return;
    }
    body.innerHTML = personHTML(pid);
    body.scrollTop = 0;
    document.title = `${PEOPLE[pid].n} · ${SITE_TITLE}`;
    $('#drawerTitle').focus({ preventScroll: true });
  };
  drawer.hidden = false;
  $('#drawerScrim').hidden = false;
  document.body.classList.add('no-scroll');
  updateDrawerNav();
  if (detailLoaded) render();
  else {
    body.innerHTML = `<p class="d-loading" role="status">Loading…</p>`;
    loadDetail().then(render, () => { if (personId === pid) body.innerHTML = `<p class="d-loading" role="status">Couldn’t load this profile. Reload the page to try again.</p>`; });
  }
}

export function openPerson(pid) {
  const from = currentId || personFrom; // from a person's entry list, keep pointing at the original entry
  const url = location.pathname + location.search + '#person/' + encodeURIComponent(pid);
  if (!drawer.hidden) history.replaceState(history.state, '', url);
  else history.pushState({ drawer: true }, '', url);
  showPerson(pid, from);
}

function hideDrawer() {
  if (drawer.hidden) return;
  personId = null; personFrom = null;
  const id = currentId;
  drawer.hidden = true;
  $('#drawerScrim').hidden = true;
  document.body.classList.remove('no-scroll');
  document.title = SITE_TITLE;
  currentId = null;
  // After stepping with ←/→, land on the entry the user ended on rather than the one they opened.
  const here = id && id !== openedId && $$(`a[data-id="${CSS.escape(id)}"]`).find((a) => a.offsetParent);
  if (here) here.focus();
  else if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
}

export function updateDrawerNav() {
  if (!personId && !currentId) return;
  const i = personId ? -1 : results.findIndex((r) => r.id === currentId);
  // A person, a single result, or an entry outside the current results has nothing to step through.
  $('#prevItem').hidden = $('#nextItem').hidden = $('.drawer-keys').hidden = i === -1 || results.length < 2;
  $('#prevItem').disabled = i <= 0;
  $('#nextItem').disabled = i === -1 || i >= results.length - 1;
  $('#drawerPos').textContent = i === -1 || results.length < 2 ? '' : `${(i + 1).toLocaleString()} / ${results.length.toLocaleString()}`;
}

export function step(dir) {
  const i = results.findIndex((r) => r.id === currentId);
  const next = results[i + dir];
  if (i === -1 || !next) return;
  if (state.view !== 'graph' && i + dir >= state.shown) { state.shown = i + dir + 1; renderPaged(false); }
  openItem(next.id, { replace: true });
}

export function openItem(id, { replace = false } = {}) {
  const hash = '#' + encodeURIComponent(id);
  const url = location.pathname + location.search + hash;
  // Replacing keeps the current state: only a history entry this page pushed has { drawer: true },
  // and closeItem() goes back only over such an entry (otherwise Back could leave the site).
  if (replace || !drawer.hidden) history.replaceState(history.state, '', url);
  else if (location.hash !== hash) history.pushState({ drawer: true }, '', url);
  showDrawer(id);
}

// `then` runs once the drawer is closed and the URL no longer has the entry hash.
// history.back() is async, so anything that rewrites the URL must wait for popstate.
let closing = false; // a second Esc or click before popstate would go back twice, out of the directory
export function closeItem(then) {
  if (closing) return;
  if (history.state && history.state.drawer) {
    closing = true;
    addEventListener('popstate', () => { closing = false; if (then) then(); }, { once: true });
    history.back();
  } else {
    history.replaceState(null, '', location.pathname + location.search);
    hideDrawer();
    if (then) then();
  }
}

$('#drawerBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-retry-detail]');
  if (b) showDrawer(b.dataset.retryDetail);
  if (e.target.closest('[data-feedback]')) {
    if (currentId) openFeedback('correction', BY_ID.get(currentId));
    else if (personId && PEOPLE[personId]) openFeedback('correction', { id: 'person/' + personId, name: PEOPLE[personId].n });
  }
});

export function syncFromHash() {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* malformed hand-edited link */ }
  if (id && BY_ID.has(id)) { showDrawer(id); return; }
  if (id.startsWith('person/')) { if (personId !== id.slice(7)) showPerson(id.slice(7)); return; }
  hideDrawer();
  // An old or mistyped link: say so instead of silently showing the list.
  if (id && !document.getElementById(id)) { // in-page anchors such as the skip link are fine
    history.replaceState(history.state, '', location.pathname + location.search);
    toast('That entry isn’t in the directory any more. It may have been renamed or removed.');
  }
}

$('#closeDrawer').addEventListener('click', () => closeItem());
$('#drawerScrim').addEventListener('click', () => closeItem());
$('#prevItem').addEventListener('click', () => step(-1));
$('#nextItem').addEventListener('click', () => step(1));
$('#copyLink').addEventListener('click', async () => {
  toast(await copyText(location.href) ? 'Link copied' : 'Couldn’t copy. Copy the address from the address bar instead.');
});
