// RAG answer: sends the best fragments to the local model and renders the answer with citations.
import { loadLLM } from '../ai/loader.js';
import { S, titleOf } from '../core/state.js';
import { CHAT_KEYS, missingList } from '../storage/models.js';
import { $, fmtTime } from './dom.js';
import { esc } from './highlight.js';

// ======================= AI answers =======================
function renderAnswer(text, done) {
  let h = esc(text);
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/^\s*[-*•]\s+(.*)$/gm, '<li>$1</li>').replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>');
  h = h.replace(/\[(\d+(?:\s*[,;]\s*\d+)*)\]/g, (_, nums) => nums.split(/\s*[,;]\s*/).map((n) => (+n >= 1 && +n <= S.results.length ? `<a class="cite" data-n="${+n - 1}">${n}</a>` : `[${n}]`)).join(''));
  h = h.replace(/\n/g, '<br>').replace(/<br>(<\/?(ul|li))/g, '$1').replace(/(<\/(ul|li)>)<br>/g, '$1');
  $('#ansBody').innerHTML = h + (done ? '' : '<span class="caret"></span>');
}

async function askAI(q) {
  const box = $('#answer'); box.hidden = false;
  const status = $('#ansStatus');
  if (S.abort) S.abort.abort();
  if (!S.models?.canChat) {
    const m = S.models;
    $('#ansBody').innerHTML = !m
      ? 'La IA no está disponible: <b>no hay ninguna carpeta de modelos conectada</b>. Los resultados de abajo sí funcionan. Abre <b>Ajustes</b> → <b>Elegir</b> y selecciona la carpeta <code>modelos</code>.'
      : `La IA no está disponible. Estoy buscando en la carpeta <b>«${esc(m.dirName)}»</b> (revisada a las ${new Date(m.checkedAt).toLocaleTimeString('es-ES')}) y <b>falta: ${esc(missingList(m, CHAT_KEYS))}</b>. Los resultados de abajo sí funcionan. En <b>Ajustes</b> ves qué archivos encontré y dónde; si acabas de copiar el archivo, pulsa allí <b>Volver a revisar</b>.`;
    status.textContent = ''; return;
  }
  const sources = S.results.slice(0, S.settings.k);
  if (!sources.length) { $('#ansBody').textContent = 'No encontré fragmentos relacionados en tus notas, así que no hay nada que resumir.'; status.textContent = ''; return; }
  $('#btnStop').hidden = false;
  const ctrl = new AbortController(); S.abort = ctrl;
  try {
    if (!S.llm.ready) {
      status.textContent = 'Cargando la IA (solo la primera vez, puede tardar un poco)…';
      $('#ansBody').innerHTML = '<span class="caret"></span>';
      if (!(await loadLLM())) { $('#ansBody').textContent = 'No se pudo cargar la IA.'; return; }
      if (ctrl.signal.aborted) return;
    }
    const ctx = sources.map((r, n) => { const c = S.idx.chunks[r.i]; const t = titleOf(c) || c.p; return `[${n + 1}] ${t}${c.l ? ' — ' + c.l : ''}\n${c.x.slice(0, 800)}`; }).join('\n\n');
    const messages = [
      { role: 'system', content: 'Eres un asistente que responde preguntas usando SOLO los fragmentos de notas que te da el usuario. Reglas: 1) Responde en el mismo idioma de la pregunta. 2) Sé breve y concreto: unas pocas frases o una lista corta. 3) Después de cada dato indica la fuente con su número entre corchetes, por ejemplo [1] o [2]. 4) Si los fragmentos no contienen la respuesta, dilo claramente y no inventes nada.' },
      { role: 'user', content: `Fragmentos de mis notas:\n\n${ctx}\n\nPregunta: ${q}` },
    ];
    status.textContent = 'Leyendo las fuentes…';
    const t0 = performance.now(); let first = 0;
    const text = await S.llm.chat(messages, {
      signal: ctrl.signal,
      onProgress: (p) => { if (p.total) status.textContent = `Leyendo las fuentes… ${Math.round(100 * p.processed / p.total)} %`; },
      onText: (t) => { if (!first) { first = performance.now(); status.textContent = 'Escribiendo…'; } renderAnswer(t, false); },
    });
    renderAnswer(text || 'No obtuve respuesta.', true);
    status.textContent = `Lista en ${fmtTime((performance.now() - t0) / 1000)} · fuentes 1–${sources.length}`;
  } catch (e) {
    if (ctrl.signal.aborted || e.name === 'AbortError') { status.textContent = 'Detenida.'; renderAnswer($('#ansBody').textContent || '', true); }
    else { console.error(e); status.textContent = ''; $('#ansBody').textContent = 'Error de la IA: ' + (e.message || e); }
  } finally { if (S.abort === ctrl) S.abort = null; $('#btnStop').hidden = true; }
}

export { renderAnswer, askAI };
