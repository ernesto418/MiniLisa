"""Ordinary notes folder: every connector, keyword search, semantic search, AI answer,
saved index reused on reopen, incremental update, and no network access."""
import asyncio, base64
from harness import *

FX = WORK / 'fixtures'

async def main():
    external = []
    async with async_playwright() as p:
        b, ctx, pg = await new_page(p, external)
        await mount(pg, 'rag-notas', str(FX / 'notas'))
        await mount(pg, 'rag-modelos', MODELS)

        print('\n[keyword index, no models]')
        await pg.click('#btnPick')
        await pg.wait_for_function("() => window.__rag.engine.stats().chunks > 0 && !window.__rag.busy", polling=300, timeout=120000)
        check(not await pg.is_visible('#dlgIndex'), 'a normal folder does not ask where to store the index')
        files = await pg.evaluate("() => Object.fromEntries(window.__rag.engine.documents().map((d) => [d.id, d]))")
        ok = [k for k, v in files.items() if not v.get('error') and v.get('n')]
        check(len(ok) == 7, f'7 files read with text (got {len(ok)}: {sorted(ok)})')
        check('error' in files.get('Proyecto Alfa/roto.docx', {}), 'a broken .docx is reported as an error')
        writes = await pg.evaluate("() => Object.keys(window.__mock.writes)")
        check('notas/_rag_indice/indice.json' in writes, 'index saved inside the notes folder (_rag_indice)')

        r = titles(await search(pg, 'proveedor retraso'));      check(r and r[0].startswith('Acta reunión'), 'Word: "proveedor retraso" → meeting minutes first')
        r = titles(await search(pg, 'coste'));                  check(any('Presupuesto' in x for x in r), 'infix: "coste" finds "sobrecoste"')
        r = titles(await search(pg, '"pruebas de presión"'));   check(r and r[0].startswith('Informe de calidad'), 'PDF + phrase search')
        r = titles(await search(pg, 'Lieferverzug'));           check(r and r[0].startswith('Besprechung'), 'MHT (OneNote web export)')
        r = titles(await search(pg, 'Wi-Fi survey'));           check(r and r[0].startswith('Kickoff Gamma'), 'PowerPoint speaker notes')
        r = titles(await search(pg, 'Beraterstunden'));         check(r and r[0].startswith('Kosten Beta'), 'Excel')

        if has_models():
            print('\n[semantic search]')
            await pg.click('#btnSettings'); await pg.click('#setChangeModels')
            await pg.wait_for_function("() => window.__rag.emb.ready && !window.__rag.busy && !window.__rag.engine.stats().pendingVectors", timeout=600000, polling=500)
            await pg.click('#btnCloseSettings')
            r = titles(await search(pg, '¿por qué llegó tarde el material?')); check(r and r[0].startswith('Acta reunión'), 'semantic: question with other words finds the minutes')
            r = titles(await search(pg, 'Wer muss die Mehrkosten freigeben?')); check(r and r[0].startswith('Besprechung'), 'semantic: German question')
            if WITH_AI and has_llm():
                print('\n[AI answer]')
                ans = await ask(pg, '¿Por qué se retrasó el proyecto Alfa?')
                cites = await pg.locator('#ansBody .cite').count()
                check(len(ans) > 20 and cites > 0, f'AI answer with citations ({cites} citations)')
                await pg.screenshot(path=str(SHOTS / 'notes_answer.png'))
        else:
            print('  SKIP semantic/AI tests: no models in dist/modelos (see README → Models)')

        saved = await pg.evaluate("async () => { const o = {}; for (const [k, f] of Object.entries(window.__mock.writes)) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); o[k] = btoa(s); } return o; }")
        n_chunks = await pg.evaluate("() => window.__rag.engine.stats().chunks")
        await b.close()

        print('\n[reopen with saved index, incremental update]')
        b, ctx, pg = await new_page(p, external)
        await mount(pg, 'rag-notas', str(FX / 'notas'))
        for k, v in saved.items():
            await pg.evaluate("(a) => window.__addFile('rag-notas', a[0], a[1])", ['/'.join(k.split('/')[1:]), v])
        await pg.click('#btnPick'); await pg.wait_for_timeout(1500)
        check(await pg.evaluate("() => window.__rag.engine.stats().chunks") == n_chunks, 'saved index is loaded, nothing re-read')
        check(await pg.is_hidden('#banner'), 'no "files changed" banner when nothing changed')
        new = base64.b64encode('Nota nueva: Hidrotec confirma la entrega de las juntas de repuesto el 20 de marzo.'.encode()).decode()
        await pg.evaluate("(a) => window.__addFile('rag-notas', a[0], a[1])", ['Proyecto Alfa/nueva nota.txt', new])
        await pg.click('#btnUpdate'); await pg.wait_for_timeout(500); await wait_idle(pg)
        r = titles(await search(pg, 'juntas de repuesto')); check(r and r[0].startswith('nueva nota'), 'a new file is indexed by "Actualizar índice"')
        await b.close()
    check(not external, f'no network requests (got {external[:3]})')

if __name__ == '__main__':
    SHOTS.mkdir(parents=True, exist_ok=True)
    asyncio.run(main())
    print('\nFAILED:' if failures else '\nALL PASSED', *failures, sep='\n  ')
    raise SystemExit(1 if failures else 0)
