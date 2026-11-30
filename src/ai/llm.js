// Local language model (GGUF via wllama/llama.cpp in WebAssembly) used to write answers.
import { Wllama } from '@wllama/wllama';

// ---------------- text generation (GGUF via llama.cpp/wasm) ----------------
const fileToDataURL = (f) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(f); });

class LocalLLM {
  constructor() { this.ready = false; this.name = ''; }

  async load(gguf, wasm, { gpu = false, nCtx = 4096 } = {}) {
    if (this.w) { try { await this.w.exit(); } catch { /* ignore */ } }
    // The worker can't read blob: URLs on file:// pages, so the wasm is handed over as a data: URL.
    const wasmUrl = await fileToDataURL(wasm);
    const quiet = { debug() {}, log() {}, warn: (...a) => console.warn('[AI]', ...a), error: (...a) => console.error('[AI]', ...a) };
    this.w = new Wllama({ default: wasmUrl }, { logger: quiet, suppressNativeLog: true, allowOffline: true });
    await this.w.loadModel([gguf], { n_ctx: nCtx, n_threads: 1, n_gpu_layers: gpu ? 999 : 0, reasoning: false });
    this.name = gguf.name;
    this.ready = true;
  }

  async chat(messages, { onText, onProgress, signal, maxTokens = 450 } = {}) {
    let full = '';
    await this.w.createChatCompletion({
      messages, stream: true, max_tokens: maxTokens, temperature: 0.2, abortSignal: signal,
      onData: (chunk) => {
        if (chunk.prompt_progress && onProgress) onProgress(chunk.prompt_progress);
        const d = chunk.choices?.[0]?.delta?.content;
        if (d) { full += d; onText?.(cleanThink(full)); }
      },
    });
    return cleanThink(full);
  }
}

const cleanThink = (s) => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/^\s+/, '');

export { fileToDataURL, LocalLLM, cleanThink };
