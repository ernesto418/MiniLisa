// Checks that the model files are in models/ and whether they are the versions the tests were run with (SHA-256).
// Fails only if a required file is missing.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const EXPECTED = {
  'busqueda/model_quantized.onnx': 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
  'ia/Qwen3-0.6B-Q4_K_M.gguf': 'ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a',
};
const REQUIRED = ['busqueda/model_quantized.onnx', 'busqueda/tokenizer.json', 'busqueda/tokenizer_config.json', 'busqueda/config.json'];

let bad = 0;
for (const rel of new Set([...REQUIRED, ...Object.keys(EXPECTED)])) {
  const p = path.join(root, 'models', rel);
  if (!fs.existsSync(p)) { console.log(`✗ ${rel}: missing${rel.startsWith('ia/') ? ' (optional: only needed for AI answers)' : ''}`); if (!rel.startsWith('ia/')) bad++; continue; }
  if (!EXPECTED[rel]) { console.log(`✓ ${rel}`); continue; }
  const h = crypto.createHash('sha256');
  await new Promise((res, rej) => fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', res).on('error', rej));
  const ok = h.digest('hex') === EXPECTED[rel];
  // a different file can still be a valid model; it is just not the one the tests were run with
  console.log(`${ok ? '✓' : '⚠'} ${rel}${ok ? ' (tested version)' : ': not the tested version (SHA-256 differs). It may still work; run the tests.'}`);
}
process.exit(bad ? 1 : 0);
