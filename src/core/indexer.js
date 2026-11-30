// Indexing flow of this app: scan the notes folder → detect changes → read files → engine → vectors → save.
// The indexing itself (chunking, keyword index, vectors) is done by the engine (src/engine/).
import { loadEmbedder } from '../ai/loader.js';
import { CROSS_FILE_EXTS, extOf } from '../connectors/index.js';
import { readFiles } from '../engine/files.js';
import { S, resetIndex } from './state.js';
import { renderSettings } from '../settings/settings.js';
import { walk } from '../storage/fs.js';
import { INDEX_FILE, VECTORS_FILE, readIndexFile, writeIndexFile } from '../storage/index-store.js';
import { $, fmtN, fmtTime, tick, toast } from '../ui/dom.js';
import { fillFilters, runSearch } from '../ui/results.js';
import { renderStatus, showProgress } from '../ui/status.js';

// ======================= index persistence =======================
async function loadIndex() {
  resetIndex();
  const jf = await readIndexFile(S.idxDir, INDEX_FILE, S.idxSub);
  if (!jf) return;
  try {
    const vf = await readIndexFile(S.idxDir, VECTORS_FILE, S.idxSub);
    const extra = S.engine.import({ json: await jf.text(), vectors: vf ? new Float32Array(await vf.arrayBuffer()) : null });
    if (!extra) return; // saved by another version: it is built again
    S.updated = extra.updated || null; S.skipped = extra.skipped || []; S.skippedCount = extra.skippedCount ?? S.skipped.length;
  } catch (e) { console.error(e); toast('The saved index is damaged; it will be built again.', 'error'); resetIndex(); }
}

async function saveIndex() {
  S.updated = Date.now();
  const { json, vectors } = S.engine.export({ updated: S.updated, skipped: S.skipped, skippedCount: S.skippedCount });
  await writeIndexFile(S.idxDir, INDEX_FILE, json, S.idxSub);
  await writeIndexFile(S.idxDir, VECTORS_FILE, vectors, S.idxSub);
}

// ======================= indexing =======================
async function scanFolder(signal) {
  const list = []; const skipped = [];
  for await (const e of walk(S.dir, '', 0, skipped)) {
    if (signal?.aborted) break;
    list.push(e);
    if (list.length % 50 === 0) { showProgress(true, `Looking for files… ${fmtN(list.length)}`, null); await tick(); }
  }
  for (const e of list) { const f = await e.handle.getFile(); e.size = f.size; e.mtime = f.lastModified; e.file = f; }
  S.skipped = skipped.slice(0, 2000);
  S.skippedCount = skipped.length;
  return list;
}

// files are compared with what the engine has by size and modification date (stored as document meta)
function diff(list) {
  const seen = new Set(); const changed = [];
  for (const e of list) {
    seen.add(e.path);
    const m = S.engine.getDocument(e.path)?.meta;
    if (!m || m.size !== e.size || m.mtime !== e.mtime) changed.push(e);
  }
  const removed = S.engine.documents().map((d) => d.id).filter((p) => !seen.has(p));
  return { changed, removed };
}

async function checkChanges() {
  try {
    const list = []; for await (const e of walk(S.dir)) list.push(e);
    for (const e of list) { const f = await e.handle.getFile(); e.size = f.size; e.mtime = f.lastModified; }
    const { changed, removed } = diff(list);
    const n = changed.length + removed.length;
    $('#banner').hidden = !n;
    if (n) $('#bannerText').textContent = `${n === 1 ? '1 file has been added, modified or deleted' : `${fmtN(n)} files have been added, modified or deleted`} since the last update.`;
  } catch (e) { console.warn(e); }
}

async function updateIndex({ full = false, embedOnly = false } = {}) {
  if (S.busy || !S.dir) return;
  const ctrl = new AbortController(); const signal = ctrl.signal;
  S.busy = true; S.abort = ctrl; renderStatus(); $('#banner').hidden = true;
  const t0 = performance.now();
  let parsedFiles = 0, errors = 0;
  try {
    if (full) resetIndex();
    if (!embedOnly) {
      showProgress(true, 'Looking for files…', null);
      const list = await scanFolder(signal);
      const { changed, removed } = diff(list);
      // Connectors marked crossFile (JSON) resolve references between files: if one such file changed,
      // read all files of that type again so every reference stays correct.
      const touched = new Set([...changed.map((c) => c.path), ...removed].map(extOf).filter((e) => CROSS_FILE_EXTS.has(e)));
      if (touched.size) {
        const have = new Set(changed.map((c) => c.path));
        for (const e of list) if (touched.has(extOf(e.path)) && !have.has(e.path)) changed.push(e);
      }
      if (!signal.aborted) S.engine.removeDocuments(removed);
      const docs = await readFiles(changed.map((e) => ({ id: e.path, file: e.file, meta: { size: e.size, mtime: e.mtime } })), {
        maxBytes: S.settings.maxMB * 1024 * 1024, signal,
        onProgress: async ({ done, total, id }) => { showProgress(true, `Reading ${fmtN(done + 1)} of ${fmtN(total)}: ${id}`, done / total); await tick(); },
      });
      // files not read because of "Stop" keep their previous version and are read again next time
      parsedFiles = docs.filter((d) => !d.error).length; errors = docs.length - parsedFiles;
      showProgress(true, 'Building the keyword index…', null); await tick();
      S.engine.addDocuments(docs);
      fillFilters();
      await saveIndex();
      renderStatus();
    }
    // ---- semantic vectors ----
    if (!signal.aborted && S.models?.canEmbed && (await loadEmbedder())) {
      const te = performance.now();
      await S.engine.embedPending({
        signal, onCheckpoint: saveIndex,
        onProgress: async ({ done, total }) => {
          const el = (performance.now() - te) / 1000; const eta = el / done * (total - done);
          showProgress(true, `Computing the meaning of the fragments: ${fmtN(done)} of ${fmtN(total)}${done > 8 ? ` · ~${fmtTime(eta)} left` : ''}`, done / total);
          renderStatus(); await tick();
        },
      });
      await saveIndex();
    }
    const secs = (performance.now() - t0) / 1000;
    if (signal.aborted) toast('Update stopped. The work done so far has been saved.');
    else if (!embedOnly) {
      const sk = S.skippedCount || 0;
      toast(`Index updated in ${fmtTime(secs)}: ${fmtN(parsedFiles)} files read${errors ? `, ${errors} with errors` : ''}${sk ? `, ${fmtN(sk)} of an unsupported type` : ''}${errors || sk ? ' (details in Settings)' : ''}.`, errors || sk ? 'warn' : '');
    }
    else toast('Meaning-based search is ready.');
  } catch (e) {
    console.error(e);
    toast('Error updating the index: ' + (e.message || e), 'error');
  } finally {
    S.busy = false; S.abort = null; showProgress(false); renderStatus(); renderSettings();
    if ($('#q').value.trim() && !embedOnly) runSearch(false);
  }
}

export { loadIndex, saveIndex, scanFolder, diff, checkChanges, updateIndex };
