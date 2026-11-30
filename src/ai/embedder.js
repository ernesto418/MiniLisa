// Embedding model (multilingual-e5-small, ONNX via Transformers.js, CPU/WebAssembly). Text → 384-number vector.
import { env, AutoTokenizer, AutoModel } from '@huggingface/transformers';

// ---------------- embeddings (multilingual-e5-small, ONNX, CPU/wasm) ----------------
class Embedder {
  constructor() {
    this.ready = false; this.dims = 384; this.id = 'multilingual-e5-small';
    // e5 models expect these prefixes; the engine adds them (see src/engine/engine.js)
    this.queryPrefix = 'query: '; this.passagePrefix = 'passage: ';
  }

  async load(m) {
    // m: { onnx: File, tokenizer: File, tokenizerConfig: File, config: File, specialTokens?: File, ortWasm: File, ortMjs: File }
    const byName = {
      'model_quantized.onnx': m.onnx, 'tokenizer.json': m.tokenizer, 'tokenizer_config.json': m.tokenizerConfig,
      'config.json': m.config, 'special_tokens_map.json': m.specialTokens,
    };
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.useWasmCache = false;
    env.useFSCache = false;
    env.localModelPath = '/local-models/';
    env.fetch = async (url) => {
      const name = String(url).split('?')[0].split('/').pop();
      const f = byName[name];
      if (!f) return new Response('', { status: 404, statusText: 'Not Found' });
      return new Response(f, { status: 200, headers: { 'Content-Length': String(f.size), 'Content-Type': 'application/octet-stream' } });
    };
    const ort = env.backends.onnx;
    ort.wasm.numThreads = 1;
    ort.wasm.proxy = false;
    ort.wasm.wasmBinary = await m.ortWasm.arrayBuffer();
    ort.wasm.wasmPaths = { mjs: URL.createObjectURL(new Blob([await m.ortMjs.text()], { type: 'text/javascript' })) };
    this.tok = await AutoTokenizer.from_pretrained('e5');
    this.model = await AutoModel.from_pretrained('e5', { dtype: 'q8', device: 'wasm' });
    this.ready = true;
  }

  // texts → normalised vectors (texts already include the queryPrefix / passagePrefix)
  async embed(texts) {
    const inp = this.tok(texts, { padding: true, truncation: true, max_length: 512 });
    const out = await this.model(inp);
    const h = out.last_hidden_state; const [B, T, D] = h.dims; const data = h.data; const mask = inp.attention_mask.data;
    const res = [];
    for (let b = 0; b < B; b++) {
      const v = new Float32Array(D); let c = 0;
      for (let t = 0; t < T; t++) {
        if (Number(mask[b * T + t])) { c++; const o = (b * T + t) * D; for (let d = 0; d < D; d++) v[d] += data[o + d]; }
      }
      let n = 0; for (let d = 0; d < D; d++) { v[d] /= c || 1; n += v[d] * v[d]; }
      n = Math.sqrt(n) || 1; for (let d = 0; d < D; d++) v[d] /= n;
      res.push(v);
    }
    out.last_hidden_state.dispose?.();
    return res;
  }
}

export { Embedder };
