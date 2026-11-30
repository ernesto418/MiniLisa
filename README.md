# RAG-Notas: local search for note folders

A **web app in a single HTML file** that searches your notes and answers questions about them with a small AI.

**Goal:** it should run on **any laptop**, **with no internet connection while in use**, with nothing to install and no server. Just open `RAG-Notas.html` in Chrome or Edge and pick a folder. Everything is processed inside the browser, so **no data ever leaves the computer**. It is designed for locked-down environments, for example a company laptop where only HTML files can be opened.

Internet is only needed **to build** the app from this code (`npm install` and downloading the models), never to use it.

```
 Notes folder ──────► RAG-Notas.html (in the browser) ──► results + cited answers
 (Word, PDF, JSON…)   ├─ reads the files                   │
                      ├─ builds and saves an index          └─ no network requests at all
                      ├─ keyword search + meaning-based search
                      └─ local AI that writes the answer
```

## What it does

- **Reads** Word (`.docx`), PDF (text), web pages and OneNote exports (`.html`, `.mht`), plain text and Markdown, CSV, PowerPoint (including speaker notes), Excel, OpenDocument (`.odt`), RTF and JSON.
- **Hybrid search**:
  - by keywords (*lexical search*, BM25), with matching at the start of and inside words, and quoted phrases;
  - by meaning (*semantic search*), multilingual (Spanish, German, English…).
- **Questions to the AI** (RAG): a small model running inside the browser answers from the fragments found and cites its sources as [1], [2]….
- **Saved, incremental index**: the first time it reads everything; after that, only new, modified or deleted files.
- **Shared folders**: if the folder looks like it is shared with other people (for example one where another app keeps `_version.json` or `.lock` files), the app only **reads** it and saves its index in another folder of your choice.
- **Never skips files silently**: Settings lists the files of unsupported types and the ones that failed.
- **Reusable search engine**: the engine has no user interface, so other web apps can use it for their own data. See [`docs/ENGINE.md`](docs/ENGINE.md).

## Requirements to use it

| | |
|---|---|
| Browser | Chrome or Edge (it needs the *File System Access API*; Firefox and Safari do not have it) |
| Computer | any laptop; no graphics card needed (the AI runs on the CPU) |
| Memory | 8 GB of RAM is the reasonable minimum; 16 GB is comfortable |
| Disk | about 560 MB with both models (or about 175 MB with only the search model) |

**Measured performance** on a test machine with only 2 cores (a regular laptop should be as fast or faster):
- semantic index: about 500 fragments per minute;
- a search: under half a second;
- AI answer: about 35 seconds (about 75 the first time, because it loads the model).

The end-user instructions are in [`USER_GUIDE.txt`](USER_GUIDE.txt).

## Code structure

```
src/
  main.js                 startup: wires up the UI events and reopens the last folder
  core/                   orchestration
    state.js              shared state (folders, the engine, models, settings)
    folders.js            pick the notes folder, the index folder, the models folder
    indexer.js            walk the folder → detect changes → read files → engine → save
  engine/                 the search engine, with no user interface (reusable: docs/ENGINE.md)
    engine.js             createEngine(): documents, hybrid search, RAG, export/import
    files.js              readFiles(): files → documents, with the connectors
    index.js              public entry point
  connectors/             file → text (the only part that knows about formats)
    index.js              connector registry and its contract
    text.js web.js office.js pdf.js rtf.js json.js zip.js bytes.js values.js
  chunking/
    chunker.js            documents → fragments (~1000 characters; records are never merged)
  algorithms/             search
    analyzer.js           analyzer: tokenize, lowercase, strip accents, stopwords
    bm25.js               inverted index + BM25 ranking (+ prefix, infix, phrases)
    vector.js             vector search: exact cosine similarity
    fusion.js             hybrid search: Reciprocal Rank Fusion (RRF)
  ai/
    embedder.js           embedding model (Transformers.js + ONNX Runtime, WebAssembly)
    llm.js                local language model (wllama / llama.cpp, WebAssembly)
    loader.js             loads the engines on demand
  storage/
    fs.js                 permissions and folder walking (File System Access API)
    index-store.js        on-disk index (_rag_indice/) and where it lives for each folder
    models.js             locates the model and engine files
    kv.js                 IndexedDB: remembered folders and settings
  settings/
    settings.js           settings dialog
  ui/                     user interface
    template.html style.css
    results.js answer.js status.js highlight.js models-report.js dom.js
build/build.mjs           generates dist/ (one HTML file with everything inlined + modelos/ folder)
scripts/verify-models.mjs checks the models in models/
tests/                    end-to-end tests in headless Chromium
docs/                     architecture, engine API and connector guide
```

An explanation of each component (what it does in any search engine in general, and what is used here) is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Algorithms used, in short

| Component | Implementation |
|---|---|
| Chunking | fragments of about 1000 characters with about 180 of overlap; 1 record (requirement, JSON row) = 1 fragment |
| Analyzer | Unicode tokenization, lowercase, accents stripped, Spanish, English and German stopwords; no stemming |
| Keyword search | custom inverted index + **BM25** (k1 = 1.2, b = 0.75), with custom additions: prefix (weight 0.8), infix (0.55), multi-word bonus, exact phrases |
| Embeddings | **multilingual-e5-small** (384 dimensions, int8 quantized), `query:` and `passage:` prefixes |
| Semantic search | exact cosine similarity (brute force), enough for up to about 100,000 fragments |
| Fusion | **RRF** (k = 60) + dropping semantic results far below the best one |
| RAG | 4 best fragments → **Qwen3-0.6B** (GGUF Q4_K_M) with an instruction to cite sources |

The BM25 additions and the numeric values were chosen by hand and have not been tuned on real data.

## Building from source

Requirements: Node.js 18 or later.

```bash
npm install
npm run build
```

This generates:

```
dist/
  RAG-Notas.html          the app (≈2.5 MB): JS, CSS and the PDF reader inlined
  modelos/
    runtime/              WebAssembly engines (copied from node_modules)
    busqueda/             semantic search model (if present in models/)
    ia/                   language model (if present in models/)
```

To distribute the app, zip the `dist/` folder and hand it over. The user unzips it, opens `RAG-Notas.html` and, when the app asks for it, picks the `modelos` folder.

If `models/` is empty, the app still works with keyword search. Semantic search and the AI are disabled, and the app says so.

### How it works offline

- All the JavaScript, the CSS and the PDF.js *worker* are **inside the HTML**: no font, typeface or library is loaded from the internet.
- The page declares a *Content-Security-Policy* that **blocks every connection** except to `blob:` and `data:`.
- The models are read from the folder the user picks (`File System Access API`), not from a URL.
- When opened from `file://`, a page cannot start *module workers* from `blob:`. That is why the build changes one line of wllama to use a classic *worker* (see `build/build.mjs`), and the AI engine is handed to the *worker* as a `data:` URL.
- The tests check that the app makes **no network requests at all**.

## Models

The models are **not in the repository** because of their size (the AI one is 397 MB, and GitHub does not accept files over 100 MB). Place them like this before `npm run build`:

```
models/
  busqueda/                   (search)
    model_quantized.onnx      ≈118 MB
    tokenizer.json            ≈17 MB
    tokenizer_config.json
    config.json
    special_tokens_map.json
  ia/                         (AI)
    Qwen3-0.6B-Q4_K_M.gguf    ≈397 MB   (optional: only for AI answers)
```

Sources:
- **Search:** `multilingual-e5-small` by [intfloat](https://huggingface.co/intfloat/multilingual-e5-small) (MIT), in the quantized ONNX version used by Transformers.js ([Xenova/multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small), the `onnx/` folder and the tokenizer files).
- **AI:** `Qwen3-0.6B` by [Qwen](https://huggingface.co/Qwen/Qwen3-0.6B) (Apache 2.0), in GGUF Q4_K_M format (for example, [unsloth/Qwen3-0.6B-GGUF](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF)).

To check them:

```bash
npm run verify-models
```

The script tells you whether each file is **the same version the tests were run with** (it checks its SHA-256). The test files were not downloaded directly from Hugging Face, but from copies published on npm. So a file downloaded from the sources above may have a different checksum and still be valid; in that case, run the tests.

Any other `.gguf` model can be used (for example Qwen3-1.7B, more capable and slower): just copy it into `modelos/ia` and select it in Settings.

## Using the search engine in another app

The search engine (`src/engine/`) has no user interface: any front-end app can index its own data and search it.

```js
import { createEngine } from 'rag-notas/engine';

const engine = createEngine();
engine.addDocuments([{ id: 'order-41', title: 'Order 41', text: 'Hidrotec delivered the pumps late.' }]);
const { hits } = await engine.search('pumps late');
```

Meaning-based search, AI answers, reading files and saving the index are optional and explained in [`docs/ENGINE.md`](docs/ENGINE.md).

## Adding a format or an application

- **A new file format:** write a *connector* (a `parse(file) → sections` function) and register it in `src/connectors/index.js`.
- **An application that stores its data as JSON**: write an *adapter* with `detect`, `read` and `finalize`, and register it in `src/connectors/json.js`. `finalize` receives all the files of that application at once, so references between files can be resolved.

The guide, with a complete example, is in [`docs/CONNECTORS.md`](docs/CONNECTORS.md).

## Tests

```bash
pip install -r tests/requirements.txt
npm run build
npm test
```

- `tests/test_engine.mjs` uses the engine on its own in Node, with no browser or interface (`npm run test:engine`).
- The other tests open `dist/RAG-Notas.html` from `file://` in headless Chromium, on made-up data generated by `tests/make_fixtures.py`.
- They check every connector, keyword and semantic search, the AI answer with citations, the saved index and incremental updates, the shared-folder case (index saved elsewhere, nothing written to the shared folder), generic JSON and that there are no network requests.
- If there are no models, the semantic and AI tests are skipped. `RAG_TEST_AI=0` skips only the AI test, which is the slowest. `CHROME_PATH` lets you choose the browser.

See [`tests/README.md`](tests/README.md).

## Known limitations

- **Folder picker:** the browser's real picker cannot be automated, so the tests replace it with a simulated one. Real permissions, OneDrive or SharePoint, and network folders are not tested automatically.
- **OneNote `.one` format:** not read. Sections must be exported to Word, PDF or `.mht`.
- **Scanned PDFs and text in images:** not recognized (there is no OCR).
- **Permissions after restarting:** the browser asks for the folder permission again in every session.
- **Interface language:** Spanish only.
- **The AI:** it is small and can make mistakes. Always check the cited sources.

## License

[MIT](LICENSE). Third-party components and their licenses (all permissive: MIT and Apache 2.0) are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
