import { change, load, create, save, parsePages, infoOf, Ink, N, get, name, str, PDFArray, PDFDict, PDFRef, PDFName, S, annotsOf, wrap, embedImage, fontFor, clean, contents } from './core.js';
import { withDoc } from './pdfium.js';
import { tidy } from './qpdf.js';
import { flattenAll } from './marks.js';
import { viewSize, uprightMatrix, rectToPdf } from '../lib/geometry.js';
import { unzipSync, zipSync } from 'fflate';
import { PDFObjectCopier, PDFPage } from '@cantoo/pdf-lib';

export const PAPER = { A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008] };
export const paper = (size, wide) => { const p = PAPER[size] || PAPER.A4; return wide ? [p[1], p[0]] : p; };

function reorder(doc, order) {
  // Rebuild the page tree as one flat list, copying down anything a page inherited.
  const pages = doc.getPages(), root = doc.catalog.Pages(), rootRef = doc.catalog.get(N('Pages'));
  for (const p of pages) for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    if (p.node.get(N(k))) continue;
    const v = p.node.getInheritableAttribute(N(k));
    if (v) p.node.set(N(k), v);
  }
  for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) root.delete(N(k));
  order.forEach((i) => pages[i].node.set(N('Parent'), rootRef));
  root.set(N('Kids'), doc.context.obj(order.map((i) => pages[i].ref)));
  root.set(N('Count'), doc.context.obj(order.length));
  doc.pageCache.invalidate();
  doc.pageCount = order.length;
}
const editPages = (fn) => async (bytes, a) => (await change(bytes, async (doc) => {
  const pages = doc.getPages(), list = parsePages(a.pages, pages.length);
  await fn(doc, list.map((i) => pages[i]), a, list, pages);
})).bytes;

export const rotate = editPages((doc, ps, a) => ps.forEach((p) => p.setRotation({ type: 'degrees', angle: (((p.getRotation().angle + Number(a.by || 90)) % 360) + 360) % 360 })));

export async function remove(bytes, { pages }) {
  const { bytes: out } = await change(bytes, (doc) => {
    const all = doc.getPages(), list = parsePages(pages, all.length);
    if (!String(pages ?? '').length) throw new Error('Choose which pages to delete.');
    if (list.length >= all.length) throw new Error('A PDF needs at least one page.');
    const gone = list.map((i) => all[i]);
    reorder(doc, all.map((_, i) => i).filter((i) => !list.includes(i)));
    dropFieldsOn(doc, gone);
    // Removing the page object itself means its contents cannot be recovered from the saved file.
    gone.forEach((p) => doc.context.delete(p.ref));
  });
  return tidy(out);
}
export const keep = async (bytes, { pages }) => {
  const n = (await load(bytes)).getPageCount(), list = parsePages(pages, n);
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !list.includes(i));
  return rest.length ? remove(bytes, { pages: rest }) : bytes;
};
function dropFieldsOn(doc, pages) {
  const refs = new Set(pages.flatMap((p) => annotsOf(p).filter((a) => name(get(a.dict, 'Subtype')) === 'Widget').map((a) => a.ref.toString())));
  const form = get(doc.catalog, 'AcroForm');
  if (!refs.size || !(form instanceof PDFDict)) return;
  const prune = (arr) => arr.asArray().filter((r) => {
    if (refs.has(r.toString())) return false;
    const d = doc.context.lookup(r), kids = get(d, 'Kids');
    if (kids instanceof PDFArray) { const k = prune(kids); d.set(N('Kids'), doc.context.obj(k)); return k.length > 0; }
    return true;
  });
  const fields = get(form, 'Fields');
  if (fields instanceof PDFArray) form.set(N('Fields'), doc.context.obj(prune(fields)));
}

export const order = async (bytes, { order: list }) => (await change(bytes, (doc) => reorder(doc, list))).bytes;
export const reverse = async (bytes) => (await change(bytes, (doc) => reorder(doc, doc.getPages().map((_, i) => i).reverse()))).bytes;
export const move = async (bytes, { pages, to }) => (await change(bytes, (doc) => {
  const n = doc.getPageCount(), list = parsePages(pages, n), rest = Array.from({ length: n }, (_, i) => i).filter((i) => !list.includes(i));
  const at = Math.max(0, Math.min(rest.length, Number(to || 1) - 1));
  rest.splice(at, 0, ...list);
  reorder(doc, rest);
})).bytes;
export const duplicate = async (bytes, { pages }) => (await change(bytes, async (doc) => {
  const list = parsePages(pages, doc.getPageCount()).sort((a, b) => b - a);
  for (const i of list) { const [c] = await doc.copyPages(doc, [i]); doc.insertPage(i + 1, c); adoptFields(doc, [c]); }
})).bytes;
export const blank = async (bytes, { after = 0, count = 1 }) => (await change(bytes, (doc) => {
  const n = doc.getPageCount(), at = Math.max(0, Math.min(n, Number(after)));
  const [w, h] = viewSize(infoOf(doc.getPage(Math.max(0, at - 1))));
  for (let k = 0; k < Math.min(200, count); k++) doc.insertPage(at, [w, h]);
})).bytes;

// Copied pages keep their form widgets, but the fields must be listed in the new file's form.
function adoptFields(doc, pages) {
  const roots = new Map();
  for (const p of pages) for (const a of annotsOf(p)) {
    if (name(get(a.dict, 'Subtype')) !== 'Widget') continue;
    let ref = a.ref, d = a.dict;
    while (d.get(N('Parent')) instanceof PDFRef) { ref = d.get(N('Parent')); d = doc.context.lookup(ref); }
    roots.set(ref.toString(), { ref, d });
  }
  if (!roots.size) return;
  const form = doc.getForm(), have = new Set(form.getFields().map((x) => x.getName()));
  for (const { ref, d } of roots.values()) {
    let t = str(get(d, 'T')) || 'Field';
    if (have.has(t)) { let k = 2; while (have.has(`${t} ${k}`)) k++; t = `${t} ${k}`; d.set(N('T'), S(t)); }
    have.add(t);
    form.acroForm.addField(ref);
  }
}
// Layers that were switched off must stay off in the joined file.
function joinLayers(doc, src, cp) {
  const from = get(src.catalog, 'OCProperties');
  if (!(from instanceof PDFDict)) return;
  const add = cp.copy(from), have = get(doc.catalog, 'OCProperties');
  if (!(have instanceof PDFDict)) { doc.catalog.set(N('OCProperties'), doc.context.register(add)); return; }
  const mix = (a, b, key) => { const x = get(a, key), y = get(b, key); if (!(y instanceof PDFArray)) return; if (x instanceof PDFArray) y.asArray().forEach((v) => x.push(v)); else a.set(N(key), y); };
  mix(have, add, 'OCGs');
  const D = get(have, 'D'), E = get(add, 'D');
  if (!(E instanceof PDFDict)) return;
  if (!(D instanceof PDFDict)) { have.set(N('D'), E); return; }
  // The first file's default wins, so the second file's layers are listed one by one.
  const off = name(get(E, 'BaseState')) === 'OFF', on = new Set(get(E, 'ON') instanceof PDFArray ? get(E, 'ON').asArray().map(String) : []);
  for (const k of ['OFF', 'Order', 'RBGroups', 'AS']) mix(D, E, k);
  if (off) { const list = get(add, 'OCGs').asArray().filter((r) => !on.has(String(r))); const cur = get(D, 'OFF'); if (cur instanceof PDFArray) list.forEach((r) => cur.push(r)); else D.set(N('OFF'), doc.context.obj(list)); }
  if (name(get(D, 'BaseState')) === 'OFF' && !off) { const o = new Set(get(E, 'OFF') instanceof PDFArray ? get(E, 'OFF').asArray().map(String) : []), list = get(add, 'OCGs').asArray().filter((r) => !o.has(String(r))), cur = get(D, 'ON'); if (cur instanceof PDFArray) list.forEach((r) => cur.push(r)); else D.set(N('ON'), doc.context.obj(list)); }
}
async function append(doc, bytes, at, only) {
  const src = bytes instanceof Uint8Array ? await load(bytes) : bytes, idx = parsePages(only, src.getPageCount());
  const cp = PDFObjectCopier.for(src.context, doc.context), all = src.getPages();
  const copied = idx.map((i) => { const node = cp.copy(all[i].node); return PDFPage.of(node, doc.context.register(node), doc); });
  joinLayers(doc, src, cp);
  copied.forEach((p, k) => doc.insertPage(at + k, p));
  // form fonts used by the copied fields
  const from = get(get(get(src.catalog, 'AcroForm'), 'DR'), 'Font');
  adoptFields(doc, copied);
  if (from instanceof PDFDict) {
    const form = doc.getForm().acroForm.dict;
    let dr = get(form, 'DR'); if (!(dr instanceof PDFDict)) { dr = doc.context.obj({}); form.set(N('DR'), dr); }
    let fonts = get(dr, 'Font'); if (!(fonts instanceof PDFDict)) { fonts = doc.context.obj({}); dr.set(N('Font'), fonts); }
    for (const [k, v] of from.entries()) if (!fonts.has(k)) fonts.set(k, cp.copy(v));
  }
  return copied.length;
}
export const insert = async (bytes, { file, after, pages }) => (await change(bytes, async (doc) => {
  const n = doc.getPageCount();
  await append(doc, file, after === '' || after == null ? n : Math.max(0, Math.min(n, Number(after))), pages);
})).bytes;

// files: [{ name, bytes, pages? }]
export async function merge(files, { bookmarks = true } = {}) {
  const doc = await load(files[0].bytes);
  if (files[0].pages) reorderKeep(doc, parsePages(files[0].pages, doc.getPageCount()));
  const starts = [0];
  for (const f of files.slice(1)) { starts.push(doc.getPageCount()); await append(doc, f.bytes, doc.getPageCount(), f.pages); }
  if (bookmarks) {
    const { readOutline, writeOutline } = await import('./document.js');
    const first = readOutline(doc);
    writeOutline(doc, files.map((f, i) => ({ title: f.name.replace(/\.pdf$/i, ''), page: starts[i], kids: i ? [] : first })));
  }
  return tidy(await save(doc));
}
function reorderKeep(doc, list) { reorder(doc, list); }

export async function extract(bytes, list) {
  const src = await load(bytes), doc = await create();
  await append(doc, src, 0, list);
  return save(doc);
}
export async function split(bytes, { how, every = 1, ranges = '', mb = 5 }, base = 'Part') {
  const src = await load(bytes), n = src.getPageCount(), all = Array.from({ length: n }, (_, i) => i);
  let groups;
  if (how === 'every') { groups = []; for (let i = 0; i < n; i += Math.max(1, +every)) groups.push(all.slice(i, i + Math.max(1, +every))); }
  else if (how === 'ranges') groups = String(ranges).split(/[;\n]+/).filter((s) => s.trim()).map((s) => parsePages(s, n));
  else if (how === 'bookmarks') {
    const { readOutline } = await import('./document.js');
    const marks = readOutline(src).filter((b) => b.page != null).sort((a, b) => a.page - b.page);
    if (!marks.length) throw new Error('This file has no bookmarks to split at.');
    const at = [...new Set([0, ...marks.map((b) => b.page)])];
    groups = at.map((s, i) => all.slice(s, at[i + 1] ?? n));
    groups.names = groups.map((g) => marks.find((b) => b.page === g[0])?.title);
  } else {
    const max = +mb * 1024 * 1024; groups = []; let cur = [];
    for (const i of all) {
      const size = (await extract(bytes, [...cur, i])).length;
      if (cur.length && size > max) { groups.push(cur); cur = [i]; } else cur.push(i);
    }
    if (cur.length) groups.push(cur);
  }
  if (!groups.length) throw new Error('Write the page ranges, one file per line.');
  const out = [];
  for (const [i, g] of groups.entries()) out.push({ name: `${groups.names?.[i]?.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60) || `${base} ${i + 1}`}.pdf`, bytes: await extract(bytes, g) });
  const seen = {}; out.forEach((f) => { seen[f.name] = (seen[f.name] || 0) + 1; if (seen[f.name] > 1) f.name = f.name.replace('.pdf', ` (${seen[f.name]}).pdf`); });
  return out;
}

export const crop = editPages((doc, ps, a) => ps.forEach((p) => {
  const info = infoOf(p), [w, h] = viewSize(info);
  const r = a.rect || [mm(a.left), mm(a.top), w - mm(a.right), h - mm(a.bottom)];
  if (r[2] - r[0] < 10 || r[3] - r[1] < 10) throw new Error('That would leave almost nothing of the page.');
  const [x0, y0, x1, y1] = rectToPdf(info, [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(w, r[2]), Math.min(h, r[3])]);
  p.setCropBox(x0, y0, x1 - x0, y1 - y0);
}));
const mm = (v) => (Number(v) || 0) * 2.83465;
export const uncrop = editPages((doc, ps) => ps.forEach((p) => p.node.delete(N('CropBox'))));

export const resize = editPages((doc, ps, a) => ps.forEach((p) => {
  const { box, rot } = infoOf(p), [vw, vh] = viewSize({ box, rot });
  let [W, H] = paper(a.size, a.turn === 'auto' ? vw > vh : a.turn === 'wide');
  if (rot % 180) [W, H] = [H, W];
  const s = a.fit === 'page only' ? 1 : Math.min(W / (box[2] - box[0]), H / (box[3] - box[1]));
  p.scaleContent(s, s); p.scaleAnnotations(s, s);
  const cx = ((box[0] + box[2]) / 2) * s, cy = ((box[1] + box[3]) / 2) * s;
  for (const k of ['CropBox', 'TrimBox', 'BleedBox', 'ArtBox']) p.node.delete(N(k));
  p.setMediaBox(cx - W / 2, cy - H / 2, W, H);
}));

export async function impose(bytes, { per = 2, size = 'A4', border = false, booklet = false }) {
  const src = await load(await flattenAll(bytes)), doc = await create();
  const pages = src.getPages(), slots = [];
  if (booklet) {
    const n = Math.ceil(pages.length / 4) * 4;
    for (let i = 0; i < n / 2; i++) slots.push(...(i % 2 ? [i, n - 1 - i] : [n - 1 - i, i]));
    per = 2;
  } else slots.push(...pages.keys());
  per = +per;
  const emb = await doc.embedPages(pages, pages.map((p) => { const [l, b, r, t] = infoOf(p).box; return { left: l, bottom: b, right: r, top: t }; }));
  const [vw, vh] = viewSize(infoOf(pages[0]));
  const grid = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] }[per] || [2, 1];
  const upright = vh >= vw;
  const wide = [2, 6].includes(per) ? upright : !upright;
  const [cols, rows] = wide ? grid : [Math.min(...grid), Math.max(...grid)];
  const [W, H] = paper(size, wide), pad = 14, cw = (W - pad) / cols, ch = (H - pad) / rows;
  for (let i = 0; i < slots.length; i += per) {
    const page = doc.addPage([W, H]), ink = new Ink(doc);
    for (let k = 0; k < per && i + k < slots.length; k++) {
      const p = pages[slots[i + k]];
      if (!p) continue;
      const info = infoOf(p), [w, h] = viewSize(info), s = Math.min((cw - pad) / w, (ch - pad) / h);
      const x = pad / 2 + (k % cols) * cw + (cw - w * s) / 2, y = H - pad / 2 - (Math.floor(k / cols) + 1) * ch + (ch - h * s) / 2;
      const e = emb[slots[i + k]];
      // undo the page's own box offset and rotation, then place it
      const [a, b, c, d, tx, ty] = uprightMatrix({ box: [0, 0, info.box[2] - info.box[0], info.box[3] - info.box[1]], rot: info.rot });
      const det = a * d - b * c, inv = [d / det, -b / det, -c / det, a / det, (c * ty - d * tx) / det, (b * tx - a * ty) / det];
      await e.embed();
      ink.push().matrix([s, 0, 0, s, x, y]).xobject(e.ref, inv).pop();
      if (border) ink.stroke('#999999', 0.5).rect(x, y, w * s, h * s, 'S');
    }
    ink.layer(page);
  }
  return save(doc);
}

export const labels = async (bytes, { from = 1, style = 'D', prefix = '', start = 1 }) => (await change(bytes, (doc) => {
  const cat = doc.catalog, old = get(get(cat, 'PageLabels'), 'Nums'), map = new Map();
  if (old instanceof PDFArray) for (let i = 0; i < old.size(); i += 2) map.set(old.lookup(i).asNumber(), old.lookup(i + 1));
  if (!map.has(0)) map.set(0, doc.context.obj({ S: 'D' }));
  const d = doc.context.obj({ St: Number(start) || 1 });
  if (style !== 'none') d.set(N('S'), N(style));
  if (prefix) d.set(N('P'), S(prefix));
  map.set(Math.max(0, Number(from) - 1), d);
  cat.set(N('PageLabels'), doc.context.obj({ Nums: [...map].sort((a, b) => a[0] - b[0]).flat() }));
})).bytes;
export function readLabels(doc, n) {
  const nums = get(get(doc.catalog, 'PageLabels'), 'Nums');
  if (!(nums instanceof PDFArray)) return null;
  const rules = [];
  for (let i = 0; i + 1 < nums.size(); i += 2) { const d = nums.lookup(i + 1); if (d instanceof PDFDict) rules.push({ at: nums.lookup(i).asNumber(), s: name(get(d, 'S')), p: str(get(d, 'P')) || '', st: get(d, 'St')?.asNumber?.() ?? 1 }); }
  const roman = (v) => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [k, t]) => { while (v >= k) { s += t; v -= k; } return s; }, '');
  return Array.from({ length: n }, (_, i) => {
    const r = rules.findLast((x) => x.at <= i);
    if (!r) return String(i + 1);
    const v = r.st + i - r.at, abc = String.fromCharCode(97 + ((v - 1) % 26)).repeat(Math.ceil(v / 26));
    return r.p + ({ D: v, r: roman(v), R: roman(v).toUpperCase(), a: abc, A: abc.toUpperCase() }[r.s] ?? '');
  });
}

/* ---------- making new files ---------- */
export async function fromImages(files, { size = 'A4', margin = 10, fit = 'fit' } = {}) {
  const doc = await create();
  for (const f of files) {
    const img = await embedImage(doc, f.bytes), m = mm(margin);
    const [W, H] = size === 'Same as picture' ? [img.width * 0.75, img.height * 0.75] : paper(size, img.width > img.height);
    const pad = size === 'Same as picture' ? 0 : m, page = doc.addPage([W, H]);
    const s = (fit === 'fill' ? Math.max : Math.min)((W - 2 * pad) / img.width, (H - 2 * pad) / img.height);
    page.drawImage(img, { x: (W - img.width * s) / 2, y: (H - img.height * s) / 2, width: img.width * s, height: img.height * s });
  }
  return save(doc);
}
// Two photos at true ID-1 card size (85.6 x 54 mm) on one A4 sheet, ready to print.
export async function idCard({ front, back, note = '', scale = 1 }) {
  const doc = await create(), [W, H] = PAPER.A4, page = doc.addPage([W, H]), ink = new Ink(doc);
  const cw = 85.6 * 2.83465 * scale, ch = 54 * 2.83465 * scale, x = (W - cw) / 2;
  const slots = [[front, H / 2 + 24], [back, H / 2 - 24 - ch]];
  for (const [bytes, y] of slots) {
    if (!bytes) continue;
    const img = await embedImage(doc, bytes), s = Math.max(cw / img.width, ch / img.height);
    ink.push().rect(x, y, cw, ch, 'W n').image(img, x + (cw - img.width * s) / 2, y + (ch - img.height * s) / 2, img.width * s, img.height * s).pop();
    ink.stroke('#aaaaaa', 0.4).rect(x, y, cw, ch, 'S');
  }
  if (note) await ink.text(note, W / 2, H / 2 - 60 - ch, 11, { align: 'center' });
  ink.layer(page);
  return save(doc);
}
export async function fromText({ text, title = '', size = 'A4', font = 11, family = 'sans' }) {
  const doc = await create(), [W, H] = paper(size), m = 60, width = W - 2 * m;
  let page, ink, y;
  const next = () => { if (ink) ink.layer(page); page = doc.addPage([W, H]); ink = new Ink(doc); y = H - m; };
  next();
  const put = async (t, s, style = {}, indent = 0, mark = '') => {
    const lines = await wrap(doc, t, s, width - indent, { family, ...style });
    for (const [i, l] of lines.entries()) {
      if (y - s * 1.4 < m) next();
      y -= s * 1.4;
      if (!i && mark) await ink.text(mark, m + indent - 14, y, s, { family });
      await ink.text(l, m + indent, y, s, { family, ...style });
    }
  };
  if (title) { doc.setTitle(title); doc.catalog.set(N('Lang'), S(/[\u0900-\u097f]/.test(title + text) ? 'hi-IN' : 'en-IN')); }
  for (const raw of clean(text).split('\n')) {
    const t = raw.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1');
    let k;
    if (!t.trim()) y -= font * 0.7;
    else if ((k = t.match(/^(#{1,3})\s+(.*)/))) { y -= font * 0.6; await put(k[2], font * [2, 1.55, 1.25][k[1].length - 1], { bold: true }); y -= font * 0.3; }
    else if ((k = t.match(/^\s*[-*•]\s+(.*)/))) await put(k[1], font, {}, 18, '•');
    else if ((k = t.match(/^\s*(\d+[.)])\s+(.*)/))) await put(k[2], font, {}, 22, k[1]);
    else await put(t, font, { bold: /^\*\*.+\*\*$/.test(raw.trim()) });
  }
  ink.layer(page);
  return save(doc);
}
export async function blankFile({ size = 'A4', pages = 1 } = {}) {
  const doc = await create();
  for (let i = 0; i < pages; i++) doc.addPage(paper(size));
  return save(doc);
}
export const zip = (files) => zipSync(Object.fromEntries(files.map((f) => [f.name, [f.bytes, { level: 0 }]])));
export { unzipSync, contents, withDoc, fontFor, PDFName };
