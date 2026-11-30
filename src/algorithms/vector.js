// Vector (semantic) search: exact cosine similarity over all stored vectors.

// ---------------- vectors ----------------
function vectorSearch(q, vecs, has, dims, allowed, topK = 60) {
  const n = has.length; const scores = [];
  for (let i = 0; i < n; i++) {
    if (!has[i] || (allowed && !allowed[i])) continue;
    let s = 0; const o = i * dims;
    for (let d = 0; d < dims; d++) s += q[d] * vecs[o + d];
    scores.push([i, s]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  return scores.slice(0, topK);
}

export { vectorSearch };
