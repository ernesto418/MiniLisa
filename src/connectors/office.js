// Connector: Word (.docx), PowerPoint (.pptx), Excel (.xlsx), OpenDocument (.odt).
import { readZip } from './zip.js';

// ---------- Office ----------
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');

const localName = (el) => el.localName || el.tagName.split(':').pop();

async function docxToSections(buf) {
  const zip = await readZip(buf);
  const docXml = await zip.text('word/document.xml');
  if (!docXml) throw new Error('documento Word sin contenido');
  const doc = xml(docXml);
  let title = '';
  const core = await zip.text('docProps/core.xml');
  if (core) title = (xml(core).getElementsByTagName('dc:title')[0]?.textContent || '').trim();
  // style id -> name, to recognise headings in any language
  const styleNames = {};
  const stylesXml = await zip.text('word/styles.xml');
  if (stylesXml) {
    for (const st of xml(stylesXml).getElementsByTagName('w:style')) {
      const id = st.getAttribute('w:styleId'); const nm = st.getElementsByTagName('w:name')[0]?.getAttribute('w:val') || '';
      const lvl = st.getElementsByTagName('w:outlineLvl')[0]?.getAttribute('w:val');
      styleNames[id] = { name: nm, outline: lvl != null ? +lvl : null };
    }
  }
  const isHeading = (p) => {
    const pPr = p.getElementsByTagName('w:pPr')[0];
    if (!pPr) return false;
    const lvl = pPr.getElementsByTagName('w:outlineLvl')[0];
    if (lvl && +lvl.getAttribute('w:val') <= 2) return true;
    const sid = pPr.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || '';
    const st = styleNames[sid] || {};
    if (st.outline != null && st.outline <= 2) return true;
    return /^(heading ?[1-3]|title|titulo|título|titel|überschrift ?[1-3]|titre ?[1-3]?|kop ?[1-3])$/i.test(st.name || sid) || /^(Heading[1-3]|Title|Titel|berschrift[1-3])$/i.test(sid);
  };
  const sections = []; let cur = { loc: '', text: '' };
  const body = doc.getElementsByTagName('w:body')[0] || doc.documentElement;
  for (const p of body.getElementsByTagName('w:p')) {
    let t = '';
    for (const el of p.getElementsByTagName('*')) {
      const ln = localName(el);
      if (ln === 't') t += el.textContent;
      else if (ln === 'tab') t += '\t';
      else if (ln === 'br' || ln === 'cr') t += '\n';
    }
    const inCell = p.parentNode && localName(p.parentNode) === 'tc';
    if (isHeading(p) && t.trim()) {
      if (cur.text.trim()) sections.push(cur);
      cur = { loc: t.trim(), text: t.trim() + '\n' };
    } else cur.text += t + (inCell ? ' | ' : '\n');
  }
  if (cur.text.trim()) sections.push(cur);
  return { title, sections };
}

async function pptxToSections(buf) {
  const zip = await readZip(buf);
  const num = (n) => +(/(\d+)\.xml$/.exec(n) || [0, 0])[1];
  const slides = zip.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  const textOf = (d) => [...d.getElementsByTagName('a:p')].map((p) => [...p.getElementsByTagName('a:t')].map((t) => t.textContent).join('')).filter(Boolean).join('\n');
  const sections = [];
  for (const s of slides) {
    let text = textOf(xml(await zip.text(s)));
    const notes = await zip.text(`ppt/notesSlides/notesSlide${num(s)}.xml`);
    if (notes) { const nt = textOf(xml(notes)).replace(/^\d+$/m, '').trim(); if (nt) text += '\nNotas: ' + nt; }
    sections.push({ loc: `Diapositiva ${num(s)}`, text });
  }
  return { sections };
}

async function xlsxToSections(buf) {
  const zip = await readZip(buf);
  const shared = [];
  const ss = await zip.text('xl/sharedStrings.xml');
  if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  const wb = xml((await zip.text('xl/workbook.xml')) || '<x/>');
  const rels = xml((await zip.text('xl/_rels/workbook.xml.rels')) || '<x/>');
  const relMap = {};
  for (const r of rels.getElementsByTagName('Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  const sheets = [...wb.getElementsByTagName('sheet')].map((s) => {
    const rid = s.getAttribute('r:id') || [...s.attributes].find((a) => a.name.endsWith(':id'))?.value;
    let target = relMap[rid] || '';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    return { name: s.getAttribute('name'), path: target };
  });
  const sections = [];
  for (const sh of sheets) {
    const sx = await zip.text(sh.path); if (!sx) continue;
    const lines = [];
    for (const row of xml(sx).getElementsByTagName('row')) {
      const vals = [];
      for (const c of row.getElementsByTagName('c')) {
        const t = c.getAttribute('t'); let v = '';
        if (t === 's') v = shared[+(c.getElementsByTagName('v')[0]?.textContent || -1)] ?? '';
        else if (t === 'inlineStr') v = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else v = c.getElementsByTagName('v')[0]?.textContent || '';
        if (v !== '') vals.push(v);
      }
      if (vals.length) lines.push(vals.join(' | '));
    }
    sections.push({ loc: `Hoja ${sh.name}`, text: lines.join('\n') });
  }
  return { sections };
}

async function odtToSections(buf) {
  const zip = await readZip(buf);
  const doc = xml((await zip.text('content.xml')) || '<x/>');
  const sections = []; let cur = { loc: '', text: '' };
  for (const el of doc.getElementsByTagName('*')) {
    if (el.tagName === 'text:h') { const h = el.textContent.trim(); if (h) { if (cur.text.trim()) sections.push(cur); cur = { loc: h, text: h + '\n' }; } }
    else if (el.tagName === 'text:p') cur.text += el.textContent + '\n';
  }
  if (cur.text.trim()) sections.push(cur);
  return { sections };
}

export { xml, localName, docxToSections, pptxToSections, xlsxToSections, odtToSections };
