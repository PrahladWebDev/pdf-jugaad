// Reads a page as words -> lines -> blocks, with positions in both coordinate systems.
import { pageInfo, withPage, eachObject, objBounds, objColor, objMatrix, TYPE } from './pdfium.js';
import { rectToView, viewSize, union } from '../lib/geometry.js';

// Rectangle in the text's own reading direction, so sideways text groups into lines too.
const frame = (v, dir) => (dir === 90 ? [v[1], -v[2], v[3], -v[0]] : dir === 180 ? [-v[2], -v[3], -v[0], -v[1]] : dir === 270 ? [-v[3], v[0], -v[1], v[2]] : v);

export function fontName(m, font) { return m.str((p, n) => m.FPDFFont_GetBaseFontName(font, p, n), false); }

export function readPage(m, doc, index) {
  try { return readGoodPage(m, doc, index); } catch (e) {
    if (e.name !== 'PageError') throw e;
    return { info: { box: [0, 0, 595, 842], rot: 0 }, w: 595, h: 842, words: [], broken: true };
  }
}
function readGoodPage(m, doc, index) {
  return withPage(m, doc, index, (page) => {
    const info = pageInfo(m, page), [W, H] = viewSize(info);
    const tp = m.FPDFText_LoadPage(page), n = m.FPDFText_CountChars(tp), buf = m.alloc(64);
    const ids = new Map();
    eachObject(m, page, (o, i) => { if (m.FPDFPageObj_GetType(o) === TYPE.text) ids.set(o, i); });
    const styles = new Map();
    const styleOf = (obj, i) => {
      if (!styles.has(obj)) {
        const font = obj ? m.FPDFTextObj_GetFont(obj) : 0, nm = font ? fontName(m, font) : '';
        const mx = obj ? objMatrix(m, obj) : [1, 0, 0, 1, 0, 0];
        const scale = Math.hypot(mx[2], mx[3]) || 1;
        styles.set(obj, {
          font: nm.replace(/^[A-Z]{6}\+/, ''), subset: /^[A-Z]{6}\+/.test(nm),
          bold: /bold|black|heavy|semi/i.test(nm) || (font && (m.FPDFFont_GetFlags(font) & (1 << 18)) !== 0), italic: /ital|obli/i.test(nm),
          color: obj ? `#${objColor(m, obj).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}` : '#000000',
          size: m.FPDFText_GetFontSize(tp, i) * scale, hidden: obj ? m.FPDFTextObj_GetTextRenderMode(obj) === 3 : false, stencil: obj ? m.FPDFTextObj_GetTextRenderMode(obj) >= 4 : false,
          angle: Math.round((Math.atan2(mx[1], mx[0]) * 180) / Math.PI),
        });
      }
      return styles.get(obj);
    };
    // Hindi is often stored with a readable spelling (ActualText) shared by several pieces.
    // PDFium can report that spelling once per piece, so only the first piece may speak for it.
    const spelt = new Map(), marks = new Map();
    const spelling = (obj) => {
      if (!marks.has(obj)) {
        let hit = 0;
        for (let c = obj ? m.FPDFPageObj_CountMarks(obj) - 1 : -1; c >= 0 && !hit; c--) {
          const mk = m.FPDFPageObj_GetMark(obj, c);
          for (let k = m.FPDFPageObjMark_CountParams(mk) - 1; k >= 0 && !hit; k--) { m.FPDFPageObjMark_GetParamKey(mk, k, buf + 8, 48, buf); if (m.pdfium.UTF16ToString(buf + 8) === 'ActualText') hit = mk; }
        }
        marks.set(obj, hit);
      }
      return marks.get(obj);
    };
    const words = [];
    let cur = null, soft = false, guessed = false;
    const end = () => { if (cur?.t.trim()) words.push(cur); cur = null; };
    for (let i = 0; i < n; i++) {
      let code = m.FPDFText_GetUnicode(tp, i);
      if (code >= 0xd800 && code < 0xdc00 && i + 1 < n) { code = 0x10000 + ((code - 0xd800) << 10) + (m.FPDFText_GetUnicode(tp, ++i) - 0xdc00); }
      const ch = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
      const obj = m.FPDFText_GetTextObject(tp, i);
      if (!ch.trim() || code === 0xfffe || code === 2) {
        // A space PDFium only guessed at, in the middle of joined-up Hindi, is checked against the real gap below.
        if (cur && m.FPDFText_IsGenerated(tp, i) === 1 && /[\u0900-\u097f]$/.test(cur.t)) soft = true; else end();
        continue;
      }
      const mark = spelling(obj);
      if (mark) { if (!spelt.has(mark)) spelt.set(mark, obj); else if (spelt.get(mark) !== obj) { if (cur && ids.has(obj)) cur.objs.add(ids.get(obj)); continue; } }
      if (!m.FPDFText_GetLooseCharBox(tp, i, buf)) continue;
      const pdf = [m.f32(buf), m.f32(buf, 3), m.f32(buf, 2), m.f32(buf, 1)]; // left, top, right, bottom
      const st = styleOf(obj, i);
      const v = rectToView(info, pdf), dir = (((Math.round((info.rot - st.angle) / 90) * 90) % 360) + 360) % 360, f = frame(v, dir);
      // Fonts drawn as pictures (common in LaTeX files) report meaningless sizes, so measure the letters instead.
      const tall = f[3] - f[1];
      if (!st.sized) { st.sized = true; if (tall > 1 && (st.size < tall * 0.4 || st.size > tall * 3)) st.size = tall * 0.85; }
      if (soft && cur && (f[0] - cur.f[2] > st.size * 0.2 || Math.abs(f[3] - cur.f[3]) > st.size * 0.6 || !/[\u0900-\u097f]/.test(ch))) { end(); guessed = true; }
      soft = false;
      m.FPDFText_GetCharOrigin(tp, i, buf, buf + 8);
      const o = [m.f64(buf), m.f64(buf, 1)];
      if (cur && (st !== cur.st && (st.font !== cur.st.font || st.color !== cur.st.color || Math.abs(st.size - cur.st.size) > 0.5) || dir !== cur.dir || Math.abs(f[3] - cur.f[3]) > st.size * 0.6 || f[0] - cur.f[2] > st.size * 0.6 || f[2] < cur.f[0] - st.size * 0.3)) {
        const joined = dir === cur.dir && Math.abs(f[3] - cur.f[3]) <= st.size * 0.6 && Math.abs(f[0] - cur.f[2]) < st.size * 0.12;
        end();
        cur = { t: '', st, v, f, dir, r: pdf, o, objs: new Set(), glue: joined, chars: [] };
      }
      cur ??= { t: '', st, v, f, dir, r: pdf, o, objs: new Set(), chars: [], guessed };
      guessed = false;
      cur.t += ch;
      cur.v = union([cur.v, v]);
      cur.f = union([cur.f, f]);
      cur.r = union([cur.r, pdf]);
      cur.chars.push({ c: ch, v, r: pdf });
      if (ids.has(obj)) cur.objs.add(ids.get(obj)); else cur.nested = true;
    }
    end();
    // Pieces that carry no letters of their own (joined strokes, spaces) go with the word they sit on.
    const claimed = new Set(words.flatMap((w) => [...w.objs]));
    eachObject(m, page, (o, k) => {
      if (claimed.has(k) || m.FPDFPageObj_GetType(o) !== TYPE.text) return;
      const b = objBounds(m, o);
      if (!b) return;
      const c = rectToView(info, b), x = (c[0] + c[2]) / 2, y = (c[1] + c[3]) / 2, pad = 4;
      const w = words.find((q) => q.objs.size && x >= q.v[0] - pad && x <= q.v[2] + pad && y >= q.v[1] && y <= q.v[3]);
      if (w) { (w.extra ??= new Set()).add(k); w.reach = Math.max(w.reach ?? w.f[2], frame(c, w.dir)[2]); }
    });
    // With those pieces counted, some guessed spaces turn out to be inside a word.
    for (let k = words.length - 1; k > 0; k--) {
      const b = words[k], a = words[k - 1];
      if (!b.guessed || a.dir !== b.dir || Math.abs(a.f[3] - b.f[3]) > a.st.size * 0.6 || b.f[0] - (a.reach ?? a.f[2]) > a.st.size * 0.2) continue;
      Object.assign(a, { t: a.t + b.t, v: union([a.v, b.v]), f: union([a.f, b.f]), r: union([a.r, b.r]), chars: [...a.chars, ...b.chars], objs: new Set([...a.objs, ...b.objs]), extra: new Set([...(a.extra || []), ...(b.extra || [])]), reach: b.reach });
      words.splice(k, 1);
    }
    m.FPDFText_ClosePage(tp);
    m.free(buf);
    return { info, w: W, h: H, words };
  });
}

export function linesOf(words) {
  const lines = [];
  for (const w of words) {
    const last = lines.at(-1), size = w.st.size;
    const prev = last?.words.at(-1);
    const same = prev && w.dir === prev.dir && Math.abs(w.f[3] - prev.f[3]) < Math.max(size, prev.st.size) * 0.45 && w.f[0] - prev.f[2] < Math.max(size, prev.st.size) * 1.4 && w.f[0] >= prev.f[0];
    if (same) last.words.push(w); else lines.push({ words: [w] });
  }
  return lines.map(({ words: ws }) => {
    const big = ws.reduce((a, b) => (b.t.length > a.t.length ? b : a));
    return {
      words: ws, dir: ws[0].dir, f: union(ws.map((w) => w.f)), v: union(ws.map((w) => w.v)), r: union(ws.map((w) => w.r)), st: big.st, o: ws[0].o,
      text: ws.map((w, i) => (i && !w.glue ? ' ' : '') + w.t).join(''),
      objs: [...new Set(ws.flatMap((w) => [...w.objs, ...(w.extra || [])]))], nested: ws.some((w) => w.nested),
    };
  });
}

// Paragraphs: lines of the same size, close together, sharing a left edge.
export function blocksOf(lines) {
  const blocks = [];
  // How far right text runs in this line's column. A line that stops well short of it ended on purpose.
  const edge = (l) => Math.max(...lines.filter((o) => o.dir === l.dir && Math.abs(o.f[0] - l.f[0]) < l.st.size * 1.2).map((o) => o.f[2]));
  for (const l of lines) {
    const b = blocks.findLast((x) => {
      const p = x.lines.at(-1), size = l.st.size, gap = l.f[1] - p.f[3];
      return p.dir === l.dir && Math.abs(p.st.size - size) < 0.6 && p.st.bold === l.st.bold && gap > -size * 0.6 && gap < size * 0.75 &&
        Math.abs(l.f[0] - x.left) < size * 1.2 && p.f[2] > l.f[0] && p.f[2] + (l.words[0].f[2] - l.words[0].f[0]) + size * 2.5 > edge(l) && !/^([•▪◦\-–*]|\d+[.)])\s/.test(l.text) &&
        !lines.some((o) => o !== l && o.dir === l.dir && Math.abs(o.f[3] - l.f[3]) < size * 0.3); // a table row stays a row
    });
    if (b) { b.lines.push(l); b.left = Math.min(b.left, l.f[0]); } else blocks.push({ lines: [l], left: l.f[0] });
  }
  return blocks.map(({ lines: ls }) => ({
    lines: ls, dir: ls[0].dir, f: union(ls.map((l) => l.f)), v: union(ls.map((l) => l.v)), r: union(ls.map((l) => l.r)), st: ls[0].st, o: ls[0].o,
    text: ls.map((l) => l.text).join(' '), objs: [...new Set(ls.flatMap((l) => l.objs))], nested: ls.some((l) => l.nested),
  }));
}

// Rows of two or more columns that line up become tables; everything else stays a block.
export function layoutOf(page) {
  const lines = linesOf(page.words).sort((a, b) => a.f[3] - b.f[3] || a.f[0] - b.f[0]);
  const rows = [];
  for (const l of lines) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].f[3] - l.f[3]) < l.st.size * 0.4) row.push(l); else rows.push([l]);
  }
  rows.forEach((r) => r.sort((a, b) => a.f[0] - b.f[0]));
  const out = [];
  let run = [], loose = [];
  const flush = () => {
    if (run.length >= 2) {
      if (loose.length) out.push(...blocksOf(loose).map((b) => ({ type: 'text', ...b })));
      loose = [];
      // merge the cells' horizontal spans into columns
      const cols = [];
      for (const c of run.flat().sort((a, b) => a.f[0] - b.f[0])) {
        const k = cols.find((x) => c.f[0] < x[1] + 2 && c.f[2] > x[0] - 2);
        if (k) { k[0] = Math.min(k[0], c.f[0]); k[1] = Math.max(k[1], c.f[2]); } else cols.push([c.f[0], c.f[2]]);
      }
      cols.sort((a, b) => a[0] - b[0]);
      const cells = run.map((r) => cols.map((k) => r.filter((c) => c.f[0] < k[1] && c.f[2] > k[0]).map((c) => c.text).join(' ')));
      out.push({ type: 'table', rows: cells, v: union(run.flat().map((c) => c.v)), f: union(run.flat().map((c) => c.f)), st: run[0][0].st });
    } else loose.push(...run.flat());
    run = [];
  };
  for (const r of rows) {
    const prev = run.at(-1);
    if (r.length >= 2 && (!prev || r[0].f[1] - prev[0].f[3] < r[0].st.size * 3)) run.push(r);
    else { flush(); if (r.length >= 2) run.push(r); else loose.push(...r); }
  }
  flush();
  if (loose.length) out.push(...blocksOf(loose).map((b) => ({ type: 'text', ...b })));
  return out.sort((a, b) => (a.f?.[1] ?? 0) - (b.f?.[1] ?? 0));
}
export function headingScale(pages) {
  const count = new Map();
  for (const p of pages) for (const w of p.words) { const s = Math.round(w.st.size * 2) / 2; count.set(s, (count.get(s) || 0) + w.t.length); }
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
  const sizes = [...count.keys()].filter((s) => s > body * 1.12).sort((a, b) => b - a).slice(0, 3);
  // 0 = body text, 1-3 = heading level
  return (b) => { if (b.text?.length > 160) return 0; const i = sizes.findIndex((s) => Math.abs(s - Math.round(b.st.size * 2) / 2) < 0.3); return i >= 0 ? i + 1 : 0; };
}

export function search(pages, q, { matchCase = false, whole = false, regex = false } = {}) {
  if (!q) return [];
  const src = regex ? q : q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  let re;
  try { re = new RegExp(whole ? `(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])` : src, `gu${matchCase ? '' : 'i'}`); } catch { throw new Error('That pattern is not valid.'); }
  const hits = [];
  pages.forEach((p, page) => {
    for (const line of linesOf(p.words)) {
      const map = [];
      line.words.forEach((w, i) => { if (i && !w.glue) map.push(null); w.chars.forEach((c) => { for (let k = 0; k < c.c.length; k++) map.push(c); }); });
      for (const h of line.text.matchAll(re)) {
        if (!h[0]) continue;
        const cs = map.slice(h.index, h.index + h[0].length).filter(Boolean);
        if (cs.length) hits.push({ page, text: h[0], v: union(cs.map((c) => c.v)), r: union(cs.map((c) => c.r)), line: line.text });
      }
    }
  });
  return hits;
}
export async function readAll(m, doc, only) {
  const n = m.FPDF_GetPageCount(doc), out = [];
  for (let i = 0; i < n; i++) out.push(!only || only.includes(i) ? readPage(m, doc, i) : null);
  return out;
}
