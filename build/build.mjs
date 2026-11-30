// Builds dist/: one self-contained HTML page plus the folder layout the page expects.
//
//   dist/RAG-Notas.html            app: JS, CSS and the PDF.js worker inlined; no external URL is loaded
//   dist/modelos/runtime/          WebAssembly engines, copied from node_modules
//   dist/modelos/busqueda/         embedding model   (copied from models/busqueda if present)
//   dist/modelos/ia/               language model     (copied from models/ia if present)
//
// The models are not in the repository (size); see README → "Models".
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const r = (...p) => path.join(root, ...p);
const DIST = r('dist');

// file:// pages cannot start *module* workers from blob: URLs, but classic workers work.
// wllama's worker code is classic-compatible, so only the Worker constructor option is changed.
const wllamaClassicWorker = {
  name: 'wllama-classic-worker',
  setup(b) {
    b.onLoad({ filter: /wllama[\\/]esm[\\/]index\.js$/ }, async (a) => {
      const needle = 'new Worker(workerURL, { type: "module" })';
      const c = fs.readFileSync(a.path, 'utf8');
      if (!c.includes(needle)) throw new Error('wllama: patch target not found (was @wllama/wllama updated? see build/build.mjs)');
      return { contents: c.replace(needle, 'new Worker(workerURL)'), loader: 'js' };
    });
  },
};

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(r('dist/modelos/runtime'), { recursive: true });

const bundle = await esbuild.build({
  entryPoints: [r('src/main.js')], bundle: true, format: 'esm', write: false, minify: true,
  platform: 'browser', target: 'es2022', logLevel: 'warning', legalComments: 'none',
  external: ['onnxruntime-node', 'sharp', 'fs', 'path', 'url', 'node:*'],
  plugins: [wllamaClassicWorker],
});
const js = bundle.outputFiles[0].text;
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');
const worker = fs.readFileSync(r('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), 'utf8');
const css = fs.readFileSync(r('src/ui/style.css'), 'utf8');
const html = fs.readFileSync(r('src/ui/template.html'), 'utf8')
  .replace('/*CSS*/', () => css).replace('/*PDFWORKER*/', () => safe(worker)).replace('/*APPJS*/', () => safe(js));
fs.writeFileSync(r('dist/RAG-Notas.html'), html);

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const ort = r('node_modules/onnxruntime-web/dist');
copy(path.join(ort, 'ort-wasm-simd-threaded.asyncify.wasm'), r('dist/modelos/runtime/ort-wasm-simd-threaded.asyncify.wasm'));
copy(path.join(ort, 'ort-wasm-simd-threaded.asyncify.mjs'), r('dist/modelos/runtime/ort-wasm-simd-threaded.asyncify.mjs'));
copy(r('node_modules/@wllama/wllama/esm/wasm/wllama.wasm'), r('dist/modelos/runtime/wllama.wasm'));

let models = 0;
for (const sub of ['busqueda', 'ia']) {
  const dir = r('models', sub);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('.') || f.toLowerCase() === 'readme.md') continue;
    const to = r('dist/modelos', sub, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try { fs.linkSync(path.join(dir, f), to); } catch { fs.copyFileSync(path.join(dir, f), to); }
    models++;
  }
}
for (const f of ['USER_GUIDE.txt', 'THIRD_PARTY_NOTICES.md']) if (fs.existsSync(r(f))) copy(r(f), r('dist', f));

console.log(`dist/RAG-Notas.html  ${(fs.statSync(r('dist/RAG-Notas.html')).size / 1e6).toFixed(2)} MB`);
console.log(`dist/modelos/runtime  3 engine files`);
console.log(models ? `dist/modelos  ${models} model files copied from models/` : 'models/ is empty: the app will run keyword search only (see README → Models)');
