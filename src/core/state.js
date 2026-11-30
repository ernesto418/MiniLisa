// Shared application state: the open folders, the index in memory, the loaded engines and the settings.
import { Embedder } from '../ai/embedder.js';
import { LocalLLM } from '../ai/llm.js';
import { KeywordIndex } from '../algorithms/bm25.js';

const DIMS = 384;

const MAX_FILE_MB_DEFAULT = 60;

const S = {
  dir: null, idxDir: null, idxSub: '', modelsDir: null, models: null,
  idx: emptyIndex(), kw: new KeywordIndex(),
  emb: new Embedder(), embLoading: null, llm: new LocalLLM(), llmLoading: null,
  settings: { k: 4, gpu: false, infix: true, maxMB: MAX_FILE_MB_DEFAULT, gguf: '' },
  mode: 'search', busy: false, cancel: false, results: [], resVariants: new Set(), selected: -1, abort: null,
};

function emptyIndex() {
  return { version: 1, embedModel: null, dims: DIMS, updated: null, files: {}, skipped: [], chunks: [], vecs: new Float32Array(0), has: new Uint8Array(0) };
}

const titleOf = (c) => S.idx.files[c.p]?.title || '';

const missingVectors = () => S.idx.chunks.length - S.idx.has.reduce((a, b) => a + b, 0);

export { DIMS, MAX_FILE_MB_DEFAULT, S, emptyIndex, titleOf, missingVectors };
