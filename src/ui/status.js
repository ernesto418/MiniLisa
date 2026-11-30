// Header status chips and the progress bar.
import { S } from '../core/state.js';
import { $, fmtN } from './dom.js';

function setChip(id, text, state) { const el = $(id); el.textContent = text; el.dataset.state = state || ''; }

function renderStatus() {
  const st = S.engine.stats();
  const nFiles = st.documents - st.failed;
  const nChunks = st.chunks;
  setChip('#stFolder', S.dir ? S.dir.name : 'No folder', S.dir ? 'ok' : 'off');
  setChip('#stIndex', S.dir ? (nChunks ? `${fmtN(nFiles)} documents · ${fmtN(nChunks)} fragments` : 'Empty index') : 'Index —', nChunks ? 'ok' : 'off');
  const nVec = st.vectors;
  let sem, semState;
  if (S.embLoading) { sem = 'Meaning: loading…'; semState = 'wait'; }
  else if (S.emb.ready) { sem = nChunks && nVec < nChunks ? `Meaning: ${Math.round(100 * nVec / nChunks)}%` : 'Meaning: on'; semState = nVec < nChunks ? 'wait' : 'ok'; }
  else { sem = 'Meaning: no model'; semState = 'off'; }
  setChip('#stSem', sem, semState);
  let ai, aiState;
  if (S.llmLoading) { ai = 'AI: loading…'; aiState = 'wait'; }
  else if (S.llm.ready) { ai = 'AI: ready'; aiState = 'ok'; }
  else if (S.models?.canChat) { ai = 'AI: available'; aiState = 'idle'; }
  else { ai = 'AI: no model'; aiState = 'off'; }
  setChip('#stAI', ai, aiState);
  $('#stAI').title = $('#stSem').title = S.models ? `Models folder: "${S.models.dirName}" (click for details)` : 'No models folder (click to choose one)';
  $('#btnUpdate').disabled = !S.dir || S.busy;
  $('#app').hidden = !S.dir;
  $('#emptyHint').hidden = !(S.dir && !nChunks && !S.busy);
  const skN = S.skippedCount || 0;
  $('#emptySkipped').textContent = skN ? ` There are ${fmtN(skN)} file(s) of a type I cannot read (details in Settings).` : '';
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
