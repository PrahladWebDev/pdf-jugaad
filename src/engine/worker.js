// Runs all PDF work off the main thread. Messages: { id, name, args } -> { id, value | error }.
import { env } from './env.js';
import { load } from './core.js';
import { openRaw, renderPage, withDoc, withPage, pageInfo } from './pdfium.js';
import { readPage, readAll, search, linesOf } from './text.js';
import { viewSize } from '../lib/geometry.js';
import * as P from './pages.js';
import * as St from './stamps.js';
import * as M from './marks.js';
import * as D from './document.js';
import * as E from './edit.js';
import * as F from './forms.js';
import * as X from './export.js';
import * as Pr from './protect.js';
import { compare } from './compare.js';

const sizeOf = (m, d, i) => { try { return withPage(m, d, i, (p) => { const info = pageInfo(m, p), [w, h] = viewSize(info); return { info, w, h }; }); } catch { return { info: { box: [0, 0, 595, 842], rot: 0 }, w: 595, h: 842, broken: true }; } };
const views = new Map(); // key -> open document, for fast redraws
const open = async (key, bytes) => { if (!views.has(key)) { views.set(key, await openRaw(bytes)); if (views.size > 6) { const k = views.keys().next().value; views.get(k).close(); views.delete(k); } } return views.get(key); };

const ops = {
  // the viewer
  'view.open': async (key, bytes) => { await open(key, bytes); },
  'view.render': (key, i, scale) => { const v = views.get(key); if (!v) return null; const { w, h, data } = renderPage(v.m, v.doc, i, scale); const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c.transferToImageBitmap(); },
  'view.check': async (bytes) => { (await load(bytes)).getPages(); },
  'view.words': (key, i) => { const v = views.get(key); return v ? readPage(v.m, v.doc, i).words.map((w) => ({ t: w.t, v: w.v, glue: w.glue, dir: w.dir })) : []; },
  summary: async (bytes) => {
    const pages = await withDoc(bytes, (m, d) => Array.from({ length: m.FPDF_GetPageCount(d) }, (_, i) => { const { info, w, h, broken } = sizeOf(m, d, i); return { info, w, h, broken }; }));
    const doc = await load(bytes);
    const safe = (fn, or) => { try { return fn(); } catch { return or; } };
    return { pages, marks: safe(() => M.readMarks(doc), []), fields: safe(() => F.readFields(doc), []), outline: safe(() => D.readOutline(doc), []), labels: safe(() => P.readLabels(doc, pages.length), null), info: safe(() => D.readInfo(doc), {}), links: await E.readLinks(doc).catch(() => []), files: safe(() => D.readAttachments(doc).map((f) => ({ name: f.name, size: f.bytes.length })), []) };
  },
  search: (bytes, q, o) => withDoc(bytes, async (m, d) => search(await readAll(m, d), q, o)),
  pageImage: (bytes, i, dpi, type = 'image/png') => withDoc(bytes, async (m, d) => {
    const pic = renderPage(m, d, i, dpi / 72), { w, h } = pic;
    return { ...(await env.encode(pic, type, 0.9)), w, h, dpi: (w / sizeOf(m, d, i).w) * 72 }; // very large pages are drawn at less than the dpi asked for
  }),
  plainText: (bytes, i) => withDoc(bytes, (m, d) => linesOf(readPage(m, d, i).words).map((l) => l.text).join('\n')),
  attachment: async (bytes, i) => D.readAttachments(await load(bytes))[i],
  figures: async (bytes) => D.readFigures(await load(bytes)).map(({ page, alt }) => ({ page, alt })),
  zip: (files) => P.zip(files),
  csv: (rows) => X.toCsv(rows),

  'pages.rotate': P.rotate, 'pages.delete': P.remove, 'pages.keep': P.keep, 'pages.order': P.order, 'pages.move': P.move, 'pages.reverse': P.reverse, 'pages.duplicate': P.duplicate, 'pages.blank': P.blank, 'pages.insert': P.insert,
  'pages.crop': P.crop, 'pages.uncrop': P.uncrop, 'pages.resize': P.resize, 'pages.impose': P.impose, 'pages.labels': P.labels, 'pages.split': P.split, 'pages.merge': P.merge,
  'pages.extract': async (b, { pages }) => { const { parsePages } = await import('./core.js'); return P.extract(b, parsePages(pages, (await load(b)).getPageCount())); },
  'new.images': P.fromImages, 'new.idcard': P.idCard, 'new.text': P.fromText, 'new.blank': P.blankFile,
  'stamp.numbers': St.numbers, 'stamp.header': St.header, 'stamp.bates': St.bates, 'stamp.watermark': St.watermark, 'stamp.background': St.background, 'stamp.marks': St.printMarks, 'stamp.remove': St.unstamp, 'edit.place': St.place,
  'mark.add': M.add, 'mark.update': M.update, 'mark.reply': M.reply, 'mark.delete': M.remove, 'mark.clear': M.clear, 'mark.flatten': M.flatten, 'mark.word': M.highlightWord,
  'edit.targets': E.targets, 'edit.text': E.setText, 'edit.replace': E.replaceAll, 'edit.object': E.object, 'link.add': E.link, 'link.auto': E.autoLinks, 'link.clear': E.clearLinks,
  'doc.outline': D.outline, 'doc.autoOutline': D.autoOutline, 'doc.info': D.info, 'doc.lang': D.lang, 'doc.attach': D.attach, 'doc.detach': D.detach, 'doc.compress': D.compress, 'doc.compressTo': D.compressTo, 'doc.repair': D.repair,
  'doc.tag': D.tag, 'doc.alt': D.alt, 'doc.clean': D.cleanScan, 'doc.ocrApply': D.ocrApply, 'doc.ocrPlan': D.ocrPlan, 'doc.scans': D.pagesWithoutText, 'doc.check': D.check, 'doc.stats': D.stats, 'doc.corners': D.corners,
  'form.fill': F.fill, 'form.clear': F.clear, 'form.flatten': F.flatten, 'form.detect': F.detect, 'form.add': F.add, 'form.props': F.props, 'form.delete': F.remove, 'form.tab': F.tabOrder, 'doc.tips': F.tips, 'form.mailMerge': F.mailMerge,
  'redact.find': Pr.markMatches, 'redact.apply': Pr.applyRedactions, 'redact.fake': Pr.fakeRedactions, 'redact.covers': Pr.coversToMarks, 'protect.hidden': Pr.hidden, 'protect.clean': Pr.cleanHidden, 'protect.unlock': Pr.unlock, 'protect.encrypt': Pr.encrypt, 'protect.sign': Pr.certSign,
  compare,
  'export.docx': X.docx, 'export.xlsx': X.xlsx, 'export.pptx': X.pptx, 'export.md': X.md, 'export.txt': X.txt, 'export.html': X.html, 'export.csv': X.csv, 'export.pics': X.pics, reader: X.reader,
};

const buffers = (v, out = new Set()) => { if (v instanceof Uint8Array) out.add(v.buffer); else if (typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap) out.add(v); else if (Array.isArray(v)) v.forEach((x) => buffers(x, out)); else if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach((x) => buffers(x, out)); return out; };
self.onmessage = async ({ data: { id, name, args } }) => {
  env.progress = (p) => self.postMessage({ id, progress: p });
  try {
    if (!ops[name]) throw new Error(`Unknown tool: ${name}`);
    const value = await ops[name](...args);
    self.postMessage({ id, value }, [...buffers(value)].filter((b) => !(b instanceof ArrayBuffer) || !args.some((a) => a instanceof Uint8Array && a.buffer === b)));
  } catch (e) { self.postMessage({ id, error: { name: e?.name, message: e?.message || String(e) }, crashed: e instanceof WebAssembly.RuntimeError }); }
};
