// Removes chosen text straight from the page's drawing commands, leaving every other byte alone.
// PDFium can also remove text, but it rewrites the whole page and may lose special print colours.
import { change, streamBytes, contents, get, N, PDFArray, PDFStream } from './core.js';
import { withDoc, withPage, eachObject, renderPage, pageInfo, TYPE } from './pdfium.js';
import { viewSize } from '../lib/geometry.js';

const WHITE = new Set([0, 9, 10, 12, 13, 32]), BREAK = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
// Yields { op, from, to, args } where args are the byte ranges of the operands.
export function* commands(s) {
  let i = 0, args = [], from = -1;
  const ch = (c) => c.charCodeAt(0), n = s.length;
  const string = () => { let d = 0; do { if (s[i] === 92) i++; else if (s[i] === 40) d++; else if (s[i] === 41) d--; i++; } while (d && i < n); };
  while (i < n) {
    if (WHITE.has(s[i])) { i++; continue; }
    if (s[i] === ch('%')) { while (i < n && s[i] !== 10 && s[i] !== 13) i++; continue; }
    const at = i;
    if (from < 0) from = at;
    if (s[i] === 40) { string(); args.push([at, i, 'string']); continue; }
    if (s[i] === ch('[')) { let strings = 0; i++; while (i < n && s[i] !== ch(']')) { if (s[i] === 40) { const a = i; string(); if (i - a > 2) strings++; } else if (s[i] === 60) { const a = i; while (i < n && s[i] !== 62) i++; i++; if (i - a > 2) strings++; } else i++; } i++; args.push([at, i, 'array', strings]); continue; }
    if (s[i] === 60 && s[i + 1] === 60) { let d = 0; do { if (s[i] === 40) { string(); continue; } if (s[i] === 60 && s[i + 1] === 60) { d++; i += 2; } else if (s[i] === 62 && s[i + 1] === 62) { d--; i += 2; } else i++; } while (d && i < n); args.push([at, i, 'dict']); continue; }
    if (s[i] === 60) { while (i < n && s[i] !== 62) i++; i++; args.push([at, i, 'string']); continue; }
    if (s[i] === 47) { i++; while (i < n && !WHITE.has(s[i]) && !BREAK.has(s[i])) i++; args.push([at, i, 'name']); continue; }
    while (i < n && !WHITE.has(s[i]) && !BREAK.has(s[i])) i++;
    if (i === at) { i++; continue; }
    const w = String.fromCharCode(...s.subarray(at, Math.min(i, at + 24)));
    if (/^[+-]?[\d.]/.test(w) || w === 'true' || w === 'false' || w === 'null') { args.push([at, i, 'value']); continue; }
    if (w === 'BI') { // inline picture: skip to EI standing on its own
      while (i < n && !(s[i] === 73 && s[i + 1] === 68 && WHITE.has(s[i + 2]))) i++;
      i += 3;
      while (i < n && !(s[i] === 69 && s[i + 1] === 73 && WHITE.has(s[i - 1]) && (i + 2 >= n || WHITE.has(s[i + 2])))) i++;
      i += 2;
    }
    yield { op: w, from, to: i, args };
    args = []; from = -1;
  }
}

export async function cutText(bytes, page, objs) {
  // Which text on the page, counting from the first?
  const order = await withDoc(bytes, (m, d) => withPage(m, d, page, (pg) => { const o = []; eachObject(m, pg, (x, k) => { if (m.FPDFPageObj_GetType(x) === TYPE.text) o.unshift(k); }); return o; }));
  const wanted = new Set(objs.map((k) => order.indexOf(k)).filter((k) => k >= 0));
  return (await change(bytes, (doc) => {
    const pg = doc.getPage(page), arr = contents(pg);
    let seen = 0;
    if (!(arr instanceof PDFArray)) throw new Error('This page cannot be edited.');
    for (let k = 0; k < arr.size(); k++) {
      const st = arr.lookup(k);
      if (!(st instanceof PDFStream) || get(st.dict, 'PJFence')) continue;
      const s = streamBytes(st), out = [];
      let at = 0;
      for (const c of commands(s)) {
        if (!['Tj', 'TJ', "'", '"'].includes(c.op)) continue;
        const a = c.args.at(-1);
        if (!a || (a[2] === 'array' ? !a[3] : a[1] - a[0] <= 2)) continue; // draws nothing, so PDFium skips it too
        if (!wanted.has(seen++)) continue;
        out.push(s.subarray(at, c.from));
        const nl = c.op === "'" ? 'T*' : c.op === '"' ? `${text(s, c.args[0])} Tw ${text(s, c.args[1])} Tc T*` : '';
        out.push(new TextEncoder().encode(` ${nl} `));
        at = c.to;
      }
      if (!out.length) continue;
      out.push(s.subarray(at));
      const joined = new Uint8Array(out.reduce((t, x) => t + x.length, 0));
      let p = 0; for (const x of out) { joined.set(x, p); p += x.length; }
      const extra = {}; const kind = st.dict.get(N('PJKind')); if (kind) extra.PJKind = kind;
      arr.set(k, doc.context.register(doc.context.flateStream(joined, extra)));
    }
    if (seen !== order.length) throw new Error('This page stores its text in a way that cannot be edited safely.');
  })).bytes;
}
const text = (s, [a, b]) => String.fromCharCode(...s.subarray(a, b));

// How much of a page looks different, ignoring the areas (view rectangles) that were meant to change.
export async function changedOutside(before, after, page, areas) {
  const shot = (b) => withDoc(b, (m, d) => { const [w, h] = withPage(m, d, page, (p) => viewSize(pageInfo(m, p))), scale = Math.min(1, 1000 / Math.max(w, h)); return { px: renderPage(m, d, page, scale), scale }; });
  const a = await shot(before), b = await shot(after), { w, h, data } = a.px;
  if (b.px.w !== w || b.px.h !== h) return 1;
  const skip = new Uint8Array(w * h);
  for (const r of areas) { const [x0, y0, x1, y1] = r.map((v) => v * a.scale); for (let y = Math.max(0, Math.floor(y0) - 4); y < Math.min(h, y1 + 4); y++) for (let x = Math.max(0, Math.floor(x0) - 4); x < Math.min(w, x1 + 4); x++) skip[y * w + x] = 1; }
  let n = 0;
  for (let i = 0; i < w * h; i++) if (!skip[i]) { const k = i * 4; if (Math.abs(data[k] - b.px.data[k]) + Math.abs(data[k + 1] - b.px.data[k + 1]) + Math.abs(data[k + 2] - b.px.data[k + 2]) > 110) n++; }
  return n / (w * h);
}
export const LOOKS_SAME = 0.0006;
