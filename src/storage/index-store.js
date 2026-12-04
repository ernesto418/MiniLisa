// Index persistence (_rag_index/index.json + vectors.bin) and where it lives for each notes folder.
import { FolderNotResponding, INDEX_DIR, answerOrTimeout } from './fs.js';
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
// Every remembered folder is compared at once, each with a time limit. Entries whose folder does not respond are
// removed from the list and passed to onForgotten(names), so one broken entry cannot block opening any folder.
async function sameAs(list, notes) {
  return Promise.all(list.map((p) => answerOrTimeout(p.notes.isSameEntry(notes), p.notes)
    .then((same) => (same ? 'same' : 'other'), (e) => (e instanceof FolderNotResponding ? 'dead' : 'stale'))));
}

async function getIndexPlace(notes, onForgotten) {
  const list = (await kvGet('indexFor').catch(() => null)) || [];
  const verdict = await sameAs(list, notes);
  const dead = list.filter((_, i) => verdict[i] === 'dead');
  if (dead.length) {
    await kvSet('indexFor', list.filter((_, i) => verdict[i] !== 'dead'));
    onForgotten?.(dead.map((p) => p.notes?.name));
  }
  return list[verdict.indexOf('same')];
}

// index = undefined forgets the entry of this notes folder
async function setIndexPlace(notes, index, onForgotten) {
  const list = (await kvGet('indexFor').catch(() => null)) || [];
  const verdict = await sameAs(list, notes);
  const keep = list.filter((_, i) => verdict[i] === 'other');
  if (index !== undefined) keep.push({ notes, index });
  await kvSet('indexFor', keep);
  const dead = list.filter((_, i) => verdict[i] === 'dead');
  if (dead.length) onForgotten?.(dead.map((p) => p.notes?.name));
}

export { INDEX_FILE, VECTORS_FILE, indexDirHandle, writeIndexFile, readIndexFile, getIndexPlace, setIndexPlace };
