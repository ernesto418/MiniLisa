# Connectors and adapters

The connector is the **only part of the search engine that knows about file formats**. Apps using the engine reach the connectors through `readFiles()` (see [ENGINE.md](ENGINE.md)). Everything else (chunking, indexes, search, AI, interface) always receives the same format and does not know where the text came from. To reuse the search engine in another project, writing a connector or an adapter is usually enough.

```
 file ──► CONNECTOR ──► { title, sections: [{ loc, text, atomic }] } ──► chunking ──► indexes
              │
              └─ .json ──► recognized by an ADAPTER? ── yes ──► the adapter converts it
                                                      └─ no ──► generic JSON ("field: value")
```

| I want to… | I write… | Where it is registered |
|---|---|---|
| read a new **file format** (`.eml`, `.ipynb`…) | a **connector** | `CONNECTORS` in `src/connectors/index.js` |
| understand the JSON files of **a specific application** | an **adapter** | `JSON_ADAPTERS` in `src/connectors/json.js` |

No adapter is registered by default: every JSON file is read with the generic JSON reader until you add one.

## The common format: sections

A connector or adapter returns a list of **sections**:

```js
{
  title: 'Meeting minutes 2026-03-12',     // document title (optional: if missing, the file name is used)
  sections: [
    { loc: 'Página 3',          text: '…' },              // loc = where the text is inside the document
    { loc: 'T-2 · Install pumps', text: '…', atomic: true } // atomic = it is a record: never merged with others
  ]
}
```

- **`loc`** is shown next to the title in each result. The built-in connectors use Spanish labels, because the interface is in Spanish: «Página 3» (page 3), «Diapositiva 2» (slide 2), «Hoja Costes» (sheet "Costes"); a record shows its own label, e.g. «T-2 · Install pumps».
- **`atomic: true`** marks a **record**: a requirement, a task or a contact. The chunker never joins it with the previous one or splits it unless it is very long, so each record shows up as a result of its own. Normal sections (paragraphs of a document) are grouped and split into fragments of about 1000 characters.
- Whitespace is normalized afterwards (`cleanSections`), so there is no need to clean up the text.

## Connector: a file format

```js
// src/connectors/index.js
const CONNECTORS = [
  …
  { id: 'eml', label: 'Correo', extensions: ['eml'],   // label is shown in the UI (Spanish: "Email")
    parse: async (file, ctx) => {
      const raw = decodeText(new Uint8Array(await file.arrayBuffer()));
      const subject = (/^Subject: (.*)$/m.exec(raw) || [])[1] || ctx.fallbackTitle;
      const body = raw.split(/\r?\n\r?\n/).slice(1).join('\n\n');
      return { title: subject, sections: [{ loc: '', text: body }] };
    } },
];
```

- `file` is the file (a `Blob`); `ctx` contains `{ path, ext, fallbackTitle }`.
- The extension becomes supported automatically: folder walking includes it, the "type" filter shows it, and it no longer appears under «Archivos no compatibles» (Unsupported files).
- If the connector throws an exception, the file appears in Settings → «Archivos con problemas» (Files with problems) with that message. Messages should be clear and in Spanish, the interface language (e.g. «JSON no válido: …», "invalid JSON: …").
- `crossFile: true` means that when one file of that type changes, **all** files of that type are read again. It is only needed if the files refer to each other (the JSON connector has it because of the adapters).
- Everything must work **without a network**. If a library is needed, install it with npm and esbuild will inline it into the HTML.

## Adapter: the JSON files of an application

Many HTML apps store their data as JSON with their own schema. The generic JSON connector would read them as "field: value", which works but mixes in technical identifiers and loses the relationships between records. An adapter makes use of them.

Contract:

```js
{
  id: 'mytasks',                   // unique; stored in the index
  label: 'MyTasks',
  detect(data, fileTitle) → boolean,                // is this JSON from my application?
  read(data, fileTitle)   → { title, data },        // keeps what finalize will need
  finalize(items)         → Map(path → sections),   // items = [{ path, data }] of ALL the files of this app
}
```

`finalize` receives **all the files of the application at once**. That way a record can show the title of another record stored in a different file (for example, links between modules).

### Complete example

Suppose an app "MyTasks" that stores one file per project:

```json
{ "app": "mytasks", "project": "Alpha",
  "tasks": [ { "id": "T-1", "title": "Order pumps",   "status": "done" },
             { "id": "T-2", "title": "Install pumps", "status": "open", "dependsOn": ["T-1", "T-9"] } ] }
```

`T-9` is in another file (the one for project Beta). The adapter:

```js
// src/connectors/mytasks.js
const mytasks = {
  id: 'mytasks',
  label: 'MyTasks',
  detect: (data) => data && data.app === 'mytasks' && Array.isArray(data.tasks),
  read: (data, fileTitle) => ({ title: data.project || fileTitle, data }),
  finalize(items) {
    // index every task of ALL files to resolve "dependsOn"
    const byId = new Map();
    for (const { data } of items) for (const t of data.tasks) byId.set(t.id, t);
    return new Map(items.map(({ path, data }) => [path, data.tasks.map((t) => ({
      loc: `${t.id} · ${t.title}`,
      text: [
        `${t.id} · ${t.title}`,
        `Project: ${data.project} · Status: ${t.status}`,
        t.notes || '',
        (t.dependsOn || []).length ? 'Depends on: ' + t.dependsOn.map((d) => `${d} (${byId.get(d)?.title ?? '?'})`).join('; ') : '',
      ].filter(Boolean).join('\n'),
      atomic: true,
    }))]));
  },
};
export { mytasks };
```

Registration:

```js
// src/connectors/json.js
import { mytasks } from './mytasks.js';
const JSON_ADAPTERS = [mytasks];
```

Result for `T-2` (checked with the code in this repository):

```
T-2 · Install pumps
Project: Alpha · Status: open
Depends on: T-1 (Order pumps); T-9 (Approve supplier)
```

### Tips

- **Write the text the way a person would read it**: "Depends on: T-1 (Order pumps)", not `["3f2a…"]`. That text is what gets searched, what the semantic model reads, and what the AI receives.
- **Do not include internal identifiers** (UUIDs, hashes, colors, versions): they only add noise to the search.
- **Ignore deleted records** if the app keeps them (e.g. records marked `deleted: true`).
- **`detect` must be strict**: if it recognizes files that do not belong to the app, the other JSON files will no longer be read as generic JSON.
- **The app's internal files**: folder walking skips `_*.json`, `*.lock`, `desktop.ini` and `Thumbs.db`. If your app uses others, add them to `BOOKKEEPING` in `src/storage/fs.js`.
- **Shared folder**: if several people write to the folder, the app must only read it. Detection is in `looksShared` (`src/storage/fs.js`): today it looks for `_version.json` or `.lock` files. Add your app's signals.
- **Test it**: add made-up data to `tests/make_fixtures.py` and checks to a test (see `tests/test_shared.py`).
