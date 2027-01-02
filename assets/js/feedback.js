/* York Research Directory — the feedback dialog: corrections to an entry, missing labs and general feedback.
 * Sends to /api/feedback (worker/feedback.js), which opens an issue in the private repo. The GitHub Pages copy
 * has no Worker of its own, so it sends to the Cloudflare one (the Worker allows that origin). Anonymous: no
 * name or email is asked for. The Turnstile spam check is loaded the first time the dialog opens. */

import { $, $$, loadScript } from './util.js';
import { closeOnBackdrop, currentTheme } from './ui.js';

const dlg = $('#feedback');
const form = $('#feedbackForm');
const typeSel = $('#fbType');
const msg = $('#fbMessage');
const src = $('#fbSource');
const err = $('#fbError');
const send = $('#fbSend');

const HINTS = {
  correction: 'What’s wrong or out of date, and what should it say instead?',
  missing: 'The lab, group or project’s name, who leads it, and its website if it has one.',
  feedback: 'Ideas, something that didn’t work, or anything else about the site.',
};
const SOURCE_HINTS = {
  correction: 'A page that shows the correct details, if there is one.',
  missing: 'Its website, or a York page that mentions it.',
};
const TITLES = { correction: 'Suggest a correction', missing: 'Suggest a missing lab', feedback: 'Send feedback' };

// The Workers copy serves the API on its own host; the GitHub Pages and Cloudflare Pages copies have no
// Worker, so they call the Workers address.
const API = /\.(github\.io|pages\.dev)$/.test(location.hostname)
  ? 'https://york-research-directory.nina2022.workers.dev/api/feedback'
  : '/api/feedback';

const NEEDS_CHECK = 'Complete the check above the Send button.';

let entry = null;      // { id, name } when opened from an entry
let ctxKey = '';       // keeps a half-written message when the same dialog is reopened
let sent = false;
let siteKey = '';      // from GET /api/feedback; stays '' if that fails, so reopening the form tries again
let widget = null;     // Turnstile widget id
let token = '';
let busy = false;

// field: the input the message is about, if it's about one. It gets the focus and keeps its mark until it's edited.
function showError(text, field = null) {
  err.textContent = text;
  err.hidden = !text;
  for (const el of [msg, src]) el.removeAttribute('aria-invalid');
  if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
}

function syncType() {
  const t = typeSel.value;
  $('#fbHint').textContent = HINTS[t];
  $('#fbSourceField').hidden = !SOURCE_HINTS[t];
  $('#fbSourceHint').textContent = SOURCE_HINTS[t] || '';
  $('#fbEntry').hidden = !(entry && t === 'correction');
  $('#feedbackTitle').textContent = TITLES[t];
}

async function config() {
  if (siteKey) return siteKey;
  try {
    const r = await fetch(API, { headers: { accept: 'application/json' } });
    if (r.ok) siteKey = (await r.json()).siteKey || '';
  } catch (e) { /* offline or blocked */ }
  return siteKey;
}

// The spam check. Its token is single-use, so it's reset after every attempt.
async function mountCheck() {
  const key = await config();
  if (!key) {
    send.disabled = true;
    showError('The feedback form can’t be reached. Check your connection, then close and reopen this form. What you typed is kept.');
    return;
  }
  if (widget !== null) return;
  try {
    if (!window.turnstile) await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    widget = window.turnstile.render('#fbCheck', {
      sitekey: key,
      theme: currentTheme(),
      size: 'flexible',
      callback: (t) => { token = t; if (err.textContent === NEEDS_CHECK) showError(''); },
      'expired-callback': () => { token = ''; },
      'error-callback': () => { token = ''; },
    });
  } catch (e) {
    showError('The spam check couldn’t load. Check your connection or turn off content blockers for this site, then reopen this form.');
  }
}

export function openFeedback(type = 'feedback', it = null) {
  const key = `${type}|${it ? it.id : ''}`;
  if (sent || key !== ctxKey) {
    form.reset();
    sent = false;
  }
  ctxKey = key;
  entry = it ? { id: it.id, name: it.name } : null;
  $('#fbEntryName').textContent = entry ? entry.name : '';
  // A correction needs to know which entry it's about, so it's only offered when opened from one.
  // (Safari ignores hidden on <option>, so it's disabled too.)
  const corr = typeSel.querySelector('option[value="correction"]');
  corr.hidden = corr.disabled = !entry;
  typeSel.value = entry || type !== 'correction' ? type : 'feedback';
  syncType();
  form.hidden = false;
  $('#fbDone').hidden = true;
  send.disabled = false;
  showError('');
  $('.modal[open]:not(#feedback)')?.close(); // e.g. opened from About
  dlg.showModal();
  msg.focus();
  mountCheck();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const message = msg.value.trim();
  if (message.length < 10) { showError('Add a few more words so the change is clear.', msg); return; }
  const source = $('#fbSourceField').hidden ? '' : src.value.trim();
  if (source && !/^https?:\/\/\S+\.\S+/i.test(source)) { showError('The source link should start with https://', src); return; }
  if (!token) { showError(siteKey ? NEEDS_CHECK : 'The feedback form isn’t available right now.'); return; }

  busy = true;
  send.disabled = true;
  send.textContent = 'Sending…';
  showError('');
  const type = typeSel.value;
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type,
        message,
        source,
        entryId: type === 'correction' && entry ? entry.id : '',
        entryName: type === 'correction' && entry ? entry.name : '',
        website: form.elements.website.value,
        turnstile: token,
      }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.ok) throw new Error(out.error || 'Couldn’t send it right now. Try again later.');
    sent = true;
    form.hidden = true;
    $('#fbDone').hidden = false;
    $('#fbDoneText').focus();
  } catch (x) {
    showError(x instanceof TypeError ? 'Couldn’t reach the server. Check your connection and try again.' : x.message);
  } finally {
    busy = false;
    send.disabled = false;
    send.textContent = 'Send';
    token = '';
    if (widget !== null) window.turnstile.reset(widget);
  }
});

typeSel.addEventListener('change', syncType);
[msg, src].forEach((el) => el.addEventListener('input', () => { if (el.hasAttribute('aria-invalid')) showError(''); }));

$$('[data-close-feedback]').forEach((b) => b.addEventListener('click', () => dlg.close()));
// Not once something is typed, so a stray click doesn't lose a message.
closeOnBackdrop(dlg, () => sent || !msg.value.trim());

// Links anywhere on the page: data-feedback="missing" or "feedback". The drawer's correction button is
// handled in drawer.js, which knows the open entry.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-feedback]');
  if (b && !b.closest('#drawer')) openFeedback(b.dataset.feedback);
});
