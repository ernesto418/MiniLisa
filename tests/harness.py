"""Shared test harness.

The tests drive dist/RAG-Notas.html in headless Chromium from file://, exactly as a user opens it.
The browser's folder picker cannot be automated, so showDirectoryPicker() is replaced by an
in-page mock that serves real files from disk (see MOCK). Everything else is the real app.
"""
import asyncio, os, shutil, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
APP = (ROOT / 'dist' / 'RAG-Notas.html').as_uri()
MODELS = str(ROOT / 'dist' / 'models')
WORK = ROOT / 'tests' / '.work'
SHOTS = WORK / 'screenshots'
CHROME = os.environ.get('CHROME_PATH') or shutil.which('google-chrome') or shutil.which('chromium') or None
WITH_AI = os.environ.get('RAG_TEST_AI', '1') != '0'

failures = []
def check(cond, what):
    print(('  PASS ' if cond else '  FAIL ') + what, flush=True)
    if not cond: failures.append(what)

def has_models():
    return (Path(MODELS) / 'search' / 'model_quantized.onnx').exists()
def has_llm():
    return any((Path(MODELS) / 'ai').glob('*.gguf')) if (Path(MODELS) / 'ai').exists() else False

MOCK = r"""
(() => {
  window.__mock = { roots: {}, writes: {} };
  const perm = { async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } };
  class MFile { constructor(name, file, path) { this.kind = 'file'; this.name = name; this._file = file; this._path = path; }
    async getFile() { return this._file; }
    async createWritable() { const self = this, parts = []; return { async write(d) { parts.push(d instanceof Blob ? d : new Blob([d])); }, async close() { self._file = new File(parts, self.name, { lastModified: Date.now() }); window.__mock.writes[self._path] = self._file; } }; } }
  Object.assign(MFile.prototype, perm);
  const same = { async isSameEntry(o) { return o === this; } };
  class MDir { constructor(name, path) { this._noclone = () => 0; this.kind = 'directory'; this.name = name; this._path = path; this.c = new Map(); }
    async *entries() { for (const e of [...this.c.entries()]) yield e; }
    async getDirectoryHandle(n, o = {}) { let d = this.c.get(n); if (!d) { if (!o.create) throw new DOMException('not found', 'NotFoundError'); d = new MDir(n, this._path + '/' + n); this.c.set(n, d); } if (d.kind !== 'directory') throw new DOMException('type', 'TypeMismatchError'); return d; }
    async getFileHandle(n, o = {}) { let f = this.c.get(n); if (!f) { if (!o.create) throw new DOMException('not found', 'NotFoundError'); f = new MFile(n, new File([], n), this._path + '/' + n); this.c.set(n, f); } return f; } }
  Object.assign(MDir.prototype, perm, same);
  window.__buildTree = (id, files) => {
    const rootName = files[0].webkitRelativePath.split('/')[0];
    const root = new MDir(rootName, rootName);
    for (const f of files) {
      const parts = f.webkitRelativePath.split('/').slice(1); let d = root;
      for (const p of parts.slice(0, -1)) { if (!d.c.has(p)) d.c.set(p, new MDir(p, d._path + '/' + p)); d = d.c.get(p); }
      const n = parts[parts.length - 1]; d.c.set(n, new MFile(n, f, d._path + '/' + n));
    }
    window.__mock.roots[id] = root; return files.length;
  };
  window.__addFile = async (id, relPath, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const parts = relPath.split('/'); let d = window.__mock.roots[id];
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
    fh._file = new File([bytes], fh.name, { lastModified: Date.now() });
  };
  window.showDirectoryPicker = async (opts = {}) => { const r = window.__mock.roots[opts.id]; if (!r) throw new DOMException('cancel', 'AbortError'); return r; };
})();
"""

async def mount(pg, id, path):
    await pg.evaluate("(id) => { const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true; i.id = 'mk_' + id.replace(/-/g, '_'); i.style.display = 'none'; document.body.appendChild(i); }", id)
    sel = '#mk_' + id.replace('-', '_')
    await pg.set_input_files(sel, path)
    n = await pg.evaluate("(a) => window.__buildTree(a[0], [...document.querySelector(a[1]).files])", [id, sel])
    print(f'mounted {id}: {n} files', flush=True)

async def wait_idle(pg, timeout=900):
    t0 = time.time(); last = ''
    while time.time() - t0 < timeout:
        st = await pg.evaluate("() => ({busy: window.__rag.busy, prog: document.getElementById('progText').textContent, hidden: document.getElementById('progress').hidden, emb: !!window.__rag.embLoading})")
        if st['prog'] != last and not st['hidden']: print(f"  [{time.time()-t0:5.1f}s] {st['prog'][:120]}", flush=True); last = st['prog']
        if not st['busy'] and st['hidden'] and not st['emb']: return time.time() - t0
        await asyncio.sleep(0.5)
    raise TimeoutError('indexing did not finish')

async def status(pg):
    return await pg.evaluate("() => [...document.querySelectorAll('.status .chip')].map(c => c.textContent).join(' | ')")

async def search(pg, q, mode='search'):
    await pg.click(f'.modes button[data-mode="{mode}"]')
    await pg.fill('#q', q)
    await pg.click('#qbtn')
    await pg.wait_for_timeout(300)
    for _ in range(60):
        info = await pg.inner_text('#resInfo')
        if info and 'Loading' not in info: break
        await asyncio.sleep(0.5)
    res = await pg.evaluate("() => [...document.querySelectorAll('#resList .res')].slice(0,5).map(li => li.querySelector('.num').textContent + '. ' + li.querySelector('.rtitle').textContent + ' [' + (li.querySelector('.loc')?.textContent||'') + '] ' + [...li.querySelectorAll('.badge')].map(b=>b.textContent).join('+') + ' :: ' + li.querySelector('.snip').textContent.slice(0,90))")
    print(f'\nQUERY ({mode}): {q}\n  info: {info}')
    for r in res: print('   ', r)
    return res


async def new_page(p, external):
    b = await p.chromium.launch(executable_path=CHROME) if CHROME else await p.chromium.launch()
    ctx = await b.new_context(viewport={'width': 1360, 'height': 950})
    await ctx.add_init_script(MOCK)
    pg = await ctx.new_page()
    pg.on('request', lambda r: None if r.url.startswith(('file:', 'blob:', 'data:')) else external.append(r.url))
    pg.on('pageerror', lambda e: failures.append('page error: ' + str(e)[:200]))
    await pg.goto(APP)
    return b, ctx, pg

async def ask(pg, q, timeout=600000):
    await pg.click('.modes button[data-mode="ask"]')
    await pg.fill('#q', q)
    await pg.click('#qbtn')
    await pg.wait_for_timeout(300)
    await pg.wait_for_function("() => /Ready in|error|Stopped/i.test(document.getElementById('ansStatus').textContent) || /not available|AI error/.test(document.getElementById('ansBody').textContent)", timeout=timeout)
    return await pg.inner_text('#ansBody')

def titles(res):
    return [r.split('. ', 1)[1] for r in res]
