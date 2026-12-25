import { change, load, save, infoOf, N, S, get, name, num, nums, str, annotsOf, dropAnnots, fontFor, PDFArray, PDFDict, PDFRef } from './core.js';
import { withDoc, withPage, eachObject, objBounds, TYPE } from './pdfium.js';
import { readPage, linesOf } from './text.js';
import { flattenPage } from './marks.js';
import { rectToView, rectToPdf, hit } from '../lib/geometry.js';

const fieldOf = (dict, key) => { for (let d = dict; d instanceof PDFDict; d = get(d, 'Parent')) { const v = get(d, key); if (v !== undefined) return v; } return undefined; };
const fullName = (dict) => { const p = []; for (let d = dict; d instanceof PDFDict; d = get(d, 'Parent')) { const t = str(get(d, 'T')); if (t != null) p.unshift(t); } return p.join('.'); };
const text = (v) => str(v) ?? name(v) ?? (v instanceof PDFArray ? v.asArray().map((_, i) => str(v.lookup(i))).join(', ') : '');

// One row per widget, so radio buttons list each choice.
export function readFields(doc) {
  const out = [];
  doc.getPages().forEach((page, i) => annotsOf(page).forEach(({ ref, dict }) => {
    if (name(get(dict, 'Subtype')) !== 'Widget') return;
    const ft = name(fieldOf(dict, 'FT')), ff = num(fieldOf(dict, 'Ff')) || 0, r = nums(get(dict, 'Rect'));
    if (!r) return;
    const type = ft === 'Tx' ? 'text' : ft === 'Sig' ? 'signature' : ft === 'Ch' ? (ff & (1 << 17) ? 'dropdown' : 'list') : ff & (1 << 16) ? 'button' : ff & (1 << 15) ? 'radio' : 'checkbox';
    const ap = get(get(dict, 'AP'), 'N'), on = ap instanceof PDFDict ? [...ap.keys()].map(name).find((k) => k !== 'Off') : undefined, opt = fieldOf(dict, 'Opt');
    out.push({
      ref: ref.toString(), page: i, name: fullName(dict), type, on, v: rectToView(infoOf(page), r), value: text(fieldOf(dict, 'V')) || '',
      tip: str(fieldOf(dict, 'TU')) || '', required: !!(ff & 2), readOnly: !!(ff & 1), multiline: !!(ff & 4096), max: num(fieldOf(dict, 'MaxLen')),
      options: opt instanceof PDFArray ? opt.asArray().map((_, k) => { const o = opt.lookup(k); return o instanceof PDFArray ? str(o.lookup(1)) : str(o); }) : [],
      signed: ft === 'Sig' && !!fieldOf(dict, 'V'),
    });
  }));
  return out;
}
async function setValues(doc, values) {
  const form = doc.getForm();
  doc.catalog.lookup(N('AcroForm'))?.delete?.(N('XFA'));
  const all = new Map(form.getFields().map((x) => [x.getName(), x]));
  let n = 0;
  for (const [k, v] of Object.entries(values)) {
    const f = all.get(k);
    if (!f) continue;
    const t = String(v ?? '');
    if (f.setText) {
      const max = f.getMaxLength?.(); if (max != null && t.length > max) throw new Error(`“${k}” allows only ${max} characters.`);
      f.setText(t || undefined); f.updateAppearances(await fontFor(doc, t));
    } else if (f.check) (/^(true|yes|on|1|x|हाँ)$/i.test(t) || v === true ? f.check() : f.uncheck());
    else if (f.select) {
      const real = f.getOptions().find((o) => o === t) ?? f.getOptions().find((o) => o.toLowerCase() === t.toLowerCase());
      if (!t) f.clear(); else if (real != null) f.select(real); else throw new Error(`“${t}” is not a choice for “${k}”.`);
      if (f.updateAppearances && !f.enableMutualExclusion) f.updateAppearances(await fontFor(doc, t));
    } else continue;
    n++;
  }
  return n;
}
export const fill = async (bytes, { values }) => (await change(bytes, (doc) => setValues(doc, values))).bytes;
export const clear = async (bytes) => (await change(bytes, (doc) => {
  const fs = doc.getForm().getFields(); if (!fs.length) throw new Error('This file has no form fields.');
  fs.forEach((f) => { if (f.setText) f.setText(undefined); else if (f.uncheck) f.uncheck(); else f.clear?.(); });
})).bytes;
export const flatten = async (bytes) => (await change(bytes, (doc) => {
  if (!readFields(doc).length) throw new Error('This file has no form fields.');
  doc.getPages().forEach((p) => flattenPage(doc, p, (t) => t === 'Widget'));
  doc.catalog.delete(N('AcroForm'));
})).bytes;
const uniq = (form, base) => { const have = new Set(form.getFields().map((x) => x.getName())); let t = (base || 'Field').replace(/\./g, ' ').trim().slice(0, 60) || 'Field'; if (have.has(t)) { let k = 2; while (have.has(`${t} ${k}`)) k++; t = `${t} ${k}`; } return t; };
export const add = async (bytes, { list }) => (await change(bytes, async (doc) => {
  const form = doc.getForm();
  for (const a of list) {
    const page = doc.getPage(a.page), info = infoOf(page), [x0, y0, x1, y1] = rectToPdf(info, a.v), box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0, borderWidth: a.plain ? 0 : 1, rotate: { type: 'degrees', angle: info.rot } };
    if (info.rot === 90) box.x = x1; if (info.rot === 180) { box.x = x1; box.y = y1; } if (info.rot === 270) box.y = y1;
    if (info.rot % 180) [box.width, box.height] = [box.height, box.width];
    let f;
    if (a.type === 'radio' && form.getFieldMaybe?.(a.name)?.enableMutualExclusion) { f = form.getRadioGroup(a.name); f.addOptionToPage(a.option || `Choice ${f.getOptions().length + 1}`, page, box); continue; }
    const nm = uniq(form, a.name);
    if (a.type === 'checkbox') { f = form.createCheckBox(nm); f.addToPage(page, box); }
    else if (a.type === 'radio') { f = form.createRadioGroup(nm); f.addOptionToPage(a.option || 'Choice 1', page, box); }
    else if (a.type === 'dropdown') { f = form.createDropdown(nm); f.addOptions(a.options?.length ? a.options : ['Option 1', 'Option 2']); f.addToPage(page, box); }
    else if (a.type === 'signature') {
      const w = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [x0, y0, x1, y1], F: 4, P: page.ref, MK: { BC: [0.6, 0.6, 0.6] } });
      w.set(N('T'), S(nm)); if (a.tip) w.set(N('TU'), S(a.tip));
      const { addAnnot } = await import('./core.js'); form.acroForm.addField(addAnnot(page, w)); continue;
    } else { f = form.createTextField(nm); if (a.multiline) f.enableMultiline(); f.addToPage(page, box); f.setFontSize(Math.min(12, Math.max(6, (a.v[3] - a.v[1]) * 0.65))); if (a.max) f.setMaxLength(+a.max); }
    f.acroField.dict.set(N('TU'), S(a.tip || a.name || nm));
    if (a.required) f.enableRequired();
  }
})).bytes;
export const props = async (bytes, { name: nm, rename, tip, required, readOnly, multiline, max, options }) => (await change(bytes, (doc) => {
  const form = doc.getForm(), f = form.getFields().find((x) => x.getName() === nm);
  if (!f) throw new Error('That field is no longer in the file.');
  const d = f.acroField.dict;
  if (options && f.setOptions) f.setOptions(options);
  if (tip != null) d.set(N('TU'), S(tip));
  if (required != null) required ? f.enableRequired() : f.disableRequired();
  if (readOnly != null) readOnly ? f.enableReadOnly() : f.disableReadOnly();
  if (f.setText) { if (multiline != null) multiline ? f.enableMultiline() : f.disableMultiline(); if (max !== undefined) { if (+max > 0) d.set(N('MaxLen'), doc.context.obj(+max)); else d.delete(N('MaxLen')); } }
  if (rename && rename !== nm) { if (form.getFields().some((x) => x.getName() === rename)) throw new Error(`Another field is already called “${rename}”.`); d.set(N('T'), S(rename.split('.').pop())); }
})).bytes;
export const remove = async (bytes, { name: nm }) => (await change(bytes, (doc) => {
  const refs = new Set(readFields(doc).filter((x) => x.name === nm).map((x) => x.ref)), form = get(doc.catalog, 'AcroForm');
  const prune = (arr) => arr.asArray().filter((r) => { if (refs.has(String(r))) return false; const d = doc.context.lookup(r), k = get(d, 'Kids'); if (k instanceof PDFArray) { const x = prune(k); d.set(N('Kids'), doc.context.obj(x)); return x.length > 0; } return true; });
  const fs = get(form, 'Fields'); if (fs instanceof PDFArray) form.set(N('Fields'), doc.context.obj(prune(fs)));
  doc.getPages().forEach((p) => dropAnnots(p, (a) => refs.has(a.ref.toString())));
})).bytes;
export const tabOrder = async (bytes, { mode = 'rows' }) => (await change(bytes, (doc) => doc.getPages().forEach((p) => {
  const info = infoOf(p), list = annotsOf(p), ws = list.filter((a) => name(get(a.dict, 'Subtype')) === 'Widget').map((a) => ({ a, v: rectToView(info, nums(get(a.dict, 'Rect'))) }));
  if (!ws.length) return;
  ws.sort((x, y) => (mode === 'columns' ? x.v[0] - y.v[0] || x.v[1] - y.v[1] : Math.abs(x.v[1] - y.v[1]) < 8 ? x.v[0] - y.v[0] : x.v[1] - y.v[1]));
  p.node.set(N('Annots'), doc.context.obj([...list.filter((a) => name(get(a.dict, 'Subtype')) !== 'Widget'), ...ws.map((w) => w.a)].map((a) => a.ref)));
  p.node.set(N('Tabs'), N(mode === 'columns' ? 'C' : 'R'));
}))).bytes;
export const tips = async (bytes) => (await change(bytes, (doc) => {
  const fs = doc.getForm().getFields(); if (!fs.length) throw new Error('This file has no form fields.');
  fs.forEach((f) => { const d = f.acroField.dict; if (!str(get(d, 'TU'))) d.set(N('TU'), S(f.getName().split('.').pop().replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '))); });
})).bytes;

// Find blanks to fill: runs of underscores, ruled lines and empty boxes.
export async function detect(bytes) {
  const found = [], doc = await load(bytes), taken = readFields(doc);
  await withDoc(bytes, (m, d) => {
    for (let i = 0; i < m.FPDF_GetPageCount(d); i++) {
      const p = readPage(m, d, i), lines = linesOf(p.words), cand = [];
      for (const w of p.words) {
        const run = w.chars.filter((c) => c.c === '_');
        if (run.length >= 4) { const x0 = run[0].v[0], x1 = run.at(-1).v[2], y = run[0].v[3]; cand.push({ type: 'text', v: [x0, y - Math.max(13, w.st.size * 1.25), x1, y] }); }
        if (/^[☐□❏▢]$/.test(w.t)) cand.push({ type: 'checkbox', v: w.v });
      }
      withPage(m, d, i, (page) => eachObject(m, page, (o) => {
        if (m.FPDFPageObj_GetType(o) !== TYPE.path) return;
        const b = objBounds(m, o); if (!b) return;
        const v = rectToView(p.info, b), w = v[2] - v[0], h = v[3] - v[1], n = m.FPDFPath_CountSegments(o);
        const has = (r) => p.words.some((x) => hit(x.v, r, -1));
        if (n > 8) return;
        if (h < 2.5 && w > 40 && w < p.w * 0.85) { const r = [v[0], v[1] - 15, v[2], v[1]]; if (!has(r)) cand.push({ type: 'text', v: r, line: true }); }
        else if (w > 7 && w < 20 && h > 7 && h < 20 && Math.abs(w - h) < 3 && !has(v)) cand.push({ type: 'checkbox', v });
        else if (w > 40 && h >= 12 && h < 160 && w < p.w * 0.95 && !has(v)) cand.push({ type: 'text', v: [v[0] + 1, v[1] + 1, v[2] - 1, v[3] - 1], multiline: h > 40 });
      }));
      const keep = [];
      for (const c of cand) if (!keep.some((k) => hit(k.v, c.v, -2)) && !taken.some((t) => t.page === i && hit(t.v, c.v, -2))) keep.push(c);
      for (const c of keep) {
        const cy = (c.v[1] + c.v[3]) / 2, tidyName = (t) => t.replace(/[_:*.\s]+$/g, '').replace(/_+/g, ' ').trim();
        const ws = p.words.filter((w) => Math.abs((w.v[1] + w.v[3]) / 2 - cy) < 9 && /[^\W_]|[\u0900-\u097f]/.test(w.t));
        const left = ws.filter((w) => w.v[0] < c.v[0] && !keep.some((k) => k !== c && k.v[0] >= w.v[2] - 2 && k.v[2] <= c.v[0])).slice(-5).map((w) => w.t.replace(/_+/g, '')).join(' ');
        const right = ws.filter((w) => w.v[0] >= c.v[2] - 2).slice(0, 4).map((w) => w.t).join(' ');
        const above = lines.filter((l) => l.v[3] <= c.v[1] + 3 && c.v[1] - l.v[3] < 16 && l.v[0] < c.v[2] && l.v[2] > c.v[0]).at(-1)?.text || '';
        found.push({ ...c, page: i, name: tidyName(c.type === 'checkbox' ? right || left : left || above) || (c.type === 'checkbox' ? 'Tick' : 'Field'), plain: true });
      }
    }
  });
  if (!found.length) throw new Error('No blanks, lines or boxes that look like form fields were found.');
  return { bytes: await add(bytes, { list: found }), count: found.length };
}
// rows: [{ fieldName: value }] -> one filled copy per row
export async function mailMerge(bytes, { rows, flat = true, nameBy = '' }) {
  const out = [];
  for (const [i, row] of rows.entries()) {
    const doc = await load(bytes);
    await setValues(doc, row);
    if (flat) { doc.getPages().forEach((p) => flattenPage(doc, p, (t) => t === 'Widget')); doc.catalog.delete(N('AcroForm')); }
    out.push({ name: `${String(row[nameBy] || `Copy ${i + 1}`).replace(/[\\/:*?"<>|]/g, '-')}.pdf`, bytes: await save(doc) });
  }
  const seen = {}; out.forEach((f) => { const n = (seen[f.name] = (seen[f.name] || 0) + 1); if (n > 1) f.name = f.name.replace('.pdf', ` (${n}).pdf`); });
  return out;
}
export { PDFRef };
