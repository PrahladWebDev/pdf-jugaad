// Changing what is already on the page: text, pictures, lines and links.
import { change, load, parsePages, infoOf, Ink, N, S, get, name, nums, str, addAnnot, dropAnnots, annotsOf, wrap, fontFor, PDFArray, PDFDict } from './core.js';
import { withDoc, withPage, pageInfo, eachObject, objBounds, objMatrix, objColor, TYPE } from './pdfium.js';
import { readPage, readAll, linesOf, blocksOf, search, fontName } from './text.js';
import { rectToView, rectToPdf, toPdf, toView, union } from '../lib/geometry.js';
import { env } from './env.js';
import { cutText, changedOutside, LOOKS_SAME } from './surgery.js';

const COMPLEX = /[\u0590-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/; // scripts whose letters join or reorder
const letters = (words) => { const c = new Map(); for (const ch of words.map((w) => w.t).join('').replace(/\s/g, '')) c.set(ch, (c.get(ch) || 0) + 1); return c; };
const sameLetters = (a, b) => { for (const k of new Set([...a.keys(), ...b.keys()])) if ((a.get(k) || 0) !== (b.get(k) || 0)) return false; return true; };
const familyOf = (n) => (/cour|mono|consol|typewriter/i.test(n) ? 'mono' : /times|serif|roman|georgia|garamond|cambria|minion|book|palat/i.test(n) && !/sans/i.test(n) ? 'serif' : 'sans');

const wider = (v, by) => [v[0] - by, v[1] - by, v[2] + by, v[3] + by];
const newWords = (now, before) => now.filter((w) => !before.some((o) => o.t === w.t && Math.abs(o.v[0] - w.v[0]) < 1 && Math.abs(o.v[1] - w.v[1]) < 1)).map((w) => w.v);

// What can be clicked in edit mode on one page.
export const targets = (bytes, i) => withDoc(bytes, async (m, d) => {
  const p = readPage(m, d, i), text = blocksOf(linesOf(p.words)).map((b) => ({ kind: 'text', v: b.v, text: b.text, lines: b.lines.length, objs: b.objs, nested: b.nested, size: Math.round(b.st.size * 10) / 10, color: b.st.color, font: b.st.font, bold: !!b.st.bold, angle: b.st.angle }));
  const objs = withPage(m, d, i, (page) => {
    const info = pageInfo(m, page), out = [];
    eachObject(m, page, (o, k) => {
      const t = m.FPDFPageObj_GetType(o), b = objBounds(m, o);
      if (!b || t === TYPE.text) return;
      const v = rectToView(info, b);
      if ((v[2] - v[0]) * (v[3] - v[1]) > p.w * p.h * 0.97) return;
      out.push({ kind: { 2: 'shape', 3: 'picture', 4: 'shading', 5: 'group' }[t], index: k, v });
    });
    return out;
  });
  return { text, objs };
});

// Replace one block's text. PDFium keeps the original font when it holds every letter;
// otherwise the text is redrawn in a matching built-in font, or Mukta for Hindi.
// `v` is the area the reader clicked. Words stored in the same piece but lying elsewhere are put back as they were.
export async function setText(bytes, { page, objs, text, size, color, v, wrapTo = true }) {
  if (!objs?.length) throw new Error('This text sits inside a grouped drawing and cannot be edited in place.');
  text = String(text ?? '');
  const before = await withDoc(bytes, (m, d) => readPage(m, d, page));
  const old = before.words.filter((w) => [...w.objs].some((o) => objs.includes(o)));
  const mid = (w) => [(w.v[0] + w.v[2]) / 2, (w.v[1] + w.v[3]) / 2], inV = (w) => { const [x, y] = mid(w); return !v || (x >= v[0] - 1 && x <= v[2] + 1 && y >= v[1] - 1 && y <= v[3] + 1); };
  const chosen = old.filter(inV), stranded = linesOf(old.filter((w) => !inV(w)));
  const others = before.words.filter((w) => !old.includes(w));
  if (!chosen.length) throw new Error('The page changed. Click the text again.');
  if (old.some((w) => w.st.stencil)) throw new Error('This text is a stencil for the colours behind it, so it cannot be edited. Nothing was changed.');
  if (old.some((w) => [...w.objs].some((o) => others.some((x) => x.objs.has(o))))) throw new Error('This text is joined to other text and cannot be edited on its own.');
  const blocks = blocksOf(linesOf(chosen)), first = blocks[0], st = first.st, lines = first.lines;
  const info = before.info, all = union(chosen.map((w) => w.f)), down0 = [Math.sin((st.angle * Math.PI) / 180), -Math.cos((st.angle * Math.PI) / 180)];
  const target = letters(others);
  for (const ch of (text + stranded.map((l) => l.text).join('')).replace(/\s/g, '')) target.set(ch, (target.get(ch) || 0) + 1);

  const newSize = +size || st.size, ratio = newSize / st.size, step = lines.length > 1 ? ((lines.at(-1).f[3] - lines[0].f[3]) / (lines.length - 1)) * ratio : newSize * 1.25;
  const width = Math.max(all[2] - all[0], 1) + st.size * 0.5;
  const known = await withDoc(bytes, async (m, d) => {
    const set = new Set(), n = m.FPDF_GetPageCount(d);
    for (let k = Math.max(0, page - 3); k < Math.min(n, page + 4); k++) for (const w of readPage(m, d, k).words) if (w.st.font === st.font && w.st.subset === st.subset) for (const c of w.t) set.add(c);
    return set;
  });
  const all4 = text + stranded.map((l) => l.text).join('');
  const canReuse = !COMPLEX.test(all4) && [...text].every((c) => !c.trim() || known.has(c));

  // Take the old text out in two independent ways: with PDFium, and directly from the page's commands.
  // If both leave the same picture, nothing else was disturbed. If not, the one that changed less wins, if it is clean.
  const keepsWords = async (out) => sameLetters(letters((await withDoc(out, (m, d) => readPage(m, d, page))).words), letters(others));
  const byPdfium = await withDoc(bytes, (m, d) => withPage(m, d, page, (pg) => {
    [...objs].sort((x, y) => y - x).forEach((k) => { const o = m.FPDFPage_GetObject(pg, k); m.FPDFPage_RemoveObject(pg, o); m.FPDFPageObj_Destroy(o); });
    m.FPDFPage_GenerateContent(pg);
  }), { save: true }).then((r) => r.bytes, () => null);
  const byHand = await cutText(bytes, page, objs).catch(() => null);
  const good = [];
  for (const out of [byHand, byPdfium]) if (out && (await keepsWords(out))) good.push(out);
  let cut = good.length === 2 && (await changedOutside(good[0], good[1], page, [])) < LOOKS_SAME ? good[0] : null;
  if (!cut) {
    const mine = old.map((w) => wider(w.v, st.size * 0.5));
    for (const out of good) if ((await changedOutside(bytes, out, page, mine)) < LOOKS_SAME * 2) { cut = out; break; }
  }
  if (!cut) throw new Error('This page stores its text in a way that cannot be edited safely. Nothing was changed.');

  if (canReuse && text.trim()) {
    const { bytes: out } = await withDoc(bytes, (m, d) => withPage(m, d, page, (pg) => {
      const src = m.FPDFPage_GetObject(pg, [...chosen[0].objs][0]), font = m.FPDFTextObj_GetFont(src), mx = objMatrix(m, src), col = color ? [...[1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16)), 255] : objColor(m, src);
      const objColorOf = objColor(m, src), p = m.alloc(32); m.FPDFTextObj_GetFontSize(src, p); const fs = m.f32(p);
      const start = [first.lines[0].o[0], first.lines[0].o[1]];
      const make = (t, ratio = 1) => { const o = m.FPDFPageObj_CreateTextObj(d, font, fs), s = m.utf16(t); m.FPDFText_SetText(o, s); m.free(s); m.setF(p, [mx[0] * ratio, mx[1] * ratio, mx[2] * ratio, mx[3] * ratio, 0, 0]); m.FPDFPageObj_SetMatrix(o, p); return o; };
      const wide = (t) => { const o = make(t, ratio), b = objBounds(m, o); m.FPDFPageObj_Destroy(o); return b ? Math.max(Math.abs(b[2]), Math.abs(b[0]), st.angle % 180 ? Math.abs(b[3]) : 0, st.angle % 180 ? Math.abs(b[1]) : 0) : 0; };
      const rows = [];
      for (const para of text.split('\n')) {
        let cur = '';
        for (const w of para.split(/\s+/).filter(Boolean)) { const next = cur ? `${cur} ${w}` : w; if (!cur || !wrapTo || lines.length === 1 || wide(next) <= width) cur = next; else { rows.push(cur); cur = w; } }
        rows.push(cur);
      }
      const at = Math.min(...objs);
      [...objs].sort((a, b) => b - a).forEach((k) => { const o = m.FPDFPage_GetObject(pg, k); m.FPDFPage_RemoveObject(pg, o); m.FPDFPageObj_Destroy(o); });
      const down = [down0[0] * step, down0[1] * step];
      rows.forEach((t, k) => {
        if (!t) return;
        const o = make(t, ratio);
        m.setF(p, [mx[0] * ratio, mx[1] * ratio, mx[2] * ratio, mx[3] * ratio, start[0] + down[0] * k, start[1] + down[1] * k]);
        m.FPDFPageObj_SetMatrix(o, p);
        m.FPDFPageObj_SetFillColor(o, ...col);
        m.FPDFPage_InsertObjectAtIndex(pg, o, Math.min(at + k, m.FPDFPage_CountObjects(pg)));
      });
      for (const l of stranded) { const o = make(l.text); m.setF(p, [mx[0], mx[1], mx[2], mx[3], l.o[0], l.o[1]]); m.FPDFPageObj_SetMatrix(o, p); m.FPDFPageObj_SetFillColor(o, ...objColorOf); m.FPDFPage_InsertObjectAtIndex(pg, o, Math.min(at, m.FPDFPage_CountObjects(pg))); }
      m.free(p);
      m.FPDFPage_GenerateContent(pg);
    }), { save: true });
    // Read the page back. If anything else changed, throw this attempt away.
    const after = await withDoc(out, (m, d) => readPage(m, d, page));
    if (sameLetters(letters(after.words), target) && (await changedOutside(cut, out, page, newWords(after.words, others).map((v) => wider(v, st.size * 0.5)))) < LOOKS_SAME * 2) return { bytes: out, font: st.font };
  }

  if (!text.trim() && !stranded.length) return { bytes: cut, font: st.font };
  const style = { family: familyOf(st.font), bold: !!st.bold, italic: st.italic };
  const { bytes: out } = await change(cut, async (doc) => {
    const pg = doc.getPage(page), ink = new Ink(doc), a = ((st.angle || 0) * Math.PI) / 180;
    let rows = text.split('\n');
    if (wrapTo && lines.length > 1) rows = await wrap(doc, text, newSize, width, style);
    const down = [down0[0] * step, down0[1] * step];
    for (const l of stranded) {
      ink.push().matrix([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), l.o[0], l.o[1]]);
      await ink.text(l.text, 0, 0, l.st.size, { family: familyOf(l.st.font), bold: !!l.st.bold, italic: l.st.italic, color: l.st.color });
      ink.pop();
    }
    for (const [k, t] of (text.trim() ? rows : []).entries()) {
      ink.push().matrix([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), first.lines[0].o[0] + down[0] * k, first.lines[0].o[1] + down[1] * k]);
      await ink.text(t, 0, 0, newSize, { ...style, color: color || st.color });
      ink.pop();
    }
    ink.layer(pg);
  });
  return { bytes: out, font: COMPLEX.test(text) ? 'Mukta' : style.family, swapped: true };
}

export async function replaceAll(bytes, { find, replace = '', matchCase, whole, regex, pages }) {
  if (!find) throw new Error('Write the words to find.');
  let count = 0, skipped = 0;
  const n = await withDoc(bytes, (m, d) => m.FPDF_GetPageCount(d));
  for (const page of parsePages(pages, n)) {
    env.progress(page / n);
    for (let guard = 0, from = 0; guard < 500; guard++) {
      const lines = await withDoc(bytes, (m, d) => linesOf(readPage(m, d, page).words));
      let done = true;
      for (let i = from; i < lines.length; i++) {
        const l = lines[i], hits = search([{ words: l.words }], find, { matchCase, whole, regex });
        if (!hits.length) continue;
        const src = regex ? find : find.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        const re = new RegExp(whole ? `(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])` : src, `gu${matchCase ? '' : 'i'}`);
        try { bytes = (await setText(bytes, { page, objs: l.objs, v: l.v, text: l.text.replace(re, regex ? replace : () => replace), wrapTo: false })).bytes; count += hits.length; } catch { skipped += hits.length; }
        from = i + 1; done = false;
        break;
      }
      if (done) break;
    }
  }
  if (!count) throw new Error(skipped ? 'The words were found, but that text cannot be edited safely.' : `“${find}” was not found.`);
  return { bytes, count, skipped };
}

// dx, dy and sx, sy are in view points; the object keeps its place in the stacking order.
export async function object(bytes, { page, index, to, remove, color }) {
  let was;
  const { bytes: out } = await withDoc(bytes, (m, d) => withPage(m, d, page, (pg) => {
    const o = m.FPDFPage_GetObject(pg, index), info = pageInfo(m, pg);
    if (!o) throw new Error('The page changed. Click the object again.');
    const a = objBounds(m, o);
    was = rectToView(info, a);
    if (remove) { m.FPDFPage_RemoveObject(pg, o); m.FPDFPageObj_Destroy(o); }
    else {
      if (to) {
        const b = rectToPdf(info, to), sx = (b[2] - b[0]) / (a[2] - a[0] || 1), sy = (b[3] - b[1]) / (a[3] - a[1] || 1);
        m.FPDFPageObj_Transform(o, sx, 0, 0, sy, b[0] - a[0] * sx, b[1] - a[1] * sy);
      }
      if (color) m.FPDFPageObj_SetFillColor(o, ...[1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16)), 255);
    }
    m.FPDFPage_GenerateContent(pg);
  }), { save: true });
  if ((await changedOutside(bytes, out, page, to ? [was, to] : [was])) > LOOKS_SAME) throw new Error('This page uses special colours or effects that would be damaged by the change. Nothing was changed.');
  return out;
}

/* ---------- links ---------- */
const linkDict = (doc, page, v, { url, to }) => {
  const d = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: rectToPdf(infoOf(page), v), Border: [0, 0, 0], F: 4 });
  if (url) d.set(N('A'), doc.context.obj({ S: 'URI', URI: S(url) })); else d.set(N('Dest'), doc.context.obj([doc.getPage(to).ref, 'Fit']));
  if (url) get(d, 'A').set(N('URI'), doc.context.obj(asciiString(url)));
  return d;
};
import { PDFString } from './core.js';
const asciiString = (u) => PDFString.of(encodeURI(decodeURISafe(u)).replace(/([()\\])/g, '\\$1'));
const decodeURISafe = (u) => { try { return decodeURI(u); } catch { return u; } };
export const link = async (bytes, { page, v, url, to }) => {
  if (url && !/^(https?:|mailto:|tel:)/i.test(url)) url = /@/.test(url) && !/\//.test(url) ? `mailto:${url}` : `https://${url}`;
  return (await change(bytes, (doc) => {
    if (!url && !(to >= 1 && to <= doc.getPageCount())) throw new Error('Write a web address or a page number in this file.');
    const p = doc.getPage(page); addAnnot(p, linkDict(doc, p, v, { url, to: to - 1 }));
  })).bytes;
};
export async function autoLinks(bytes) {
  const hits = await withDoc(bytes, async (m, d) => search(await readAll(m, d), '(?:https?:\\/\\/|www\\.)[^\\s<>"]+[^\\s<>".,;:!?)\\]]|[\\w.+-]+@[\\w-]+\\.[\\w.]+\\w', { regex: true }));
  if (!hits.length) throw new Error('No web or email addresses were found.');
  return (await change(bytes, (doc) => hits.forEach((h) => { const p = doc.getPage(h.page); addAnnot(p, linkDict(doc, p, h.v, { url: /@/.test(h.text) && !/^http/i.test(h.text) ? `mailto:${h.text}` : h.text.replace(/^www\./i, 'https://www.') })); }))).bytes;
}
export const clearLinks = async (bytes) => (await change(bytes, (doc) => { if (!doc.getPages().reduce((s, p) => s + dropAnnots(p, (a) => name(get(a.dict, 'Subtype')) === 'Link'), 0)) throw new Error('There are no links in this file.'); })).bytes;
export async function readLinks(doc) {
  const idx = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  return doc.getPages().flatMap((p, i) => annotsOf(p).filter((a) => name(get(a.dict, 'Subtype')) === 'Link').map((a) => {
    const act = get(a.dict, 'A'), dest = get(a.dict, 'Dest') || get(act, 'D');
    return { page: i, v: rectToView(infoOf(p), nums(get(a.dict, 'Rect'))), url: str(get(act, 'URI')), to: dest instanceof PDFArray ? idx.get(String(dest.get(0))) : undefined };
  }));
}
export { load, toView, fontFor, fontName, PDFDict };
