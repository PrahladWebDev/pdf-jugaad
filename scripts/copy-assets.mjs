// Copies the WebAssembly files, OCR data and fonts out of node_modules into
// public/assets, so the built site serves everything from your own domain.
import { cpSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (...p) => join(root, 'node_modules', ...p);
const out = join(root, 'public', 'assets');
mkdirSync(join(out, 'tess'), { recursive: true });

const files = [
  [nm('@embedpdf/pdfium/dist/pdfium.wasm'), 'pdfium.wasm'],
  [nm('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'), 'qpdf.wasm'],
  [nm('@expo-google-fonts/mukta/400Regular/Mukta_400Regular.ttf'), 'mukta.ttf'],
  [nm('@expo-google-fonts/mukta/700Bold/Mukta_700Bold.ttf'), 'mukta-bold.ttf'],
  [nm('libheif-js/libheif-wasm/libheif-bundle.js'), 'libheif-bundle.js'],
  [nm('tesseract.js/dist/worker.min.js'), 'tess/worker.min.js'],
  [nm('tesseract.js-core/tesseract-core-lstm.wasm.js'), 'tess/tesseract-core-lstm.wasm.js'],
  [nm('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), 'tess/tesseract-core-simd-lstm.wasm.js'],
  [nm('tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js'), 'tess/tesseract-core-relaxedsimd-lstm.wasm.js'],
  // Still gzipped, but without .gz in the name: some servers add Content-Encoding to .gz files, which would unpack them twice.
  [nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), 'tess/eng.traineddata'],
  [nm('@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz'), 'tess/hin.traineddata'],
];
for (const [from, to] of files) cpSync(from, join(out, to));

// Third-party licences travel with the site.
const libs = {
  'PDFium WebAssembly build (EmbedPDF)': '@embedpdf/pdfium', 'pdf-lib (Cantoo fork)': '@cantoo/pdf-lib',
  'qpdf WebAssembly build': '@neslinesli93/qpdf-wasm', 'Tesseract.js': 'tesseract.js',
  'Tesseract.js core': 'tesseract.js-core', fflate: 'fflate', 'Forge (used under BSD-3-Clause)': 'node-forge',
  fontkit: 'fontkit', Vue: 'vue', 'Phosphor Icons': '@phosphor-icons/vue',
  'libheif / libde265 (LGPL-3.0, unmodified, separate file)': 'libheif-js',
  'Anek Devanagari font': '@fontsource-variable/anek-devanagari', 'Mukta font': '@expo-google-fonts/mukta', 'Yatra One font': '@fontsource/yatra-one',
};
let text = 'PDF Jugaad is built with these open-source components.\nPDFium, qpdf and Tesseract are licensed under Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0\n';
for (const [name, dir] of Object.entries(libs)) {
  const pkg = JSON.parse(readFileSync(nm(dir, 'package.json'), 'utf8'));
  const file = ['LICENSE_FONT', 'LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((f) => nm(dir, f)).find(existsSync);
  text += `\n${'='.repeat(70)}\n${name} ${pkg.version}\n${'='.repeat(70)}\n${file ? readFileSync(file, 'utf8') : `Licence: ${pkg.license}`}\n`;
}
writeFileSync(join(root, 'public', 'licences.txt'), text);
console.log('Assets copied to public/assets');
