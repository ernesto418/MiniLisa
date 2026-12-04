"""Remembered folders that stopped answering (moved or deleted folder, drive offline…): the browser never settles
their promises. The app must still start, open folders, forget the broken ones and tell the person.

Folder handles of the mock cannot be stored in IndexedDB, so the remembered values are injected by wrapping
IDBObjectStore.get/put/delete for the keys listed in window.__stale."""
import asyncio
from harness import *

FX = WORK / 'fixtures'

STALE = r"""
(() => {
  const never = () => new Promise(() => {});
  window.__hang = (name) => ({ kind: 'directory', name, queryPermission: never, requestPermission: never, isSameEntry: never });
  window.__stale = {};
  const get = IDBObjectStore.prototype.get, put = IDBObjectStore.prototype.put, del = IDBObjectStore.prototype.delete;
  IDBObjectStore.prototype.get = function (k) {
    if (!(k in window.__stale)) return get.call(this, k);
    const r = {}; setTimeout(() => r.onsuccess?.(), 0);
    Object.defineProperty(r, 'result', { get: () => window.__stale[k] });
    return r;
  };
  IDBObjectStore.prototype.put = function (v, k) { delete window.__stale[k]; return put.call(this, v, k); };
  IDBObjectStore.prototype.delete = function (k) { delete window.__stale[k]; return del.call(this, k); };
})();
"""

async def page_with(p, external, stale_js):
    b = await p.chromium.launch(executable_path=CHROME) if CHROME else await p.chromium.launch()
    ctx = await b.new_context(viewport={'width': 1360, 'height': 950})
    await ctx.add_init_script(MOCK)
    await ctx.add_init_script(STALE)
    if stale_js: await ctx.add_init_script(stale_js)
    pg = await ctx.new_page()
    pg.on('request', lambda r: None if r.url.startswith(('file:', 'blob:', 'data:')) else external.append(r.url))
    pg.on('pageerror', lambda e: failures.append('page error: ' + str(e)[:200]))
    await pg.goto(APP)
    return b, pg

stale_keys = "() => Object.keys(window.__stale)"
dialog_items = "() => [...document.querySelectorAll('#dlgStaleList li')].map(li => li.textContent)"

async def main():
    external = []
    async with async_playwright() as p:
        # 1. notes folder, models folder and another notes folder's index location: all remembered, none answers
        b, pg = await page_with(p, external, """
          window.__stale.notesDir = __hang('Old notes');
          window.__stale.modelsDir = __hang('Old models');
          window.__stale.indexFor = [{ notes: __hang('Older notes'), index: null }];""")
        await pg.wait_for_timeout(1500)
        check(await pg.inner_text('#stFolder') != '', 'startup finishes at once: status chips are filled')
        check(await pg.is_visible('#btnPick'), 'startup: "Choose notes folder" is available')
        await pg.wait_for_selector('#dlgStale[open]', timeout=10000)
        items = await pg.evaluate(dialog_items)
        check(items == ['Notes folder: "Old notes"'], f'the person is told the remembered notes folder does not respond ({items})')
        check('notesDir' not in await pg.evaluate(stale_keys), 'the broken notes folder is forgotten')
        check(not await pg.is_visible('#btnResume'), '"Continue with…" is hidden for the forgotten folder')
        check(await pg.is_visible('#dlgStaleNotes'), 'the dialog offers to choose the notes folder again')
        await pg.screenshot(path=str(SHOTS / 'stale_startup.png'))

        await mount(pg, 'rag-notas', str(FX / 'notes'))
        await pg.click('#dlgStaleNotes')
        await pg.wait_for_function("() => window.__rag.engine.stats().chunks > 0 && !window.__rag.busy", polling=300, timeout=60000)
        check(True, 'a folder chosen again opens and is indexed despite the broken remembered folders')
        await pg.wait_for_selector('#dlgStale[open]', timeout=10000)
        await pg.wait_for_function("() => document.querySelectorAll('#dlgStaleList li').length >= 2", timeout=10000)
        items = await pg.evaluate(dialog_items)
        check(sorted(items) == ['Models folder: "Old models"', 'Remembered notes folder: "Older notes"'], f'the person is told which other folders were forgotten ({items})')
        left = await pg.evaluate(stale_keys)
        check('indexFor' not in left and 'modelsDir' not in left, f'the broken models folder and index entry are forgotten (left: {left})')
        check(await pg.is_visible('#dlgStaleModels') and not await pg.is_visible('#dlgStaleNotes'), 'the dialog offers to choose the models folder again')
        check(await pg.is_visible('#modelsHint'), 'the main view asks for the models folder')
        await pg.screenshot(path=str(SHOTS / 'stale_after_open.png'))
        await pg.click('#dlgStaleClose')
        check(not await pg.evaluate("() => document.getElementById('dlgStale').open"), 'the dialog closes')
        await b.close()

        # 2. the folder the index of this notes folder was saved in does not answer: the person is asked again
        b, pg = await page_with(p, external, None)
        await mount(pg, 'rag-notas', str(FX / 'notes'))
        await pg.evaluate("() => { window.__stale.indexFor = [{ notes: window.__mock.roots['rag-notas'], index: __hang('Old index') }]; }")
        await pg.click('#btnPick')
        await pg.wait_for_selector('#dlgIndex[open]', timeout=10000)
        head = await pg.inner_text('#dlgIndexHead')
        check(head == 'Where should the index be saved?' and 'Old index' in await pg.inner_text('#dlgIndexStale'), f'asks where to save the index, naming the broken index folder ({head})')
        check(not await pg.is_visible('#dlgIndexShared'), 'does not claim the folder is shared')
        await pg.screenshot(path=str(SHOTS / 'stale_index.png'))
        await pg.click('#dlgIndexInside')
        await pg.wait_for_function("() => window.__rag.engine.stats().chunks > 0 && !window.__rag.busy", polling=300, timeout=60000)
        await pg.wait_for_timeout(500)
        writes = await pg.evaluate("() => Object.keys(window.__mock.writes)")
        check('notes/_rag_index/index.json' in writes, f'index saved where the person chose ({[w for w in writes if "index.json" in w]})')
        check('indexFor' not in await pg.evaluate(stale_keys), 'the broken index location is forgotten')
        await b.close()

    check(not external, f'no network requests (got {external})')
    print('\nALL PASSED' if not failures else f'\nFAILED: {failures}')
    return 1 if failures else 0

if __name__ == '__main__':
    SHOTS.mkdir(parents=True, exist_ok=True)
    raise SystemExit(asyncio.run(main()))
