// Public entry point of the search engine (no user interface).
//   import { createEngine } from 'rag-notas/engine';
// File reading and the AI models are separate entry points, so you only load what you use:
//   rag-notas/engine/files     readFiles(): Word, PDF, HTML, JSON… → documents
//   rag-notas/engine/embedder  Embedder: multilingual-e5-small (semantic search)
//   rag-notas/engine/llm       LocalLLM: GGUF model via wllama (answers)
// See docs/ENGINE.md.
export { createEngine, DEFAULT_SYSTEM_PROMPT, DEFAULT_USER_PROMPT, INDEX_VERSION } from './engine.js';
