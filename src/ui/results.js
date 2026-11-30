// Search box → engine.search() → result list and detail pane. The search itself is done by the engine (src/engine/).
import { loadEmbedder } from '../ai/loader.js';
import { SUPPORTED, extOf } from '../connectors/index.js';
import { S } from '../core/state.js';
import { getFileByPath } from '../storage/fs.js';
import { askAI } from './answer.js';
import { $, $$, toast } from './dom.js';
import { bestSnippet, esc, highlight } from './highlight.js';

// ======================= search =======================
function fillFilters() {
  const folders = new Set(); const types = new Set();
  for (const { id: p } of S.engine.documents()) { const parts = p.split('/'); folders.add(parts.length > 1 ? parts[0] : ''); types.add(SUPPORTED[extOf(p)]); }
  const fsel = $('#fFolder'); const cur = fsel.value;
  const fval = (f) => (f ? 'd:' + f : 'root');
  fsel.innerHTML = '<option value="*">All folders</option>' + [...folders].sort().map((f) => `<option value="${esc(fval(f))}">${f ? esc(f) : '(loose files)'}</option>`).join('');
  fsel.value = [...folders].map(fval).includes(cur) ? cur : '*';
  const tsel = $('#fType'); const curT = tsel.value;
  tsel.innerHTML = '<option value="*">All types</option>' + [...types].filter(Boolean).sort().map((t) => `<option>${esc(t)}</option>`).join('');
  tsel.value = [...types].includes(curT) ? curT : '*';
  $('#fFolder').parentElement.hidden = folders.size < 2 && types.size < 2;
}

// folder / type filters → a filter function for engine.search() (null = no filter)
function docFilter() {
  const f = $('#fFolder').value, t = $('#fType').value;
  if (f === '*' && t === '*') return null;
  return (doc) => {
    const parts = doc.id.split('/'); const folder = parts.length > 1 ? parts[0] : '';
    return (f === '*' || (folder ? 'd:' + folder : 'root') === f) && (t === '*' || SUPPORTED[extOf(doc.id)] === t);
  };
}

async function runSearch(withAI = S.mode === 'ask') {
  const q = $('#q').value.trim();
  if (!q) return;
  const st = S.engine.stats();
  if (!st.chunks) { $('#resInfo').textContent = 'The index is empty: there is nothing to search yet.'; return; }
  // the embedding model is loaded on first use
  if (S.models?.canEmbed && st.vectors && !S.emb.ready) { $('#resInfo').textContent = 'Loading meaning-based search…'; await loadEmbedder(); }
  const res = await S.engine.search(q, { limit: 40, infix: S.settings.infix, filter: docFilter() });
  S.results = res.hits; S.selected = -1;
  S.resVariants = new Set(res.variants);
  renderResults(q, res.semantic);
  if (withAI) askAI(q);
}

function badges(r) {
  let b = '';
  if (r.keyword) b += `<span class="badge kw" title="Contains: ${esc(r.keyword.terms.join(', '))}">words</span>`;
  if (r.semantic != null) b += `<span class="badge sem" title="Similarity of meaning: ${(r.semantic * 100).toFixed(0)}">meaning</span>`;
  return b;
}

function renderResults(q = '', semOn = false) {
  const list = $('#resList');
  if (!S.results.length) {
    list.innerHTML = '';
    $('#resInfo').innerHTML = q ? `No results for <b>${esc(q)}</b>.${S.settings.infix ? '' : ' Try turning on "Also search inside words".'}` : '';
    renderDetail(); return;
  }
  const nKw = S.results.filter((r) => r.keyword).length;
  $('#resInfo').innerHTML = `${S.results.length === 1 ? '1 fragment' : `${S.results.length} fragments`} · ${nKw} with the search words${semOn ? ' · ranked by words and meaning combined' : ''}`;
  const k = S.settings.k;
  list.innerHTML = S.results.map((r, n) => {
    const vars = r.keyword ? new Set(r.keyword.variants) : null;
    const folder = r.docId.includes('/') ? r.docId.slice(0, r.docId.lastIndexOf('/')) : '';
    const fname = r.docId.split('/').pop();
    return `<li class="res${S.mode === 'ask' && n < k ? ' used' : ''}" data-n="${n}" tabindex="0">
      <div class="res-top"><span class="num">${n + 1}</span><span class="rtitle">${esc(r.title || fname)}</span>${r.loc ? `<span class="loc">${esc(r.loc)}</span>` : ''}<span class="sp"></span>${badges(r)}</div>
      <div class="rpath">${esc(folder ? folder + ' / ' : '')}${esc(fname)}</div>
      <p class="snip">${highlight(bestSnippet(r.text, vars), vars)}</p></li>`;
  }).join('');
  if (window.innerWidth > 980) selectResult(0); else renderDetail();
}

function selectResult(n) {
  S.selected = n;
  $$('#resList .res').forEach((el) => el.classList.toggle('sel', +el.dataset.n === n));
  renderDetail();
}

function renderDetail(chunkIdx = null) {
  const box = $('#detail');
  let r = S.results[S.selected];
  const i = chunkIdx ?? r?.index;
  box.hidden = !S.results.length && chunkIdx == null;
  if (i == null) { box.innerHTML = '<div class="detail-empty">Select a result to read the whole fragment.</div>'; return; }
  const c = S.engine.getChunk(i);
  const prevSame = S.engine.getChunk(i - 1)?.docId === c.docId; const nextSame = S.engine.getChunk(i + 1)?.docId === c.docId;
  const vars = S.resVariants;
  box.innerHTML = `<div class="d-head"><div class="d-title">${esc(c.title || c.docId.split('/').pop())}</div>
      <div class="d-meta">${esc(c.docId)}${c.loc ? ' · ' + esc(c.loc) : ''}</div>
      <div class="d-actions"><button class="small" id="dOpen">Open file</button>
      <button class="small ghost" id="dPrev" ${prevSame ? '' : 'disabled'}>↑ Previous</button><button class="small ghost" id="dNext" ${nextSame ? '' : 'disabled'}>↓ Next</button></div></div>
    <div class="d-text">${highlight(c.text, vars).replace(/\n/g, '<br>')}</div>`;
  $('#dOpen').onclick = () => openFile(c);
  $('#dPrev').onclick = () => renderDetail(i - 1);
  $('#dNext').onclick = () => renderDetail(i + 1);
}

async function openFile(c) {
  try {
    const f = await getFileByPath(S.dir, c.docId);
    const ext = extOf(c.docId);
    const viewable = { pdf: 'application/pdf', txt: 'text/plain;charset=utf-8', md: 'text/plain;charset=utf-8', csv: 'text/plain;charset=utf-8', log: 'text/plain;charset=utf-8' }[ext];
    let url = URL.createObjectURL(viewable ? new Blob([f], { type: viewable }) : f);
    const page = /^Page (\d+)$/.exec(c.loc || '');
    if (ext === 'pdf' && page) url += '#page=' + page[1];
    if (viewable && window.open(url, '_blank')) { /* opened in a new tab */ }
    else { const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast(`"${f.name}" has been downloaded: open it from the browser's downloads bar.`); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { toast('Could not open the file: ' + e.message, 'error'); }
}

export { fillFilters, docFilter, runSearch, badges, renderResults, selectResult, renderDetail, openFile };
