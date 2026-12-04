// Entry point: wires the UI events and opens the last folder.
import { initPdfWorker } from './connectors/pdf.js';
import { loadLLM } from './ai/loader.js';
import { chooseModelsFolder, chooseNotesFolder, connectModels, openNotes } from './core/folders.js';
import { updateIndex } from './core/indexer.js';
import { bindStaleDialog, forgetNotesFolder } from './core/stale.js';
import { S } from './core/state.js';
import { bindSettings, renderSettings, saveSettings } from './settings/settings.js';
import { FolderNotResponding, hasPicker, permission } from './storage/fs.js';
import { kvGet } from './storage/kv.js';
import { $, $$, toast } from './ui/dom.js';
import { runSearch, selectResult } from './ui/results.js';
import { renderStatus } from './ui/status.js';

// ======================= startup =======================
async function init() {
  initPdfWorker($('#pdfworker').textContent);

  Object.assign(S.settings, (await kvGet('settings').catch(() => null)) || {});
  $('#optInfix').checked = S.settings.infix;

  // events
  $('#btnPick').onclick = chooseNotesFolder;
  $('#btnPick2').onclick = chooseNotesFolder;
  $('#btnPickModels').onclick = chooseModelsFolder;
  $('#btnUpdate').onclick = () => updateIndex();
  $('#btnBannerUpdate').onclick = () => updateIndex();
  $('#btnCancel').onclick = () => { S.abort?.abort(); $('#progText').textContent = 'Stopping…'; };
  $('#btnSettings').onclick = () => { renderSettings(); $('#dlgSettings').showModal(); };
  $('#btnCloseSettings').onclick = () => $('#dlgSettings').close();
  $('#btnStop').onclick = () => S.abortAnswer?.abort();
  $('#qform').onsubmit = (e) => { e.preventDefault(); runSearch(); };
  $('#optInfix').onchange = (e) => { S.settings.infix = e.target.checked; saveSettings(); runSearch(false); };
  $('#fFolder').onchange = () => runSearch(false);
  $('#fType').onchange = () => runSearch(false);
  $$('.modes button').forEach((b) => b.onclick = () => {
    S.mode = b.dataset.mode;
    $$('.modes button').forEach((x) => x.classList.toggle('on', x === b));
    $('#q').placeholder = S.mode === 'ask' ? 'Ask a question, e.g.: Why was project Alpha delayed?' : 'Search words or phrases, e.g.: supplier budget   or   "meeting minutes"';
    $('#qbtn').textContent = S.mode === 'ask' ? 'Ask' : 'Search';
    if (S.mode === 'search') $('#answer').hidden = true;
    else if (S.models?.canChat && !S.llm.ready) loadLLM();
    $('#q').focus();
  });
  $('#resList').addEventListener('click', (e) => { const li = e.target.closest('.res'); if (li) selectResult(+li.dataset.n); });
  $('#resList').addEventListener('keydown', (e) => { const li = e.target.closest('.res'); if (li && e.key === 'Enter') selectResult(+li.dataset.n); });
  $('#ansBody').addEventListener('click', (e) => { const a = e.target.closest('.cite'); if (a) { selectResult(+a.dataset.n); document.querySelector(`#resList .res[data-n="${a.dataset.n}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });
  bindSettings();
  bindStaleDialog({ chooseNotesFolder, chooseModelsFolder });
  const chipClick = async () => {
    const stored = await kvGet('modelsDir').catch(() => null);
    if (S.dir && !S.models && stored) await connectModels(stored, true, true);
    else { renderSettings(); $('#dlgSettings').showModal(); }
  };
  $('#stSem').onclick = chipClick; $('#stAI').onclick = chipClick;

  if (!hasPicker()) {
    $('#setup').hidden = false; $('#setupMain').hidden = true; $('#noPicker').hidden = false; renderStatus(); return;
  }
  const stored = await kvGet('notesDir').catch(() => null);
  $('#setup').hidden = false;
  renderStatus(); // the app is usable from here on, even if the remembered folder takes long or never answers
  if (stored) {
    $('#btnResume').hidden = false;
    $('#btnResume').textContent = `Continue with "${stored.name}"`;
    $('#btnResume').onclick = () => openNotes(stored, true);
    let granted = false;
    try { granted = await permission(stored, 'read', false); }
    catch (e) { if (e instanceof FolderNotResponding) await forgetNotesFolder(stored); }
    if (granted) await openNotes(stored, false).catch(() => false);
  }
  renderStatus();
}

window.addEventListener('beforeunload', (e) => { if (S.busy) { e.preventDefault(); e.returnValue = ''; } });
init().catch((e) => { console.error(e); toast('Error on startup: ' + e.message, 'error'); });
// test hook
window.__rag = S;
