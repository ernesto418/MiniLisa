// Loads the AI engines on demand from the models folder.
import { S } from '../core/state.js';
import { toast } from '../ui/dom.js';
import { renderStatus } from '../ui/status.js';

function loadEmbedder() {
  if (S.emb.ready) return Promise.resolve(true);
  if (!S.models?.canEmbed) return Promise.resolve(false);
  S.embLoading ||= (async () => {
    renderStatus();
    try { await S.emb.load(S.models); return true; }
    catch (e) { console.error(e); toast('No se pudo cargar el modelo de búsqueda por significado: ' + e.message, 'error'); return false; }
    finally { S.embLoading = null; renderStatus(); }
  })();
  return S.embLoading;
}

function pickGguf() {
  const list = S.models?.gguf || [];
  return list.find((f) => f.name === S.settings.gguf) || list[0];
}

function loadLLM() {
  if (S.llm.ready) return Promise.resolve(true);
  if (!S.models?.canChat) return Promise.resolve(false);
  S.llmLoading ||= (async () => {
    renderStatus();
    try { await S.llm.load(pickGguf(), S.models.llmWasm, { gpu: S.settings.gpu }); return true; }
    catch (e) { console.error(e); toast('No se pudo cargar la IA: ' + (e.message || e), 'error'); return false; }
    finally { S.llmLoading = null; renderStatus(); }
  })();
  return S.llmLoading;
}

export { loadEmbedder, pickGguf, loadLLM };
