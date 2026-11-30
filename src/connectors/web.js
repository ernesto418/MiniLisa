// Connector: HTML and MHT/MHTML (OneNote web export).
import { binaryToBytes, bytesToBinary } from './bytes.js';
import { decodeText } from './text.js';

// ---------- HTML / MHT ----------
const BLOCK = new Set(['P', 'DIV', 'LI', 'TR', 'TABLE', 'UL', 'OL', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'HEADER', 'FOOTER', 'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'HR', 'MAIN', 'ASIDE', 'NAV', 'ADDRESS', 'CAPTION']);

const HEAD = new Set(['H1', 'H2', 'H3', 'H4']);

function htmlToSections(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title = (doc.querySelector('title')?.textContent || '').trim();
  doc.querySelectorAll('script,style,noscript,template,head,svg,object').forEach((e) => e.remove());
  const sections = []; let cur = { loc: '', text: '' };
  const push = () => { if (cur.text.trim()) sections.push(cur); };
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { cur.text += n.data.replace(/\s+/g, ' '); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (HEAD.has(tag)) {
        const h = n.textContent.replace(/\s+/g, ' ').trim();
        if (h) { push(); cur = { loc: h, text: h + '\n' }; }
        continue;
      }
      if (tag === 'BR') { cur.text += '\n'; continue; }
      if (tag === 'TD' || tag === 'TH') { walk(n); cur.text += ' | '; continue; }
      if (tag === 'IMG') { const alt = n.getAttribute('alt'); if (alt && alt.length > 3) cur.text += ' ' + alt + ' '; continue; }
      const block = BLOCK.has(tag);
      if (block) cur.text += '\n';
      walk(n);
      if (block) cur.text += '\n';
    }
  };
  if (doc.body) walk(doc.body);
  push();
  return { title, sections };
}

function decodeQP(s) {
  s = s.replace(/=\r?\n/g, '');
  return s.replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function mhtToSections(u8) {
  const raw = bytesToBinary(u8);
  const htmlParts = [];
  const parsePart = (part) => {
    const sep = part.search(/\r?\n\r?\n/);
    if (sep < 0) return;
    const headers = part.slice(0, sep);
    let body = part.slice(sep).replace(/^\r?\n\r?\n/, '');
    const h = (name) => { const m = new RegExp('^' + name + ':\\s*([^\\r\\n]*(?:\\r?\\n[ \\t][^\\r\\n]*)*)', 'im').exec(headers); return m ? m[1].replace(/\r?\n[ \t]/g, ' ') : ''; };
    const ctype = h('Content-Type');
    const boundary = /boundary="?([^";\s]+)"?/i.exec(ctype);
    if (/multipart\//i.test(ctype) && boundary) {
      for (const p of body.split('--' + boundary[1]).slice(1)) { if (!p.startsWith('--')) parsePart(p.replace(/^\r?\n/, '')); }
      return;
    }
    if (!/text\/html/i.test(ctype)) return;
    const enc = h('Content-Transfer-Encoding').toLowerCase();
    if (enc.includes('quoted-printable')) body = decodeQP(body);
    else if (enc.includes('base64')) { try { body = atob(body.replace(/\s+/g, '')); } catch { /* ignore */ } }
    const cs = (/charset="?([^";\s]+)"?/i.exec(ctype) || [])[1] || 'utf-8';
    let html;
    try { html = new TextDecoder(cs).decode(binaryToBytes(body)); } catch { html = new TextDecoder('utf-8').decode(binaryToBytes(body)); }
    htmlParts.push(html);
  };
  parsePart(raw);
  if (!htmlParts.length) return htmlToSections(decodeText(u8));
  let title = ''; const sections = [];
  for (const html of htmlParts) { const r = htmlToSections(html); title ||= r.title; sections.push(...r.sections); }
  return { title, sections };
}

export { BLOCK, HEAD, htmlToSections, decodeQP, mhtToSections };
