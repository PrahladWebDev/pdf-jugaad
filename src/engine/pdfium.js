// Thin, safe wrapper around PDFium. Used to render, read text and edit page objects.
import { init } from '@embedpdf/pdfium';
import { asset } from './env.js';

let ready;
export const pdfium = () => (ready ??= (async () => {
  const wasm = await asset('pdfium.wasm');
  const m = await init({ wasmBinary: wasm.slice().buffer });
  m.PDFiumExt_Init();
  const P = m.pdfium;
  m.alloc = (n) => P.wasmExports.malloc(n);
  m.free = (p) => P.wasmExports.free(p);
  m.f32 = (p, i = 0) => P.HEAPF32[(p >> 2) + i];
  m.setF = (p, arr) => P.HEAPF32.set(arr, p >> 2);
  m.f64 = (p, i = 0) => P.HEAPF64[(p >> 3) + i];
  m.i32 = (p, i = 0) => P.HEAP32[(p >> 2) + i];
  m.u8 = () => P.HEAPU8;
  m.utf16 = (s) => { const p = m.alloc(s.length * 2 + 2); P.stringToUTF16(s, p, s.length * 2 + 2); return p; };
  // Calls fn(buffer, length) twice: once for the size, once for the text.
  m.str = (fn, wide = true) => {
    const n = fn(0, 0);
    if (!n) return '';
    const p = m.alloc(n + 2), k = fn(p, n);
    const s = k ? (wide ? P.UTF16ToString(p) : P.UTF8ToString(p)) : '';
    m.free(p);
    return s;
  };
  return m;
})());

export class PasswordError extends Error { constructor(m) { super(m); this.name = 'PasswordError'; } }

export async function openRaw(bytes, password = '') {
  const m = await pdfium();
  const ptr = m.alloc(bytes.length);
  m.u8().set(bytes, ptr);
  const doc = m.FPDF_LoadMemDocument(ptr, bytes.length, password);
  if (!doc) {
    const err = m.FPDF_GetLastError();
    m.free(ptr);
    if (err === 4) throw new PasswordError(password ? 'That password is not right.' : 'This file needs a password.');
    throw new Error('This file is damaged or is not a PDF.');
  }
  return { m, doc, close() { closeForm(m, doc); m.FPDF_CloseDocument(doc); m.free(ptr); } };
}

// Form fields are drawn by a separate part of PDFium, set up on first use.
const forms = new Map();
function formOf(m, doc) {
  if (!forms.has(doc)) {
    const info = m.PDFiumExt_OpenFormFillInfo(), form = m.PDFiumExt_InitFormFillEnvironment(doc, info);
    if (form) m.FPDF_SetFormFieldHighlightAlpha(form, 0);
    forms.set(doc, { info, form });
  }
  return forms.get(doc).form;
}
function closeForm(m, doc) {
  const f = forms.get(doc);
  if (!f) return;
  if (f.form) m.PDFiumExt_ExitFormFillEnvironment(f.form);
  m.PDFiumExt_CloseFormFillInfo(f.info);
  forms.delete(doc);
}

export function saveRaw({ m, doc }) {
  const w = m.PDFiumExt_OpenFileWriter();
  try {
    m.PDFiumExt_SaveAsCopy(doc, w);
    const n = m.PDFiumExt_GetFileWriterSize(w);
    if (!n) throw new Error('The file could not be written.');
    const p = m.alloc(n);
    m.PDFiumExt_GetFileWriterData(w, p, n);
    const out = m.u8().slice(p, p + n);
    m.free(p);
    return out;
  } finally { m.PDFiumExt_CloseFileWriter(w); }
}

// Run fn on an open document. With { save: true } the changed file is returned as `bytes`.
export async function withDoc(bytes, fn, { save = false, password } = {}) {
  const d = await openRaw(bytes, password);
  try {
    const value = await fn(d.m, d.doc);
    return save ? { value, bytes: saveRaw(d) } : value;
  } finally { d.close(); }
}

export class PageError extends Error { constructor(i) { super(`Page ${i + 1} is damaged and could not be read.`); this.name = 'PageError'; } }
export function withPage(m, doc, i, fn) {
  const page = m.FPDF_LoadPage(doc, i);
  if (!page) throw new PageError(i);
  try { return fn(page); } finally { m.FPDF_ClosePage(page); }
}

export function pageInfo(m, page) {
  const p = m.alloc(16);
  const read = (fn) => (fn(page, p, p + 4, p + 8, p + 12) ? [0, 1, 2, 3].map((i) => m.f32(p, i)) : null);
  const media = read(m.FPDFPage_GetMediaBox) || [0, 0, 612, 792];
  const crop = read(m.FPDFPage_GetCropBox);
  m.free(p);
  let box = media;
  if (crop) {
    const c = [Math.max(crop[0], media[0]), Math.max(crop[1], media[1]), Math.min(crop[2], media[2]), Math.min(crop[3], media[3])];
    if (c[2] - c[0] > 1 && c[3] - c[1] > 1) box = c;
  }
  return { box, rot: m.FPDFPage_GetRotation(page) * 90 };
}

// -> { w, h, data: RGBA }. `annots` draws comments and form fields too.
export function renderPage(m, doc, i, scale, { annots = true } = {}) {
  return withPage(m, doc, i, (page) => {
    const pw = m.FPDF_GetPageWidthF(page), ph = m.FPDF_GetPageHeightF(page);
    scale = Math.min(scale, 9000 / Math.max(pw, ph), Math.sqrt(3.6e7 / Math.max(1, pw * ph))); // posters are drawn at a size memory can hold
    const w = Math.max(1, Math.round(pw * scale)), h = Math.max(1, Math.round(ph * scale));
    const bmp = m.FPDFBitmap_Create(w, h, 1);
    if (!bmp) throw new Error('This page is too large to draw at that size.');
    m.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff);
    m.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, (annots ? 0x01 : 0) | 0x10); // 0x10: RGBA byte order
    const form = annots && formOf(m, doc);
    if (form) { m.FORM_OnAfterLoadPage(page, form); m.FPDF_FFLDraw(form, bmp, page, 0, 0, w, h, 0, 0x01 | 0x10); m.FORM_OnBeforeClosePage(page, form); }
    const p = m.FPDFBitmap_GetBuffer(bmp), stride = m.FPDFBitmap_GetStride(bmp);
    const data = new Uint8ClampedArray(w * h * 4), heap = m.u8();
    for (let y = 0; y < h; y++) data.set(heap.subarray(p + y * stride, p + y * stride + w * 4), y * w * 4);
    m.FPDFBitmap_Destroy(bmp);
    return { w, h, data };
  });
}

export function eachObject(m, page, fn) {
  for (let i = m.FPDFPage_CountObjects(page) - 1; i >= 0; i--) fn(m.FPDFPage_GetObject(page, i), i);
}
export function objBounds(m, obj) {
  const p = m.alloc(16);
  const r = m.FPDFPageObj_GetBounds(obj, p, p + 4, p + 8, p + 12) ? [0, 1, 2, 3].map((i) => m.f32(p, i)) : null;
  m.free(p);
  return r;
}
export function objMatrix(m, obj) {
  const p = m.alloc(24);
  const r = m.FPDFPageObj_GetMatrix(obj, p) ? [0, 1, 2, 3, 4, 5].map((i) => m.f32(p, i)) : [1, 0, 0, 1, 0, 0];
  m.free(p);
  return r;
}
export function objColor(m, obj) {
  const p = m.alloc(16);
  const ok = m.FPDFPageObj_GetFillColor(obj, p, p + 4, p + 8, p + 12);
  const r = ok ? [0, 1, 2, 3].map((i) => m.i32(p, i)) : [0, 0, 0, 255];
  m.free(p);
  return r;
}
export const TYPE = { text: 1, path: 2, image: 3, shading: 4, form: 5 };
