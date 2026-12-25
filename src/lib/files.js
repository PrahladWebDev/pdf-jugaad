import { reactive } from 'vue';

export const PDF = '.pdf,application/pdf';
export const IMG = 'image/png,image/jpeg,image/webp,image/gif,.heic,.heif';
export const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n > 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const baseName = (n) => n.replace(/\.[^.]+$/, '');

export function pick(accept, multiple = false) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = () => resolve([...i.files]);
    i.oncancel = () => resolve([]);
    i.click();
  });
}
export const read = async (file) => new Uint8Array(await file.arrayBuffer());
export function download(name, bytes, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: /\.pdf$/i.test(name) ? 'application/pdf' : type }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

let heif;
const loadHeif = () => (heif ??= new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = `${import.meta.env.BASE_URL}assets/libheif-bundle.js`;
  s.onload = () => resolve(typeof window.libheif === 'function' ? window.libheif() : window.libheif);
  s.onerror = () => { heif = null; reject(new Error('The iPhone photo reader could not load.')); };
  document.head.append(s);
}));
// Any picture -> bytes the PDF engine can embed, turned the right way up.
export async function picture(file, maxPx = 3500) {
  let src;
  if (/\.(heic|heif)$/i.test(file.name) || /hei[cf]/.test(file.type)) {
    const lib = await loadHeif(), [img] = new lib.HeifDecoder().decode(await read(file));
    if (!img) throw new Error(`${file.name} could not be opened.`);
    const w = img.get_width(), h = img.get_height(), px = new ImageData(w, h);
    await new Promise((ok, no) => img.display(px, (d) => (d ? ok() : no(new Error(`${file.name} could not be opened.`)))));
    src = await createImageBitmap(px);
  } else src = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error(`${file.name} is not a picture this browser can open.`); });
  const k = Math.min(1, maxPx / Math.max(src.width, src.height)), c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const g = c.getContext('2d'), png = /png|webp|gif/.test(file.type);
  if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.92));
  return { name: file.name, bytes: await read(blob), w: c.width, h: c.height, url: URL.createObjectURL(blob) };
}
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = text.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
// Small settings that live in this browser. Files are never stored.
const KEY = 'pdf-jugaad';
let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage is off */ }
export const prefs = reactive({ theme: 'auto', author: '', color: '#e8930c', recipes: [], rulers: true, unit: 'mm', ...saved });
export const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* storage is off */ } };
