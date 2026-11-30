// Settings dialog: persisted user options and their controls.
import { pickGguf } from '../ai/loader.js';
import { extOf } from '../connectors/index.js';
import { chooseIndexFolder, chooseModelsFolder, chooseNotesFolder, connectModels } from '../core/folders.js';
import { updateIndex } from '../core/indexer.js';
import { MAX_FILE_MB_DEFAULT, S } from '../core/state.js';
import { INDEX_DIR } from '../storage/fs.js';
import { kvDel, kvSet } from '../storage/kv.js';
import { $, fmtDate, fmtN, toast } from '../ui/dom.js';
import { esc } from '../ui/highlight.js';
import { modelsReport } from '../ui/models-report.js';

// ======================= settings =======================
async function saveSettings() { await kvSet('settings', S.settings); }

function renderSettings() {
  if (!$('#setNotes')) return;
  $('#setNotes').textContent = S.dir ? S.dir.name : 'ninguna';
  const m = S.models;
  $('#setModels').innerHTML = modelsReport(m);
  $('#setRescan').hidden = !S.modelsDir;
  const sel = $('#setGguf');
  sel.innerHTML = (m?.gguf || []).map((f) => `<option value="${esc(f.name)}">${esc(f.name)} (${(f.size / 1e6).toFixed(0)} MB)</option>`).join('') || '<option>—</option>';
  sel.value = pickGguf()?.name || '';
  sel.disabled = !(m?.gguf?.length > 1);
  $('#setK').value = S.settings.k;
  $('#setGpu').checked = S.settings.gpu;
  $('#setMax').value = S.settings.maxMB;
  $('#gpuNote').textContent = navigator.gpu ? '' : ' (este navegador no tiene WebGPU)';
  const note = (d) => d.error || (d.n ? '' : d.kind ? 'sin registros' : 'sin texto (¿imagen o escaneado?)');
  const bad = S.engine.documents().filter(note);
  $('#setUpdated').textContent = fmtDate(S.updated);
  $('#setIndex').innerHTML = !S.dir ? '—' : S.idxDir && S.idxDir !== S.dir
    ? `En otra carpeta: <b>«${esc(S.idxDir.name)}»</b> (subcarpeta <code>${INDEX_DIR}/${esc(S.idxSub)}</code>). La carpeta de notas solo se lee.`
    : `Dentro de la carpeta de notas (subcarpeta <code>${INDEX_DIR}</code>).`;
  $('#setIndexInside').hidden = !(S.idxDir && S.idxDir !== S.dir);
  const sk = S.skipped || []; const skN = S.skippedCount || 0;
  const byExt = {}; for (const p of sk) { const e = extOf(p) || '(sin extensión)'; byExt[e] = (byExt[e] || 0) + 1; }
  $('#setSkipped').innerHTML = !skN ? 'Ninguno.' : `<details><summary>${fmtN(skN)} archivo(s) que no se leen: ${Object.entries(byExt).sort((a, b) => b[1] - a[1]).map(([e, n]) => `${esc(e)} (${n})`).join(', ')}</summary><ul>${sk.slice(0, 300).map((p) => `<li>${esc(p)}</li>`).join('')}${skN > 300 ? '<li>…</li>' : ''}</ul></details>`;
  $('#setErrors').innerHTML = bad.length ? `<details><summary>${bad.length} archivo(s) sin texto o con errores</summary><ul>${bad.map((d) => `<li><b>${esc(d.id)}</b>: ${esc(note(d))}</li>`).join('')}</ul></details>` : 'Ninguno.';
}

function bindSettings() {
  $('#setK').onchange = (e) => { S.settings.k = Math.max(1, Math.min(8, +e.target.value || 4)); saveSettings(); };
  $('#setMax').onchange = (e) => { S.settings.maxMB = Math.max(1, +e.target.value || MAX_FILE_MB_DEFAULT); saveSettings(); };
  $('#setGpu').onchange = async (e) => { S.settings.gpu = e.target.checked; await saveSettings(); if (S.llm.ready) { S.llm.ready = false; toast('La IA se recargará con el nuevo ajuste en la próxima pregunta.'); } };
  $('#setGguf').onchange = async (e) => { S.settings.gguf = e.target.value; await saveSettings(); S.llm.ready = false; };
  $('#setChangeNotes').onclick = () => { $('#dlgSettings').close(); chooseNotesFolder(); };
  $('#setChangeModels').onclick = () => chooseModelsFolder();
  $('#setIndexOther').onclick = () => chooseIndexFolder(false);
  $('#setIndexInside').onclick = () => chooseIndexFolder(true);
  $('#setRescan').onclick = async () => { if (S.modelsDir) { S.llm.ready = false; await connectModels(S.modelsDir, true, true); renderSettings(); } };
  $('#setRebuild').onclick = () => { if (confirm('¿Reconstruir el índice desde cero? Se volverán a leer todos los archivos.')) { $('#dlgSettings').close(); updateIndex({ full: true }); } };
  $('#setForget').onclick = async () => { if (confirm('¿Olvidar las carpetas recordadas en este navegador? (No se borra nada de tus archivos)')) { await kvDel('notesDir'); await kvDel('modelsDir'); location.reload(); } };
}

export { saveSettings, renderSettings, bindSettings };
