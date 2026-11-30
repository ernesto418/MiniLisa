// RAG answer: engine.ask() with the current results, rendered with clickable citations.
import { loadLLM } from '../ai/loader.js';
import { S } from '../core/state.js';
import { CHAT_KEYS, missingList } from '../storage/models.js';
import { $, fmtClock, fmtTime } from './dom.js';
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
  if (S.abortAnswer) S.abortAnswer.abort();
  if (!S.models?.canChat) {
    const m = S.models;
    $('#ansBody').innerHTML = !m
      ? 'The AI is not available: <b>no models folder is connected</b>. The results below do work. Open <b>Settings</b> → <b>Choose another folder</b> and select the <code>models</code> folder.'
      : `The AI is not available. I am looking in the folder <b>"${esc(m.dirName)}"</b> (checked at ${fmtClock(m.checkedAt)}) and <b>missing: ${esc(missingList(m, CHAT_KEYS))}</b>. The results below do work. <b>Settings</b> shows which files I found and where; if you have just copied the file, click <b>Check again</b> there.`;
    status.textContent = ''; return;
  }
  const sources = S.results.slice(0, S.settings.k);
  if (!sources.length) { $('#ansBody').textContent = 'I found no related fragments in your notes, so there is nothing to summarize.'; status.textContent = ''; return; }
  $('#btnStop').hidden = false;
  const ctrl = new AbortController(); S.abortAnswer = ctrl;
  try {
    if (!S.llm.ready) {
      status.textContent = 'Loading the AI (only the first time, it may take a while)…';
      $('#ansBody').innerHTML = '<span class="caret"></span>';
      if (!(await loadLLM())) { $('#ansBody').textContent = 'Could not load the AI.'; return; }
      if (ctrl.signal.aborted) return;
    }
    status.textContent = 'Reading the sources…';
    const t0 = performance.now(); let first = 0;
    const { text } = await S.engine.ask(q, {
      llm: S.llm, hits: sources, k: sources.length, signal: ctrl.signal,
      onProgress: (p) => { if (p.total) status.textContent = `Reading the sources… ${Math.round(100 * p.processed / p.total)}%`; },
      onText: (t) => { if (!first) { first = performance.now(); status.textContent = 'Writing…'; } renderAnswer(t, false); },
    });
    renderAnswer(text || 'No answer was returned.', true);
    status.textContent = `Ready in ${fmtTime((performance.now() - t0) / 1000)} · sources 1–${sources.length}`;
  } catch (e) {
    if (ctrl.signal.aborted || e.name === 'AbortError') { status.textContent = 'Stopped.'; renderAnswer($('#ansBody').textContent || '', true); }
    else { console.error(e); status.textContent = ''; $('#ansBody').textContent = 'AI error: ' + (e.message || e); }
  } finally { if (S.abortAnswer === ctrl) S.abortAnswer = null; $('#btnStop').hidden = true; }
}

export { renderAnswer, askAI };
