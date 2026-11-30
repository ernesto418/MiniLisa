// Connector: JSON. Files of a known app go to its adapter (if one is registered); any other JSON is flattened to "field: value" records.
import { UUIDISH, str } from './values.js';

// ---------- JSON ----------
// JSON recognised by an adapter is resolved later, together with the other files of that adapter.
// Any other JSON is flattened into "field: value" lines, one section per record.
// JSON adapters: apps that store their data as JSON with a known schema.
// An adapter turns the parsed JSON into records, and may resolve references between files.
// Contract:
//   { id, label,
//     detect(data, fileTitle) → boolean,              is this file one of mine?
//     read(data, fileTitle)   → { title, data },      keep what finalize needs
//     finalize(items)         → Map(path → sections)  items = [{ path, data }] of ALL files of this adapter }
// finalize() receives every file of the adapter in the folder, so links between files resolve.
// To support a new app, write an adapter (see the example in docs/CONNECTORS.md) and add it to JSON_ADAPTERS.
const JSON_ADAPTERS = [];

function jsonToSections(text, fileTitle) {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new Error('JSON no válido: ' + e.message); }
  for (const a of JSON_ADAPTERS) {
    if (a.detect(data, fileTitle)) { const r = a.read(data, fileTitle); return { title: r.title, sections: [], deferred: { adapter: a.id, data: r.data } }; }
  }
  return { title: fileTitle, sections: genericJson(data) };
}

const jsonAdapter = (id) => JSON_ADAPTERS.find((a) => a.id === id);

const LABEL_KEYS = ['title', 'name', 'titulo', 'título', 'nombre', 'titel', 'subject', 'asunto', 'label', 'id'];

function recordLabel(o) {
  for (const k of Object.keys(o)) if (LABEL_KEYS.includes(k.toLowerCase()) && str(o[k]).trim()) return str(o[k]).trim().slice(0, 80);
  return '';
}

function flatLines(v, path, out, depth) {
  if (out.length > 4000 || depth > 8) return;
  if (Array.isArray(v)) {
    if (v.every((x) => x == null || typeof x !== 'object')) { const vals = v.map(str).filter((x) => x && !UUIDISH.test(x)); if (vals.length) out.push(`${path}: ${vals.join(', ')}`); }
    else v.forEach((x, i) => flatLines(x, `${path}[${i + 1}]`, out, depth + 1));
    return;
  }
  if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) flatLines(x, path ? `${path} › ${k}` : k, out, depth + 1); return; }
  const val = str(v).trim();
  if (!val || UUIDISH.test(val)) return;
  out.push(path ? `${path}: ${val}` : val);
}

function genericJson(data) {
  const sections = [];
  const records = (list, prefix) => list.slice(0, 20000).forEach((o, i) => {
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      const lines = []; flatLines(o, '', lines, 0);
      if (lines.length) sections.push({ loc: (prefix ? prefix + ' › ' : '') + (recordLabel(o) || `#${i + 1}`), text: lines.join('\n'), atomic: true });
    } else { const lines = []; flatLines(o, prefix || '', lines, 0); if (lines.length) sections.push({ loc: prefix || '', text: lines.join('\n') }); }
  });
  if (Array.isArray(data)) { records(data, ''); return sections; }
  if (data && typeof data === 'object') {
    const head = [];
    for (const [k, v] of Object.entries(data)) {
      if (Array.isArray(v) && v.some((x) => x && typeof x === 'object' && !Array.isArray(x))) records(v, k);
      else flatLines(v, k, head, 1);
    }
    if (head.length) sections.unshift({ loc: '', text: head.join('\n') });
    return sections;
  }
  const v = str(data); return v ? [{ loc: '', text: v }] : [];
}

export { JSON_ADAPTERS, jsonAdapter, jsonToSections, genericJson };
