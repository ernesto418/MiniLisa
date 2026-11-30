# Architecture

Almost every search engine has the same pieces, split into two phases: **indexing** (once, and again whenever the data changes) and **searching** (on every query). This document explains each piece in general and which implementation is used here, with the file where it lives.

Two families of search are combined:
- **by keywords** (*lexical search*, *keyword search*, *full-text search*; in the literature, *sparse retrieval*): does the text contain the search terms?
- **by meaning** (*semantic search*, *vector search*; *dense retrieval*): is the text about the same thing, even if it uses different words?

Using both together is called **hybrid search**.

```
 ════════════════ INDEXING ═══════════════                  ═══════ SEARCHING ══════

  notes folder                                              "why did the material arrive late?"
        │                                                              │
        ▼                                                    ┌─────────┴─────────┐
  storage/fs.js        walk the folder, detect changes        ▼                   ▼
        ▼                                                  analyzer           embedding
  connectors/          file → sections                        ▼                   ▼
        ▼                                                 BM25 (bm25.js)   cosine (vector.js)
  chunking/chunker.js  sections → fragments                   └─────────┬─────────┘
        │                                                               ▼
   ┌────┴─────────────┐                                      RRF fusion (fusion.js)
   ▼                  ▼                                                 ▼
 analyzer.js       ai/embedder.js                               results (ui/results.js)
 → bm25.js         → vectors                                            ▼
 inverted index    (384 numbers/fragment)                     RAG: 4 best → ai/llm.js
   └────┬─────────────┘                                       → answer with citations (ui/answer.js)
        ▼
  storage/index-store.js  _rag_indice/indice.json + vectores.bin
```

Everything after the connectors is done by the **engine** (`src/engine/engine.js`), which has no user interface: documents in, search results and answers out. The app's interface only calls its API (`ui/results.js`, `ui/answer.js`), and `core/indexer.js` decides which files to read. Other apps can use the same engine: see [ENGINE.md](ENGINE.md).

## 1. Connectors: `src/connectors/`

They turn each file into a common format: `{ title, sections: [{ loc, text, atomic }] }`. They are the **only part specific** to each format or application; everything that comes after is generic. See [CONNECTORS.md](CONNECTORS.md).

| Format | File | How |
|---|---|---|
| text, Markdown, CSV | `text.js` | detects UTF-8, UTF-16 or Windows-1252; in Markdown, each heading starts a section |
| HTML, MHT (OneNote web) | `web.js` | DOMParser; `h1`–`h4` headings as sections; MHT: MIME multipart + quoted-printable or base64 |
| Word, PowerPoint, Excel, ODT | `office.js` + `zip.js` | they are ZIP files containing XML: custom ZIP reader (`DecompressionStream`) + XML |
| PDF | `pdf.js` | PDF.js, text layer, one section per page (no OCR) |
| RTF | `rtf.js` | minimal interpreter of control words |
| JSON | `json.js` | per-application adapters (none registered by default); otherwise it is flattened to "field: value", with one record per object |

## 2. Chunking: `src/chunking/chunker.js`

A long document is not indexed as a whole: the useful result is the paragraph, and the models only accept texts of limited size.

- Fragments of about **1000 characters** (1500 at most), respecting paragraphs and sentences.
- **Overlap of about 180 characters** between consecutive fragments, so that an idea is not cut in half.
- A short heading is joined to the section that follows it.
- `atomic` sections (records) are **never** merged with others: 1 record = 1 result.

## 3. Analyzer: `src/algorithms/analyzer.js`

It turns the text into **normalized terms**, so that different ways of writing the same thing match:

```
"El proveedor Hidrotec entregó las bombas tarde."     (Spanish: "The supplier Hidrotec delivered the pumps late.")
  → proveedor · hidrotec · entrego · bombas · tarde
```

| Technique | Here |
|---|---|
| tokenize (Unicode letters and digits) | yes: `SYS-002` → `sys` + `002` |
| lowercase, strip accents, `ß` → `ss` | yes |
| stopwords | yes, in Spanish, English and German |
| word stems (*stemming*) | **no**: the rules depend on the language, and notes mix several. Prefix matching in BM25 is used instead |
| synonyms | no: semantic search takes care of that |

## 4. Inverted index and BM25: `src/algorithms/bm25.js`

The **inverted index** stores, for each term, which fragments it appears in and how many times. It is like the index at the back of a book: searching does not require reading the documents.

```
supplier → frag 3 (1 time), frag 12 (2 times), …
late     → frag 3 (1 time), …
```

**BM25 ranking** decides which fragment comes first. It is the standard for keyword search and the default ranking in Elasticsearch and Lucene. It combines three ideas:
- **term frequency**, with saturation: appearing 20 times is not worth 20 times more than appearing once;
- **rarity** (idf): a term present in few fragments is worth more;
- **length**: a match in a short fragment weighs more.

```
                      tf · (k1 + 1)
  score  = idf · ──────────────────────────────────────         k1 = 1.2   b = 0.75
                 tf + k1 · (1 − b + b · length / average)       idf = ln(1 + (N − df + 0.5) / (df + 0.5))
```

**Custom additions** (chosen by hand, not tuned on real data):
- **Prefix:** index terms that start with the search term score with weight 0.8 (`pump` → `pumps`). From 3 letters.
- **Infix:** terms that contain it inside score with weight 0.55 (`load` → `workload`). From 4 letters; it can be turned off in the interface.
- **Multiple words:** a multiplier of up to ×1.5 if the fragment contains several of the query words.
- **Quoted phrases:** they must appear verbatim (and multiply by ×1.5).

## 5. Embeddings: `src/ai/embedder.js`

An **embedding model** turns a text into a **vector**. It is trained so that texts with the same meaning produce nearby vectors, even if they share no words and even across languages.

- Model: **multilingual-e5-small**, ONNX int8 quantized, 384 dimensions, about 118 MB.
- Engine: Transformers.js + ONNX Runtime Web in WebAssembly, single-threaded, on the CPU.
- Fragment vector: average of its *token* vectors (*mean pooling*), normalized to length 1.
- This model requires prefixes: `query: …` for queries and `passage: …` for fragments. The fragment also gets its title and location prepended.
- The model uses **its own tokenizer** (word pieces), different from the analyzer in section 3.

## 6. Semantic search: `src/algorithms/vector.js`

- **Cosine similarity** between the query vector and each fragment's vector. Since they are normalized, the dot product is enough.
- **Exact search** (brute force): it compares against every fragment. It is more than fast enough up to about 100,000 fragments.
- With millions of fragments an approximate index (ANN, such as HNSW) would be needed. It is not needed here.

## 7. Fusion: `src/algorithms/fusion.js`

BM25 and cosine scores are on different scales, so they are not added together. **Reciprocal Rank Fusion (RRF)** uses only the **position** in each list:

```
score(fragment) = 1 / (60 + position in BM25) + 1 / (60 + position by meaning)
```

Custom addition: semantic results more than 0.08 below the best one are dropped. With few documents, the model always finds some "neighbor", even an unrelated one.

**No re-ranking is used** (a second model, a *cross-encoder*, that reorders the top results): it is more accurate but too slow on a laptop without a graphics card.

## 8. RAG: `src/engine/engine.js` (`ask`) + `src/ai/llm.js`

**RAG** (*Retrieval-Augmented Generation*) = search engine + AI that writes the answer:
1. The **4 best fragments** (configurable in Settings), numbered and trimmed to 800 characters.
2. An instruction to the model: *answer only from these fragments, in the language of the question, cite [n], and say so if the answer is not there*.
3. The model generates the answer in the browser: **Qwen3-0.6B** GGUF Q4_K_M, with wllama (llama.cpp in WebAssembly), a 4096-*token* context and temperature 0.2. WebGPU is optional.
4. The `[n]` citations are turned into links to the fragment.

The quality of the answer depends mostly on steps 1 to 7: if the search does not find the right fragment, the AI cannot use it.

## 9. Persistence and updates: `src/engine/engine.js` (`export`/`import`), `src/core/indexer.js`, `src/storage/`

- Index in `_rag_indice/indice.json` (documents, fragments and metadata) and `_rag_indice/vectores.bin` (Float32, 384 per fragment), as produced by `engine.export()`.
- It is saved **inside the notes folder** or, if it is a shared folder, **in another folder**: in that case, the notes folder is only read.
- **Incremental update**: the size and modification date of each file are compared with the saved ones.
  - Unchanged files keep their fragments and vectors.
  - Modified files are read again (`addDocuments` replaces them); deleted ones are removed (`removeDocuments`).
  - With `crossFile` connectors (JSON), if one file changes, all files of that type are read again, so that references between files stay correct.
- The keyword index is **not saved**: the engine rebuilds it in memory when needed, because that is fast. The vectors are saved, because computing them is the slow part.

## 10. Running offline

| Problem | Solution |
|---|---|
| libraries, CSS, fonts | everything inlined in a single HTML file (esbuild); system fonts are used |
| accidental connections | *Content-Security-Policy*: `connect-src blob: data:` |
| models | read from a folder the user picks (*File System Access API*) |
| *module workers* from `blob:` under `file://` | wllama is patched at build time to use a classic *worker*; its `.wasm` is passed as a `data:` URL |
| PDF.js worker | inlined as text and started from `blob:`; if that fails, PDF.js uses the main thread |
| browser model cache | disabled (`useBrowserCache = false`): always read from the folder |
