// Locates the model and engine files inside the chosen models folder.
import { INDEX_DIR } from './fs.js';

// ---------- locating model files ----------
const WANT = {
  onnx: 'model_quantized.onnx', tokenizer: 'tokenizer.json', tokenizerConfig: 'tokenizer_config.json', config: 'config.json',
  specialTokens: 'special_tokens_map.json', ortWasm: 'ort-wasm-simd-threaded.asyncify.wasm', ortMjs: 'ort-wasm-simd-threaded.asyncify.mjs', llmWasm: 'wllama.wasm',
};

const MODEL_LABELS = {
  onnx: 'Search model (model_quantized.onnx)', tokenizer: 'Tokenizer (tokenizer.json)', tokenizerConfig: 'Tokenizer config (tokenizer_config.json)',
  config: 'Model config (config.json)', ortWasm: 'Search engine (ort-wasm-simd-threaded.asyncify.wasm)', ortMjs: 'Search engine (ort-wasm-simd-threaded.asyncify.mjs)',
  llmWasm: 'AI engine (wllama.wasm)', gguf: 'AI model (.gguf file)',
};

const EMBED_KEYS = ['onnx', 'tokenizer', 'tokenizerConfig', 'config', 'ortWasm', 'ortMjs'];

const CHAT_KEYS = ['llmWasm', 'gguf'];

async function findModels(dir) {
  const found = { gguf: [] }; const paths = {}; const ggufPaths = []; const nearMiss = [];
  let nFiles = 0, nDirs = 0;
  async function scan(d, depth, prefix) {
    if (depth > 4) return;
    for await (const [name, h] of d.entries()) {
      const path = prefix ? prefix + '/' + name : name;
      if (h.kind === 'directory') { if (name !== INDEX_DIR && !name.startsWith('.')) { nDirs++; await scan(h, depth + 1, path); } continue; }
      nFiles++;
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(WANT)) if (lower === v && !found[k]) { found[k] = h; paths[k] = path; }
      if (lower.endsWith('.gguf')) { found.gguf.push(h); ggufPaths.push(path); }
      else if (lower.includes('.gguf') || lower.includes('qwen')) nearMiss.push(path);
    }
  }
  await scan(dir, 0, '');
  const files = { gguf: [], paths, ggufPaths: [], sizes: {}, errors: {}, nearMiss, nFiles, nDirs, dirName: dir.name, checkedAt: Date.now() };
  for (const [k, h] of Object.entries(found)) {
    if (k === 'gguf') {
      for (let i = 0; i < h.length; i++) {
        try { const f = await h[i].getFile(); if (f.size < 1e6) { files.errors['gguf:' + ggufPaths[i]] = `too small (${f.size} bytes): incomplete copy?`; continue; } files.gguf.push(f); files.ggufPaths.push(ggufPaths[i]); }
        catch (e) { files.errors['gguf:' + ggufPaths[i]] = 'cannot be read: ' + (e.message || e.name); }
      }
    } else {
      try { files[k] = await h.getFile(); files.sizes[k] = files[k].size; }
      catch (e) { files.errors[k] = 'cannot be read: ' + (e.message || e.name); }
    }
  }
  files.gguf.sort((a, b) => a.size - b.size);
  files.canEmbed = EMBED_KEYS.every((k) => files[k]);
  files.canChat = !!(files.gguf.length && files.llmWasm);
  return files;
}

function missingList(m, keys) {
  const miss = keys.filter((k) => (k === 'gguf' ? !m.gguf.length : !m[k])).map((k) => MODEL_LABELS[k]);
  return miss.join(', ') || 'nothing';
}

export { WANT, MODEL_LABELS, EMBED_KEYS, CHAT_KEYS, findModels, missingList };
