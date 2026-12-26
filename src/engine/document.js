import { change, load, save, create, parsePages, infoOf, Ink, N, S, get, name, num, nums, str, streamBytes, annotsOf, PDFArray, PDFDict, PDFRef, PDFStream, PDFRawStream, PDFName } from './core.js';
import { withDoc, withPage, renderPage, eachObject, objBounds, TYPE, saveRaw, openRaw, pageInfo } from './pdfium.js';
import { readAll, linesOf, blocksOf, headingScale, readPage } from './text.js';
import { viewSize, uprightMatrix, hit, inside, rectToView, union } from '../lib/geometry.js';
import { qpdf, tidy } from './qpdf.js';
import { env } from './env.js';

/* ---------- bookmarks ---------- */
export function readOutline(doc) {
  const index = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  const named = (key) => {
    const d = get(get(doc.catalog, 'Dests'), key);
    if (d) return d instanceof PDFDict ? get(d, 'D') : d;
    const walk = (node) => {
      if (!(node instanceof PDFDict)) return null;
      const ns = get(node, 'Names'), kids = get(node, 'Kids');
      if (ns instanceof PDFArray) for (let i = 0; i + 1 < ns.size(); i += 2) if (str(ns.lookup(i)) === key) { const v = ns.lookup(i + 1); return v instanceof PDFDict ? get(v, 'D') : v; }
      if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) { const r = walk(kids.lookup(i)); if (r) return r; }
      return null;
    };
    return walk(get(get(doc.catalog, 'Names'), 'Dests'));
  };
  const seen = new Set();
  const list = (dict) => {
    const out = [];
    let ref = dict?.get(N('First'));
    while (ref instanceof PDFRef && !seen.has(ref.toString())) {
      seen.add(ref.toString());
      const it = doc.context.lookup(ref);
      if (!(it instanceof PDFDict)) break;
      const act = get(it, 'A');
      let dest = get(it, 'Dest') ?? (name(get(act, 'S')) === 'GoTo' ? get(act, 'D') : null);
      if (dest && !(dest instanceof PDFArray)) dest = named(str(dest) ?? name(dest));
      const p = dest instanceof PDFArray ? dest.get(0) : null;
      out.push({ title: str(get(it, 'Title')) || 'Untitled', page: p instanceof PDFRef ? index.get(p.toString()) ?? null : num(p) ?? null, kids: list(it) });
      ref = it.get(N('Next'));
    }
    return out;
  };
  return list(get(doc.catalog, 'Outlines'));
}
export function writeOutline(doc, items) {
  const ctx = doc.context, pages = doc.getPages();
  if (!items?.length) { doc.catalog.delete(N('Outlines')); return; }
  const root = ctx.nextRef();
  const make = (list, parent) => {
    const refs = list.map(() => ctx.nextRef());
    let total = 0;
    list.forEach((it, i) => {
      const d = ctx.obj({ Parent: parent });
      d.set(N('Title'), S(it.title));
      if (it.page != null && pages[it.page]) d.set(N('Dest'), ctx.obj([pages[it.page].ref, 'XYZ', null, null, null]));
      if (i) d.set(N('Prev'), refs[i - 1]);
      if (i < list.length - 1) d.set(N('Next'), refs[i + 1]);
      if (it.kids?.length) { const k = make(it.kids, refs[i]); d.set(N('First'), k.first); d.set(N('Last'), k.last); d.set(N('Count'), ctx.obj(k.total)); total += k.total; }
      ctx.assign(refs[i], d);
      total++;
    });
    return { first: refs[0], last: refs.at(-1), total };
  };
  const t = make(items, root);
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: t.first, Last: t.last, Count: t.total }));
  doc.catalog.set(N('Outlines'), root);
  if (!get(doc.catalog, 'PageMode')) doc.catalog.set(N('PageMode'), N('UseOutlines'));
}
export const outline = async (bytes, { list }) => (await change(bytes, (doc) => writeOutline(doc, list))).bytes;
export const autoOutline = async (bytes) => {
  const found = await withDoc(bytes, async (m, d) => {
    const pages = await readAll(m, d), level = headingScale(pages), out = [];
    pages.forEach((p, i) => blocksOf(linesOf(p.words)).sort((a, b) => a.v[1] - b.v[1]).forEach((b) => { const l = level(b); if (l) out.push({ title: b.text.slice(0, 120), page: i, l, kids: [] }); }));
    return out;
  });
  if (!found.length) throw new Error('No headings stood out from the body text.');
  const top = [], stack = [];
  for (const h of found) { while (stack.length && stack.at(-1).l >= h.l) stack.pop(); (stack.at(-1)?.kids || top).push(h); stack.push(h); }
  return outline(bytes, { list: top });
};

/* ---------- properties and attachments ---------- */
const KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer'];
export function readInfo(doc) {
  const d = doc.context.lookup(doc.context.trailerInfo.Info), out = {};
  for (const k of [...KEYS, 'CreationDate', 'ModDate']) out[k] = d instanceof PDFDict ? str(get(d, k)) || '' : '';
  return out;
}
export const info = async (bytes, a) => (await change(bytes, (doc) => {
  let d = doc.context.lookup(doc.context.trailerInfo.Info);
  if (!(d instanceof PDFDict)) { d = doc.context.obj({}); doc.context.trailerInfo.Info = doc.context.register(d); }
  for (const k of KEYS) if (a[k] != null) { if (a[k]) d.set(N(k), S(a[k])); else d.delete(N(k)); }
  doc.catalog.delete(N('Metadata')); // an old XMP block would contradict the new values
  if (a.Title) { let v = get(doc.catalog, 'ViewerPreferences'); if (!(v instanceof PDFDict)) { v = doc.context.obj({}); doc.catalog.set(N('ViewerPreferences'), v); } v.set(N('DisplayDocTitle'), doc.context.obj(true)); }
})).bytes;
export const lang = async (bytes, { lang: l }) => (await change(bytes, (doc) => doc.catalog.set(N('Lang'), S(l || 'en-IN')))).bytes;

export function readAttachments(doc) {
  const out = [];
  const walk = (node) => {
    if (!(node instanceof PDFDict)) return;
    const ns = get(node, 'Names'), kids = get(node, 'Kids');
    if (ns instanceof PDFArray) for (let i = 0; i + 1 < ns.size(); i += 2) {
      const spec = ns.lookup(i + 1), ef = get(spec, 'EF'), f = get(ef, 'F') || get(ef, 'UF');
      if (f instanceof PDFStream) out.push({ name: str(get(spec, 'UF')) || str(get(spec, 'F')) || str(ns.lookup(i)) || 'file', bytes: streamBytes(f) });
    }
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i));
  };
  walk(get(get(doc.catalog, 'Names'), 'EmbeddedFiles'));
  return out;
}
export const attach = async (bytes, { file, fileName = 'file', type }) => (await change(bytes, (doc) => doc.attach(file, fileName, { mimeType: type || 'application/octet-stream' }))).bytes;
export const detach = async (bytes) => tidy((await change(bytes, (doc) => get(doc.catalog, 'Names')?.delete?.(N('EmbeddedFiles')))).bytes);

/* ---------- size ---------- */
async function shrinkImages(bytes, { quality, maxPx, gray }) {
  const doc = await load(bytes);
  let n = 0;
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || name(get(o.dict, 'Subtype')) !== 'Image') continue;
    const d = o.dict, w = num(get(d, 'Width')), h = num(get(d, 'Height'));
    if (!w || !h || w * h < 4096 || get(d, 'ImageMask')?.asBoolean?.()) continue;
    if (get(d, 'Mask') instanceof PDFArray || get(d, 'Decode')) continue;
    const filter = get(d, 'Filter'), last = filter instanceof PDFArray ? name(filter.lookup(filter.size() - 1)) : name(filter);
    if (filter instanceof PDFArray && filter.size() > 1) continue;
    const cs = get(d, 'ColorSpace'), icc = cs instanceof PDFArray && name(cs.lookup(0)) === 'ICCBased' ? num(get(cs.lookup(1)?.dict, 'N')) : 0;
    const comps = icc || { DeviceRGB: 3, DeviceGray: 1, CalRGB: 3, CalGray: 1 }[name(cs) || (cs instanceof PDFArray ? name(cs.lookup(0)) : '')];
    if (comps !== 1 && comps !== 3) continue; // CMYK, indexed and spot colours are left untouched
    let px;
    try {
      if (last === 'DCTDecode') px = await env.decode(o.contents, 'image/jpeg');
      else if ((last === 'FlateDecode' || last === 'LZWDecode') && num(get(d, 'BitsPerComponent')) === 8) {
        let raw = streamBytes(o);
        const pred = num(get(get(d, 'DecodeParms'), 'Predictor')) || 1;
        if (pred >= 10) { if (raw.length < h * (w * comps + 1)) continue; raw = unfilter(raw, w * comps, h, comps); } else if (pred !== 1) continue;
        if (raw.length < w * h * comps) continue;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0, j = 0; i < w * h; i++, j += comps) { data[i * 4] = raw[j]; data[i * 4 + 1] = raw[j + (comps > 1 ? 1 : 0)]; data[i * 4 + 2] = raw[j + (comps > 1 ? 2 : 0)]; data[i * 4 + 3] = 255; }
        px = { w, h, data };
      } else continue;
      if (gray) for (let i = 0; i < px.data.length; i += 4) { const v = 0.3 * px.data[i] + 0.59 * px.data[i + 1] + 0.11 * px.data[i + 2]; px.data[i] = px.data[i + 1] = px.data[i + 2] = v; }
      const out = await env.encode(px, 'image/jpeg', quality, Math.min(1, maxPx / Math.max(px.w, px.h)));
      if (out.bytes.length > o.contents.length * 0.92) continue;
      const nd = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: out.w, Height: out.h, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' });
      for (const k of ['SMask', 'Mask', 'Interpolate', 'OC']) if (d.get(N(k))) nd.set(N(k), d.get(N(k)));
      doc.context.assign(ref, PDFRawStream.of(nd, out.bytes));
      n++;
    } catch { /* an image we cannot read stays as it was */ }
  }
  return { bytes: n ? await save(doc) : bytes, n };
}
// Undo the PNG row filters some writers apply before compressing a picture.
function unfilter(raw, row, h, bpp) {
  const out = new Uint8Array(row * h);
  for (let y = 0, s = 0; y < h; y++) {
    const type = raw[s++];
    for (let x = 0; x < row; x++, s++) {
      const a = x >= bpp ? out[y * row + x - bpp] : 0, b = y ? out[(y - 1) * row + x] : 0, c = y && x >= bpp ? out[(y - 1) * row + x - bpp] : 0;
      let add = 0;
      if (type === 1) add = a; else if (type === 2) add = b; else if (type === 3) add = (a + b) >> 1;
      else if (type === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * row + x] = raw[s] + add;
    }
  }
  return out;
}
const squeeze = (b) => qpdf(b, ['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9']);
const LEVEL = { light: { quality: 0.82, maxPx: 2400 }, medium: { quality: 0.65, maxPx: 1600 }, strong: { quality: 0.42, maxPx: 1000 } };
export async function compress(bytes, { level = 'medium', gray = false }) {
  const s = await shrinkImages(bytes, { ...LEVEL[level], gray }), out = await squeeze(s.bytes);
  return out.length < bytes.length ? out : bytes;
}
// Get under an exact size. Pictures are shrunk first; only if that is not enough do pages become pictures.
export async function compressTo(bytes, { kb = 200, allowRaster = true }) {
  const max = Math.floor(Number(kb) * 1024);
  if (!(max > 0)) throw new Error('Write the size you need in KB.');
  if (bytes.length <= max) return { bytes, note: 'already' };
  const plain = await squeeze(bytes);
  if (plain.length <= max) return { bytes: plain, note: 'lossless' };
  for (const [quality, maxPx] of [[0.82, 2400], [0.72, 1800], [0.62, 1400], [0.5, 1100], [0.4, 850], [0.3, 650]]) {
    const s = await shrinkImages(bytes, { quality, maxPx });
    if (!s.n) break;
    const out = await squeeze(s.bytes);
    if (out.length <= max) return { bytes: out, note: 'pictures' };
  }
  if (!allowRaster) throw new Error(`Shrinking the pictures was not enough to reach ${kb} KB. Allow turning pages into pictures, or split the file.`);
  let best = null;
  for (const [dpi, quality] of [[200, 0.7], [150, 0.7], [150, 0.5], [120, 0.5], [110, 0.4], [96, 0.35], [80, 0.3], [72, 0.22]]) {
    const out = await squeeze(await toPictures(bytes, { dpi, quality }));
    if (out.length <= max) return { bytes: out, note: 'raster' };
    best = Math.min(best ?? Infinity, out.length);
  }
  throw new Error(`The smallest readable version is ${Math.ceil(best / 1024)} KB. Split the file or ask for a larger size.`);
}

// Rebuild pages from pictures: used for tiny sizes and for cleaning up scans.
export async function toPictures(bytes, { dpi = 150, quality = 0.75, mode = 'colour', deskew = false, pages, keepText = false }) {
  const doc = await load(bytes), all = doc.getPages(), list = parsePages(pages, all.length);
  await withDoc(bytes, async (m, d) => {
    for (const i of list) {
      env.progress((list.indexOf(i)) / list.length);
      const page = all[i], inf = infoOf(page), [w, h] = viewSize(inf);
      let px = renderPage(m, d, i, Math.min(dpi / 72, 6000 / Math.max(w, h)));
      if (deskew) px = straighten(px);
      if (mode !== 'colour') tone(px, mode);
      const text = keepText ? readPage(m, d, i).words : [];
      const jpg = await env.encode(px, 'image/jpeg', quality), img = await doc.embedJpg(jpg.bytes);
      await replaceWithImage(doc, page, img, text);
    }
  });
  return tidy(await save(doc));
}
export async function replaceWithImage(doc, page, img, words = []) {
  const inf = infoOf(page), [w, h] = viewSize(inf), ink = new Ink(doc);
  ink.push().matrix(uprightMatrix(inf)).image(img, 0, 0, w, h);
  await hiddenText(ink, words, h);
  ink.pop();
  page.node.set(N('Contents'), doc.context.obj([]));
  page.node.set(N('Resources'), doc.context.obj({}));
  page.node.delete(N('Annots')); page.node.delete(N('Thumb')); page.node.delete(N('StructParents'));
  ink.layer(page);
}
export async function hiddenText(ink, words, h) {
  for (const w of words) {
    const size = Math.max(1, (w.v[3] - w.v[1]) * 0.8);
    try {
      const { fontFor } = await import('./core.js'), font = await fontFor(ink.doc, w.t);
      const k = (w.v[2] - w.v[0]) / (font.widthOfTextAtSize(w.t, size) || 1);
      await ink.text(w.t, w.v[0], h - w.v[3] + size * 0.22, size, { mode: 3, color: null, hscale: Math.max(0.05, Math.min(10, k)) });
    } catch { /* a character our fonts lack cannot be made searchable */ }
  }
}
function tone({ data }, mode) {
  const g = new Uint8Array(data.length / 4), hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) { g[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]; hist[g[i]]++; }
  // Otsu's method picks the paper/ink threshold
  let sum = 0, sb = 0, wb = 0, best = 0, t = 140;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) { wb += hist[i]; const wf = g.length - wb; if (!wb || !wf) continue; sb += i * hist[i]; const v = wb * wf * (sb / wb - (sum - sb) / wf) ** 2; if (v > best) { best = v; t = i; } }
  for (let i = 0; i < g.length; i++) {
    const v = mode === 'black and white' ? (g[i] > t ? 255 : 0) : mode === 'clean paper' ? Math.max(0, Math.min(255, ((g[i] - t * 0.5) / (Math.max(t * 1.25, t + 30) - t * 0.5)) * 255)) : g[i];
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
  }
}
// Find the angle at which rows of ink line up best, then turn the picture back.
export function skewAngle({ w, h, data }) {
  const k = Math.max(1, Math.floor(w / 500)), pts = [];
  for (let y = 0; y < h; y += k) for (let x = 0; x < w; x += k) { const i = (y * w + x) * 4; if (data[i] + data[i + 1] + data[i + 2] < 330) pts.push([x / k, y / k]); }
  if (pts.length < 50) return 0;
  const score = (deg) => { const s = Math.tan((deg * Math.PI) / 180), bins = new Map(); for (const [x, y] of pts) { const b = Math.round(y - x * s); bins.set(b, (bins.get(b) || 0) + 1); } let v = 0; for (const c of bins.values()) v += c * c; return v; };
  let best = 0, top = score(0) * 1.02;
  for (let a = -8; a <= 8; a += 0.5) { const s = score(a); if (s > top) { top = s; best = a; } }
  for (let a = best - 0.4; a <= best + 0.4; a += 0.1) { const s = score(a); if (s > top) { top = s; best = a; } }
  return Math.abs(best) < 0.15 ? 0 : best;
}
function straighten(px) {
  const deg = skewAngle(px);
  if (!deg) return px;
  const { w, h, data } = px, out = new Uint8ClampedArray(data.length).fill(255), a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.round(cx + (x - cx) * c - (y - cy) * s), sy = Math.round(cy + (x - cx) * s + (y - cy) * c);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const i = (sy * w + sx) * 4, o = (y * w + x) * 4;
    out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = 255;
  }
  return { w, h, data: out };
}
export const cleanScan = (bytes, a) => toPictures(bytes, { dpi: +a.dpi || 200, quality: 0.8, mode: a.mode, deskew: a.deskew, pages: a.pages, keepText: true });
export async function repair(bytes) {
  const ways = [
    () => qpdf(bytes, ['--object-streams=generate']),
    async () => { const d = await openRaw(bytes); try { return saveRaw(d); } finally { d.close(); } },
    async () => { // the file's index is gone: read every object that survives and find the page list among them
      const { PDFParser, PDFDocument: Doc } = await import('@cantoo/pdf-lib');
      const ctx = await PDFParser.forBytesWithOptions(bytes).parseDocument();
      if (!ctx.lookup(ctx.trailerInfo.Root)) for (const [ref, o] of ctx.enumerateIndirectObjects()) if (o instanceof PDFDict && name(get(o, 'Type')) === 'Catalog') ctx.trailerInfo.Root = ref;
      return save(new Doc(ctx, true, false));
    },
  ];
  // Junk or a missing header at the start
  ways.push(async () => { const h = new Uint8Array(bytes.length + 9); h.set(new TextEncoder().encode('%PDF-1.7\n')); h.set(bytes, 9); const d = await openRaw(h); try { return saveRaw(d); } finally { d.close(); } });
  // A broken page list: carry the pages over into a brand new file
  ways.push(async () => {
    const d = await openRaw(bytes), { m } = d, fresh = m.FPDF_CreateNewDocument();
    try { if (!m.FPDF_ImportPagesByIndex(fresh, d.doc, 0, m.FPDF_GetPageCount(d.doc), 0)) throw new Error('no pages'); return saveRaw({ m, doc: fresh }); } finally { m.FPDF_CloseDocument(fresh); d.close(); }
  });
  for (const way of ways) {
    try {
      const out = await way(), n = await withDoc(out, (m, d) => m.FPDF_GetPageCount(d));
      if (n && (await load(out)).getPages().length === n) return out;
    } catch { /* try the next way */ }
  }
  throw new Error('This file is too damaged to repair.');
}

/* ---------- OCR ---------- */
function dropOcr(page) {
  const c = page.node.lookup(N('Contents'));
  if (!(c instanceof PDFArray)) return 0;
  let n = 0;
  for (let k = c.size() - 1; k >= 0; k--) if (name(get(c.lookup(k)?.dict, 'PJKind')) === 'ocr') { c.remove(k); n++; }
  return n;
}
const holdsImage = (m, o, depth = 0) => {
  const t = m.FPDFPageObj_GetType(o);
  if (t !== TYPE.form || depth > 6) return t === TYPE.image;
  for (let k = m.FPDFFormObj_CountObjects(o) - 1; k >= 0; k--) if (holdsImage(m, m.FPDFFormObj_GetObject(o, k), depth + 1)) return true;
  return false;
};
// Pictures big enough to hold words. Scanners often cut one page into strips, so touching pieces are joined.
function pictureAreas(m, page, { info, w, h }) {
  const areas = [];
  eachObject(m, page, (o) => {
    const b = holdsImage(m, o) && objBounds(m, o);
    if (!b) return;
    const v = rectToView(info, b);
    areas.push([Math.max(0, v[0]), Math.max(0, v[1]), Math.min(w, v[2]), Math.min(h, v[3])]);
  });
  for (let i = 0; i < areas.length; i++) for (let k = i + 1; k < areas.length; k++) if (hit(areas[i], areas[k], 1)) { areas[i] = union([areas[i], areas[k]]); areas.splice(k, 1); i = -1; break; }
  return areas.filter((a) => a[2] - a[0] >= 30 && a[3] - a[1] >= 10).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
// What the text reader should look at: [{ page, whole, areas, taken }].
// `taken` is where text already sits, so typed words are never written a second time.
// Without `pages`, only pictures that have not been read yet are listed.
export async function ocrPlan(bytes, { pages } = {}) {
  const src = pages ? (await change(bytes, (doc) => { pages.forEach((i) => dropOcr(doc.getPage(i))); })).bytes : bytes;
  return withDoc(src, (m, d) => {
    const out = [];
    for (const i of pages || Array.from({ length: m.FPDF_GetPageCount(d) }, (_, k) => k)) {
      const p = readPage(m, d, i);
      if (p.broken) continue;
      const taken = p.words.map((w) => w.v);
      if (pages) { out.push({ page: i, whole: true, areas: [[0, 0, p.w, p.h]], taken }); continue; }
      const seen = p.words.filter((w) => w.st.hidden);
      const areas = withPage(m, d, i, (page) => pictureAreas(m, page, p)).filter((a) => !seen.some((w) => inside([(w.v[0] + w.v[2]) / 2, (w.v[1] + w.v[3]) / 2, (w.v[0] + w.v[2]) / 2, (w.v[1] + w.v[3]) / 2], a)));
      if (areas.length) out.push({ page: i, whole: false, areas, taken });
    }
    return out;
  });
}
export const ocrApply = async (bytes, { pages }) => (await change(bytes, async (doc) => {
  for (const { page: i, words, whole } of pages) {
    const page = doc.getPage(i);
    if (whole) dropOcr(page); // a fresh reading replaces the last one
    const inf = infoOf(page), ink = new Ink(doc);
    ink.push().matrix(uprightMatrix(inf));
    await hiddenText(ink, words, viewSize(inf)[1]);
    ink.pop().layer(page, { kind: 'ocr' });
  }
})).bytes;
export const pagesWithoutText = (bytes) => withDoc(bytes, (m, d) => {
  const out = [];
  for (let i = 0; i < m.FPDF_GetPageCount(d); i++) if (!readPage(m, d, i).broken) withPage(m, d, i, (p) => { const t = m.FPDFText_LoadPage(p); if (m.FPDFText_CountChars(t) < 8) { let img = false; eachObject(m, p, (o) => { if ([TYPE.image, TYPE.form].includes(m.FPDFPageObj_GetType(o))) img = true; }); if (img) out.push(i); } m.FPDFText_ClosePage(t); });
  return out;
});

/* ---------- accessibility ---------- */
export async function tag(bytes, { lang: l = 'en-IN' } = {}, skip = new Set()) {
  const plan = [];
  const { bytes: marked } = await withDoc(bytes, async (m, d) => {
    const pages = await readAll(m, d), level = headingScale(pages);
    pages.forEach((p, i) => !p.broken && !skip.has(i) && withPage(m, d, i, (page) => {
      const role = new Map(), items = [];
      blocksOf(linesOf(p.words)).filter((b) => b.objs.length).sort((a, b) => a.v[1] - b.v[1] || a.v[0] - b.v[0]).forEach((b) => {
        const objs = b.objs.filter((o) => !role.has(o));
        if (!objs.length) return;
        const lv = level(b), it = { role: lv ? `H${lv}` : 'P', id: items.length };
        items.push(it); objs.forEach((o) => role.set(o, it));
      });
      eachObject(m, page, (o, k) => {
        let span = 0; // a Span may hold the readable spelling of Hindi text, so it is reused
        for (let c = m.FPDFPageObj_CountMarks(o) - 1; c >= 0; c--) {
          const mk = m.FPDFPageObj_GetMark(o, c), p = m.alloc(68);
          m.FPDFPageObjMark_GetName(mk, p + 4, 64, p);
          if (m.pdfium.UTF16ToString(p + 4) === 'Span') span = mk; else m.FPDFPageObj_RemoveMark(o, mk);
          m.free(p);
        }
        let it = role.get(k);
        const b = objBounds(m, o);
        if (!it && m.FPDFPageObj_GetType(o) === TYPE.image && b && (b[2] - b[0]) * (b[3] - b[1]) > 400) { it = { role: 'Figure', id: items.length, box: b }; items.push(it); }
        const mk = (it && span) || m.FPDFPageObj_AddMark(o, it ? it.role : 'Artifact');
        if (it) m.FPDFPageObjMark_SetIntParam(d, o, mk, 'MCID', it.id);
      });
      m.FPDFPage_GenerateContent(page);
      plan[i] = items;
    }));
  }, { save: true });
  // Tagging rewrites pages. Any page that would look different is left untagged instead.
  if (!skip.size) {
    const { changedOutside, LOOKS_SAME } = await import('./surgery.js'), bad = new Set();
    for (let i = 0; i < plan.length; i++) if (plan[i] && (await changedOutside(bytes, marked, i, [])) > LOOKS_SAME) bad.add(i);
    if (bad.size) { if (bad.size >= plan.length) throw new Error('These pages use special colours or effects that tagging would damage. Nothing was changed.'); return tag(bytes, { lang: l }, bad); }
  }
  return (await change(marked, (doc) => {
    const ctx = doc.context, root = ctx.nextRef(), dref = ctx.nextRef(), kids = [], parents = [];
    doc.getPages().forEach((p, i) => {
      if (!plan[i]) return;
      const refs = plan[i].map((it) => {
        const e = ctx.obj({ Type: 'StructElem', S: it.role, P: dref, Pg: p.ref, K: it.id });
        if (it.box) e.set(N('A'), ctx.obj({ O: 'Layout', BBox: it.box, Placement: 'Block' }));
        return ctx.register(e);
      });
      kids.push(...refs);
      p.node.set(N('StructParents'), ctx.obj(i)); p.node.set(N('Tabs'), N('S'));
      parents.push(i, ctx.register(ctx.obj(refs)));
    });
    ctx.assign(dref, ctx.obj({ Type: 'StructElem', S: 'Document', P: root, K: kids }));
    ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', K: dref, ParentTree: { Nums: parents }, ParentTreeNextKey: doc.getPageCount() }));
    doc.catalog.set(N('StructTreeRoot'), root);
    doc.catalog.set(N('MarkInfo'), ctx.obj({ Marked: true }));
    if (!get(doc.catalog, 'Lang')) doc.catalog.set(N('Lang'), S(l));
  })).bytes;
}
export function readFigures(doc) {
  const out = [], idx = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i])), seen = new Set();
  const walk = (o) => {
    if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) walk(o.lookup(i)); return; }
    if (!(o instanceof PDFDict) || seen.has(o)) return;
    seen.add(o);
    if (name(get(o, 'S')) === 'Figure') out.push({ dict: o, page: idx.get(String(o.get(N('Pg')))) ?? 0, alt: str(get(o, 'Alt')) || '' });
    walk(get(o, 'K'));
  };
  walk(get(get(doc.catalog, 'StructTreeRoot'), 'K'));
  return out;
}
export const alt = async (bytes, { alts }) => (await change(bytes, (doc) => readFigures(doc).forEach((f, i) => { if (alts[i] != null) f.dict.set(N('Alt'), S(alts[i])); }))).bytes;

export async function check(bytes) {
  const doc = await load(bytes), inf = readInfo(doc), form = get(doc.catalog, 'AcroForm');
  const scan = await pagesWithoutText(bytes), figs = readFigures(doc), tagged = !!get(doc.catalog, 'StructTreeRoot');
  const widgets = doc.getPages().flatMap((p) => annotsOf(p)).filter((a) => name(get(a.dict, 'Subtype')) === 'Widget');
  const noTip = widgets.filter((a) => !str(get(a.dict, 'TU')) && !str(get(get(a.dict, 'Parent'), 'TU'))).length;
  const fonts = new Set();
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && name(get(o, 'Type')) === 'FontDescriptor' && !get(o, 'FontFile') && !get(o, 'FontFile2') && !get(o, 'FontFile3')) fonts.add(name(get(o, 'FontName')));
  const n = doc.getPageCount(), boxes = new Set(doc.getPages().map((p) => viewSize(infoOf(p)).map(Math.round).join('x')));
  const row = (ok, title, detail, fix) => ({ ok, title, detail, fix });
  return [
    row(!!inf.Title, 'Has a title', inf.Title || 'Screen readers announce the title first.', 'doc.info'),
    row(!!str(get(doc.catalog, 'Lang')), 'Language is set', str(get(doc.catalog, 'Lang')) || 'Without it, Hindi may be read out as English.', 'doc.lang'),
    row(!scan.length, 'All pages have real text', scan.length ? `Scanned: page ${scan.slice(0, 8).map((i) => i + 1).join(', ')}` : 'No scanned pages found.', 'doc.ocr'),
    row(tagged, 'Tagged for screen readers', tagged ? 'The file has a structure tree.' : 'Reading order is not marked.', 'doc.tag'),
    row(!figs.some((f) => !f.alt), 'Pictures are described', figs.length ? `${figs.filter((f) => f.alt).length} of ${figs.length} described` : tagged ? 'No pictures tagged.' : 'Tag the file first.', 'doc.alt'),
    row(!(form && noTip), 'Form fields are described', noTip ? `${noTip} field${noTip > 1 ? 's' : ''} without a description` : 'Nothing to fix.', 'doc.tips'),
    row(n < 10 || !!get(doc.catalog, 'Outlines'), 'Long files have bookmarks', n < 10 ? 'Short file, not needed.' : `${n} pages`, 'doc.autoOutline'),
    row(!fonts.size, 'Fonts are embedded', fonts.size ? [...fonts].slice(0, 4).join(', ') : 'Text will look the same everywhere.'),
    row(boxes.size <= 1, 'One page size', boxes.size > 1 ? `${boxes.size} different sizes` : 'All pages match.', 'pages.resize'),
  ];
}
export const stats = (bytes) => withDoc(bytes, async (m, d) => {
  const ps = await readAll(m, d), t = ps.map((p) => p.words.map((w) => w.t).join(' '));
  return { words: ps.reduce((s, p) => s + p.words.length, 0), chars: t.join('').replace(/\s/g, '').length, pages: t.map((x) => x.split(/\s+/).filter(Boolean).length) };
});
// Corners of drawn lines, for the measuring tools to snap to.
export const corners = (bytes, i) => withDoc(bytes, (m, d) => withPage(m, d, i, (page) => {
  const inf = pageInfo(m, page), out = [], b = m.alloc(8);
  eachObject(m, page, (o) => {
    if (m.FPDFPageObj_GetType(o) !== TYPE.path || out.length > 8000) return;
    const p = m.alloc(24); m.FPDFPageObj_GetMatrix(o, p); const mx = [0, 1, 2, 3, 4, 5].map((k) => m.f32(p, k)); m.free(p);
    for (let k = 0; k < m.FPDFPath_CountSegments(o); k++) { const s = m.FPDFPath_GetPathSegment(o, k); if (m.FPDFPathSegment_GetPoint(s, b, b + 4)) { const x = m.f32(b), y = m.f32(b, 1); out.push([mx[0] * x + mx[2] * y + mx[4], mx[1] * x + mx[3] * y + mx[5]]); } }
  });
  m.free(b);
  return { info: inf, points: out };
}));
export { create, hit, nums, PDFName };
