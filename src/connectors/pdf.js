// Connector: PDF (text layer, via PDF.js). Scanned PDFs have no text layer.
import * as pdfjs from 'pdfjs-dist';

// The PDF.js worker is embedded in the page (a <script type="text/plain">) and started from a blob: URL,
// so nothing is fetched. If the worker cannot start, PDF.js falls back to the main thread.
function initPdfWorker(workerSource) {
  try { pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })); }
  catch (e) { console.warn(e); }
}

// ---------- PDF ----------
async function pdfToSections(buf) {
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, disableFontFace: true, isEvalSupported: false, stopAtErrors: false });
  const doc = await task.promise;
  const sections = [];
  let title = '';
  try { title = (await doc.getMetadata())?.info?.Title || ''; } catch { /* ignore */ }
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    let t = '';
    for (const it of tc.items) { if (!('str' in it)) continue; t += it.str; t += it.hasEOL ? '\n' : (it.str.endsWith(' ') ? '' : ' '); }
    sections.push({ loc: `Página ${p}`, text: t.replace(/ +/g, ' ') });
    page.cleanup();
  }
  try { await task.destroy(); } catch { /* ignore */ }
  return { title, sections };
}

export { initPdfWorker, pdfToSections };
