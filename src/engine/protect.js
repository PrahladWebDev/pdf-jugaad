// Redaction that really removes content, hidden-data cleaning, passwords and certificate signatures.
import forge from 'node-forge';
import { change, load, save, infoOf, Ink, N, S, get, name, num, nums, str, streamText, annotsOf, dropAnnots, addAnnot, parsePages, pdfDate, PDFArray, PDFDict, PDFStream, PDFRef, PDFHexString, PDFRawStream } from './core.js';
import { withDoc, withPage, eachObject, objBounds, objColor, renderPage, TYPE, pageInfo, openRaw, saveRaw } from './pdfium.js';
import { readPage, readAll, search, linesOf } from './text.js';
import { readMarks, add as addMarks, perLine } from './marks.js';
import { readOutline, writeOutline, replaceWithImage, readAttachments, readInfo } from './document.js';
import { readFields } from './forms.js';
import { hit, inside, rectToView, rectToPdf, uprightMatrix, viewSize, union, area, overlap } from '../lib/geometry.js';
import { tidy } from './qpdf.js';
import { changedOutside, LOOKS_SAME } from './surgery.js';
import { env } from './env.js';

export const PATTERNS = {
  'Aadhaar number': '\\b[2-9]\\d{3}[ -]?\\d{4}[ -]?\\d{4}\\b',
  'PAN': '\\b[A-Z]{5}\\d{4}[A-Z]\\b',
  'Phone number': '(?<!\\d)(?:\\+?91[ -]?|0)?[6-9]\\d{4}[ -]?\\d{5}(?!\\d)',
  'Email': '[\\w.+-]+@[\\w-]+\\.[\\w.]*\\w',
  'Card number': '(?<!\\d)(?:\\d{4}[ -]?){3}\\d{4}(?!\\d)',
  'IFSC code': '\\b[A-Z]{4}0[A-Z0-9]{6}\\b',
  'UPI ID': '\\b[\\w.-]{2,}@(?:upi|ybl|okaxis|oksbi|okhdfcbank|okicici|paytm|ibl|axl|apl)\\b',
  'GSTIN': '\\b\\d{2}[A-Z]{5}\\d{4}[A-Z][A-Z\\d]Z[A-Z\\d]\\b',
  'Date': '\\b\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2})\\b',
};
export async function markMatches(bytes, { find, patterns = [], matchCase, whole }) {
  const hits = await withDoc(bytes, async (m, d) => {
    const ps = await readAll(m, d);
    return [...(find ? find.split(/\n+/).filter((s) => s.trim()).flatMap((q) => search(ps, q, { matchCase, whole })) : []), ...patterns.flatMap((p) => search(ps, PATTERNS[p], { regex: true, matchCase: true }))];
  });
  if (!hits.length) throw new Error('Nothing matched, so nothing was marked. Scanned pages need “Read scanned text” first.');
  return { bytes: await addMarks(bytes, { list: perLine(hits).map((h) => ({ ...h, text: '', type: 'redact' })) }), count: hits.length };
}

export async function applyRedactions(bytes, { fill = '#000000', label = '' } = {}, plain = new Set()) {
  const src = await load(bytes), areas = new Map();
  for (const mk of readMarks(src)) if (mk.kind === 'Redact') {
    const rs = mk.quads?.length ? Array.from({ length: mk.quads.length / 8 }, (_, i) => { const q = mk.quads.slice(i * 8, i * 8 + 8), xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]]; return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }) : [rectToPdf(infoOf(src.getPage(mk.page)), mk.v)];
    areas.set(mk.page, [...(areas.get(mk.page) || []), ...rs]);
  }
  if (!areas.size) throw new Error('Mark something for redaction first.');

  // 1. Which words are going? Remembered so we can look for them elsewhere afterwards.
  const secret = new Set();
  await withDoc(bytes, (m, d) => { for (const [i, rs] of areas) for (const w of readPage(m, d, i).words) { const cut = w.chars.filter((c) => rs.some((r) => overlap(c.r, r) > area(c.r) * 0.25)); if (cut.length) secret.add(cut.map((c) => c.c).join('')); } });

  // 2. Comments, links and form fields under a mark go completely, along with their stored values.
  const { bytes: stripped } = await change(bytes, (doc) => {
    const pages = doc.getPages(), form = get(doc.catalog, 'AcroForm');
    for (const [i, page] of pages.entries()) {
      const rs = areas.get(i) || [];
      dropAnnots(page, (a) => {
        const r = nums(get(a.dict, 'Rect')) || [0, 0, 0, 0];
        if (name(get(a.dict, 'Subtype')) === 'Redact') return true;
        const under = rs.some((x) => hit([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], x, -0.5));
        if (under) for (let d = a.dict; d instanceof PDFDict; d = get(d, 'Parent')) for (const k of ['V', 'DV', 'RV', 'TU']) d.delete(N(k));
        return under;
      });
      page.node.delete(N('Thumb'));
    }
    if (form instanceof PDFDict) { form.delete(N('XFA')); const fs = get(form, 'Fields'); if (fs instanceof PDFArray) form.set(N('Fields'), doc.context.obj(fs.asArray().filter((r) => doc.context.lookup(r)))); }
    // Tags and search indexes can hold a second copy of the words.
    for (const k of ['StructTreeRoot', 'MarkInfo', 'Metadata', 'PieceInfo']) doc.catalog.delete(N(k));
  });

  // 3. Remove text letter by letter, and pictures and drawings that sit wholly inside a mark.
  const risky = new Set(plain);
  let { bytes: cut } = await withDoc(stripped, (m, d) => {
    for (const [i, rs] of areas) withPage(m, d, i, (page) => {
      const p = m.alloc(16);
      for (const r of rs) {
        const pad = Math.min(1, (r[3] - r[1]) * 0.08);
        m.setF(p, [r[0], r[3] - pad, r[2], r[1] + pad]); // left, top, right, bottom
        m.EPDFText_RedactInRect(page, p, true, false);
      }
      m.free(p);
      const [W, H] = viewSize(pageInfo(m, page));
      eachObject(m, page, (o) => {
        const t = m.FPDFPageObj_GetType(o), b = objBounds(m, o);
        if (t === TYPE.text || !b || !rs.some((r) => hit(b, r))) return;
        if (rs.some((r) => inside(b, r, 0.5))) { m.FPDFPage_RemoveObject(page, o); m.FPDFPageObj_Destroy(o); return; }
        // Plain backgrounds and table lines are harmless; pictures, groups and small shapes might not be.
        if (t === TYPE.path && (area(b) > W * H * 0.02 || b[2] - b[0] < 2 || b[3] - b[1] < 2) && m.FPDFPath_CountSegments(o) < 12) return;
        risky.add(i);
      });
      m.FPDFPage_GenerateContent(page);
    });
  }, { save: true });

  // 4. Read the pages back. Any letter still under a mark sends the page to step 5.
  await withDoc(cut, (m, d) => { for (const [i, rs] of areas) if (readPage(m, d, i).words.some((w) => w.chars.some((c) => rs.some((r) => overlap(c.r, r) > area(c.r) * 0.25)))) risky.add(i); });

  // If cutting disturbed anything else on the page, that page also goes to step 5.
  for (const [i, rs] of areas) if (!risky.has(i) && (await changedOutside(stripped, cut, i, rs.map((r) => { const v = rectToView(infoOf(src.getPage(i)), r), by = Math.min(v[2] - v[0], v[3] - v[1]) * 0.4; return [v[0] - by, v[1] - by, v[2] + by, v[3] + by]; }))) > LOOKS_SAME) risky.add(i);

  // 5. Pages we cannot be sure about become pictures with the marks painted over, so nothing is left beneath.
  const doc = await load(cut);
  // The picture is taken from the page as it was, so it looks right; painting the pixels removes what was marked.
  if (risky.size) await withDoc(stripped, async (m, d) => {
    for (const i of risky) {
      const page = doc.getPage(i), info = infoOf(page), size = viewSize(info), scale = Math.min(200 / 72, 5000 / Math.max(...size)), px = renderPage(m, d, i, scale), k0 = px.w / size[0];
      for (const r of areas.get(i)) { const v = rectToView(info, r).map((n) => n * k0); for (let y = Math.max(0, Math.floor(v[1]) - 1); y < Math.min(px.h, v[3] + 1); y++) for (let x = Math.max(0, Math.floor(v[0]) - 1); x < Math.min(px.w, v[2] + 1); x++) { const k = (y * px.w + x) * 4; px.data[k] = px.data[k + 1] = px.data[k + 2] = 0; } }
      const words = plain.has(i) ? [] : readPage(m, d, i).words.filter((w) => !areas.get(i).some((r) => hit(w.r, r, 1)));
      await replaceWithImage(doc, page, await doc.embedJpg((await env.encode(px, 'image/jpeg', 0.85)).bytes), words);
    }
  });
  for (const [i, rs] of areas) {
    const page = doc.getPage(i), info = infoOf(page), ink = new Ink(doc);
    for (const r of rs) {
      ink.fill(fill).rect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
      if (label) { const v = rectToView(info, r), h = viewSize(info)[1], size = Math.min(9, (v[3] - v[1]) * 0.7); ink.push().matrix(uprightMatrix(info)); await ink.text(label, (v[0] + v[2]) / 2, h - (v[1] + v[3]) / 2 - size * 0.34, size, { color: '#ffffff', align: 'center' }); ink.pop(); }
    }
    ink.layer(page);
  }
  // 6. Bookmarks and the title may repeat the removed words.
  const long = [...secret].filter((s) => s.replace(/\W/g, '').length > 3 || /[\u0900-\u097f]{2}/.test(s));
  const leaks = (t) => long.some((s) => t.includes(s));
  const scrub = (list) => list.map((b) => ({ ...b, title: leaks(b.title) ? 'Redacted' : b.title, kids: scrub(b.kids) }));
  const marks = readOutline(doc);
  if (marks.length) writeOutline(doc, scrub(marks));
  const inf = doc.context.lookup(doc.context.trailerInfo.Info);
  if (inf instanceof PDFDict) for (const k of [...inf.keys()]) if (leaks(str(inf.lookup(k)) || '')) inf.delete(k);
  const out = await tidy(await save(doc));

  // 7. Final proof, on the finished file.
  let stuck = -1;
  const left = await withDoc(out, async (m, d) => {
    const ps = await readAll(m, d);
    for (const [i, rs] of areas) if (ps[i].words.some((w) => w.chars.some((c) => rs.some((r) => overlap(c.r, r) > area(c.r) * 0.25)))) stuck = i;
    if (stuck >= 0) return [];
    return ps.flatMap((p, i) => (long.some((s) => p.words.some((w) => w.t.includes(s))) ? [i + 1] : []));
  });
  if (stuck >= 0) { // last resort for that page: a picture with no searchable text at all
    if (plain.has(stuck)) throw new Error(`Page ${stuck + 1} could not be redacted safely. Nothing was changed.`);
    return applyRedactions(bytes, { fill, label }, new Set([...plain, stuck]));
  }
  return { bytes: out, areas: [...areas.values()].flat().length, pictures: [...risky].map((i) => i + 1), elsewhere: left, attachments: readAttachments(doc).length };
}

// Words that only look redacted: text still sitting under a filled box.
export const fakeRedactions = (bytes) => withDoc(bytes, (m, d) => {
  const out = [];
  for (let i = 0; i < m.FPDF_GetPageCount(d); i++) {
    const { words, info } = readPage(m, d, i), covers = [];
    withPage(m, d, i, (page) => eachObject(m, page, (o, k) => {
      const t = m.FPDFPageObj_GetType(o);
      if (t !== TYPE.path && t !== TYPE.image) return;
      const b = objBounds(m, o);
      if (!b || b[2] - b[0] < 4 || b[3] - b[1] < 4) return;
      if (t === TYPE.path) { const p = m.alloc(8), ok = m.FPDFPath_GetDrawMode(o, p, p + 4), mode = m.i32(p), c = objColor(m, o); m.free(p); if (!ok || !mode || c[3] < 200 || m.FPDFPath_CountSegments(o) > 6) return; }
      covers.push({ k, b });
    }));
    const hid = words.filter((w) => !w.st.hidden && covers.some((c) => [...w.objs].some((o) => o < c.k) && overlap(w.r, c.b) > area(w.r) * 0.6));
    for (const l of linesOf(hid)) out.push({ page: i, text: l.text, v: l.v });
    void info;
  }
  // black square comments drawn over text
  return out;
});
export async function coversToMarks(bytes) {
  const list = await fakeRedactions(bytes);
  if (!list.length) throw new Error('No covered text was found.');
  return addMarks(bytes, { list: list.map((c) => ({ page: c.page, rects: [c.v], type: 'redact' })) });
}

/* ---------- hidden information ---------- */
export async function hidden(bytes) {
  const doc = await load(bytes), info = readInfo(doc), names = get(doc.catalog, 'Names');
  let js = !!get(names, 'JavaScript') || name(get(get(doc.catalog, 'OpenAction'), 'S')) === 'JavaScript', thumbs = 0, links = 0;
  for (const p of doc.getPages()) { if (p.node.get(N('Thumb'))) thumbs++; for (const a of annotsOf(p)) if (name(get(a.dict, 'Subtype')) === 'Link') links++; }
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && (name(get(o, 'S')) === 'JavaScript' || get(o, 'JS'))) js = true;
  const invisible = await withDoc(bytes, async (m, d) => (await readAll(m, d)).reduce((s, p) => s + p.words.filter((w) => w.st.hidden).length, 0));
  const rows = [
    ['info', 'Title, author and dates', Object.entries(info).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')],
    ['xmp', 'Extra metadata (XMP)', get(doc.catalog, 'Metadata') ? 'Present' : ''],
    ['files', 'Attached files', readAttachments(doc).map((f) => f.name).join(', ')],
    ['js', 'Scripts', js ? 'This file can run JavaScript' : ''],
    ['marks', 'Comments', countText(readMarks(doc).filter((m) => m.kind !== 'Redact').length, 'comment')],
    ['form', 'Filled form answers', countText(readFields(doc).filter((x) => x.value && x.value !== 'Off').length, 'answer')],
    ['ocr', 'Invisible text', countText(invisible, 'word')],
    ['layers', 'Layers', get(doc.catalog, 'OCProperties') ? 'Some layers may be hidden' : ''],
    ['outline', 'Bookmarks', countText(readOutline(doc).length, 'bookmark')],
    ['links', 'Links', countText(links, 'link')],
    ['thumbs', 'Page thumbnails', countText(thumbs, 'thumbnail')],
    ['private', 'Private app data', get(doc.catalog, 'PieceInfo') ? 'Present' : ''],
  ];
  return rows.map(([id, title, detail]) => ({ id, title, detail, found: !!detail }));
}
const countText = (n, w) => (n ? `${n} ${w}${n > 1 ? 's' : ''}` : '');
export async function cleanHidden(bytes, { what = ['info', 'xmp', 'files', 'js', 'thumbs', 'private'] } = {}) {
  const has = (k) => what.includes(k);
  const { bytes: out } = await change(bytes, async (doc) => {
    const cat = doc.catalog, names = get(cat, 'Names');
    if (has('info')) { doc.context.trailerInfo.Info = undefined; }
    if (has('xmp')) { cat.delete(N('Metadata')); for (const [, o] of doc.context.enumerateIndirectObjects()) (o.dict || (o instanceof PDFDict ? o : null))?.delete?.(N('Metadata')); }
    if (has('files')) { names?.delete?.(N('EmbeddedFiles')); cat.delete(N('AF')); doc.getPages().forEach((p) => dropAnnots(p, (a) => name(get(a.dict, 'Subtype')) === 'FileAttachment')); }
    if (has('js')) {
      names?.delete?.(N('JavaScript')); cat.delete(N('AA'));
      if (name(get(get(cat, 'OpenAction'), 'S')) === 'JavaScript') cat.delete(N('OpenAction'));
      for (const [, o] of doc.context.enumerateIndirectObjects()) { const d = o instanceof PDFDict ? o : null; if (!d) continue; d.delete(N('AA')); if (name(get(get(d, 'A'), 'S')) === 'JavaScript') d.delete(N('A')); }
    }
    if (has('outline')) cat.delete(N('Outlines'));
    if (has('private')) { cat.delete(N('PieceInfo')); doc.getPages().forEach((p) => p.node.delete(N('PieceInfo'))); }
    for (const p of doc.getPages()) {
      if (has('thumbs')) p.node.delete(N('Thumb'));
      if (has('links')) dropAnnots(p, (a) => name(get(a.dict, 'Subtype')) === 'Link');
      if (has('ocr')) { const c = p.node.lookup(N('Contents')); if (c instanceof PDFArray) for (let k = c.size() - 1; k >= 0; k--) if (name(get(c.lookup(k)?.dict, 'PJKind')) === 'ocr') c.remove(k); }
    }
    if (has('form')) for (const f of doc.getForm().getFields()) { try { f.setText?.(''); f.uncheck?.(); f.clear?.(); } catch { /* read-only shapes */ } }
  });
  let done = out;
  if (has('marks')) { const { clear } = await import('./marks.js'); try { done = await clear(done); } catch { /* none */ } }
  if (has('ocr')) done = (await withDoc(done, (m, d) => { for (let i = 0; i < m.FPDF_GetPageCount(d); i++) withPage(m, d, i, (pg) => { let k = 0; eachObject(m, pg, (o) => { if (m.FPDFPageObj_GetType(o) === TYPE.text && m.FPDFTextObj_GetTextRenderMode(o) === 3) { m.FPDFPage_RemoveObject(pg, o); m.FPDFPageObj_Destroy(o); k++; } }); if (k) m.FPDFPage_GenerateContent(pg); }); }, { save: true })).bytes;
  return tidy(done);
}

/* ---------- passwords ---------- */
export async function unlock(bytes, password = '') {
  const d = await openRaw(bytes, password);
  try {
    const locked = d.m.EPDF_IsEncrypted(d.doc);
    if (!locked) return { bytes, locked: false };
    const owner = d.m.EPDF_IsOwnerUnlocked(d.doc) || (password && d.m.EPDF_UnlockOwnerPermissions(d.doc, password)), perms = d.m.FPDF_GetDocPermissions(d.doc) | 0;
    if (!d.m.EPDF_RemoveEncryption(d.doc)) throw new Error('This kind of protection is not supported.');
    return { bytes: saveRaw(d), locked: true, owner: !!owner, perms };
  } finally { d.close(); }
}
// Applied when saving: AES-256. perms: { print, copy, edit, comment, fill }
export async function encrypt(bytes, { user = '', owner = '', perms = {} }) {
  let p = 0xfffff0c0 | 0;
  if (perms.print) p |= 4 | 2048; if (perms.edit) p |= 8 | 1024; if (perms.copy) p |= 16; if (perms.comment) p |= 32; if (perms.fill) p |= 256;
  p |= 512; // assistive technology may always read the text
  const own = owner || (user ? user : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
  const d = await openRaw(bytes);
  try { if (!d.m.EPDF_SetEncryption(d.doc, user, own, p)) throw new Error('The password could not be set.'); return saveRaw(d); } finally { d.close(); }
}

/* ---------- certificate signature ---------- */
const bin = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return s; };
export function readP12(p12, password) {
  let box;
  try { box = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin(p12)), false, password || ''); } catch { throw new Error('The certificate could not be opened. Check the file and its password.'); }
  const keys = [forge.pki.oids.pkcs8ShroudedKeyBag, forge.pki.oids.keyBag].flatMap((t) => box.getBags({ bagType: t })[t] || []);
  const certs = (box.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b) => b.cert).filter(Boolean);
  const key = keys[0]?.key, cert = certs.find((c) => key && c.publicKey.n && c.publicKey.n.equals(key.n));
  if (!key || !cert) throw new Error('The file holds no usable RSA certificate and key.');
  return { key, cert, certs };
}
export async function certSign(bytes, { p12, password, page = 0, v, reason = '', place = '' }) {
  const { key, cert, certs } = readP12(p12, password), who = cert.subject.getField('CN')?.value || 'Signer';
  const now = new Date();
  if (cert.validity.notAfter < now) throw new Error(`This certificate expired on ${cert.validity.notAfter.toLocaleDateString('en-IN')}.`);
  const doc = await load(bytes), ctx = doc.context, pg = doc.getPage(page), info = infoOf(pg), SIZE = 16384;
  const sig = ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 9999999999, 9999999999, 9999999999] });
  sig.set(N('Contents'), PDFHexString.of('0'.repeat(SIZE)));
  sig.set(N('Name'), S(who)); sig.set(N('M'), pdfDate(now));
  if (reason) sig.set(N('Reason'), S(reason)); if (place) sig.set(N('Location'), S(place));
  const sigRef = ctx.register(sig), r = v ? rectToPdf(info, v) : [0, 0, 0, 0];
  const w = ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: r, V: sigRef, F: 132, P: pg.ref });
  w.set(N('T'), S(`Signature ${Date.now().toString(36)}`));
  if (v) {
    const ink = new Ink(doc), W = v[2] - v[0], H = v[3] - v[1], x0 = r[0], y0 = r[1];
    ink.push().matrix({ 0: [1, 0, 0, 1, x0, y0], 90: [0, 1, -1, 0, r[2], y0], 180: [-1, 0, 0, -1, r[2], r[3]], 270: [0, -1, 1, 0, x0, r[3]] }[info.rot]);
    ink.fill('#fffaf0').stroke('#e8930c', 1).rect(0.5, 0.5, W - 1, H - 1, 'B');
    const s = Math.min(H / 5, W / 18);
    await ink.text('Digitally signed by', 6, H - s * 1.4, s, { color: '#6b5a48' });
    await ink.text(who, 6, H - s * 2.8, s * 1.25, { bold: true });
    await ink.text(now.toLocaleString('en-IN'), 6, H - s * 4.1, s * 0.9, { color: '#6b5a48' });
    ink.pop();
    w.set(N('AP'), ctx.obj({ N: ink.form(r) }));
  }
  const ref = addAnnot(pg, w), form = doc.getForm().acroForm;
  form.addField(ref); form.dict.set(N('SigFlags'), ctx.obj(3));
  const out = await doc.save({ useObjectStreams: false, updateFieldAppearances: false, rewrite: true }), text = bin(out);
  const at = text.lastIndexOf('/ByteRange [ 0 9999999999') >= 0 ? text.lastIndexOf('/ByteRange [ 0 9999999999') : text.search(/\/ByteRange\s*\[\s*0 9999999999/);
  const a = text.indexOf(`<${'0'.repeat(64)}`), b = a + SIZE + 2;
  if (at < 0 || a < 0) throw new Error('The signature could not be placed.');
  const end = text.indexOf(']', at) + 1, range = `/ByteRange [0 ${a} ${b} ${out.length - b}]`.padEnd(end - at, ' ');
  for (let i = 0; i < range.length; i++) out[at + i] = range.charCodeAt(i);
  const signed = new Uint8Array(out.length - (b - a));
  signed.set(out.subarray(0, a)); signed.set(out.subarray(b), a);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(bin(signed));
  certs.forEach((c) => p7.addCertificate(c));
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: now }] });
  p7.sign({ detached: true });
  const der = forge.util.bytesToHex(forge.asn1.toDer(p7.toAsn1()).getBytes());
  if (der.length > SIZE) throw new Error('The certificate chain is too large.');
  for (let i = 0; i < der.length; i++) out[a + 1 + i] = der.charCodeAt(i);
  return { bytes: out, who };
}
export { streamText, num, PDFStream, PDFRef, PDFRawStream, parsePages, union };
