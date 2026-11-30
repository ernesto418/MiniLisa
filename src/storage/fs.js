// File System Access helpers: permissions and recursive folder walk.
import { SUPPORTED, extOf } from '../connectors/index.js';

const INDEX_DIR = '_rag_indice';

// ---------- permissions ----------
const hasPicker = () => typeof window.showDirectoryPicker === 'function';

async function permission(handle, mode, ask) {
  const opts = { mode };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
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

export { INDEX_DIR, hasPicker, permission, BOOKKEEPING, walk, looksShared, getFileByPath };
