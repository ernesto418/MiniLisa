// Header status chips and the progress bar.
import { S } from '../core/state.js';
import { $, fmtN } from './dom.js';

function setChip(id, text, state) { const el = $(id); el.textContent = text; el.dataset.state = state || ''; }

function renderStatus() {
  const nFiles = Object.values(S.idx.files).filter((f) => !f.error).length;
  const nChunks = S.idx.chunks.length;
  setChip('#stFolder', S.dir ? S.dir.name : 'Sin carpeta', S.dir ? 'ok' : 'off');
  setChip('#stIndex', S.dir ? (nChunks ? `${fmtN(nFiles)} documentos · ${fmtN(nChunks)} fragmentos` : 'Índice vacío') : 'Índice —', nChunks ? 'ok' : 'off');
  const nVec = S.idx.has.reduce((a, b) => a + b, 0);
  let sem, semState;
  if (S.embLoading) { sem = 'Significado: cargando…'; semState = 'wait'; }
  else if (S.emb.ready) { sem = nChunks && nVec < nChunks ? `Significado: ${Math.round(100 * nVec / nChunks)} %` : 'Significado: activo'; semState = nVec < nChunks ? 'wait' : 'ok'; }
  else { sem = 'Significado: sin modelo'; semState = 'off'; }
  setChip('#stSem', sem, semState);
  let ai, aiState;
  if (S.llmLoading) { ai = 'IA: cargando…'; aiState = 'wait'; }
  else if (S.llm.ready) { ai = 'IA: lista'; aiState = 'ok'; }
  else if (S.models?.canChat) { ai = 'IA: disponible'; aiState = 'idle'; }
  else { ai = 'IA: sin modelo'; aiState = 'off'; }
  setChip('#stAI', ai, aiState);
  $('#stAI').title = $('#stSem').title = S.models ? `Carpeta de modelos: «${S.models.dirName}» (clic para ver detalle)` : 'Sin carpeta de modelos (clic para elegir)';
  $('#btnUpdate').disabled = !S.dir || S.busy;
  $('#app').hidden = !S.dir;
  $('#emptyHint').hidden = !(S.dir && !nChunks && !S.busy);
  const skN = S.idx.skippedCount ?? (S.idx.skipped || []).length;
  $('#emptySkipped').textContent = skN ? ` Hay ${fmtN(skN)} archivo(s) de un tipo que no puedo leer (detalle en Ajustes).` : '';
  $('#modelsHint').hidden = !(S.dir && !S.models?.canEmbed && !S.models?.canChat);
}

function showProgress(on, text = '', frac = null) {
  $('#progress').hidden = !on;
  if (!on) return;
  $('#progText').textContent = text;
  const bar = $('#progBar');
  if (frac == null) bar.classList.add('indet'); else { bar.classList.remove('indet'); bar.style.width = (100 * Math.min(1, frac)).toFixed(1) + '%'; }
}

export { setChip, renderStatus, showProgress };
