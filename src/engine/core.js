import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFNumber, PDFString, PDFHexString, PDFStream, PDFRawStream, PDFBool,
  StandardFonts, decodePDFRawStream,
} from '@cantoo/pdf-lib';
import * as fontkit from 'fontkit';
import { asset } from './env.js';

export { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFNumber, PDFString, PDFHexString, PDFStream, PDFRawStream, PDFBool, StandardFonts };

export const N = (s) => PDFName.of(s);
export const S = (s) => PDFHexString.fromText(String(s ?? ''));

export async function load(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false, ignoreEncryption: true });
  doc.registerFontkit(scriptAware);
  return doc;
}
export async function create() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(scriptAware);
  doc.setProducer('PDF Jugaad');
  return doc;
}
export async function save(doc) {
  const o = { useObjectStreams: true, updateFieldAppearances: false, rewrite: true };
  // PDF/A-1 archive files may not use compressed object lists.
  try { return await doc.save(o); } catch (e) { if (!/PDF\/A/.test(e.message)) throw e; return doc.save({ ...o, useObjectStreams: false }); }
}
export async function change(bytes, fn) {
  const doc = await load(bytes);
  const value = await fn(doc);
  return { bytes: await save(doc), value };
}

export const get = (dict, key) => dict?.lookup?.(N(key));
export const name = (v) => (v instanceof PDFName ? v.decodeText() : undefined);
export const num = (v) => (v instanceof PDFNumber ? v.asNumber() : undefined);
export const nums = (v) => (v instanceof PDFArray ? v.asArray().map((_, i) => num(v.lookup(i)) ?? 0) : undefined);
export const str = (v) => { try { return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined; } catch { return undefined; } };
export const streamText = (s) => new TextDecoder('latin1').decode(streamBytes(s));
export const streamBytes = (s) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents?.() ?? s.getContents());

// "1-3, 7, odd, even, last" -> zero-based indices in the order written. Empty means every page.
export function parsePages(text, n) {
  const all = Array.from({ length: n }, (_, i) => i);
  if (Array.isArray(text)) return text.filter((i) => i >= 0 && i < n);
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || t === 'all') return all;
  const out = [];
  for (const raw of t.split(/[,\s]+(?![^-]*-\s)/).flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean)) {
    if (raw === 'odd') { out.push(...all.filter((i) => i % 2 === 0)); continue; }
    if (raw === 'even') { out.push(...all.filter((i) => i % 2 === 1)); continue; }
    const m = raw.replace(/last/g, n).match(/^(\d+)?(-)?(\d+)?$/);
    if (!m || (!m[1] && !m[3])) throw new Error(`“${raw}” is not a page or a range. Try 1-3, 5`);
    const a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : n) : a;
    if (a < 1 || b < 1 || a > n || b > n) throw new Error(`This file has ${n} page${n === 1 ? '' : 's'}, so “${raw}” is out of range.`);
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) out.push(i - 1);
  }
  return [...new Set(out)];
}

export function infoOf(page) {
  const m = page.getMediaBox(), c = page.getCropBox();
  const mb = [m.x, m.y, m.x + m.width, m.y + m.height];
  let box = [Math.max(mb[0], c.x), Math.max(mb[1], c.y), Math.min(mb[2], c.x + c.width), Math.min(mb[3], c.y + c.height)];
  if (box[2] - box[0] < 1 || box[3] - box[1] < 1) box = mb;
  return { box, rot: ((page.getRotation().angle % 360) + 360) % 360 };
}

export const hex = (c = '#000000') => {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c) || [0, '00', '00', '00'];
  return [1, 2, 3].map((i) => Math.round((parseInt(m[i], 16) / 255) * 1000) / 1000);
};

/* ---------- fonts ---------- */

// fontkit picks one script per call, from the first letter. A line such as
// "Name: प्रह्लाद" would then leave the Hindi unshaped, so we lay out each script alone.
const DEVA = /[\u0900-\u097F\u200c\u200d]/;
export function scriptRuns(text) {
  const runs = [];
  for (const ch of text) {
    const last = runs.at(-1), dev = DEVA.test(ch);
    if (last && (last.dev === dev || (last.dev && ch === ' '))) last.text += ch;
    else runs.push({ dev, text: ch });
  }
  return runs;
}
const scriptAware = {
  ...fontkit,
  create(data, ...rest) {
    const font = fontkit.create(data, ...rest);
    const layout = font.layout.bind(font);
    font.layout = (text, ...opts) => {
      const runs = scriptRuns(text);
      if (runs.length < 2) return layout(text, ...opts);
      const parts = runs.map((r) => layout(r.text, ...opts));
      const first = parts[0];
      return Object.create(first, {
        glyphs: { value: parts.flatMap((p) => p.glyphs) },
        positions: { value: parts.flatMap((p) => p.positions) },
        advanceWidth: { value: parts.reduce((s, p) => s + p.advanceWidth, 0) },
      });
    };
    return font;
  },
};

const STD = {
  sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
const fontCache = new WeakMap();
const cp1252 = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

// The PDF's 14 built-in fonts cost nothing; anything they cannot write uses Mukta,
// which covers Hindi, Marathi, Nepali, the rupee sign and extended Latin.
export async function fontFor(doc, text, { family = 'sans', bold = false, italic = false } = {}) {
  let c = fontCache.get(doc);
  if (!c) fontCache.set(doc, (c = {}));
  if (cp1252.test(text) && family !== 'mukta') {
    const key = (STD[family] || STD.sans)[(bold ? 1 : 0) + (italic ? 2 : 0)];
    return (c[key] ??= await doc.embedFont(StandardFonts[key]));
  }
  const key = bold ? 'mukta-bold.ttf' : 'mukta.ttf';
  if (!c[key]) {
    c[key] = await doc.embedFont(await asset(key), { subset: true });
    c[key + 'set'] = new Set(c[key].getCharacterSet());
  }
  const missing = [...new Set(text)].filter((ch) => ch.trim() && !c[key + 'set'].has(ch.codePointAt(0)) && !/[\u200c\u200d]/.test(ch));
  if (missing.length) throw new Error(`These characters are not supported yet: ${missing.slice(0, 8).join(' ')}. English and Hindi (Devanagari) work.`);
  return c[key];
}
export const clean = (t) => String(t ?? '').replace(/\t/g, '    ').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\ufeff\u200b]/g, '');

/* ---------- drawing ---------- */

const f = (n) => { const r = Math.round(n * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };

// Collects drawing commands, then becomes either a page layer or a comment's appearance.
export class Ink {
  constructor(doc) { this.doc = doc; this.ops = []; this.fonts = new Map(); this.images = new Map(); this.gs = new Map(); }
  raw(s) { this.ops.push(s); return this; }
  push() { return this.raw('q'); }
  pop() { return this.raw('Q'); }
  matrix(m) { return this.raw(`${m.map(f).join(' ')} cm`); }
  rotate(deg, x = 0, y = 0) { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return this.matrix([c, s, -s, c, x, y]); }
  fill(c) { return this.raw(`${hex(c).join(' ')} rg`); }
  stroke(c, w = 1) { return this.raw(`${hex(c).join(' ')} RG ${f(w)} w`); }
  alpha(a, blend) {
    if (a >= 1 && !blend) return this;
    const key = `PJG${Math.round(a * 100)}${blend || ''}`;
    this.gs.set(key, this.doc.context.obj({ Type: 'ExtGState', ca: a, CA: a, ...(blend ? { BM: blend } : {}) }));
    return this.raw(`/${key} gs`);
  }
  path(pts, op = 'S', close = false) { return this.raw(`${pts.map(([x, y], i) => `${f(x)} ${f(y)} ${i ? 'l' : 'm'}`).join(' ')}${close ? ' h' : ''} ${op}`); }
  rect(x, y, w, h, op = 'f') { return this.raw(`${f(x)} ${f(y)} ${f(w)} ${f(h)} re ${op}`); }
  ellipse(x0, y0, x1, y1, op = 'S') {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, k = 0.5523;
    const c = (...a) => `${a.map(f).join(' ')} c`;
    return this.raw([`${f(cx + rx)} ${f(cy)} m`, c(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry), c(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy),
      c(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry), c(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy), op].join(' '));
  }
  async text(text, x, y, size, { color = '#000000', align = 'left', mode, hscale, ...style } = {}) {
    text = clean(text).replace(/\n/g, ' ');
    if (!text) return 0;
    const font = await fontFor(this.doc, text, style), w = font.widthOfTextAtSize(text, size);
    const key = `PJF${font.ref.objectNumber}`;
    this.fonts.set(key, font.ref);
    if (align === 'center') x -= w / 2; else if (align === 'right') x -= w;
    // ActualText keeps copy and search right even though Hindi glyphs are stored in visual order.
    const deva = DEVA.test(text);
    this.raw(`${deva ? `/Span <</ActualText ${S(text)}>> BDC ` : ''}BT ${color ? `${hex(color).join(' ')} rg ` : ''}${mode != null ? `${mode} Tr ` : ''}${hscale ? `${f(hscale * 100)} Tz ` : ''}/${key} ${f(size)} Tf 1 0 0 1 ${f(x)} ${f(y)} Tm ${font.encodeText(text)} Tj ET${deva ? ' EMC' : ''}`);
    return w * (hscale || 1);
  }
  image(img, x, y, w, h) { const key = `PJI${img.ref.objectNumber}`; this.images.set(key, img.ref); return this.raw(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /${key} Do Q`); }
  xobject(ref, m) { const key = `PJX${ref.objectNumber}`; this.images.set(key, ref); return this.raw(`q ${m.map(f).join(' ')} cm /${key} Do Q`); }
  resources() {
    const o = {};
    if (this.fonts.size) o.Font = Object.fromEntries(this.fonts);
    if (this.images.size) o.XObject = Object.fromEntries(this.images);
    if (this.gs.size) o.ExtGState = Object.fromEntries(this.gs);
    return o;
  }
  // Comment appearance: a Form XObject whose BBox is in page coordinates.
  form(bbox, matrix) {
    const ctx = this.doc.context;
    return ctx.register(ctx.flateStream(this.ops.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: bbox, ...(matrix ? { Matrix: matrix } : {}), Resources: this.resources() }));
  }
  // Page layer. `kind` tags the stream so the stamp can be found and removed later.
  layer(page, { kind, under = false } = {}) {
    const ctx = this.doc.context;
    page.node.normalize();
    // Written straight into the page, so text added here can be edited again later.
    for (const [k, r] of this.fonts) page.node.setFontDictionary(N(k), r);
    for (const [k, r] of this.images) page.node.setXObject(N(k), r);
    for (const [k, d] of this.gs) page.node.setExtGState(N(k), d);
    const stream = ctx.register(ctx.flateStream(`q\n${this.ops.join('\n')}\nQ\n`, kind ? { PJKind: kind } : {}));
    const wrap = contents(page);
    if (under) wrap.insert(0, stream); else wrap.push(stream);
    return stream;
  }
}
// The page's content array, with the original drawing fenced by q ... Q exactly once.
export function contents(page) {
  const ctx = page.doc.context;
  page.node.normalize();
  let arr = page.node.lookup(N('Contents'));
  if (!(arr instanceof PDFArray)) {
    const ref = page.node.get(N('Contents'));
    arr = ctx.obj(ref ? [ref] : []);
  }
  const own = ctx.obj([]);
  arr.asArray().forEach((r) => own.push(r));
  page.node.set(N('Contents'), own);
  const isFence = (i) => { const s = own.lookup(i); return s?.dict && get(s.dict, 'PJFence'); };
  if (!own.asArray().some((_, i) => isFence(i))) {
    own.insert(0, ctx.register(ctx.stream('q\n', { PJFence: true })));
    own.push(ctx.register(ctx.stream('\nQ\n', { PJFence: true })));
  }
  return own;
}

export async function embedImage(doc, bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return doc.embedJpg(bytes);
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return doc.embedPng(bytes);
  const { env } = await import('./env.js');
  const png = await env.encode(await env.decode(bytes), 'image/png');
  return doc.embedPng(png.bytes);
}

export async function wrap(doc, text, size, width, style) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    const font = await fontFor(doc, para, style);
    const w = (s) => font.widthOfTextAtSize(s, size);
    let line = '';
    for (let word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (w(next) <= width) { line = next; continue; }
      if (line) { out.push(line); line = ''; }
      while (w(word) > width && [...word].length > 1) {
        const cs = [...word]; let k = cs.length - 1;
        while (k > 1 && w(cs.slice(0, k).join('')) > width) k--;
        out.push(cs.slice(0, k).join('')); word = cs.slice(k).join('');
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}
export const annotsOf = (page) => {
  const a = page.node.lookup(N('Annots'));
  return a instanceof PDFArray ? a.asArray().map((ref, i) => ({ ref, dict: a.lookup(i) })).filter((x) => x.dict instanceof PDFDict) : [];
};
export function addAnnot(page, dict) {
  const ctx = page.doc.context, ref = dict instanceof PDFRef ? dict : ctx.register(dict);
  let a = page.node.lookup(N('Annots'));
  if (!(a instanceof PDFArray)) { a = ctx.obj([]); page.node.set(N('Annots'), a); }
  a.push(ref);
  return ref;
}
export function dropAnnots(page, test) {
  const list = annotsOf(page), keep = list.filter((x) => !test(x));
  if (keep.length !== list.length) {
    page.node.set(N('Annots'), page.doc.context.obj(keep.map((x) => x.ref)));
    list.filter((x) => !keep.includes(x) && x.ref instanceof PDFRef).forEach((x) => page.doc.context.delete(x.ref));
  }
  return list.length - keep.length;
}
export const pdfDate = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return PDFString.of(`D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`); };
