// The search engine used on its own, in Node, with no browser and no interface (as another app would use it).
// Run: node tests/test_engine.mjs
import { createEngine } from '../src/engine/index.js';

let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };

const engine = createEngine();
engine.addDocuments([
  { id: 'pedido-41', title: 'Pedido 41', text: 'El proveedor Hidrotec entregó las bombas hidráulicas tarde.', meta: { tipo: 'pedido' } },
  { id: 'pedido-42', title: 'Pedido 42', text: 'Transporte urgente de juntas de repuesto. Sobrecoste de 9.000 €.', meta: { tipo: 'pedido' } },
  { id: 'cliente-7', title: 'Cliente Alfa', sections: [
    { loc: 'Contacto', text: 'Laura Gómez, jefa de proyecto.' },
    { loc: 'Notas', text: 'Pide el calendario nuevo de entrega de las bombas.' },
  ], meta: { tipo: 'cliente' } },
  { id: 'roto', title: 'Roto', error: 'no se pudo leer' },
]);

let st = engine.stats();
check(st.documents === 4 && st.failed === 1 && st.chunks >= 3, `documents and chunks counted (${JSON.stringify(st)})`);

let r = await engine.search('bombas');
check(r.hits.length === 2 && r.hits.every((h) => h.keyword), 'keyword search finds both documents about pumps');
check(r.variants.includes('bombas'), 'matched terms are returned for highlighting');
r = await engine.search('entrego');
check(r.hits[0]?.docId === 'pedido-41', 'accents are ignored ("entrego" finds "entregó")');
r = await engine.search('coste');
check(r.hits[0]?.docId === 'pedido-42', 'infix match ("coste" finds "sobrecoste")');
r = await engine.search('coste', { infix: false });
check(r.hits.length === 0, 'infix match can be turned off');
r = await engine.search('"juntas de repuesto"');
check(r.hits.length === 1 && r.hits[0].docId === 'pedido-42', 'quoted phrase search');
r = await engine.search('bombas', { filter: (d) => d.meta.tipo === 'cliente' });
check(r.hits.length === 1 && r.hits[0].doc.meta.tipo === 'cliente' && r.hits[0].loc.includes('Notas') && r.hits[0].text.includes('calendario'), 'filter by document metadata; hit has its doc, loc and text');

// replace and remove
engine.addDocuments({ id: 'pedido-41', title: 'Pedido 41', text: 'Entrega a tiempo.' });
check(!(await engine.search('hidrotec')).hits.length, 'adding a document with an existing id replaces it');
engine.removeDocuments('pedido-42');
check(!(await engine.search('juntas')).hits.length && engine.stats().documents === 3, 'removeDocuments');

// semantic search with a fake embedder (a real app passes the Embedder from rag-notas/engine/embedder)
const WORDS = ['bomba', 'calendario', 'entrega', 'laura'];
const fake = { id: 'fake', dims: WORDS.length, queryPrefix: 'q:', passagePrefix: 'p:',
  embed: async (texts) => texts.map((t) => { const v = Float32Array.from(WORDS, (w) => (t.toLowerCase().includes(w) ? 1 : 0)); const n = Math.hypot(...v) || 1; return v.map((x) => x / n); }) };
engine.setEmbedder(fake);
const progress = [];
const res = await engine.embedPending({ onProgress: (p) => progress.push(p.done) });
check(res.done === engine.stats().chunks && engine.stats().pendingVectors === 0 && progress.length > 0, 'embedPending computes every vector, with progress');
r = await engine.search('calendario');
check(r.semantic && r.hits[0]?.semantic != null && r.hits[0].docId === 'cliente-7', 'semantic search used and fused with keywords');

// persistence
const snap = engine.export({ savedBy: 'test' });
const copy = createEngine({ embedder: fake });
const extra = copy.import(snap);
check(extra?.savedBy === 'test' && copy.stats().chunks === engine.stats().chunks && copy.stats().vectors === engine.stats().vectors, 'export → import keeps documents, vectors and extra fields');
r = await copy.search('calendario');
check(r.hits[0]?.docId === 'cliente-7' && r.semantic, 'the imported index can be searched');

// RAG with a fake model
let seen = null;
const llm = { chat: async (messages) => { seen = messages; return 'Lo pide Laura [1].'; } };
const ans = await copy.ask('¿Quién pide el calendario?', { llm, k: 2 });
check(ans.text === 'Lo pide Laura [1].' && ans.sources.length >= 1, 'ask() returns the text and its sources');
check(seen && seen[1].content.includes('[1] Cliente Alfa') && seen[1].content.includes('¿Quién pide el calendario?'), 'the prompt has numbered sources and the question');

console.log(failures ? `\nFAILED: ${failures}` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
