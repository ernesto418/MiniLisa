# Using the search engine in your own app

The search engine has **no user interface**. Any front-end app can use it to index its own data and search it: keyword search, meaning-based search and AI answers, all inside the browser and offline. The RAG-Notas interface is just one client of this API (see `src/ui/results.js`).

```
 your app ──► createEngine() ──► addDocuments() ──► search() ──► your own UI
                                      ▲                 │
          readFiles() (optional) ─────┘                 └──► ask() (optional, AI answer)
```

| Entry point | What it gives you | Dependencies |
|---|---|---|
| `rag-notas/engine` | `createEngine()`: documents, keyword search, hybrid search, RAG prompt, export/import | **none** (plain JS) |
| `rag-notas/engine/files` | `readFiles()`: Word, PDF, HTML, MHT, text, PowerPoint, Excel, ODT, RTF, JSON → documents | PDF.js |
| `rag-notas/engine/embedder` | `Embedder`: the multilingual-e5-small model, for meaning-based search | Transformers.js |
| `rag-notas/engine/llm` | `LocalLLM`: a GGUF model (e.g. Qwen3-0.6B), for AI answers | wllama |

Only import what you use: an app that indexes its own records with keyword search loads no library at all.

## Install

From this repository (as a git dependency) or by copying `src/` into your project:

```bash
npm install github:ernesto418/MiniLisa
```

```js
import { createEngine } from 'rag-notas/engine';
```

The core engine (`src/engine/index.js`) only imports relative files, so it also works **without a bundler**, straight from a `<script type="module">`: `import { createEngine } from './rag-notas/src/engine/index.js'`. The other three entry points import npm packages and need a bundler (esbuild, Vite, webpack…).

## 1. Keyword search in 10 lines

```js
import { createEngine } from 'rag-notas/engine';

const engine = createEngine();
engine.addDocuments([
  { id: 'order-41', title: 'Order 41', text: 'Hidrotec delivered the hydraulic pumps late.', meta: { type: 'order' } },
  { id: 'client-7', title: 'Client Alpha', sections: [{ loc: 'Notes', text: 'Asks for the new pump delivery schedule.' }] },
]);

const { hits } = await engine.search('pumps late');
for (const h of hits) console.log(h.title, h.loc, h.text, h.doc.meta);
```

That is all a keyword-only app needs. The index is built in memory and updated on every `addDocuments` / `removeDocuments`.

### Documents

```js
{
  id: 'order-41',               // required, unique. Adding a document with an existing id replaces it
  title: 'Order 41',            // shown in results, and searched too
  text: '…',                    // plain text…
  sections: [{ loc, text, atomic }],  // …or sections (one per page, per field, per record…)
  meta: { … },                  // anything you want back with each result (JSON-serialisable to use export())
}
```

- Long texts are split into fragments of about 1000 characters, so each hit is a paragraph, not a whole document.
- `loc` says where the fragment is (a page, a field, a record) and is returned with each hit.
- `atomic: true` marks a **record** (a task, a contact, a row): it is never merged with other sections, so each record is its own result. Use it when your data is a list of items.
- Short sections are joined with the next one (a heading followed by its paragraph), so `loc` can come back as "Heading · Paragraph".

### Search

```js
const res = await engine.search('"quoted phrase" other words', {
  limit: 40,                        // max hits
  infix: true,                      // "cost" also finds "overcost"
  filter: (doc) => doc.meta?.type === 'order',   // optional: only search some documents
});
```

`res.hits[n]`:

| Field | |
|---|---|
| `docId`, `title`, `loc`, `text`, `doc` | the fragment, and its document (`doc.meta` is yours) |
| `score` | combined rank score (higher is better; hits come sorted) |
| `keyword` | `{ score, terms, variants }` if it matched by words, else `null` |
| `semantic` | similarity (0–1) if it matched by meaning, else `null` |
| `index` | fragment number, for `engine.getChunk(index ± 1)` (previous / next fragment of the same document) |

`res.variants` lists every indexed word that matched (`pump` → `pumps`), for highlighting.

How the ranking works is explained in [ARCHITECTURE.md](ARCHITECTURE.md).

## 2. Meaning-based search

It needs the embedding model files: the five files of `models/busqueda/` (see the main README → "Models") plus the two ONNX Runtime files from `node_modules/onnxruntime-web/dist/`. Serve them with your app, or let the user pick them.

```js
import { createEngine } from 'rag-notas/engine';
import { Embedder } from 'rag-notas/engine/embedder';

const file = async (url) => new File([await (await fetch(url)).blob()], url.split('/').pop());
const embedder = new Embedder();
await embedder.load({
  onnx: await file('models/model_quantized.onnx'), tokenizer: await file('models/tokenizer.json'),
  tokenizerConfig: await file('models/tokenizer_config.json'), config: await file('models/config.json'),
  specialTokens: await file('models/special_tokens_map.json'),
  ortWasm: await file('runtime/ort-wasm-simd-threaded.asyncify.wasm'), ortMjs: await file('runtime/ort-wasm-simd-threaded.asyncify.mjs'),
});

const engine = createEngine({ embedder });
engine.addDocuments(myDocs);
await engine.embedPending({ onProgress: ({ done, total }) => console.log(done, '/', total) });  // slow: ~500 fragments/min

const { hits } = await engine.search('why was the material late?');   // keywords + meaning, fused
```

- `embedPending()` only computes the vectors that are missing (new or changed documents). Call it again after adding documents. You can stop it with `signal` (an `AbortSignal`).
- Until the vectors are there, `search()` simply uses keywords.
- Any other model works if you wrap it as `{ id, dims, embed(texts) → Float32Array[] (normalised), queryPrefix?, passagePrefix? }`. If `id` changes, the vectors are recomputed.

## 3. AI answers (RAG)

```js
import { LocalLLM } from 'rag-notas/engine/llm';

const llm = new LocalLLM();
await llm.load(ggufFile, wllamaWasmFile);    // models/ia/*.gguf and node_modules/@wllama/wllama/esm/wasm/wllama.wasm

const { text, sources } = await engine.ask('Why was project Alpha late?', {
  llm, k: 4,
  onText: (partial) => render(partial),      // streamed as it is written
});
// text cites its sources as [1], [2]… → sources[0], sources[1]… (search hits)
```

- `ask()` runs `search()` unless you pass `hits` (for example, the results already on screen).
- The instruction tells the model to answer only from the fragments, in the language of the question, citing [n]. You can change it: `ask(q, { system: '…', user: (context, question) => '…' })`, or build the messages yourself with `engine.prompt(question, hits)` and call any LLM.
- Any model works if it has `chat(messages, { onText, signal }) → text`.

## 4. Files (Word, PDF…)

If your app has files rather than records:

```js
import { readFiles, initPdfWorker } from 'rag-notas/engine/files';

initPdfWorker(pdfWorkerSourceCode);   // once, before reading PDFs (text of pdfjs-dist/build/pdf.worker.min.mjs)
const docs = await readFiles([{ id: 'reports/q1.pdf', file: someFile, meta: { size: someFile.size } }]);
engine.addDocuments(docs);
```

- Files that cannot be read become documents with `error` (and no text), so you can list them: `engine.documents().filter((d) => d.error)`.
- Supported formats and how to add one: [CONNECTORS.md](CONNECTORS.md).
- Error messages from the file readers are in Spanish (the language of the RAG-Notas interface).

## 5. Saving the index

Reading files and computing vectors is slow, so save the index and load it next time:

```js
const { json, vectors } = engine.export({ savedAt: Date.now() });   // extra fields are kept
// store `json` (string) and `vectors` (Float32Array) anywhere: IndexedDB, a file, your server…

const extra = engine.import({ json, vectors });   // → { savedAt } ; null if saved by another engine version
```

To update incrementally, keep something in `meta` that tells you whether a source changed (RAG-Notas keeps each file's size and modification date), compare it with `engine.getDocument(id)?.meta`, and add only what changed.

## API summary

| Method | |
|---|---|
| `createEngine({ embedder? })` | new, empty engine |
| `addDocuments(docs)` / `removeDocuments(ids)` / `clear()` | change the content |
| `getDocument(id)` / `documents()` / `getChunk(i)` / `stats()` | read the content (`stats()`: documents, failed, chunks, vectors, pendingVectors) |
| `setEmbedder(e)` / `embedPending(opts)` | meaning-based search |
| `search(query, opts)` | hybrid search |
| `prompt(question, hits, opts)` / `ask(question, opts)` | AI answers |
| `export(extra)` / `import(snapshot)` | persistence |

A runnable example of every call, with no browser and no UI, is in [`tests/test_engine.mjs`](../tests/test_engine.mjs) (`npm run test:engine`).
