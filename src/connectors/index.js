// Connector registry: file → text. This is the only part of the search engine that knows about file formats.
//
// Contract of a connector:
//   { id, label, extensions: ['docx', …],
//     parse(file, ctx) → { title?, sections: [{ loc, text, atomic? }], deferred? } }
//       file   the File (Blob) to read
//       ctx    { path, ext, fallbackTitle }
//       loc    where in the document the text is ("Página 3", "Diapositiva 2", "Hoja Costes")
//       atomic true = this section is one record and must never be merged with its neighbours
//       deferred  { adapter, data }: the file is resolved later together with the other files of the
//                 same adapter (see ./json.js). Used when records reference each other across files.
//
// To support a new file format, write a connector and add it to CONNECTORS.
import { bytesToBinary } from './bytes.js';
import { jsonAdapter, jsonToSections } from './json.js';
import { docxToSections, odtToSections, pptxToSections, xlsxToSections } from './office.js';
import { pdfToSections } from './pdf.js';
import { rtfToText } from './rtf.js';
import { decodeText, textToSections } from './text.js';
import { htmlToSections, mhtToSections } from './web.js';

const bytes = async (f) => new Uint8Array(await f.arrayBuffer());

const CONNECTORS = [
  { id: 'text', label: 'Texto', extensions: ['txt', 'md', 'markdown', 'csv', 'log', 'tsv'], parse: async (f, c) => textToSections(decodeText(await bytes(f)), c.ext) },
  { id: 'html', label: 'Web', extensions: ['html', 'htm'], parse: async (f) => htmlToSections(decodeText(await bytes(f))) },
  { id: 'mht', label: 'Web (OneNote)', extensions: ['mht', 'mhtml'], parse: async (f) => mhtToSections(await bytes(f)) },
  { id: 'docx', label: 'Word', extensions: ['docx', 'docm'], parse: async (f) => docxToSections(await f.arrayBuffer()) },
  { id: 'pptx', label: 'PowerPoint', extensions: ['pptx'], parse: async (f) => pptxToSections(await f.arrayBuffer()) },
  { id: 'xlsx', label: 'Excel', extensions: ['xlsx', 'xlsm'], parse: async (f) => xlsxToSections(await f.arrayBuffer()) },
  { id: 'odt', label: 'OpenDocument', extensions: ['odt'], parse: async (f) => odtToSections(await f.arrayBuffer()) },
  { id: 'rtf', label: 'RTF', extensions: ['rtf'], parse: async (f) => ({ sections: [{ loc: '', text: rtfToText(bytesToBinary(await bytes(f))) }] }) },
  { id: 'pdf', label: 'PDF', extensions: ['pdf'], parse: async (f) => pdfToSections(await f.arrayBuffer()) },
  // crossFile: when one JSON file changes, all JSON files are read again so references between them stay correct
  { id: 'json', label: 'JSON', extensions: ['json'], crossFile: true, parse: async (f, c) => jsonToSections(decodeText(await bytes(f)), c.fallbackTitle) },
];

const BY_EXT = {};
for (const c of CONNECTORS) for (const e of c.extensions) BY_EXT[e] = c;

// extension → label shown to the user (also: "is this extension supported?")
const SUPPORTED = Object.fromEntries(Object.entries(BY_EXT).map(([e, c]) => [e, c.label]));
const CROSS_FILE_EXTS = new Set(CONNECTORS.filter((c) => c.crossFile).flatMap((c) => c.extensions));

const extOf = (name) => { const m = /\.([^.\/]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; };

const baseName = (path) => path.split('/').pop().replace(/\.[^.]+$/, '');

const clean = (s) => s.replace(/ /g, ' ').replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const cleanSections = (sections) => (sections || []).map((s) => ({ loc: clean(s.loc || '').slice(0, 120), text: clean(s.text || ''), atomic: !!s.atomic })).filter((s) => s.text);

async function parseFile(file, path) {
  const ext = extOf(path);
  const connector = BY_EXT[ext];
  if (!connector) throw new Error('tipo de archivo no soportado');
  const fallbackTitle = baseName(path);
  const r = await connector.parse(file, { path, ext, fallbackTitle });
  let title = clean(r.title || '').replace(/^Microsoft (Word|PowerPoint|Excel) - /i, '');
  if (!title || /^(untitled|sin t[ií]tulo|unbenannt|document\d*|documento\d*|presentation\d*|presentaci[oó]n\d*)$/i.test(title) || /\.(docx?|pdf|pptx?)$/i.test(title)) title = fallbackTitle;
  return { title, sections: cleanSections(r.sections), deferred: r.deferred || null };
}

// items: [{ path, deferred: { adapter, data } }] → Map(path → sections)
function finalizeDeferred(items) {
  const out = new Map(); const groups = {};
  for (const it of items) (groups[it.deferred.adapter] ||= []).push({ path: it.path, data: it.deferred.data });
  for (const [id, group] of Object.entries(groups)) {
    const adapter = jsonAdapter(id);
    if (!adapter) continue;
    for (const [p, sections] of adapter.finalize(group)) out.set(p, cleanSections(sections));
  }
  return out;
}

export { CONNECTORS, SUPPORTED, CROSS_FILE_EXTS, extOf, baseName, clean, parseFile, finalizeDeferred };
