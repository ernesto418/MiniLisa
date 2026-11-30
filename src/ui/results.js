// Search box → hybrid search → result list and detail pane.
import { loadEmbedder } from '../ai/loader.js';
import { applyPhrases } from '../algorithms/bm25.js';
import { fuse } from '../algorithms/fusion.js';
import { vectorSearch } from '../algorithms/vector.js';
import { SUPPORTED, extOf } from '../connectors/index.js';
import { DIMS, S, titleOf } from '../core/state.js';
import { getFileByPath } from '../storage/fs.js';
import { askAI } from './answer.js';
import { $, $$, toast } from './dom.js';
import { bestSnippet, esc, highlight } from './highlight.js';

// ======================= search =======================
function fillFilters() {
  const folders = new Set(); const types = new Set();
  for (const p of Object.keys(S.idx.files)) { const parts = p.split('/'); folders.add(parts.length > 1 ? parts[0] : ''); types.add(SUPPORTED[extOf(p)]); }
  const fsel = $('#fFolder'); const cur = fsel.value;
  const fval = (f) => (f ? 'd:' + f : 'root');
  fsel.innerHTML = '<option value="*">Todas las carpetas</option>' + [...folders].sort().map((f) => `<option value="${esc(fval(f))}">${f ? esc(f) : '(archivos sueltos)'}</option>`).join('');
  fsel.value = [...folders].map(fval).includes(cur) ? cur : '*';
  const tsel = $('#fType'); const curT = tsel.value;
  tsel.innerHTML = '<option value="*">Todos los tipos</option>' + [...types].filter(Boolean).sort().map((t) => `<option>${esc(t)}</option>`).join('');
  tsel.value = [...types].includes(curT) ? curT : '*';
  $('#fFolder').parentElement.hidden = folders.size < 2 && types.size < 2;
}

function allowedMask() {
  const f = $('#fFolder').value, t = $('#fType').value;
  if (f === '*' && t === '*') return null;
  return Uint8Array.from(S.idx.chunks, (c) => {
    const parts = c.p.split('/'); const folder = parts.length > 1 ? parts[0] : '';
    return (f === '*' || (folder ? 'd:' + folder : 'root') === f) && (t === '*' || SUPPORTED[extOf(c.p)] === t) ? 1 : 0;
  });
}

async function runSearch(withAI = S.mode === 'ask') {
  const q = $('#q').value.trim();
  if (!q) return;
  if (!S.idx.chunks.length) { $('#resInfo').textContent = 'El índice está vacío: no hay nada en lo que buscar todavía.'; return; }
  const allowed = allowedMask();
  const kw = S.kw.search(q, { infix: S.settings.infix, allowed });
  applyPhrases(kw.hits, kw.phrases, S.idx.chunks);
  let sem = [];
  const nVec = S.idx.has.reduce((a, b) => a + b, 0);
  if (S.models?.canEmbed && nVec) {
    if (!S.emb.ready) { $('#resInfo').textContent = 'Cargando la búsqueda por significado…'; await loadEmbedder(); }
    if (S.emb.ready) { const [qv] = await S.emb.embed(['query: ' + q]); sem = vectorSearch(qv, S.idx.vecs, S.idx.has, DIMS, allowed); }
  }
  const fused = fuse(kw.hits, sem, 40);
  S.results = fused; S.selected = -1;
  S.resVariants = new Set(); for (const r of fused) r.kw?.variants.forEach((v) => S.resVariants.add(v));
  for (const t of kw.terms) S.resVariants.add(t);
  renderResults(q, kw, sem.length > 0);
  if (withAI) askAI(q);
}

function badges(r) {
  let b = '';
  if (r.kw) b += `<span class="badge kw" title="Contiene: ${esc([...r.kw.terms].join(', '))}">palabras</span>`;
  if (r.sem != null) b += `<span class="badge sem" title="Parecido de significado: ${(r.sem * 100).toFixed(0)}">significado</span>`;
  return b;
}

function renderResults(q = '', kw = null, semOn = false) {
  const list = $('#resList');
  if (!S.results.length) {
    list.innerHTML = '';
    $('#resInfo').innerHTML = q ? `Sin resultados para <b>${esc(q)}</b>.${S.settings.infix ? '' : ' Prueba a activar «buscar dentro de palabras».'}` : '';
    renderDetail(); return;
  }
  const nKw = S.results.filter((r) => r.kw).length;
  $('#resInfo').innerHTML = `${S.results.length} fragmentos · ${nKw} con las palabras buscadas${semOn ? ' · ordenados combinando palabras y significado' : ''}`;
  const k = S.settings.k;
  list.innerHTML = S.results.map((r, n) => {
    const c = S.idx.chunks[r.i]; const vars = r.kw?.variants;
    const folder = c.p.includes('/') ? c.p.slice(0, c.p.lastIndexOf('/')) : '';
    const fname = c.p.split('/').pop();
    return `<li class="res${S.mode === 'ask' && n < k ? ' used' : ''}" data-n="${n}" tabindex="0">
      <div class="res-top"><span class="num">${n + 1}</span><span class="rtitle">${esc(titleOf(c) || fname)}</span>${c.l ? `<span class="loc">${esc(c.l)}</span>` : ''}<span class="sp"></span>${badges(r)}</div>
      <div class="rpath">${esc(folder ? folder + ' / ' : '')}${esc(fname)}</div>
      <p class="snip">${highlight(bestSnippet(c.x, vars), vars)}</p></li>`;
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
  const i = chunkIdx ?? r?.i;
  box.hidden = !S.results.length && chunkIdx == null;
  if (i == null) { box.innerHTML = '<div class="detail-empty">Selecciona un resultado para leer el fragmento completo.</div>'; return; }
  const c = S.idx.chunks[i];
  const prevSame = i > 0 && S.idx.chunks[i - 1].p === c.p; const nextSame = i < S.idx.chunks.length - 1 && S.idx.chunks[i + 1].p === c.p;
  const vars = S.resVariants;
  box.innerHTML = `<div class="d-head"><div class="d-title">${esc(titleOf(c) || c.p.split('/').pop())}</div>
      <div class="d-meta">${esc(c.p)}${c.l ? ' · ' + esc(c.l) : ''}</div>
      <div class="d-actions"><button class="small" id="dOpen">Abrir archivo</button>
      <button class="small ghost" id="dPrev" ${prevSame ? '' : 'disabled'}>↑ Anterior</button><button class="small ghost" id="dNext" ${nextSame ? '' : 'disabled'}>↓ Siguiente</button></div></div>
    <div class="d-text">${highlight(c.x, vars).replace(/\n/g, '<br>')}</div>`;
  $('#dOpen').onclick = () => openFile(c);
  $('#dPrev').onclick = () => renderDetail(i - 1);
  $('#dNext').onclick = () => renderDetail(i + 1);
}

async function openFile(c) {
  try {
    const f = await getFileByPath(S.dir, c.p);
    const ext = extOf(c.p);
    const viewable = { pdf: 'application/pdf', txt: 'text/plain;charset=utf-8', md: 'text/plain;charset=utf-8', csv: 'text/plain;charset=utf-8', log: 'text/plain;charset=utf-8' }[ext];
    let url = URL.createObjectURL(viewable ? new Blob([f], { type: viewable }) : f);
    const page = /^Página (\d+)$/.exec(c.l || '');
    if (ext === 'pdf' && page) url += '#page=' + page[1];
    if (viewable && window.open(url, '_blank')) { /* opened in a new tab */ }
    else { const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast(`«${f.name}» se ha descargado: ábrelo desde la barra de descargas del navegador.`); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { toast('No se pudo abrir el archivo: ' + e.message, 'error'); }
}

export { fillFilters, allowedMask, runSearch, badges, renderResults, selectResult, renderDetail, openFile };
