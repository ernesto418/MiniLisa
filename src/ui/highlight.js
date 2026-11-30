// Highlighting of matched words and choice of the snippet shown in each result.
import { WORD_RE, normalize } from '../algorithms/analyzer.js';

// ---------------- highlighting ----------------
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function highlight(text, variants) {
  if (!variants || !variants.size) return esc(text);
  let out = ''; let last = 0;
  for (const m of text.matchAll(WORD_RE)) {
    if (variants.has(normalize(m[0]))) { out += esc(text.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; last = m.index + m[0].length; }
  }
  return out + esc(text.slice(last));
}

function bestSnippet(text, variants, size = 320) {
  if (text.length <= size) return text;
  if (!variants || !variants.size) return text.slice(0, size).replace(/\s\S*$/, '') + ' …';
  const pos = [];
  for (const m of text.matchAll(WORD_RE)) if (variants.has(normalize(m[0]))) pos.push(m.index);
  if (!pos.length) return text.slice(0, size).replace(/\s\S*$/, '') + ' …';
  let best = pos[0], bestN = 0;
  for (const p of pos) { const n = pos.filter((q) => q >= p && q < p + size * 0.8).length; if (n > bestN) { bestN = n; best = p; } }
  let start = Math.max(0, best - 80); start = start ? text.indexOf(' ', start) + 1 : 0;
  let s = text.slice(start, start + size).replace(/\s\S*$/, '');
  return (start ? '… ' : '') + s + (start + size < text.length ? ' …' : '');
}

export { esc, highlight, bestSnippet };
