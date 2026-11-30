// Vector (semantic) search: exact cosine similarity over all stored vectors.

// ---------------- vectors ----------------
// q: normalised query vector; vectors[i]: normalised Float32Array or null (not computed yet).
// allowed: optional Uint8Array mask (1 = chunk may be returned). Returns [[index, similarity], …], best first.
function vectorSearch(q, vectors, allowed = null, topK = 60) {
  const scores = []; const dims = q.length;
  for (let i = 0; i < vectors.length; i++) {
    const v = vectors[i];
    if (!v || (allowed && !allowed[i])) continue;
    let s = 0;
    for (let d = 0; d < dims; d++) s += q[d] * v[d];
    scores.push([i, s]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  return scores.slice(0, topK);
}

export { vectorSearch };
