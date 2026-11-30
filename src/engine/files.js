// Files → documents for the engine, using the connectors (Word, PDF, HTML, JSON…).
// Kept apart from ./engine.js so that apps that only index their own data do not load the file readers.
import { finalizeDeferred, parseFile } from '../connectors/index.js';
import { initPdfWorker } from '../connectors/pdf.js';

/**
 * Reads files with the connectors and returns documents ready for engine.addDocuments().
 * files: [{ id, file (File/Blob), name? (path or file name, used to pick the connector; default: id), meta? }]
 * opts:  { maxBytes, signal (AbortSignal), onProgress({ done, total, id }) (may be async) }
 * A file that cannot be read becomes a document with `error` (and no text), so it can be listed.
 * JSON files of a registered adapter are resolved together (references between files).
 * If cancelled, only the files read so far are returned.
 */
async function readFiles(files, { maxBytes = Infinity, signal, onProgress } = {}) {
  const docs = []; const deferred = [];
  let done = 0;
  for (const f of files) {
    if (signal?.aborted) break;
    const id = String(f.id); const name = f.name || id;
    await onProgress?.({ done, total: files.length, id });
    const doc = { id, title: '', sections: [], meta: f.meta };
    try {
      if (f.file.size > maxBytes) throw new Error(`archivo demasiado grande (más de ${Math.round(maxBytes / 1048576)} MB)`);
      const { title, sections, deferred: later } = await parseFile(f.file, name);
      doc.title = title; doc.sections = sections;
      if (later) { doc.kind = later.adapter; deferred.push({ path: id, deferred: later, doc }); }
    } catch (err) { doc.error = String(err.message || err); }
    docs.push(doc); done++;
  }
  const resolved = finalizeDeferred(deferred);
  for (const { path, doc } of deferred) doc.sections = resolved.get(path) || [];
  return docs;
}

/** Reads a single file. Same as readFiles([{ id, file }])[0]. */
async function readFile(file, id = file.name, opts) { return (await readFiles([{ id, file }], opts))[0]; }

export { readFiles, readFile, initPdfWorker };
export { CONNECTORS, SUPPORTED, extOf } from '../connectors/index.js';
export { JSON_ADAPTERS } from '../connectors/json.js';
