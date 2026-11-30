// The "models folder" report shown in Settings: which file was found where.
import { CHAT_KEYS, EMBED_KEYS, MODEL_LABELS } from '../storage/models.js';
import { fmtClock } from './dom.js';
import { esc } from './highlight.js';

function modelsReport(m) {
  if (!m) return '<div class="mrep-head">No folder connected.</div>';
  const mb = (n) => (n / 1e6 >= 1 ? (n / 1e6).toFixed(0) + ' MB' : (n / 1e3).toFixed(0) + ' KB');
  const row = (k) => {
    if (k === 'gguf') {
      const ok = m.gguf.map((f, i) => `<li class="ok">✓ ${esc(MODEL_LABELS.gguf)}: <code>${esc(m.ggufPaths[i])}</code> · ${mb(f.size)}</li>`);
      const bad = Object.entries(m.errors).filter(([e]) => e.startsWith('gguf:')).map(([e, msg]) => `<li class="bad">✗ <code>${esc(e.slice(5))}</code>: ${esc(msg)}</li>`);
      return ok.concat(bad).join('') || `<li class="bad">✗ ${esc(MODEL_LABELS.gguf)}: not found</li>`;
    }
    if (m[k]) return `<li class="ok">✓ ${esc(MODEL_LABELS[k])}: <code>${esc(m.paths[k])}</code> · ${mb(m.sizes[k])}</li>`;
    return `<li class="bad">✗ ${esc(MODEL_LABELS[k])}: ${m.errors[k] ? esc(m.errors[k]) + ` (<code>${esc(m.paths[k])}</code>)` : 'not found'}</li>`;
  };
  const near = m.nearMiss.length ? `<div class="mrep-note">Similar files that are <b>not</b> used (wrong extension, or still inside a zip?): ${m.nearMiss.map((p) => `<code>${esc(p)}</code>`).join(', ')}</div>` : '';
  return `<div class="mrep-head">Chosen folder: <b>"${esc(m.dirName)}"</b> · ${m.nFiles} files in ${m.nDirs} subfolders · checked at ${fmtClock(m.checkedAt)}</div>
    <div class="mrep-sub">Meaning-based search: ${m.canEmbed ? '✓ ready' : '✗ incomplete'}</div><ul class="mrep">${EMBED_KEYS.map(row).join('')}</ul>
    <div class="mrep-sub">AI (answers): ${m.canChat ? '✓ ready' : '✗ incomplete'}</div><ul class="mrep">${CHAT_KEYS.map(row).join('')}</ul>${near}
    <div class="mrep-note">For security, the browser only shows the folder's name, not its full path on Windows. The paths above are relative to that folder.</div>`;
}

export { modelsReport };
