// Indexing pipeline: scan folder → detect changes → connectors → chunker → keyword index → vectors → save.
import { loadEmbedder } from '../ai/loader.js';
import { KeywordIndex } from '../algorithms/bm25.js';
import { chunkSections } from '../chunking/chunker.js';
import { CROSS_FILE_EXTS, extOf, finalizeDeferred, parseFile } from '../connectors/index.js';
import { DIMS, S, emptyIndex, titleOf } from './state.js';
import { renderSettings } from '../settings/settings.js';
import { walk } from '../storage/fs.js';
import { readIndexFile, writeIndexFile } from '../storage/index-store.js';
import { $, fmtN, fmtTime, tick, toast } from '../ui/dom.js';
import { fillFilters, runSearch } from '../ui/results.js';
import { renderStatus, showProgress } from '../ui/status.js';

// ======================= index persistence =======================
async function loadIndex() {
  const jf = await readIndexFile(S.idxDir, 'indice.json', S.idxSub);
  if (!jf) { S.idx = emptyIndex(); rebuildKeyword(); return; }
  try {
    const j = JSON.parse(await jf.text());
    const n = j.chunks.length;
    const idx = { ...emptyIndex(), ...j, skipped: j.skipped || [], vecs: new Float32Array(n * DIMS), has: new Uint8Array(n) };
    const vf = await readIndexFile(S.idxDir, 'vectores.bin', S.idxSub);
    if (vf && j.hasVec && j.embedModel) {
      const buf = new Float32Array(await vf.arrayBuffer());
      if (buf.length === n * DIMS) { idx.vecs = buf; for (let i = 0; i < n; i++) idx.has[i] = j.hasVec.charCodeAt(i) === 49; }
    }
    delete idx.hasVec;
    S.idx = idx;
  } catch (e) { console.error(e); toast('El índice guardado está dañado; se creará de nuevo.', 'error'); S.idx = emptyIndex(); }
  rebuildKeyword();
}

async function saveIndex() {
  const { vecs, has, ...rest } = S.idx;
  rest.updated = Date.now();
  S.idx.updated = rest.updated;
  rest.hasVec = Array.from(has, (h) => (h ? '1' : '0')).join('');
  await writeIndexFile(S.idxDir, 'indice.json', JSON.stringify(rest), S.idxSub);
  await writeIndexFile(S.idxDir, 'vectores.bin', vecs.buffer.byteLength === vecs.length * 4 ? vecs : vecs.slice());
}

function rebuildKeyword() { S.kw = new KeywordIndex(); S.kw.build(S.idx.chunks, titleOf); }

// ======================= indexing =======================
async function scanFolder() {
  const list = []; const skipped = [];
  for await (const e of walk(S.dir, '', 0, skipped)) {
    list.push(e);
    if (list.length % 50 === 0) { showProgress(true, `Buscando archivos… ${fmtN(list.length)}`, null); await tick(); }
  }
  for (const e of list) { const f = await e.handle.getFile(); e.size = f.size; e.mtime = f.lastModified; e.file = f; }
  S.idx.skipped = skipped.slice(0, 2000);
  S.idx.skippedCount = skipped.length;
  return list;
}

function diff(list) {
  const seen = new Set(); const changed = [];
  for (const e of list) {
    seen.add(e.path);
    const old = S.idx.files[e.path];
    if (!old || old.size !== e.size || old.mtime !== e.mtime) changed.push(e);
  }
  const removed = Object.keys(S.idx.files).filter((p) => !seen.has(p));
  return { changed, removed };
}

async function checkChanges() {
  try {
    const list = []; for await (const e of walk(S.dir)) list.push(e);
    for (const e of list) { const f = await e.handle.getFile(); e.size = f.size; e.mtime = f.lastModified; }
    const { changed, removed } = diff(list);
    const n = changed.length + removed.length;
    $('#banner').hidden = !n;
    if (n) $('#bannerText').textContent = `${n === 1 ? 'Hay 1 archivo nuevo, modificado o borrado' : `Hay ${fmtN(n)} archivos nuevos, modificados o borrados`} desde la última actualización.`;
  } catch (e) { console.warn(e); }
}

async function updateIndex({ full = false, embedOnly = false } = {}) {
  if (S.busy || !S.dir) return;
  S.busy = true; S.cancel = false; renderStatus(); $('#banner').hidden = true;
  const t0 = performance.now();
  let parsedFiles = 0, errors = 0;
  try {
    if (full) S.idx = emptyIndex();
    if (!embedOnly) {
      showProgress(true, 'Buscando archivos…', null);
      const list = await scanFolder();
      const { changed, removed } = diff(list);
      // Connectors marked crossFile (JSON) resolve references between files: if one such file changed,
      // read all files of that type again so every reference stays correct.
      const touched = new Set([...changed.map((c) => c.path), ...removed].map(extOf).filter((e) => CROSS_FILE_EXTS.has(e)));
      if (touched.size) {
        const have = new Set(changed.map((c) => c.path));
        for (const e of list) if (touched.has(extOf(e.path)) && !have.has(e.path)) changed.push(e);
      }
      const drop = new Set([...removed, ...changed.map((c) => c.path)]);
      const deferred = [];
      // keep chunks (and vectors) of unchanged files
      const keepIdx = []; S.idx.chunks.forEach((c, i) => { if (!drop.has(c.p)) keepIdx.push(i); });
      const newChunks = keepIdx.map((i) => S.idx.chunks[i]);
      const keepVecs = keepIdx.map((i) => S.idx.has[i] ? S.idx.vecs.subarray(i * DIMS, (i + 1) * DIMS) : null);
      for (const p of removed) delete S.idx.files[p];
      const maxBytes = S.settings.maxMB * 1024 * 1024;
      let i = 0;
      for (const e of changed) {
        if (S.cancel) break;
        i++;
        showProgress(true, `Leyendo ${fmtN(i)} de ${fmtN(changed.length)}: ${e.path}`, i / changed.length);
        await tick();
        const rec = { size: e.size, mtime: e.mtime, title: '', n: 0 };
        try {
          if (e.size > maxBytes) throw new Error(`archivo demasiado grande (más de ${S.settings.maxMB} MB)`);
          const { title, sections, deferred: later } = await parseFile(e.file, e.path);
          rec.title = title;
          if (later) { rec.kind = later.adapter; deferred.push({ path: e.path, rec, deferred: later }); parsedFiles++; S.idx.files[e.path] = rec; continue; }
          const chunks = chunkSections(sections);
          for (const c of chunks) { newChunks.push({ p: e.path, l: c.loc, x: c.text }); keepVecs.push(null); }
          rec.n = chunks.length;
          if (!chunks.length) rec.note = 'sin texto (¿imagen o escaneado?)';
          parsedFiles++;
        } catch (err) { rec.error = String(err.message || err); errors++; }
        S.idx.files[e.path] = rec;
      }
      // Files handled by a JSON adapter: resolved together, so references between files resolve
      const resolved = finalizeDeferred(deferred);
      for (const { path, rec } of deferred) {
        const chunks = chunkSections(resolved.get(path) || []);
        for (const c of chunks) { newChunks.push({ p: path, l: c.loc, x: c.text }); keepVecs.push(null); }
        rec.n = chunks.length;
        if (!chunks.length) rec.note = 'sin registros';
      }
      if (S.cancel) {
        // files not processed must be read again next time
        for (const e of changed) if (!S.idx.files[e.path] || S.idx.files[e.path].mtime !== e.mtime) delete S.idx.files[e.path];
      }
      const n = newChunks.length;
      const vecs = new Float32Array(n * DIMS); const has = new Uint8Array(n);
      keepVecs.forEach((v, j) => { if (v) { vecs.set(v, j * DIMS); has[j] = 1; } });
      S.idx.chunks = newChunks; S.idx.vecs = vecs; S.idx.has = has;
      showProgress(true, 'Construyendo el índice de palabras…', null); await tick();
      rebuildKeyword(); fillFilters();
      await saveIndex();
      renderStatus();
    }
    // ---- semantic vectors ----
    if (!S.cancel && S.models?.canEmbed && (await loadEmbedder())) {
      if (S.idx.embedModel !== S.emb.id) { S.idx.has.fill(0); S.idx.embedModel = S.emb.id; }
      const todo = []; S.idx.has.forEach((h, i) => { if (!h) todo.push(i); });
      const B = 4; const te = performance.now(); let done = 0, lastSave = performance.now();
      for (let s = 0; s < todo.length; s += B) {
        if (S.cancel) break;
        const ids = todo.slice(s, s + B);
        const texts = ids.map((i) => { const c = S.idx.chunks[i]; const t = titleOf(c); return `passage: ${t}${c.l ? ' — ' + c.l : ''}\n${c.x}`; });
        const vs = await S.emb.embed(texts);
        ids.forEach((i, j) => { S.idx.vecs.set(vs[j], i * DIMS); S.idx.has[i] = 1; });
        done += ids.length;
        const el = (performance.now() - te) / 1000; const eta = el / done * (todo.length - done);
        showProgress(true, `Calculando el significado de los fragmentos: ${fmtN(done)} de ${fmtN(todo.length)}${done > 8 ? ` · quedan ~${fmtTime(eta)}` : ''}`, done / todo.length);
        if (performance.now() - lastSave > 60000) { await saveIndex(); lastSave = performance.now(); }
        renderStatus();
        await tick();
      }
      await saveIndex();
    }
    const secs = (performance.now() - t0) / 1000;
    if (S.cancel) toast('Actualización detenida. Lo hecho hasta ahora se ha guardado.');
    else if (!embedOnly) {
      const sk = S.idx.skippedCount || 0;
      toast(`Índice actualizado en ${fmtTime(secs)}: ${fmtN(parsedFiles)} archivos leídos${errors ? `, ${errors} con errores` : ''}${sk ? `, ${fmtN(sk)} de un tipo no compatible` : ''}${errors || sk ? ' (detalle en Ajustes)' : ''}.`, errors || sk ? 'warn' : '');
    }
    else toast('Búsqueda por significado lista.');
  } catch (e) {
    console.error(e);
    toast('Error al actualizar el índice: ' + (e.message || e), 'error');
  } finally {
    S.busy = false; showProgress(false); renderStatus(); renderSettings();
    if ($('#q').value.trim() && !embedOnly) runSearch(false);
  }
}

export { loadIndex, saveIndex, rebuildKeyword, scanFolder, diff, checkChanges, updateIndex };
