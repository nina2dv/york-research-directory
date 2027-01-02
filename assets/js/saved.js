/* York Research Directory — saved entries (a shortlist kept in this browser), shared lists, and CSV export. */

import { $, $$, copyText, plural } from './util.js';
import { BY_ID, detailLoaded, loadDetail } from './data.js';
import { STATUS } from './labels.js';
import { readSaved, results, saved, setSaved, state } from './state.js';
import { syncSaveBtn } from './cards.js';
import { update } from './results.js';
import { toast } from './ui.js';
import { openingOf } from './openings.js';

/* ------------------------------------------------------------ saved + export */
export function syncSavedUI() {
  const n = saved.size;
  $('#savedCount').hidden = !n;
  $('#savedCount').textContent = n;
  $('#savedToggle').setAttribute('aria-pressed', String(state.savedOnly));
  $('#savedToggle').title = state.savedOnly ? 'Show all entries' : 'Show only your saved entries';
}

// Shared lists: the saved ids travel in the link, so a shortlist can be sent to someone else.
export async function shareSaved() {
  const url = `${location.origin}${location.pathname}?list=${encodeURIComponent([...saved].join(','))}`;
  if (await copyText(url)) { toast(`Link copied · it opens these ${plural(saved.size, 'entry', 'entries')}`); return; }
  history.replaceState(history.state, '', url);
  toast('Couldn’t copy automatically. Copy the link from the address bar.');
}
export function saveShared() {
  const add = [...state.shared].filter((id) => !saved.has(id));
  setSaved(add, true);
  update({ resetPage: false, url: false });
  toast(`Saved ${plural(add.length, 'entry', 'entries')} · ${plural(saved.size, 'entry', 'entries')} in your list`, {
    label: 'Undo', run: () => { setSaved(add, false); update({ resetPage: false, url: false }); },
  });
}

export function toggleSave(id) {
  const it = BY_ID.get(id);
  if (!it) return;
  const on = !saved.has(id);
  setSaved([id], on);
  $$(`[data-save="${CSS.escape(id)}"]`).forEach((b) => { syncSaveBtn(b, it); b.classList.toggle('just-saved', on); });
  if (state.savedOnly && !on) update({ resetPage: false, url: 'replace' });
  else syncSavedUI();
  if (on) toast(`Saved · ${plural(saved.size, 'entry', 'entries')} in your list`);
  else toast('Removed from saved', { label: 'Undo', run: () => { if (!saved.has(id)) toggleSave(id); } });
}

// Saved or removed in another tab.
addEventListener('storage', (e) => {
  if (e.key !== 'saved' && e.key !== null || !readSaved()) return;
  $$('[data-save]').forEach((b) => { const it = BY_ID.get(b.dataset.save); if (it) syncSaveBtn(b, it); });
  if (state.savedOnly || state.shared) update({ resetPage: false, url: false }); else syncSavedUI();
});

export async function exportCSV() {
  if (!results.length) { toast('Nothing to export'); return; }
  if (!detailLoaded) {
    try { await loadDetail(); } catch (e) { toast('Couldn’t load full details. Check your connection and try again.'); return; }
  }
  const cols = [
    ['Name', (it) => it.name], ['Type', (it) => it.type], ['Category', (it) => it.category],
    ['Lead', (it) => it.lead], ['Faculty / unit', (it) => it.faculties.join('; ')], ['Department', (it) => it.dept],
    ['Website', (it) => it.url], ['Faculty profile', (it) => it.profile], ['Research areas', (it) => (it.keywords || []).join('; ')],
    ['Projects', (it) => (it.projects || []).join('; ')], ['Description', (it) => it.desc],
    ['Verification', (it) => STATUS[it.status].label], ['Verified on', (it) => it.verifiedOn],
    ['Taking students', (it) => ((openingOf(it) || {}).y || []).join('; ')], ['Not taking', (it) => ((openingOf(it) || {}).n || []).join('; ')],
    ['Students checked on', (it) => (openingOf(it) || {}).d],
    ['Saved', (it) => (saved.has(it.id) ? 'yes' : '')],
  ];
  const cell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.map((c) => c[0]).join(','), ...results.map((it) => cols.map((c) => cell(c[1](it))).join(','))].join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `york-research${state.savedOnly ? '-saved' : ''}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Exported ${plural(results.length, 'entry', 'entries')}`);
}
