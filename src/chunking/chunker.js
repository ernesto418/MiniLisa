// Chunker: splits documents into fragments (~1000 chars, overlap) and keeps records atomic.

// ---------------- chunking ----------------
const TARGET = 1000, MAX = 1500, OVERLAP = 180;

function splitLong(p) {
  if (p.length <= MAX) return [p];
  const out = []; const sents = p.match(/[^.!?\n]+[.!?]*\s*/g) || [p];
  let cur = '';
  for (let s of sents) {
    while (s.length > MAX) { const cut = s.lastIndexOf(' ', MAX) > MAX / 2 ? s.lastIndexOf(' ', MAX) : MAX; out.push((cur + s.slice(0, cut)).trim()); cur = ''; s = s.slice(cut); }
    if ((cur + s).length > TARGET && cur) { out.push(cur.trim()); cur = ''; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function tail(text) {
  if (text.length <= OVERLAP) return text;
  const t = text.slice(-OVERLAP); const i = t.search(/[.!?\n]\s/);
  return (i >= 0 && i < OVERLAP - 40 ? t.slice(i + 2) : t.slice(t.indexOf(' ') + 1)).trim();
}

function chunkSections(sections) {
  const chunks = [];
  let carryHeading = '', carryLoc = '';
  for (const sec0 of sections) {
    const sec = { ...sec0 };
    let text = sec.text;
    if (sec.atomic) {
      // one record = one result (requirements, JSON records): never merged with neighbours
      if (carryHeading) { chunks.push({ loc: carryLoc, text: carryHeading }); carryHeading = ''; carryLoc = ''; }
      for (const t of (text.length > MAX ? splitLong(text) : [text])) chunks.push({ loc: sec.loc, text: t });
      continue;
    }
    if (carryHeading) { text = carryHeading + '\n' + text; if (carryLoc && sec.loc && carryLoc !== sec.loc) sec.loc = (carryLoc.length > 50 ? carryLoc.slice(0, 48) + '…' : carryLoc) + ' · ' + sec.loc; else sec.loc ||= carryLoc; carryHeading = ''; carryLoc = ''; }
    if (text.length < 120 && sections.length > 1 && sec0 !== sections[sections.length - 1]) { carryHeading = text; carryLoc = sec.loc; continue; }
    const paras = text.split(/\n+/).map((p) => p.trim()).filter(Boolean).flatMap(splitLong);
    let cur = '';
    for (const p of paras) {
      if (cur && cur.length + p.length + 1 > TARGET) {
        chunks.push({ loc: sec.loc, text: cur });
        cur = tail(cur) + '\n';
      }
      cur += (cur && !cur.endsWith('\n') ? '\n' : '') + p;
    }
    if (cur.trim()) chunks.push({ loc: sec.loc, text: cur.trim() });
  }
  if (carryHeading) chunks.push({ loc: carryLoc, text: carryHeading });
  return chunks;
}

export { TARGET, MAX, OVERLAP, splitLong, tail, chunkSections };
