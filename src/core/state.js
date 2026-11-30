// Shared application state: the open folders, the search engine, the loaded models and the settings.
// The index itself lives in the engine (src/engine/): this app is one client of its API.
import { Embedder } from '../ai/embedder.js';
import { LocalLLM } from '../ai/llm.js';
import { createEngine } from '../engine/engine.js';

const MAX_FILE_MB_DEFAULT = 60;

const S = {
  dir: null, idxDir: null, idxSub: '', modelsDir: null, models: null,
  engine: null, updated: null, skipped: [], skippedCount: 0,
  emb: new Embedder(), embLoading: null, llm: new LocalLLM(), llmLoading: null,
  settings: { k: 4, gpu: false, infix: true, maxMB: MAX_FILE_MB_DEFAULT, gguf: '' },
  mode: 'search', busy: false, abort: null, results: [], resVariants: new Set(), selected: -1, abortAnswer: null,
};
S.engine = createEngine({ embedder: S.emb });

// forget the index in memory (the engine keeps the embedder)
function resetIndex() { S.engine.clear(); S.updated = null; S.skipped = []; S.skippedCount = 0; }

export { MAX_FILE_MB_DEFAULT, S, resetIndex };
