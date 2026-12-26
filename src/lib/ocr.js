import { call } from './engine.js';
import { newWords } from './geometry.js';

const base = new URL(`${import.meta.env.BASE_URL}assets/tess/`, location.href).href;

// `plan` comes from doc.ocrPlan. -> [{ page, whole, words: [{ t, v }] }]
export async function recognise(bytes, plan, langs, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const total = plan.reduce((s, x) => s + x.areas.length, 0);
  let at = 0;
  const w = await new Promise((resolve, reject) => {
    createWorker(langs, 1, { langPath: base.replace(/\/$/, ''), errorHandler: () => reject(new Error('The text reader could not start. Reload the page and try again.')), workerPath: `${base}worker.min.js`, corePath: base.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', gzip: false, logger: (m) => { if (m.status === 'recognizing text') onProgress?.((at + m.progress) / total); } }).then(resolve, reject);
  });
  try {
    const out = [];
    for (const { page, whole, areas, taken } of plan) {
      const img = await call('pageImage', bytes, page, 220), k = img.dpi / 72, png = new Blob([img.bytes], { type: 'image/png' }), found = [];
      for (const a of areas) {
        const left = Math.floor(a[0] * k), top = Math.floor(a[1] * k), rectangle = { left, top, width: Math.min(img.w, Math.ceil(a[2] * k)) - left, height: Math.min(img.h, Math.ceil(a[3] * k)) - top };
        const { data: d } = await w.recognize(png, whole ? {} : { rectangle }, { blocks: true, text: false });
        for (const b of d.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const x of l.words) if (x.text.trim() && x.confidence > 25) found.push({ t: x.text.trim(), v: [x.bbox.x0 / k, x.bbox.y0 / k, x.bbox.x1 / k, x.bbox.y1 / k] });
        at++;
      }
      out.push({ page, whole, words: newWords(found, taken) });
    }
    return out;
  } finally { await w.terminate(); }
}
