import { change, parsePages, infoOf, Ink, N, get, name, embedImage, fontFor, PDFArray } from './core.js';
import { uprightMatrix, viewSize } from '../lib/geometry.js';

const mm = (v) => (Number(v) || 0) * 2.83465;
// Draw in upright page coordinates, whatever the page's rotation or crop.
const stamp = (kind, draw, { under = false } = {}) => async (bytes, a) => (await change(bytes, async (doc) => {
  const pages = doc.getPages(), list = parsePages(a.pages, pages.length);
  for (const [k, i] of list.entries()) {
    const page = pages[i], info = infoOf(page), [w, h] = viewSize(info), ink = new Ink(doc);
    ink.push().matrix(uprightMatrix(info));
    await draw({ ink, w, h, doc, i, k, n: pages.length, a, page });
    ink.pop().layer(page, { kind, under: under || a.under });
  }
})).bytes;

const spot = (where, w, h, m, size) => {
  const [v, x] = String(where || 'bottom center').split(' ');
  return { x: x === 'left' ? m : x === 'right' ? w - m : w / 2, y: v === 'top' ? h - m - size * 0.7 : m, align: x || 'center' };
};
const fillIn = (t, { i, n, k, a }) => String(t || '').replace(/\{page\}/g, i + 1).replace(/\{pages\}/g, n).replace(/\{n\}/g, k + Number(a.start || 1)).replace(/\{date\}/g, new Date().toLocaleDateString('en-IN'));

export const numbers = stamp('numbers', async (c) => {
  const { ink, w, h, a } = c, size = +a.size || 10, p = spot(a.where, w, h, mm(a.margin ?? 10), size);
  const t = { '1': '{n}', '1 of 10': '{n} of {pages}', 'Page 1': 'Page {n}', '- 1 -': '- {n} -', 'पृष्ठ 1': 'पृष्ठ {n}' }[a.format] || '{n}';
  await ink.text(fillIn(t, c), p.x, p.y, size, { color: a.color, align: p.align });
});
export const header = stamp('header', async (c) => {
  const { ink, w, h, a } = c, size = +a.size || 9, m = mm(a.margin ?? 10);
  for (const [key, where] of [['hl', 'top left'], ['hc', 'top center'], ['hr', 'top right'], ['fl', 'bottom left'], ['fc', 'bottom center'], ['fr', 'bottom right']]) {
    if (!a[key]) continue;
    const p = spot(where, w, h, m, size);
    await ink.text(fillIn(a[key], c), p.x, p.y, size, { color: a.color, align: p.align });
  }
});
export const bates = stamp('bates', async ({ ink, w, h, a, k }) => {
  const size = +a.size || 9, p = spot(a.where || 'bottom right', w, h, mm(a.margin ?? 8), size);
  await ink.text(`${a.prefix || ''}${String((+a.start || 1) + k).padStart(+a.digits || 6, '0')}${a.suffix || ''}`, p.x, p.y, size, { color: a.color, align: p.align, family: 'mono' });
});
export const watermark = async (bytes, a) => {
  if (!a.text && !a.file) throw new Error('Write the watermark text or choose a picture.');
  return stamp('watermark', async ({ ink, w, h, doc }) => {
    const deg = Number(a.angle ?? 45), op = Math.max(0.02, Math.min(1, (+a.opacity || 20) / 100));
    ink.push().alpha(op);
    const one = async (cx, cy, scale) => {
      ink.push().rotate(deg, cx, cy);
      if (a.file) { const img = await embedImage(doc, a.file), s = (Math.min(w, h) * 0.5 * scale) / Math.max(img.width, img.height); ink.image(img, (-img.width * s) / 2, (-img.height * s) / 2, img.width * s, img.height * s); }
      else {
        const font = await fontFor(doc, a.text, { bold: true }), auto = (Math.hypot(w, h) * 0.6) / font.widthOfTextAtSize(a.text, 1);
        const size = (+a.size || Math.min(auto, h * 0.2)) * scale;
        await ink.text(a.text, 0, -size * 0.32, size, { color: a.color, align: 'center', bold: true });
      }
      ink.pop();
    };
    if (a.tile) for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) await one((w * (x + 0.5)) / 3, (h * (y + 0.5)) / 4, 0.4);
    else await one(w / 2, h / 2, 1);
    ink.pop();
  })(bytes, a);
};
export const background = stamp('background', async ({ ink, w, h, doc, a }) => {
  if (a.file) { const img = await embedImage(doc, a.file), s = Math.max(w / img.width, h / img.height); ink.push().alpha((+a.opacity || 100) / 100).image(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s).pop(); }
  else ink.push().alpha((+a.opacity || 100) / 100).fill(a.color).rect(0, 0, w, h).pop();
}, { under: true });
// Crop and registration marks sit in a margin added around the page.
export const printMarks = async (bytes, a) => (await change(bytes, async (doc) => {
  const pages = doc.getPages();
  for (const i of parsePages(a.pages, pages.length)) {
    const p = pages[i], { box: [x0, y0, x1, y1] } = infoOf(p), g = 28;
    p.setMediaBox(x0 - g, y0 - g, x1 - x0 + 2 * g, y1 - y0 + 2 * g);
    p.setCropBox(x0 - g, y0 - g, x1 - x0 + 2 * g, y1 - y0 + 2 * g);
    p.setTrimBox(x0, y0, x1 - x0, y1 - y0);
    const ink = new Ink(doc);
    ink.stroke('#000000', 0.4);
    for (const [x, sx] of [[x0, -1], [x1, 1]]) for (const [y, sy] of [[y0, -1], [y1, 1]]) { ink.path([[x + sx * 6, y], [x + sx * 22, y]]); ink.path([[x, y + sy * 6], [x, y + sy * 22]]); }
    for (const [x, y] of [[(x0 + x1) / 2, y0 - 14], [(x0 + x1) / 2, y1 + 14], [x0 - 14, (y0 + y1) / 2], [x1 + 14, (y0 + y1) / 2]]) { ink.ellipse(x - 5, y - 5, x + 5, y + 5); ink.path([[x - 8, y], [x + 8, y]]); ink.path([[x, y - 8], [x, y + 8]]); }
    ink.layer(p, { kind: 'marks' });
  }
})).bytes;
export const unstamp = async (bytes, a) => {
  let count = 0;
  const { bytes: out } = await change(bytes, (doc) => {
    const pages = doc.getPages();
    for (const i of parsePages(a.pages, pages.length)) {
      const arr = pages[i].node.lookup(N('Contents'));
      if (!(arr instanceof PDFArray)) continue;
      for (let k = arr.size() - 1; k >= 0; k--) {
        const s = arr.lookup(k), kind = s?.dict && name(get(s.dict, 'PJKind'));
        if (kind && (a.kind === 'all' || !a.kind || a.kind === kind)) { arr.remove(k); count++; }
      }
    }
  });
  if (!count) throw new Error('No stamps added by PDF Jugaad were found.');
  return out;
};
// Pictures, signatures and new text go straight onto the page.
export const place = async (bytes, { items }) => (await change(bytes, async (doc) => {
  for (const it of items) {
    const page = doc.getPage(it.page), info = infoOf(page), [, h] = viewSize(info), ink = new Ink(doc), [x0, y0, x1, y1] = it.v;
    ink.push().matrix(uprightMatrix(info));
    if (it.opacity) ink.alpha(it.opacity);
    if (it.bytes) ink.image(await embedImage(doc, it.bytes), x0, h - y1, x1 - x0, y1 - y0);
    else {
      const { wrap } = await import('./core.js'), size = +it.size || 12;
      const st = { family: it.family, bold: it.bold, italic: it.italic };
      const lines = await wrap(doc, it.text, size, it.auto ? 1e6 : x1 - x0, st);
      for (const [k, l] of lines.entries()) await ink.text(l, x0, h - y0 - size * (0.95 + k * 1.3), size, { ...st, color: it.color });
    }
    ink.pop().layer(page);
  }
})).bytes;
