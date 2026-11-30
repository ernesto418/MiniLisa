// Folder flows: choosing the notes folder, where the index is stored, and the models folder.
import { loadEmbedder } from '../ai/loader.js';
import { KeywordIndex } from '../algorithms/bm25.js';
import { checkChanges, loadIndex, saveIndex, updateIndex } from './indexer.js';
import { S, emptyIndex, missingVectors } from './state.js';
import { renderSettings } from '../settings/settings.js';
import { looksShared, permission } from '../storage/fs.js';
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
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo abrir la carpeta: ' + e.message, 'error'); }
}

const safeSub = (name) => (name || 'notas').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);

// Where does the index of this notes folder live? Returns true when a writable place is ready.
async function resolveIndexPlace(h, ask) {
  let place = await getIndexPlace(h);
  if (place === undefined && ask && (await looksShared(h).catch(() => false))) {
    const choice = await askIndexPlace(h.name);
    if (!choice) return false;
    place = { index: choice === 'inside' ? null : choice };
    await setIndexPlace(h, place.index);
  }
  if (place?.index) {
    if (!(await permission(place.index, 'readwrite', ask))) { if (ask) toast(`Sin permiso para escribir en la carpeta del índice «${place.index.name}».`, 'error'); return false; }
    S.idxDir = place.index; S.idxSub = safeSub(h.name);
  } else {
    if (!(await permission(h, 'readwrite', ask))) { if (ask) toast('Para guardar el índice dentro de la carpeta de notas hace falta permiso de escritura. También puedes guardarlo en otra carpeta (Ajustes).', 'error'); return false; }
    S.idxDir = h; S.idxSub = '';
  }
  return true;
}

// Shown when the notes folder looks shared with other people (e.g. it contains _version.json or *.lock files).
function askIndexPlace(name) {
  return new Promise((resolve) => {
    const dlg = $('#dlgIndex');
    $('#dlgIndexName').textContent = name;
    const done = (v) => { dlg.close(); resolve(v); };
    $('#dlgIndexOther').onclick = async () => {
      try { const d = await window.showDirectoryPicker({ id: 'rag-indice', mode: 'readwrite' }); done(d); }
      catch (e) { if (e.name !== 'AbortError') toast('No se pudo abrir la carpeta: ' + e.message, 'error'); }
    };
    $('#dlgIndexInside').onclick = () => done('inside');
    $('#dlgIndexCancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    dlg.showModal();
  });
}

async function openNotes(h, ask, fresh = false) {
  if (!(await permission(h, 'read', ask))) { toast('Sin permiso para leer la carpeta. Pulsa de nuevo y elige «Permitir».', 'error'); return false; }
  if (!(await resolveIndexPlace(h, ask))) return false;
  S.dir = h; await kvSet('notesDir', h);
  $('#setup').hidden = true;
  S.idx = emptyIndex(); S.kw = new KeywordIndex(); S.results = []; renderResults();
  await loadIndex();
  await connectModels(null, ask);
  renderStatus(); fillFilters();
  if (!S.idx.chunks.length) { await updateIndex(); }
  else checkChanges();
  if (fresh) $('#q').focus();
  return true;
}

async function chooseIndexFolder(inside = false) {
  try {
    const d = inside ? null : await window.showDirectoryPicker({ id: 'rag-indice', mode: 'readwrite' });
    if (inside && !(await permission(S.dir, 'readwrite', true))) { toast('Sin permiso de escritura en la carpeta de notas.', 'error'); return; }
    await setIndexPlace(S.dir, d);
    S.idxDir = d || S.dir; S.idxSub = d ? safeSub(S.dir.name) : '';
    await saveIndex();
    toast(d ? `El índice se guarda ahora en «${d.name}». La carpeta de notas solo se lee.` : 'El índice se guarda ahora dentro de la carpeta de notas.');
    renderSettings();
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo usar esa carpeta: ' + e.message, 'error'); }
}

async function chooseModelsFolder() {
  try {
    const h = await window.showDirectoryPicker({ id: 'rag-modelos', mode: 'read' });
    await connectModels(h, true, true);
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo abrir la carpeta de modelos: ' + e.message, 'error'); }
}

async function connectModels(h, ask, explicit = false) {
  let dir = h;
  if (!dir) {
    const stored = await kvGet('modelsDir');
    if (stored) { try { if (await permission(stored, 'read', ask)) dir = stored; } catch { /* moved */ } }
  }
  if (!dir && S.dir) {
    for (const name of ['modelos', '_rag_modelos', 'models']) { try { dir = await S.dir.getDirectoryHandle(name); break; } catch { /* none */ } }
  }
  if (!dir) { S.models = null; renderStatus(); renderSettings(); return; }
  if (h && !(await permission(h, 'read', true))) return;
  try {
    const m = await findModels(dir);
    if (!m.canEmbed && !m.canChat && explicit) toast(`En la carpeta «${dir.name}» no encuentro los archivos de los modelos. Mira el detalle en Ajustes.`, 'error');
    else if (!m.canChat && explicit) toast(`Carpeta «${dir.name}»: falta ${missingList(m, CHAT_KEYS)}. Mira el detalle en Ajustes.`, 'warn');
    S.modelsDir = dir; S.models = m;
    if (h) await kvSet('modelsDir', h);
    if (explicit && (m.canEmbed || m.canChat)) toast(`Carpeta de modelos «${dir.name}» conectada` + (m.canEmbed ? ' · búsqueda por significado' : '') + (m.canChat ? ' · IA' : ''));
    renderSettings(); renderStatus();
    if (m.canEmbed && !S.emb.ready && !S.embLoading) loadEmbedder().then(() => { if (!S.busy && missingVectors()) updateIndex({ embedOnly: true }); });
  } catch (e) { toast('Error leyendo la carpeta de modelos: ' + e.message, 'error'); }
}

export { chooseNotesFolder, safeSub, resolveIndexPlace, askIndexPlace, openNotes, chooseIndexFolder, chooseModelsFolder, connectModels };
