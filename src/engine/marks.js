// Comments and markup, written as standard PDF annotations so any reader shows them.
import { change, load, save, parsePages, infoOf, Ink, N, S, get, name, num, nums, str, hex, pdfDate, addAnnot, dropAnnots, annotsOf, wrap, PDFDict, PDFArray, PDFRef, PDFStream, PDFNumber } from './core.js';
import { toPdf, rectToPdf, rectToView, toView, union } from '../lib/geometry.js';
import { withDoc } from './pdfium.js';
import { readAll, search } from './text.js';

const LABEL = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly', note: 'Text', text: 'FreeText', callout: 'FreeText', ink: 'Ink', line: 'Line', arrow: 'Line', rect: 'Square', ellipse: 'Circle', cloud: 'Polygon', polygon: 'Polygon', polyline: 'PolyLine', stamp: 'Stamp', distance: 'Line', perimeter: 'PolyLine', area: 'Polygon', redact: 'Redact' };
const id = () => `pj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const quads = (rs) => rs.flatMap(([x0, y0, x1, y1]) => [x0, y1, x1, y1, x0, y0, x1, y0]);
const grow = (r, p) => [r[0] - p, r[1] - p, r[2] + p, r[3] + p];

function arrowHead(ink, [ax, ay], [bx, by], s) {
  const a = Math.atan2(by - ay, bx - ax);
  ink.path([[bx - s * Math.cos(a - 0.45), by - s * Math.sin(a - 0.45)], [bx, by], [bx - s * Math.cos(a + 0.45), by - s * Math.sin(a + 0.45)]], 'S');
}
function cloudPath(pts) {
  const out = [], r = 7;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(len / (r * 1.7)));
    for (let k = 0; k < n; k++) {
      const a = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n], b = [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n];
      const nx = -(b[1] - a[1]) * 0.75, ny = (b[0] - a[0]) * 0.75;
      if (!out.length) out.push(`${a[0].toFixed(2)} ${a[1].toFixed(2)} m`);
      out.push(`${[a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny, b[0], b[1]].map((v) => v.toFixed(2)).join(' ')} c`);
    }
  });
  return `${out.join(' ')} h S`;
}
const ccw = (pts) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0;

// m: { page, type, rects? (view), points? (view), v? (view rect), text, color, width, opacity, author, label, size, fill }
async function build(doc, page, m) {
  const info = infoOf(page), ctx = doc.context, ink = new Ink(doc), color = m.color || '#e8930c', w = Number(m.width ?? 2);
  const pts = (m.points || []).map((p) => (Array.isArray(p[0]) ? p.map((q) => toPdf(info, q)) : toPdf(info, p)));
  let box = m.v && rectToPdf(info, m.v);
  const extra = {}, op = (m.opacity ?? 100) / 100;
  const rot = info.rot;
  // text in an annotation must stay upright on rotated pages
  const upright = (r, draw) => {
    const W = rot % 180 ? r[3] - r[1] : r[2] - r[0], H = rot % 180 ? r[2] - r[0] : r[3] - r[1];
    ink.push().matrix({ 0: [1, 0, 0, 1, r[0], r[1]], 90: [0, 1, -1, 0, r[2], r[1]], 180: [-1, 0, 0, -1, r[2], r[3]], 270: [0, -1, 1, 0, r[0], r[3]] }[rot]);
    return Promise.resolve(draw(W, H)).then(() => ink.pop());
  };
  switch (m.type) {
    case 'highlight': case 'underline': case 'strike': case 'squiggly': case 'redact': {
      const rs = (m.rects || [m.v]).map((r) => rectToPdf(info, r));
      box = grow(union(rs), m.type === 'redact' ? 0 : 1);
      extra.QuadPoints = quads(rs);
      if (m.type === 'highlight') { ink.alpha(op, 'Multiply').fill(color); rs.forEach((r) => ink.rect(r[0], r[1], r[2] - r[0], r[3] - r[1])); }
      else if (m.type === 'redact') { rs.forEach((r) => ink.alpha(0.25).fill('#c22f1f').rect(r[0], r[1], r[2] - r[0], r[3] - r[1])); rs.forEach((r) => ink.stroke('#c22f1f', 1).rect(r[0] + 0.5, r[1] + 0.5, r[2] - r[0] - 1, r[3] - r[1] - 1, 'S')); extra.IC = [0, 0, 0]; }
      else for (const r of rs) {
        const side = rot % 180, at = (t) => (side ? [[r[2] - (r[2] - r[0]) * t, r[1]], [r[2] - (r[2] - r[0]) * t, r[3]]] : [[r[0], r[1] + (r[3] - r[1]) * t], [r[2], r[1] + (r[3] - r[1]) * t]]);
        ink.stroke(color, 1.2);
        const line = at(m.type === 'strike' ? 0.42 : 0.1);
        if (m.type === 'squiggly') { const [a, b] = line, n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); ink.path(Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n + (side ? (i % 2) * 1.6 : 0), a[1] + ((b[1] - a[1]) * i) / n + (side ? 0 : (i % 2) * 1.6)])); }
        else ink.path(line);
      }
      break;
    }
    case 'note': {
      const [x, y] = toPdf(info, m.points[0]);
      box = [x - 10, y - 10, x + 10, y + 10];
      ink.fill(color).stroke('#2b2118', 1).rect(x - 9, y - 7, 18, 15, 'B').fill(color).path([[x - 4, y - 7], [x - 4, y - 10], [x, y - 7]], 'B', true);
      for (const k of [4, 0.5, -3]) ink.path([[x - 6, y + k], [x + 6, y + k]]);
      extra.Name = 'Comment'; extra.F = 4 | 8 | 16;
      break;
    }
    case 'text': case 'callout': {
      const size = +m.size || 12, inner = box, all = [...box];
      if (m.type === 'callout' && pts.length) {
        const c = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], t = pts[0];
        const e = Math.abs(t[0] - c[0]) * (box[3] - box[1]) > Math.abs(t[1] - c[1]) * (box[2] - box[0]) ? [t[0] < c[0] ? box[0] : box[2], c[1]] : [c[0], t[1] < c[1] ? box[1] : box[3]];
        ink.stroke(color, 1.2).path([e, t]); arrowHead(ink, e, t, 8);
        box = grow(union([all, [t[0], t[1], t[0], t[1]]]), 4);
        extra.CL = [t[0], t[1], e[0], e[1]]; extra.IT = 'FreeTextCallout';
        extra.RD = [inner[0] - box[0], inner[1] - box[1], box[2] - inner[2], box[3] - inner[3]];
      }
      if (m.fill || m.type === 'callout') ink.fill(m.fill || '#fffaf0').rect(inner[0], inner[1], inner[2] - inner[0], inner[3] - inner[1]);
      if (m.border || m.type === 'callout') ink.stroke(color, 1).rect(inner[0] + 0.5, inner[1] + 0.5, inner[2] - inner[0] - 1, inner[3] - inner[1] - 1, 'S');
      await upright(inner, async (W, H) => {
        const lines = await wrap(doc, m.text || '', size, W - 6);
        for (const [i, l] of lines.entries()) await ink.text(l, 3, H - 3 - size * (0.95 + i * 1.3), size, { color: m.textColor || (m.type === 'callout' ? '#2b2118' : color) });
      });
      extra.DA = S(`/Helv ${size} Tf ${hex(color).join(' ')} rg`);
      break;
    }
    case 'ink': {
      box = grow(union(pts.flat().map(([x, y]) => [x, y, x, y])), w + 1);
      ink.alpha(op).stroke(color, w).raw('1 J 1 j'); pts.forEach((s) => ink.path(s.length > 1 ? s : [s[0], [s[0][0] + 0.1, s[0][1]]]));
      extra.InkList = pts.map((s) => s.flat());
      break;
    }
    case 'line': case 'arrow': case 'distance': {
      const [a, b] = pts;
      box = grow(union([[...a, ...a], [...b, ...b]]), 12 + w * 2);
      ink.alpha(op).stroke(color, w).path([a, b]);
      if (m.type === 'arrow') { arrowHead(ink, a, b, 6 + w * 3); extra.LE = ['None', 'OpenArrow']; }
      if (m.type === 'distance') { arrowHead(ink, a, b, 6); arrowHead(ink, b, a, 6); extra.LE = ['OpenArrow', 'OpenArrow']; extra.IT = 'LineDimension'; }
      extra.L = [...a, ...b];
      break;
    }
    case 'rect': case 'ellipse':
      ink.alpha(op);
      if (m.fill) ink.fill(m.fill);
      ink.stroke(color, w)[m.type === 'rect' ? 'rect' : 'ellipse'](...(m.type === 'rect' ? [box[0] + w / 2, box[1] + w / 2, box[2] - box[0] - w, box[3] - box[1] - w] : [box[0] + w / 2, box[1] + w / 2, box[2] - w / 2, box[3] - w / 2]), m.fill ? 'B' : 'S');
      if (m.fill) extra.IC = hex(m.fill);
      break;
    case 'cloud': case 'polygon': case 'polyline': case 'perimeter': case 'area': {
      let p = m.type === 'cloud' && box ? [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] : pts;
      if (m.type === 'cloud' && !ccw(p)) p = [...p].reverse();
      box = grow(union(p.map(([x, y]) => [x, y, x, y])), 10 + w);
      if (m.type === 'area') { ink.push().alpha(0.18).fill(color).path(p, 'f', true).pop(); }
      ink.alpha(op).stroke(color, w).raw('1 j');
      if (m.type === 'cloud') { ink.raw(cloudPath(p)); extra.BE = { S: 'C', I: 1 }; } else ink.path(p, 'S', ['polygon', 'area'].includes(m.type));
      extra.Vertices = p.flat();
      if (m.type === 'area') extra.IT = 'PolygonDimension'; if (m.type === 'perimeter') extra.IT = 'PolyLineDimension';
      break;
    }
    case 'stamp': {
      const t = String(m.text || 'APPROVED').toUpperCase();
      await upright(box, async (W, H) => {
        const { fontFor } = await import('./core.js'), font = await fontFor(doc, t, { bold: true });
        const size = Math.min(H * 0.52, (W - 16) / font.widthOfTextAtSize(t, 1));
        ink.stroke(color, 2).rect(2, 2, W - 4, H - 4, 'S').stroke(color, 0.8).rect(5, 5, W - 10, H - 10, 'S');
        await ink.text(t, W / 2, H / 2 - size * 0.34, size, { color, align: 'center', bold: true });
      });
      extra.Name = 'Draft';
      break;
    }
    default: throw new Error(`Unknown markup: ${m.type}`);
  }
  if (m.label) { // measured value printed next to the shape
    const c = toView(info, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]), at = rectToPdf(info, [c[0] - 45, c[1] - 9, c[0] + 45, c[1] + 9]);
    box = union([box, at]);
    await upright(at, async (W, H) => { ink.fill('#fffaf0').alpha(1).rect(8, 2, W - 16, H - 4); await ink.text(m.label, W / 2, H / 2 - 3.2, 9, { color, align: 'center', bold: true }); });
  }
  const dict = ctx.obj({
    Type: 'Annot', Subtype: LABEL[m.type], Rect: box, C: hex(color), F: 4, CA: op, AP: { N: ink.form(box) }, ...extra,
    ...(['highlight', 'underline', 'strike', 'squiggly', 'redact', 'note', 'text', 'callout', 'stamp'].includes(m.type) ? {} : { BS: { W: w } }),
  });
  dict.set(N('NM'), S(m.id || id()));
  dict.set(N('M'), pdfDate()); dict.set(N('CreationDate'), pdfDate());
  dict.set(N('T'), S(m.author || 'Me'));
  dict.set(N('Contents'), S(m.label || m.text || ''));
  dict.set(N('P'), page.ref);
  dict.set(N('PJ'), S(JSON.stringify({ ...m, bytes: undefined })));
  return dict;
}

export const add = async (bytes, { list }) => (await change(bytes, async (doc) => {
  for (const m of list) { const page = doc.getPage(m.page); addAnnot(page, await build(doc, page, m)); }
})).bytes;

const MARK = new Set(Object.values(LABEL).concat('FileAttachment', 'Caret'));
export function readMarks(doc) {
  const out = [];
  doc.getPages().forEach((page, i) => {
    const info = infoOf(page);
    for (const { ref, dict } of annotsOf(page)) {
      const sub = name(get(dict, 'Subtype'));
      if (!MARK.has(sub)) continue;
      const r = nums(get(dict, 'Rect')), irt = dict.get(N('IRT'));
      let own = null; try { own = JSON.parse(str(get(dict, 'PJ')) || 'null'); } catch { /* not ours */ }
      const c = nums(get(dict, 'C'));
      out.push({
        ref: ref.toString(), page: i, kind: sub, type: own?.type || sub, own: !!own, v: r?.length === 4 ? rectToView(info, r) : [0, 0, 0, 0],
        text: str(get(dict, 'Contents')) || '', author: str(get(dict, 'T')) || '', date: str(get(dict, 'M')) || '',
        color: c?.length === 3 ? `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` : '#e8930c',
        replyTo: irt instanceof PDFRef ? irt.toString() : null, quads: nums(get(dict, 'QuadPoints')),
      });
    }
  });
  return out;
}
const find = (doc, ref) => { for (const page of doc.getPages()) for (const a of annotsOf(page)) if (a.ref.toString() === ref) return { page, ...a }; throw new Error('That comment is no longer in the file.'); };

export const update = async (bytes, { ref, text, color, dx = 0, dy = 0, resize }) => (await change(bytes, async (doc) => {
  const { page, dict } = find(doc, ref), info = infoOf(page);
  let own = null; try { own = JSON.parse(str(get(dict, 'PJ')) || 'null'); } catch { /* not ours */ }
  if (own) {
    if (dx || dy) {
      const mv = (p) => (Array.isArray(p[0]) ? p.map(mv) : [p[0] + dx, p[1] + dy]);
      if (own.points) own.points = own.points.map(mv);
      if (own.v) own.v = [own.v[0] + dx, own.v[1] + dy, own.v[2] + dx, own.v[3] + dy];
      if (own.rects) own.rects = own.rects.map((r) => [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
    }
    if (resize && own.v) own.v = resize;
    if (text != null) own.text = text;
    if (color) own.color = color;
    const next = await build(doc, page, { ...own, id: str(get(dict, 'NM')), author: str(get(dict, 'T')) });
    const keep = dict.get(N('CreationDate'));
    [...dict.keys()].forEach((k) => dict.delete(k));
    next.entries().forEach(([k, v]) => dict.set(k, v));
    if (keep) dict.set(N('CreationDate'), keep);
    return;
  }
  // Someone else's comment: keep its look, shift every coordinate it holds.
  if (dx || dy) {
    const [a, b] = [toPdf(info, [0, 0]), toPdf(info, [dx, dy])], d = [b[0] - a[0], b[1] - a[1]];
    const shift = (arr) => arr.asArray().forEach((v, i) => { const x = arr.lookup(i); if (x instanceof PDFArray) shift(x); else if (x instanceof PDFNumber) arr.set(i, PDFNumber.of(x.asNumber() + d[i % 2])); });
    for (const k of ['Rect', 'QuadPoints', 'L', 'Vertices', 'InkList', 'CL']) { const v = get(dict, k); if (v instanceof PDFArray) shift(v); }
  }
  if (text != null) dict.set(N('Contents'), S(text));
  dict.set(N('M'), pdfDate());
})).bytes;
export const reply = async (bytes, { ref, text, author }) => (await change(bytes, (doc) => {
  const t = find(doc, ref), d = doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: nums(get(t.dict, 'Rect')), F: 2 | 4 | 8 | 16, IRT: t.ref, RT: 'R' });
  d.set(N('Contents'), S(text)); d.set(N('T'), S(author || 'Me')); d.set(N('M'), pdfDate()); d.set(N('NM'), S(id()));
  addAnnot(t.page, d);
})).bytes;
export const remove = async (bytes, { refs }) => (await change(bytes, (doc) => {
  const gone = new Set(refs);
  for (let grew = true; grew;) { grew = false; for (const m of readMarks(doc)) if (m.replyTo && gone.has(m.replyTo) && !gone.has(m.ref)) { gone.add(m.ref); grew = true; } }
  doc.getPages().forEach((p) => dropAnnots(p, (a) => gone.has(a.ref.toString())));
})).bytes;
export const clear = async (bytes, a = {}) => (await change(bytes, (doc) => {
  const ps = doc.getPages();
  let n = 0;
  parsePages(a.pages, ps.length).forEach((i) => { n += dropAnnots(ps[i], (x) => { const s = name(get(x.dict, 'Subtype')); return (MARK.has(s) && s !== 'Redact') || s === 'Popup'; }); });
  if (!n) throw new Error('There are no comments to delete.');
})).bytes;

// Draw an annotation's appearance onto the page, then remove the annotation.
export function flattenPage(doc, page, test) {
  const ink = new Ink(doc);
  let n = 0;
  const drop = [];
  for (const a of annotsOf(page)) {
    const sub = name(get(a.dict, 'Subtype'));
    if (!test(sub, a.dict)) continue;
    drop.push(a.ref.toString());
    const flags = num(get(a.dict, 'F')) || 0;
    if (flags & 2 || flags & 32) continue; // hidden
    const ap = get(a.dict, 'AP');
    let ref = ap instanceof PDFDict ? ap.get(N('N')) : null, s = ref && doc.context.lookup(ref);
    if (s instanceof PDFDict && !(s instanceof PDFStream)) { const as = a.dict.lookup(N('AS')); ref = as ? s.get(as) : null; s = ref && doc.context.lookup(ref); }
    if (!(s instanceof PDFStream)) continue;
    if (!(ref instanceof PDFRef)) ref = doc.context.register(s);
    s.dict.set(N('Type'), N('XObject')); s.dict.set(N('Subtype'), N('Form'));
    const bb = nums(get(s.dict, 'BBox')) || [0, 0, 1, 1], mx = nums(get(s.dict, 'Matrix')) || [1, 0, 0, 1, 0, 0], r = nums(get(a.dict, 'Rect'));
    if (r?.length !== 4) continue;
    const c = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]].map(([x, y]) => [mx[0] * x + mx[2] * y + mx[4], mx[1] * x + mx[3] * y + mx[5]]);
    const t = union(c.map(([x, y]) => [x, y, x, y])), R = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    const sx = (R[2] - R[0]) / (t[2] - t[0] || 1), sy = (R[3] - R[1]) / (t[3] - t[1] || 1);
    ink.xobject(ref, [sx, 0, 0, sy, R[0] - t[0] * sx, R[1] - t[1] * sy]);
    n++;
  }
  if (n) ink.layer(page);
  if (drop.length) page.node.set(N('Annots'), doc.context.obj(annotsOf(page).filter((a) => !drop.includes(a.ref.toString())).map((a) => a.ref)));
  return n;
}
export const flatten = async (bytes) => (await change(bytes, (doc) => {
  const n = doc.getPages().reduce((s, p) => s + flattenPage(doc, p, (t) => (MARK.has(t) && t !== 'Redact') || t === 'Popup'), 0);
  if (!n) throw new Error('There are no comments to flatten.');
})).bytes;
export async function flattenAll(bytes) {
  const doc = await load(bytes);
  doc.getPages().forEach((p) => flattenPage(doc, p, (t) => t !== 'Link'));
  doc.catalog.delete(N('AcroForm'));
  return save(doc);
}

const perLine = (hits) => hits.map((h) => ({ page: h.page, rects: [h.v], text: h.text }));
export const highlightWord = async (bytes, { find: q, color, matchCase, whole }) => {
  const hits = await withDoc(bytes, async (m, d) => search(await readAll(m, d), q, { matchCase, whole }));
  if (!hits.length) throw new Error(`“${q}” was not found.`);
  return add(bytes, { list: perLine(hits).map((h) => ({ ...h, type: 'highlight', color: color || '#ffc93c' })) });
};
export { perLine };
