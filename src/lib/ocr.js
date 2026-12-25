import { call } from './engine.js';

const base = new URL(`${import.meta.env.BASE_URL}assets/tess/`, location.href).href;

// -> [{ page, words: [{ t, v }] }]
export async function recognise(bytes, pages, langs, onProgress) {
  const { createWorker } = await import('tesseract.js');
  let at = 0;
  const w = await new Promise((resolve, reject) => {
    createWorker(langs, 1, { langPath: base.replace(/\/$/, ''), errorHandler: () => reject(new Error('The text reader could not start. Reload the page and try again.')), workerPath: `${base}worker.min.js`, corePath: base.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', gzip: false, logger: (m) => { if (m.status === 'recognizing text') onProgress?.((at + m.progress) / pages.length); } }).then(resolve, reject);
  });
  try {
    const out = [];
    for (const page of pages) {
      const dpi = 220, img = await call('pageImage', bytes, page, dpi), k = 72 / dpi;
      const { data: d } = await w.recognize(new Blob([img.bytes], { type: 'image/png' }), {}, { blocks: true, text: false });
      const words = (d.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).filter((x) => x.text.trim() && x.confidence > 25).map((x) => ({ t: x.text.trim(), v: [x.bbox.x0 * k, x.bbox.y0 * k, x.bbox.x1 * k, x.bbox.y1 * k] }));
      out.push({ page, words });
      at++;
    }
    return out;
  } finally { await w.terminate(); }
}
