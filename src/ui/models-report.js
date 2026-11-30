// The "models folder" report shown in Settings: which file was found where.
import { CHAT_KEYS, EMBED_KEYS, MODEL_LABELS } from '../storage/models.js';
import { esc } from './highlight.js';

function modelsReport(m) {
  if (!m) return '<div class="mrep-head">Ninguna carpeta conectada.</div>';
  const mb = (n) => (n / 1e6 >= 1 ? (n / 1e6).toFixed(0) + ' MB' : (n / 1e3).toFixed(0) + ' KB');
  const row = (k) => {
    if (k === 'gguf') {
      const ok = m.gguf.map((f, i) => `<li class="ok">✓ ${esc(MODEL_LABELS.gguf)}: <code>${esc(m.ggufPaths[i])}</code> · ${mb(f.size)}</li>`);
      const bad = Object.entries(m.errors).filter(([e]) => e.startsWith('gguf:')).map(([e, msg]) => `<li class="bad">✗ <code>${esc(e.slice(5))}</code>: ${esc(msg)}</li>`);
      return ok.concat(bad).join('') || `<li class="bad">✗ ${esc(MODEL_LABELS.gguf)}: no encontrado</li>`;
    }
    if (m[k]) return `<li class="ok">✓ ${esc(MODEL_LABELS[k])}: <code>${esc(m.paths[k])}</code> · ${mb(m.sizes[k])}</li>`;
    return `<li class="bad">✗ ${esc(MODEL_LABELS[k])}: ${m.errors[k] ? esc(m.errors[k]) + ` (<code>${esc(m.paths[k])}</code>)` : 'no encontrado'}</li>`;
  };
  const near = m.nearMiss.length ? `<div class="mrep-note">Archivos parecidos que <b>no</b> se usan (¿extensión equivocada o siguen en un zip?): ${m.nearMiss.map((p) => `<code>${esc(p)}</code>`).join(', ')}</div>` : '';
  return `<div class="mrep-head">Carpeta elegida: <b>«${esc(m.dirName)}»</b> · ${m.nFiles} archivos en ${m.nDirs} subcarpetas · revisada a las ${new Date(m.checkedAt).toLocaleTimeString('es-ES')}</div>
    <div class="mrep-sub">Búsqueda por significado: ${m.canEmbed ? '✓ lista' : '✗ incompleta'}</div><ul class="mrep">${EMBED_KEYS.map(row).join('')}</ul>
    <div class="mrep-sub">IA (respuestas): ${m.canChat ? '✓ lista' : '✗ incompleta'}</div><ul class="mrep">${CHAT_KEYS.map(row).join('')}</ul>${near}
    <div class="mrep-note">Por seguridad, el navegador solo muestra el nombre de la carpeta, no su ruta completa en Windows. Las rutas de arriba son relativas a esa carpeta.</div>`;
}

export { modelsReport };
