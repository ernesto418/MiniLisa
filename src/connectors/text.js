// Connector: plain text, Markdown, CSV/TSV, logs.

// ---------- text ----------
function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function textToSections(text, ext) {
  if (ext === 'md' || ext === 'markdown') {
    const sections = []; let cur = { loc: '', text: '' };
    for (const line of text.split(/\r?\n/)) {
      const h = /^#{1,3}\s+(.*)$/.exec(line);
      if (h) { if (cur.text.trim()) sections.push(cur); cur = { loc: h[1], text: '' }; } else cur.text += line + '\n';
    }
    if (cur.text.trim()) sections.push(cur);
    return { sections };
  }
  if (ext === 'csv' || ext === 'tsv') text = text.replace(/[;\t]/g, ' | ');
  return { sections: [{ loc: '', text: text.replace(/\r\n?/g, '\n') }] };
}

export { decodeText, textToSections };
