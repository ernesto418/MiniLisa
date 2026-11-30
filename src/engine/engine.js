// Search engine with no user interface: documents → chunks → keyword index (+ vectors) → hybrid search → RAG.
// It knows nothing about the DOM, folders or file formats (see ./files.js for turning files into documents),
// so any front-end app can use it. The RAG-Notas interface is just one client of this API.
import { KeywordIndex, applyPhrases } from '../algorithms/bm25.js';
import { fuse } from '../algorithms/fusion.js';
import { vectorSearch } from '../algorithms/vector.js';
import { chunkSections } from '../chunking/chunker.js';

const INDEX_VERSION = 2;

// Default RAG instruction. It asks the model to answer in the language of the question.
const DEFAULT_SYSTEM_PROMPT = 'Eres un asistente que responde preguntas usando SOLO los fragmentos de notas que te da el usuario. Reglas: 1) Responde en el mismo idioma de la pregunta. 2) Sé breve y concreto: unas pocas frases o una lista corta. 3) Después de cada dato indica la fuente con su número entre corchetes, por ejemplo [1] o [2]. 4) Si los fragmentos no contienen la respuesta, dilo claramente y no inventes nada.';
const DEFAULT_USER_PROMPT = (context, question) => `Fragmentos de mis notas:\n\n${context}\n\nPregunta: ${question}`;

const clean = (s) => String(s ?? '').replace(/ /g, ' ').replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function toSections(doc) {
  const raw = doc.sections ?? (doc.text != null ? [{ loc: '', text: doc.text }] : []);
  return raw.map((s) => ({ loc: clean(s.loc).slice(0, 120), text: clean(s.text), atomic: !!s.atomic })).filter((s) => s.text);
}

function publicDoc(id, rec) {
  return rec && { id, ...rec };
}

/**
 * Creates an empty search engine.
 * @param {object} [opts]
 * @param {object} [opts.embedder]  optional, enables semantic search: { id, dims, embed(texts) → Float32Array[],
 *                                   ready?, queryPrefix?, passagePrefix? }. Can also be set later with setEmbedder().
 */
function createEngine({ embedder = null } = {}) {
  let docs = new Map();      // id → { title, n, meta?, kind?, error? }
  let chunks = [];           // [{ p: docId, l: loc, x: text }], the chunks of one document are contiguous
  let vectors = [];          // vectors[i] = Float32Array | null, one per chunk
  let embedModel = null;     // id of the embedding model the stored vectors were made with
  let kw = null;             // keyword index, rebuilt lazily after changes
  let emb = embedder;

  const titleOfChunk = (c) => docs.get(c.p)?.title || '';
  const keyword = () => { if (!kw) { kw = new KeywordIndex(); kw.build(chunks, titleOfChunk); } return kw; };
  const changed = () => { kw = null; };
  const embReady = () => !!emb && emb.ready !== false;

  function dropDocs(ids) {
    const drop = new Set(ids);
    if (!drop.size) return;
    for (const id of drop) docs.delete(id);
    const keepC = [], keepV = [];
    chunks.forEach((c, i) => { if (!drop.has(c.p)) { keepC.push(c); keepV.push(vectors[i]); } });
    chunks = keepC; vectors = keepV;
  }

  const api = {
    // ---------------- documents ----------------
    /**
     * Adds or replaces documents (a document with an existing id replaces the old one).
     * doc: { id, title?, text? | sections?: [{ loc?, text, atomic? }], meta?, kind?, error? }
     *   text      plain text; or sections, e.g. one per page. atomic: true = a record, never merged with others
     *   meta      anything your app wants back with each result (JSON-serialisable if you use export())
     *   error     the document could not be read (kept so you can list it; it has no chunks)
     * Returns the number of chunks added.
     */
    addDocuments(list) {
      list = [].concat(list || []);
      dropDocs(list.map((d) => String(d.id)));
      let added = 0;
      for (const d of list) {
        const id = String(d.id);
        const rec = { title: clean(d.title) || id, n: 0 };
        if (d.meta !== undefined) rec.meta = d.meta;
        if (d.kind) rec.kind = d.kind;
        if (d.error) rec.error = String(d.error);
        const parts = rec.error ? [] : chunkSections(toSections(d));
        for (const c of parts) { chunks.push({ p: id, l: c.loc, x: c.text }); vectors.push(null); }
        rec.n = parts.length; added += parts.length;
        docs.set(id, rec);
      }
      changed();
      return added;
    },
    removeDocuments(ids) { dropDocs([].concat(ids || []).map(String)); changed(); },
    clear() { docs = new Map(); chunks = []; vectors = []; embedModel = null; changed(); },
    getDocument(id) { return publicDoc(String(id), docs.get(String(id))); },
    documents() { return [...docs].map(([id, rec]) => publicDoc(id, rec)); },
    /** One chunk by its index (as returned in search hits): { index, docId, title, loc, text, doc } */
    getChunk(i) {
      const c = chunks[i];
      return c && { index: i, docId: c.p, title: titleOfChunk(c), loc: c.l, text: c.x, doc: publicDoc(c.p, docs.get(c.p)) };
    },
    stats() {
      let withVectors = 0; for (const v of vectors) if (v) withVectors++;
      let failed = 0; for (const r of docs.values()) if (r.error) failed++;
      return { documents: docs.size, failed, chunks: chunks.length, vectors: withVectors, pendingVectors: chunks.length - withVectors, embedModel };
    },

    // ---------------- semantic vectors ----------------
    setEmbedder(e) { emb = e; },
    get embedder() { return emb; },
    /**
     * Computes the missing chunk vectors with the embedder (slow: call it in the background).
     * opts: { batchSize = 4, signal (AbortSignal), onProgress({ done, total }), onCheckpoint() }
     * onProgress / onCheckpoint may be async. onCheckpoint is called about once a minute (to save).
     * Returns { done, total, cancelled }.
     */
    async embedPending({ batchSize = 4, signal, onProgress, onCheckpoint, checkpointMs = 60000 } = {}) {
      if (!embReady()) return { done: 0, total: 0, cancelled: false };
      if (embedModel !== emb.id) { vectors = vectors.map(() => null); embedModel = emb.id; }
      const todo = []; vectors.forEach((v, i) => { if (!v) todo.push(i); });
      const pre = emb.passagePrefix ?? '';
      let done = 0, last = Date.now();
      for (let s = 0; s < todo.length; s += batchSize) {
        if (signal?.aborted) return { done, total: todo.length, cancelled: true };
        const ids = todo.slice(s, s + batchSize);
        const snapshot = chunks;
        const texts = ids.map((i) => { const c = chunks[i]; const t = titleOfChunk(c); return `${pre}${t}${c.l ? ' — ' + c.l : ''}\n${c.x}`; });
        const vs = await emb.embed(texts);
        if (snapshot !== chunks) return { done, total: todo.length, cancelled: true }; // documents changed meanwhile
        ids.forEach((i, j) => { vectors[i] = vs[j]; });
        done += ids.length;
        await onProgress?.({ done, total: todo.length });
        if (onCheckpoint && Date.now() - last > checkpointMs) { await onCheckpoint(); last = Date.now(); }
      }
      return { done, total: todo.length, cancelled: false };
    },

    // ---------------- search ----------------
    /**
     * Hybrid search: BM25 keywords (+ prefix, infix, "quoted phrases") fused with vector search (RRF).
     * opts: { limit = 40, infix = true, semantic = true, filter(doc) → boolean }
     * Returns { hits, terms, phrases, variants, semantic } where each hit is
     *   { index, docId, title, loc, text, doc, score, keyword: { score, terms[], variants[] } | null, semantic: number | null }
     * `variants` (all index terms that matched) is handy for highlighting.
     */
    async search(query, { limit = 40, infix = true, semantic = true, filter = null } = {}) {
      const q = String(query || '').trim();
      const empty = { hits: [], terms: [], phrases: [], variants: [], semantic: false };
      if (!q || !chunks.length) return empty;
      const allowed = filter ? Uint8Array.from(chunks, (c) => (filter(publicDoc(c.p, docs.get(c.p))) ? 1 : 0)) : null;
      const k = keyword().search(q, { infix, allowed });
      applyPhrases(k.hits, k.phrases, chunks);
      let sem = [];
      if (semantic && embReady() && embedModel === emb.id && vectors.some(Boolean)) {
        const [qv] = await emb.embed([(emb.queryPrefix ?? '') + q]);
        sem = vectorSearch(qv, vectors, allowed);
      }
      const variants = new Set(k.terms);
      const hits = fuse(k.hits, sem, limit).map((r) => {
        r.kw?.variants.forEach((v) => variants.add(v));
        return {
          ...api.getChunk(r.i), score: r.rrf,
          keyword: r.kw ? { score: r.kw.score, terms: [...r.kw.terms], variants: [...r.kw.variants] } : null,
          semantic: r.sem ?? null,
        };
      });
      return { hits, terms: k.terms, phrases: k.phrases, variants: [...variants], semantic: sem.length > 0 };
    },

    // ---------------- RAG ----------------
    /** Chat messages for a language model: the k best hits, numbered [1]…[k], plus the question. */
    prompt(question, hits, { k = 4, maxChars = 800, system = DEFAULT_SYSTEM_PROMPT, user = DEFAULT_USER_PROMPT } = {}) {
      const ctx = hits.slice(0, k).map((h, n) => `[${n + 1}] ${h.title || h.docId}${h.loc ? ' — ' + h.loc : ''}\n${h.text.slice(0, maxChars)}`).join('\n\n');
      return [{ role: 'system', content: system }, { role: 'user', content: user(ctx, question) }];
    },
    /**
     * Answers a question from the documents (Retrieval-Augmented Generation).
     * opts: { llm: { chat(messages, { onText, onProgress, signal }) → text }, hits? (default: search(question)),
     *         k = 4, signal, onText(partialText), onProgress, + prompt() options }
     * Returns { text, sources } where sources[n] is the hit cited as [n + 1].
     */
    async ask(question, { llm, hits, k = 4, signal, onText, onProgress, ...promptOpts } = {}) {
      if (!llm) throw new Error('ask() needs an llm');
      hits ||= (await api.search(question)).hits;
      const sources = hits.slice(0, k);
      if (!sources.length) return { text: '', sources };
      const text = await llm.chat(api.prompt(question, sources, { k, ...promptOpts }), { signal, onText, onProgress });
      return { text, sources };
    },

    // ---------------- persistence ----------------
    /**
     * Snapshot of the index, to store wherever your app wants (files, IndexedDB…):
     * { json: string, vectors: Float32Array }. `extra` is stored too and returned by import().
     */
    export(extra = {}) {
      const dims = vectors.find(Boolean)?.length || emb?.dims || 0;
      const flat = new Float32Array(chunks.length * dims);
      vectors.forEach((v, i) => { if (v) flat.set(v, i * dims); });
      const json = JSON.stringify({
        ...extra, version: INDEX_VERSION, embedModel, dims,
        docs: Object.fromEntries(docs), chunks, hasVec: vectors.map((v) => (v ? '1' : '0')).join(''),
      });
      return { json, vectors: flat };
    },
    /** Loads a snapshot made by export(). Returns its `extra` fields, or null if it is from another version. */
    import({ json, vectors: flat = null }) {
      const j = typeof json === 'string' ? JSON.parse(json) : json;
      if (j.version !== INDEX_VERSION) return null;
      const { embedModel: em, dims, docs: d, chunks: c, hasVec, ...extra } = j;
      delete extra.version;
      docs = new Map(Object.entries(d || {})); chunks = c || []; embedModel = em || null;
      const n = chunks.length;
      const ok = flat && dims && flat.length === n * dims && hasVec;
      vectors = Array.from({ length: n }, (_, i) => (ok && hasVec.charCodeAt(i) === 49 ? flat.subarray(i * dims, (i + 1) * dims) : null));
      changed();
      return extra;
    },
  };
  return api;
}

export { createEngine, DEFAULT_SYSTEM_PROMPT, DEFAULT_USER_PROMPT, INDEX_VERSION };
