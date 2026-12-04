# Tests

These are end-to-end tests: they open `dist/RAG-Notas.html` from `file://` in headless Chromium (Playwright), just like a user would, and check the results with assertions.

```bash
pip install -r tests/requirements.txt   # Playwright + libraries to generate the test data
npm run build
npm test                                # = python3 tests/run_all.py (engine test + browser tests)
```

| File | What it is |
|---|---|
| `make_fixtures.py` | generates the (made-up) test data in `tests/.work/fixtures/` |
| `test_engine.mjs` | the engine on its own in Node (no browser, no interface): documents, keyword search, filters, replace/remove, semantic search with a fake model, export/import, RAG with a fake model |
| `harness.py` | starts the browser, simulates the folder picker and provides helpers |
| `test_notes.py` | regular folder: every connector, keyword and semantic search, AI with citations, saved index, incremental update, no network requests |
| `test_shared.py` | shared folder: index stored in another folder without writing anything to the shared one, other apps' internal files ignored, generic JSON (one result per record), broken JSON reported, unsupported files listed |
| `test_stale.py` | remembered folders that no longer answer (moved, deleted, drive offline): the app still starts and opens folders, forgets the broken ones and tells the person, and asks again where to save the index if its folder is the broken one |

Variables:
- `CHROME_PATH`: the browser to use (by default, `google-chrome` or `chromium` if installed; otherwise, Playwright's Chromium).
- `RAG_TEST_AI=0`: skips the AI test, which takes about a minute.

If `dist/models` has no models, the semantic and AI tests are skipped and say so.

## What they do not cover

- **The real folder picker** (`showDirectoryPicker`) and its permissions cannot be automated. `harness.py` replaces it with a simulated one that serves real files from disk. Everything else is the real app.
- **Remembering folders between sessions** (IndexedDB stores the permissions of the real picker) is not tested, because simulated folders cannot be stored.
- **Network folders, OneDrive and SharePoint**, Windows and Edge.
- **The quality of the AI's answers**: the tests only check that there is an answer with citations.
