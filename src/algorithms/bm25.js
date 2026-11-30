// Inverted index + BM25 ranking, with prefix/infix matching and a multi-term bonus.
import { STOP, normalize, tokenize } from './analyzer.js';

// ---------------- keyword index (BM25) ----------------
class KeywordIndex {
  build(chunks, titleOf) {
    const post = new Map();
    const len = new Float32Array(chunks.length);
    let total = 0;
    chunks.forEach((c, i) => {
      const toks = tokenize((titleOf(c) || '') + ' ' + (c.l || '') + ' ' + c.x);
      len[i] = toks.length; total += toks.length;
      const tf = new Map();
      for (const t of toks) if (!STOP.has(t)) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, f] of tf) { let a = post.get(t); if (!a) post.set(t, (a = [])); a.push(i, f); }
    });
    this.post = post; this.len = len; this.N = chunks.length; this.avg = total / Math.max(1, chunks.length);
    this.vocab = [...post.keys()].sort();
  }

  // returns Map(chunkIdx -> {score, terms:Set(originalQueryTerm), variants:Set})
  search(query, { infix = true, allowed = null } = {}) {
    const res = new Map();
    if (!this.post || !this.N) return { hits: res, terms: [], phrases: [] };
    const phrases = [...query.matchAll(/"([^"]+)"/g)].map((m) => normalize(m[1]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean);
    let terms = [...new Set(tokenize(query))];
    const nonStop = terms.filter((t) => !STOP.has(t));
    if (nonStop.length) terms = nonStop;
    const k1 = 1.2, b = 0.75;
    for (const q of terms) {
      const variants = [];
      if (this.post.has(q)) variants.push([q, 1]);
      if (q.length >= 3) {
        let lo = 0, hi = this.vocab.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (this.vocab[m] < q) lo = m + 1; else hi = m; }
        for (let i = lo; i < this.vocab.length && this.vocab[i].startsWith(q) && variants.length < 80; i++) if (this.vocab[i] !== q) variants.push([this.vocab[i], 0.8]);
      }
      if (infix && q.length >= 4) {
        let n = 0;
        for (const v of this.vocab) { if (n > 60) break; if (v.length > q.length && !v.startsWith(q) && v.includes(q)) { variants.push([v, 0.55]); n++; } }
      }
      const best = new Map();
      for (const [v, w] of variants) {
        const a = this.post.get(v); const df = a.length / 2;
        const idf = Math.log(1 + (this.N - df + 0.5) / (df + 0.5));
        for (let j = 0; j < a.length; j += 2) {
          const i = a[j]; if (allowed && !allowed[i]) continue;
          const tf = a[j + 1];
          const s = w * idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * this.len[i] / this.avg));
          const cur = best.get(i);
          if (!cur) best.set(i, { s, vs: [v] }); else { if (s > cur.s) cur.s = s; cur.vs.push(v); }
        }
      }
      for (const [i, { s, vs }] of best) {
        let r = res.get(i); if (!r) res.set(i, (r = { score: 0, terms: new Set(), variants: new Set() }));
        r.score += s; r.terms.add(q); vs.forEach((v) => r.variants.add(v));
      }
    }
    // reward chunks that contain several of the query terms
    if (terms.length > 1) for (const r of res.values()) r.score *= 1 + 0.5 * (r.terms.size - 1) / (terms.length - 1);
    return { hits: res, terms, phrases };
  }
}

function applyPhrases(hits, phrases, chunks) {
  if (!phrases.length) return hits;
  for (const [i, r] of hits) {
    const t = normalize(chunks[i].x).replace(/[^\p{L}\p{N}]+/gu, ' ');
    if (!phrases.every((p) => t.includes(p))) hits.delete(i); else r.score *= 1.5;
  }
  return hits;
}

export { KeywordIndex, applyPhrases };
