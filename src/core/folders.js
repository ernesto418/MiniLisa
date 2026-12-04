// Folder flows: choosing the notes folder, where the index is stored, and the models folder.
import { loadEmbedder } from '../ai/loader.js';
import { checkChanges, loadIndex, saveIndex, updateIndex } from './indexer.js';
import { forgetModelsFolder, forgetNotesFolder, reportForgotten } from './stale.js';
import { S, resetIndex } from './state.js';
import { renderSettings } from '../settings/settings.js';
import { FolderNotResponding, answerOrTimeout, looksShared, permission } from '../storage/fs.js';
import { getIndexPlace, setIndexPlace } from '../storage/index-store.js';
import { kvGet, kvSet } from '../storage/kv.js';
import { CHAT_KEYS, findModels, missingList } from '../storage/models.js';
import { $, toast } from '../ui/dom.js';
import { fillFilters, renderResults } from '../ui/results.js';
import { renderStatus } from '../ui/status.js';

// ======================= folders =======================
async function chooseNotesFolder() {
  try {
    const h = await window.showDirectoryPicker({ id: 'rag-notas', mode: 'read' });
    await openNotes(h, true, true);
  } catch (e) { if (e.name !== 'AbortError') toast('Could not open the folder: ' + e.message, 'error'); }
}

const safeSub = (name) => (name || 'notes').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);

// Where does the index of this notes folder live? Returns true when a writable place is ready.
async function resolveIndexPlace(h, ask) {
  const forgotten = (names) => reportForgotten('other', names);
  let place = await getIndexPlace(h, forgotten);
  let lost = null; // name of a remembered index folder that does not respond
  if (place?.index) {
    try { await answerOrTimeout(place.index.queryPermission({ mode: 'readwrite' }), place.index); }
    catch (e) {
      if (!(e instanceof FolderNotResponding)) throw e;
      if (!ask) return false; // at startup: keep it until the person opens the folder and can be asked
      lost = place.index.name; place = undefined;
      await setIndexPlace(h, undefined, forgotten);
    }
  }
  if (place === undefined && ask) {
    const shared = await looksShared(h).catch(() => false);
    if (shared || lost) {
      const choice = await askIndexPlace(h.name, { shared, lost });
      if (!choice) return false;
      place = { index: choice === 'inside' ? null : choice };
      await setIndexPlace(h, place.index, forgotten);
    }
  }
  if (place?.index) {
    if (!(await permission(place.index, 'readwrite', ask))) { if (ask) toast(`No permission to write to the index folder "${place.index.name}".`, 'error'); return false; }
    S.idxDir = place.index; S.idxSub = safeSub(h.name);
  } else {
    if (!(await permission(h, 'readwrite', ask))) { if (ask) toast('Saving the index inside the notes folder needs write permission. You can also save it in another folder (Settings).', 'error'); return false; }
    S.idxDir = h; S.idxSub = '';
  }
  return true;
}

// Shown when the notes folder looks shared with other people (e.g. it contains _version.json or *.lock files),
// or when the folder its index was saved in (`lost`) does not respond any more.
function askIndexPlace(name, { shared = true, lost = null } = {}) {
  return new Promise((resolve) => {
    const dlg = $('#dlgIndex');
    $('#dlgIndexHead').textContent = lost ? 'Where should the index be saved?' : 'This folder looks shared';
    $('#dlgIndexStale').hidden = !lost;
    $('#dlgIndexStaleName').textContent = lost || '';
    $('#dlgIndexShared').hidden = !shared;
    $('#dlgIndexRec').hidden = !shared;
    $('#dlgIndexName').textContent = name;
    const done = (v) => { dlg.close(); resolve(v); };
    $('#dlgIndexOther').onclick = async () => {
      try { const d = await window.showDirectoryPicker({ id: 'rag-index', mode: 'readwrite' }); done(d); }
      catch (e) { if (e.name !== 'AbortError') toast('Could not open the folder: ' + e.message, 'error'); }
    };
    $('#dlgIndexInside').onclick = () => done('inside');
    $('#dlgIndexCancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    dlg.showModal();
  });
}

async function openNotes(h, ask, fresh = false) {
  let readable;
  try { readable = await permission(h, 'read', ask); }
  catch (e) { if (e instanceof FolderNotResponding) { await forgetNotesFolder(h); return false; } throw e; }
  if (!readable) { toast('No permission to read the folder. Click again and choose "Allow".', 'error'); return false; }
  if (!(await resolveIndexPlace(h, ask))) return false;
  S.dir = h; await kvSet('notesDir', h);
  $('#setup').hidden = true;
  resetIndex(); S.results = []; renderResults();
  await loadIndex();
  await connectModels(null, ask);
  renderStatus(); fillFilters();
  if (!S.engine.stats().chunks) { await updateIndex(); }
  else checkChanges();
  if (fresh) $('#q').focus();
  return true;
}

async function chooseIndexFolder(inside = false) {
  try {
    const d = inside ? null : await window.showDirectoryPicker({ id: 'rag-index', mode: 'readwrite' });
    if (inside && !(await permission(S.dir, 'readwrite', true))) { toast('No write permission on the notes folder.', 'error'); return; }
    await setIndexPlace(S.dir, d);
    S.idxDir = d || S.dir; S.idxSub = d ? safeSub(S.dir.name) : '';
    await saveIndex();
    toast(d ? `The index is now saved in "${d.name}". The notes folder is only read.` : 'The index is now saved inside the notes folder.');
    renderSettings();
  } catch (e) { if (e.name !== 'AbortError') toast('Could not use that folder: ' + e.message, 'error'); }
}

async function chooseModelsFolder() {
  try {
    const h = await window.showDirectoryPicker({ id: 'rag-models', mode: 'read' });
    await connectModels(h, true, true);
  } catch (e) { if (e.name !== 'AbortError') toast('Could not open the models folder: ' + e.message, 'error'); }
}

async function connectModels(h, ask, explicit = false) {
  let dir = h;
  if (!dir) {
    const stored = await kvGet('modelsDir');
    if (stored) {
      try { if (await permission(stored, 'read', ask)) dir = stored; }
      catch (e) { if (e instanceof FolderNotResponding) await forgetModelsFolder(stored); /* otherwise moved */ }
    }
  }
  if (!dir && S.dir) {
    for (const name of ['models', '_rag_models', 'modelos']) { try { dir = await S.dir.getDirectoryHandle(name); break; } catch { /* none */ } }
  }
  if (!dir) { S.models = null; renderStatus(); renderSettings(); return; }
  if (h) {
    try { if (!(await permission(h, 'read', true))) return; }
    catch (e) { if (!(e instanceof FolderNotResponding)) throw e; await forgetModelsFolder(h); renderStatus(); renderSettings(); return; }
  }
  try {
    const m = await findModels(dir);
    if (!m.canEmbed && !m.canChat && explicit) toast(`I cannot find the model files in the folder "${dir.name}". See the details in Settings.`, 'error');
    else if (!m.canChat && explicit) toast(`Folder "${dir.name}": missing ${missingList(m, CHAT_KEYS)}. See the details in Settings.`, 'warn');
    S.modelsDir = dir; S.models = m;
    if (h) await kvSet('modelsDir', h);
    if (explicit && (m.canEmbed || m.canChat)) toast(`Models folder "${dir.name}" connected` + (m.canEmbed ? ' · meaning-based search' : '') + (m.canChat ? ' · AI' : ''));
    renderSettings(); renderStatus();
    if (m.canEmbed && !S.emb.ready && !S.embLoading) loadEmbedder().then(() => { if (!S.busy && S.engine.stats().pendingVectors) updateIndex({ embedOnly: true }); });
  } catch (e) { toast('Error reading the models folder: ' + e.message, 'error'); }
}

export { chooseNotesFolder, safeSub, resolveIndexPlace, askIndexPlace, openNotes, chooseIndexFolder, chooseModelsFolder, connectModels };
