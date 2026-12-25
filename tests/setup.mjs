import { readFileSync } from 'node:fs';
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
import { env } from '../src/engine/env.js';
import { create, load, save, Ink, S, N } from '../src/engine/core.js';
import { withDoc, renderPage } from '../src/engine/pdfium.js';
import { readAll, linesOf } from '../src/engine/text.js';
import * as doc from '../src/engine/document.js';

env.url = (n) => new URL(`../public/assets/${n}`, import.meta.url).pathname;
env.asset = async (n) => new Uint8Array(readFileSync(new URL(`../public/assets/${n}`, import.meta.url)));
env.decode = async (b) => { const i = await loadImage(Buffer.from(b)), c = createCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return { w: i.width, h: i.height, data: g.getImageData(0, 0, i.width, i.height).data }; };
env.encode = async ({ w, h, data }, type = 'image/jpeg', q = 0.8, s = 1) => {
  const a = createCanvas(w, h); a.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s)), b = createCanvas(W, H), g = b.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
  g.drawImage(a, 0, 0, W, H);
  return { bytes: new Uint8Array(type === 'image/png' ? b.toBuffer('image/png') : b.toBuffer('image/jpeg', Math.round(q * 100))), w: W, h: H };
};
export const text = (b) => withDoc(b, async (m, d) => (await readAll(m, d)).map((p) => linesOf(p.words).map((l) => l.text).join('\n')));
export const pages = async (b) => withDoc(b, async (m, d) => readAll(m, d));
export const png = async (b, i = 0, s = 1.3) => (await env.encode(await withDoc(b, (m, d) => renderPage(m, d, i, s)), 'image/png')).bytes;
export async function photo(w = 1600, h = 1000) {
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0; im.data.set([128 + 90 * Math.sin(x / 37) + Math.random() * 40, 120 + 80 * Math.cos(y / 53) + Math.random() * 40, (x + y) % 255, 255], i * 4); }
  g.putImageData(im, 0, 0);
  return new Uint8Array(c.toBuffer('image/jpeg', 95));
}
export async function sample({ rotate = 0, crop = false } = {}) {
  const d = await create(), im = await d.embedJpg(await photo(800, 500));
  d.setTitle('Rent agreement for Asha Verma');
  for (let i = 0; i < 4; i++) {
    const p = d.addPage([595, 842]), k = new Ink(d);
    await k.text(['Rent agreement', 'Payments', 'House rules', 'Signatures'][i], 60, 770, 24, { bold: true });
    await k.text(`This is page ${i + 1} of the agreement between Asha Verma and the owner.`, 60, 730, 11);
    await k.text('The monthly rent is 18500 rupees and it is paid before the fifth day of', 60, 714, 11);
    await k.text('each month to the account of the owner by bank transfer or UPI.', 60, 698, 11);
    if (i === 0) { await k.text('PAN: ABCDE1234F   Aadhaar: 4321 8765 2109   Phone: 98765 43210', 60, 660, 11); await k.text('किरायेदार का नाम: आशा वर्मा, हिन्दी', 60, 630, 13); await k.text('Email asha@example.com or visit www.example.com/rent', 60, 610, 11); k.image(im, 60, 380, 320, 200); }
    if (i === 1) { for (const [r, row] of [['Month', 'Rent', 'Paid'], ['April', '18,500', 'Yes'], ['May', '18,500', 'Yes'], ['June', '19,250', 'No']].entries()) for (const [c, t] of row.entries()) await k.text(t, 60 + c * 150, 640 - r * 20, 11); }
    if (i === 3) { await k.text('Name: ______________________', 60, 640, 12); await k.text('Date', 60, 600, 12); k.stroke('#000000', 0.8).path([[110, 598], [300, 598]]); k.rect(60, 560, 12, 12, 'S'); await k.text('I agree to the rules', 80, 562, 12); }
    k.layer(p);
    if (rotate) p.setRotation({ type: 'degrees', angle: rotate });
    if (crop) p.setCropBox(30, 40, 535, 760);
  }
  let b = await save(d);
  return doc.outline(b, { list: [{ title: 'Rent agreement', page: 0, kids: [{ title: 'Payments', page: 1, kids: [] }] }, { title: 'Signatures', page: 3, kids: [] }] });
}
export { load, S, N };
