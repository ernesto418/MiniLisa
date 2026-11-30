"""Shared folder: shared-folder detection, index stored elsewhere (nothing written into the shared
folder), bookkeeping files ignored, generic JSON, broken JSON reported, unsupported files reported."""
import asyncio
from harness import *

FX = WORK / 'fixtures'

async def main():
    external = []
    async with async_playwright() as p:
        b, ctx, pg = await new_page(p, external)
        await mount(pg, 'rag-notas', str(FX / 'compartida'))
        await mount(pg, 'rag-indice', str(FX / 'indice'))
        await pg.click('#btnPick')
        await pg.wait_for_selector('#dlgIndex[open]', timeout=10000)
        check(True, 'shared folder detected: asks where to store the index')
        await pg.click('#dlgIndexOther')
        await pg.wait_for_function("() => window.__rag.engine.stats().chunks > 0 && !window.__rag.busy", polling=300, timeout=60000)
        await pg.wait_for_timeout(500)
        writes = await pg.evaluate("() => Object.keys(window.__mock.writes)")
        check(writes and not [w for w in writes if w.startswith('compartida/')], f'nothing written into the shared folder ({writes})')
        check('indice/_rag_indice/compartida/indice.json' in writes, 'index written to the chosen index folder')

        files = await pg.evaluate("() => Object.fromEntries(window.__rag.engine.documents().map((d) => [d.id, d]))")
        check(not any(k.endswith(('_version.json', '_purged.json', '.lock')) for k in files), 'bookkeeping files (_version.json, _purged.json, .lock) ignored')
        check('error' in files.get('Otros/roto.json', {}), 'broken JSON reported as an error')
        skipped = await pg.evaluate("() => window.__rag.skipped")
        check(skipped == ['imagen.png'], f'only the image is reported as unsupported ({skipped})')

        r = titles(await search(pg, 'counter savedBy')); check(not r, '_version.json content is not indexed')
        r = titles(await search(pg, 'Klaus bombas'));   check(r and r[0].startswith('contactos [contactos › Klaus Berg]'), 'generic JSON: one result per record, labelled by its name')
        r = titles(await search(pg, 'juntas'));         check(r and r[0].startswith('tareas [Revisar juntas de las bombas]'), 'generic JSON array: one result per record')
        r = titles(await search(pg, '9b2e1f0c'));       check(not r, 'UUID values are not indexed')
        r = titles(await search(pg, 'tickets'));        check(r and r[0].startswith('ideas sueltas'), 'text file in the shared folder is indexed')

        await pg.click('#btnSettings'); await pg.wait_for_timeout(300)
        check('otra carpeta' in (await pg.inner_text('#setIndex')).lower(), 'Settings shows the index is stored in another folder')
        check('png (1)' in await pg.inner_text('#setSkipped'), 'Settings lists unsupported files by type')
        await pg.screenshot(path=str(SHOTS / 'shared_settings.png'))
        await b.close()
    check(not external, f'no network requests (got {external[:3]})')

if __name__ == '__main__':
    SHOTS.mkdir(parents=True, exist_ok=True)
    asyncio.run(main())
    print('\nFAILED:' if failures else '\nALL PASSED', *failures, sep='\n  ')
    raise SystemExit(1 if failures else 0)
