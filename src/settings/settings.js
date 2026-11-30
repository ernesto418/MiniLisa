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
  $('#setNotes').textContent = S.dir ? S.dir.name : 'none';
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
  $('#gpuNote').textContent = navigator.gpu ? '' : ' (this browser has no WebGPU)';
  const note = (d) => d.error || (d.n ? '' : d.kind ? 'no records' : 'no text (an image or a scan?)');
  const bad = S.engine.documents().filter(note);
  $('#setUpdated').textContent = fmtDate(S.updated);
  $('#setIndex').innerHTML = !S.dir ? '—' : S.idxDir && S.idxDir !== S.dir
    ? `In another folder: <b>"${esc(S.idxDir.name)}"</b> (subfolder <code>${INDEX_DIR}/${esc(S.idxSub)}</code>). The notes folder is only read.`
    : `Inside the notes folder (subfolder <code>${INDEX_DIR}</code>).`;
  $('#setIndexInside').hidden = !(S.idxDir && S.idxDir !== S.dir);
  const sk = S.skipped || []; const skN = S.skippedCount || 0;
  const byExt = {}; for (const p of sk) { const e = extOf(p) || '(no extension)'; byExt[e] = (byExt[e] || 0) + 1; }
  $('#setSkipped').innerHTML = !skN ? 'None.' : `<details><summary>${fmtN(skN)} file(s) that are not read: ${Object.entries(byExt).sort((a, b) => b[1] - a[1]).map(([e, n]) => `${esc(e)} (${n})`).join(', ')}</summary><ul>${sk.slice(0, 300).map((p) => `<li>${esc(p)}</li>`).join('')}${skN > 300 ? '<li>…</li>' : ''}</ul></details>`;
  $('#setErrors').innerHTML = bad.length ? `<details><summary>${bad.length} file(s) with no text or with errors</summary><ul>${bad.map((d) => `<li><b>${esc(d.id)}</b>: ${esc(note(d))}</li>`).join('')}</ul></details>` : 'None.';
}

function bindSettings() {
  $('#setK').onchange = (e) => { S.settings.k = Math.max(1, Math.min(8, +e.target.value || 4)); saveSettings(); };
  $('#setMax').onchange = (e) => { S.settings.maxMB = Math.max(1, +e.target.value || MAX_FILE_MB_DEFAULT); saveSettings(); };
  $('#setGpu').onchange = async (e) => { S.settings.gpu = e.target.checked; await saveSettings(); if (S.llm.ready) { S.llm.ready = false; toast('The AI will be reloaded with the new setting on the next question.'); } };
  $('#setGguf').onchange = async (e) => { S.settings.gguf = e.target.value; await saveSettings(); S.llm.ready = false; };
  $('#setChangeNotes').onclick = () => { $('#dlgSettings').close(); chooseNotesFolder(); };
  $('#setChangeModels').onclick = () => chooseModelsFolder();
  $('#setIndexOther').onclick = () => chooseIndexFolder(false);
  $('#setIndexInside').onclick = () => chooseIndexFolder(true);
  $('#setRescan').onclick = async () => { if (S.modelsDir) { S.llm.ready = false; await connectModels(S.modelsDir, true, true); renderSettings(); } };
  $('#setRebuild').onclick = () => { if (confirm('Rebuild the index from scratch? All files will be read again.')) { $('#dlgSettings').close(); updateIndex({ full: true }); } };
  $('#setForget').onclick = async () => { if (confirm('Forget the folders remembered in this browser? (None of your files are deleted)')) { await kvDel('notesDir'); await kvDel('modelsDir'); location.reload(); } };
}

export { saveSettings, renderSettings, bindSettings };
