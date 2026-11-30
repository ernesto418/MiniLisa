// Hybrid search: Reciprocal Rank Fusion (RRF) of the lexical and the vector result lists.

// ---------------- fusion ----------------
function fuse(kwHits, semHits, limit = 40) {
  const K = 60; const out = new Map();
  const kwList = [...kwHits.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, 150);
  kwList.forEach(([i, r], rank) => out.set(i, { i, rrf: 1 / (K + rank), kw: r, kwRank: rank + 1 }));
  const top = semHits.length ? semHits[0][1] : 0;
  semHits.forEach(([i, s], rank) => {
    // ignore semantic hits that are far below the best one (likely unrelated)
    if (s < top - 0.08) return;
    let o = out.get(i); if (!o) out.set(i, (o = { i, rrf: 0 }));
    o.rrf += 1 / (K + rank); o.sem = s; o.semRank = rank + 1;
  });
  return [...out.values()].sort((a, b) => b.rrf - a.rrf).slice(0, limit);
}

export { fuse };
