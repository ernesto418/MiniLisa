// File System Access helpers: permissions and recursive folder walk.
import { SUPPORTED, extOf } from '../connectors/index.js';

const INDEX_DIR = '_rag_index';

// ---------- permissions ----------
const hasPicker = () => typeof window.showDirectoryPicker === 'function';

// A remembered folder can stop answering (moved, renamed or deleted, drive offline…): the browser then
// never settles its promises. Every query on a folder handle is given this long before it counts as broken.
const HANDLE_TIMEOUT_MS = 4000;

class FolderNotResponding extends Error {
  constructor(handle) { super(`The folder "${handle?.name}" does not respond`); this.name = 'FolderNotResponding'; this.handle = handle; }
}

function answerOrTimeout(promise, handle, ms = HANDLE_TIMEOUT_MS) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new FolderNotResponding(handle)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// Only the query is timed: requestPermission waits for the person to answer the browser's prompt.
async function permission(handle, mode, ask) {
  const opts = { mode };
  if ((await answerOrTimeout(handle.queryPermission(opts), handle)) === 'granted') return true;
  if (!ask) return false;
  return (await handle.requestPermission(opts)) === 'granted';
}

// ---------- walking ----------
// Files that belong to other apps' bookkeeping: never content, never reported as "not supported".
const BOOKKEEPING = /^(_.*\.json|.*\.lock|desktop\.ini|thumbs\.db|\.ds_store)$/i;

// yields { path, handle } for supported files; skips the index folder, hidden and temp files.
// Files of a type the app cannot read are pushed to `skipped` (if given), so they can be reported.
async function* walk(dir, prefix = '', depth = 0, skipped = null) {
  if (depth > 12) return;
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.') || name.startsWith('~$') || name === INDEX_DIR || name === 'node_modules') continue;
    const path = prefix ? prefix + '/' + name : name;
    if (h.kind === 'directory') yield* walk(h, path, depth + 1, skipped);
    else if (BOOKKEEPING.test(name)) continue;
    else if (SUPPORTED[extOf(name)]) yield { path, handle: h };
    else if (skipped) skipped.push(path);
  }
}

// A folder other people write to (apps that share a folder often keep _version.json or *.lock files in it).
async function looksShared(dir) {
  const check = async (d) => { for await (const [name, h] of d.entries()) if (h.kind === 'file' && (name === '_version.json' || /\.lock$/i.test(name))) return true; return false; };
  if (await check(dir)) return true;
  for await (const [name, h] of dir.entries()) if (h.kind === 'directory' && !name.startsWith('.') && name !== INDEX_DIR) { try { if (await check(h)) return true; } catch { /* ignore */ } }
  return false;
}

async function getFileByPath(dir, path) {
  const parts = path.split('/');
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return (await d.getFileHandle(parts[parts.length - 1])).getFile();
}

export { INDEX_DIR, HANDLE_TIMEOUT_MS, FolderNotResponding, answerOrTimeout, hasPicker, permission, BOOKKEEPING, walk, looksShared, getFileByPath };
