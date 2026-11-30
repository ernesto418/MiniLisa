// Index persistence (_rag_index/index.json + vectors.bin) and where it lives for each notes folder.
import { INDEX_DIR } from './fs.js';
import { kvGet, kvSet } from './kv.js';

// ---------- index persistence ----------
const INDEX_FILE = 'index.json';
const VECTORS_FILE = 'vectors.bin';
// The index lives in <dir>/_rag_index[/<sub>]. `sub` separates several notes folders sharing one index folder.
async function indexDirHandle(dir, sub, create) {
  let d = await dir.getDirectoryHandle(INDEX_DIR, { create });
  if (sub) d = await d.getDirectoryHandle(sub, { create });
  return d;
}

async function writeIndexFile(dir, name, data, sub = '') {
  const d = await indexDirHandle(dir, sub, true);
  const fh = await d.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

async function readIndexFile(dir, name, sub = '') {
  try { return await (await (await indexDirHandle(dir, sub, false)).getFileHandle(name)).getFile(); } catch { return null; }
}

// remembered index location per notes folder: [{ notes: handle, index: handle|null }]  (null = inside the notes folder)
async function getIndexPlace(notes) {
  const list = (await kvGet('indexFor').catch(() => null)) || [];
  for (const p of list) { try { if (await p.notes.isSameEntry(notes)) return p; } catch { /* stale */ } }
  return undefined;
}

async function setIndexPlace(notes, index) {
  const list = (await kvGet('indexFor').catch(() => null)) || [];
  const keep = [];
  for (const p of list) { try { if (!(await p.notes.isSameEntry(notes))) keep.push(p); } catch { /* drop */ } }
  keep.push({ notes, index });
  await kvSet('indexFor', keep);
}

export { INDEX_FILE, VECTORS_FILE, indexDirHandle, writeIndexFile, readIndexFile, getIndexPlace, setIndexPlace };
