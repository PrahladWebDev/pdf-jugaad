import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import forge from 'node-forge';
import { unzipSync, strFromU8 } from 'fflate';
import { sample, text, pages, photo, load } from './setup.mjs';
import * as P from '../src/engine/pages.js';
import * as St from '../src/engine/stamps.js';
import * as M from '../src/engine/marks.js';
import * as D from '../src/engine/document.js';
import * as E from '../src/engine/edit.js';
import * as F from '../src/engine/forms.js';
import * as X from '../src/engine/export.js';
import * as Pr from '../src/engine/protect.js';
import { compare } from '../src/engine/compare.js';
import { parsePages } from '../src/engine/core.js';
import { newWords } from '../src/lib/geometry.js';

const dir = mkdtempSync(join(tmpdir(), 'pj-')), base = await sample();
const has = (c) => { try { execFileSync('which', [c]); return true; } catch { return false; } };
const file = (b, n = 'x.pdf') => { const f = join(dir, n); writeFileSync(f, b); return f; };
const valid = (b, ...a) => { if (has('qpdf')) execFileSync('qpdf', ['--check', ...a, file(b)], { stdio: 'pipe' }); };
const raw = (b) => { if (!has('qpdf')) return Buffer.from(b).toString('latin1'); execFileSync('qpdf', ['--qdf', '--object-streams=disable', file(b), join(dir, 'q.pdf')]); return readFileSync(join(dir, 'q.pdf'), 'latin1'); };
const count = async (b) => (await load(b)).getPageCount();

test('page ranges', () => {
  assert.deepEqual(parsePages('1-3, 5', 6), [0, 1, 2, 4]); assert.deepEqual(parsePages('last', 6), [5]); assert.deepEqual(parsePages('4-', 6), [3, 4, 5]);
  assert.deepEqual(parsePages('odd', 5), [0, 2, 4]); assert.deepEqual(parsePages('3-1', 5), [2, 1, 0]); assert.throws(() => parsePages('9', 5)); assert.throws(() => parsePages('abc', 5));
});
test('reads text, Hindi included', async () => { const t = await text(base); assert.match(t[0], /Asha Verma and the owner/); assert.match(t[1], /April/); });
test('page tools', async () => {
  let b = await P.remove(base, { pages: '2' }); assert.equal(await count(b), 3); valid(b); assert.ok(!raw(b).includes('19,250') && !(await text(b)).join().includes('19,250'));
  assert.equal(await count(await P.keep(base, { pages: '1-2' })), 2);
  b = await P.reverse(base); assert.match((await text(b))[0], /page 4/); valid(b);
  b = await P.move(base, { pages: '4', to: 1 }); assert.match((await text(b))[0], /page 4/); assert.match((await text(b))[1], /page 1/);
  b = await P.duplicate(base, { pages: '1' }); assert.match((await text(b))[1], /page 1/); assert.equal(await count(b), 5);
  assert.equal(await count(await P.blank(base, { after: 1, count: 2 })), 6);
  b = await P.rotate(base, { pages: '1', by: 90 }); assert.equal((await load(b)).getPage(0).getRotation().angle, 90);
  b = await P.insert(base, { file: base, after: 1, pages: '3' }); assert.match((await text(b))[1], /page 3/);
  b = await P.resize(base, { size: 'A5', turn: 'auto' }); valid(b); assert.equal(Math.round((await load(b)).getPage(0).getWidth()), 420); assert.match((await text(b))[0], /Asha/);
  b = await P.crop(base, { left: 10, top: 10, right: 10, bottom: 10 }); assert.ok((await pages(b))[0].w < 545); valid(await P.uncrop(b, {}));
  for (const per of [2, 4, 6, 9]) { b = await P.impose(base, { per, border: true }); valid(b); assert.match((await text(b))[0], /page 1[\s\S]*page 2/); }
  b = await P.impose(base, { booklet: true }); assert.equal(await count(b), 2);
  b = await P.labels(base, { from: 1, style: 'r' }); assert.deepEqual(P.readLabels(await load(b), 4), ['i', 'ii', 'iii', 'iv']);
});
test('merge and split', async () => {
  const b = await P.merge([{ name: 'A.pdf', bytes: base }, { name: 'B.pdf', bytes: base, pages: '1-2' }]); valid(b); assert.equal(await count(b), 6);
  assert.deepEqual(D.readOutline(await load(b)).map((o) => [o.title, o.page]), [['A', 0], ['B', 4]]);
  assert.equal((await P.split(base, { how: 'every', every: 3 })).length, 2); assert.equal((await P.split(base, { how: 'ranges', ranges: '1-2\n3-4' })).length, 2);
  const k = await P.split(base, { how: 'bookmarks' }); assert.deepEqual(k.map((f) => f.name), ['Rent agreement.pdf', 'Payments.pdf', 'Signatures.pdf'].filter((n) => k.some((f) => f.name === n))); assert.ok(k.length >= 2); k.forEach((f) => valid(f.bytes));
});
test('stamps land upright on rotated and cropped pages, and come off again', async () => {
  for (const o of [{}, { rotate: 90 }, { rotate: 180, crop: true }, { rotate: 270, crop: true }]) {
    const src = await sample(o), b = await St.numbers(src, { format: 'Page 1', where: 'bottom right', size: 10, margin: 10 });
    const p = (await pages(b))[0], w = p.words.filter((x) => x.t === 'Page').at(-1); valid(b);
    assert.ok(w.v[1] > p.h - 50 && w.v[2] > p.w - 90, `${JSON.stringify(o)} ${w.v} in ${p.w}x${p.h}`);
    const c = await St.unstamp(b, { kind: 'numbers' }); assert.equal((await pages(c))[0].words.length, (await pages(src))[0].words.length);
  }
  let b = await St.watermark(base, { text: 'गोपनीय DRAFT', angle: 45, opacity: 20, color: '#c22f1f' }); valid(b);
  b = await St.header(b, { hl: 'पृष्ठ {page} of {pages}', fr: '{date}' }); b = await St.bates(b, { prefix: 'PJ-', digits: 5 }); b = await St.background(b, { color: '#fff3d6' }); b = await St.printMarks(b, {}); valid(b);
  assert.match((await text(b))[1], /PJ-00002/); valid(await St.unstamp(b, { kind: 'all' }));
});
test('comments: every type, edit, move, reply, flatten', async () => {
  const v = [100, 300, 220, 360], pts = [[100, 400], [200, 420], [180, 500]];
  const list = [{ type: 'highlight', rects: [[60, 100, 200, 114]] }, { type: 'underline', rects: [[60, 100, 200, 114]] }, { type: 'strike', rects: [[60, 100, 200, 114]] }, { type: 'squiggly', rects: [[60, 100, 200, 114]] }, { type: 'note', points: [[300, 300]], text: 'देखें' }, { type: 'text', v, text: 'Hello नमस्ते' }, { type: 'callout', v, points: [[50, 500]], text: 'Look here' }, { type: 'ink', points: [pts] }, { type: 'line', points: pts.slice(0, 2) }, { type: 'arrow', points: pts.slice(0, 2) }, { type: 'rect', v }, { type: 'ellipse', v, fill: '#ffeeaa' }, { type: 'cloud', v }, { type: 'polygon', points: pts }, { type: 'polyline', points: pts }, { type: 'stamp', v, text: 'Approved' }, { type: 'distance', points: pts.slice(0, 2), label: '12.4 m' }, { type: 'area', points: pts, label: '20 m²' }, { type: 'perimeter', points: pts, label: '44 m' }].map((x) => ({ page: 0, ...x }));
  for (const r of [0, 90, 180, 270]) {
    let b = await M.add(await sample({ rotate: r, crop: r === 90 }), { list }); valid(b);
    let ms = M.readMarks(await load(b)); assert.equal(ms.length, list.length);
    const box = ms.find((m) => m.type === 'rect'); box.v.forEach((n, i) => assert.ok(Math.abs(n - v[i]) < 1.5, `rot ${r}`));
    b = await M.update(b, { ref: box.ref, dx: 50, dy: 20, color: '#1f6f5c' }); ms = M.readMarks(await load(b)); assert.ok(Math.abs(ms.find((m) => m.type === 'rect').v[0] - 150) < 1.5);
    b = await M.reply(b, { ref: ms[0].ref, text: 'ठीक है' }); assert.equal(M.readMarks(await load(b)).filter((m) => m.replyTo).length, 1);
    b = await M.remove(b, { refs: [ms[0].ref] }); assert.equal(M.readMarks(await load(b)).length, list.length - 1);
    b = await M.flatten(b); valid(b); assert.equal(M.readMarks(await load(b)).length, 0); assert.match((await text(b))[0], /APPROVED/);
  }
  assert.ok(M.readMarks(await load(await M.highlightWord(base, { find: 'rent' }))).length >= 4);
});
test('editing text keeps the font, wraps, and handles Hindi', async () => {
  const t = await E.targets(base, 0), b0 = t.text.find((x) => /This is page 1/.test(x.text)); assert.equal(b0.lines, 3);
  let r = await E.setText(base, { page: 0, objs: b0.objs, text: 'The monthly rent is 21000 rupees and it is paid before the tenth day of each month by UPI. '.repeat(3) }); valid(r.bytes);
  let out = (await text(r.bytes))[0]; assert.match(out, /21000/); assert.ok(!/18500/.test(out)); assert.match(out, /ABCDE1234F/);
  r = await E.setText(base, { page: 0, objs: b0.objs, text: 'मासिक किराया ₹21,000 है और यह पाँच तारीख तक देना होगा।' }); assert.equal(r.font, 'Mukta'); valid(r.bytes);
  if (has('pdftotext')) assert.match(execFileSync('pdftotext', [file(r.bytes), '-']).toString(), /मासिक किराया ₹21,000 है/);
  r = await E.replaceAll(base, { find: '18500', replace: '19999' }); assert.equal(r.count, 4); assert.ok(!(await text(r.bytes)).join().includes('18500')); valid(r.bytes);
  r = await E.replaceAll(base, { find: 'Asha Verma', replace: 'Ravi Kumar', pages: '1' }); assert.match((await text(r.bytes))[0], /Ravi Kumar/); assert.match((await text(r.bytes))[1], /Asha Verma/);
  assert.ok(!(await text((await E.setText(base, { page: 0, objs: b0.objs, text: '' })).bytes))[0].includes('This is page'));
});
test('editing works on a file from another producer (LibreOffice)', { skip: !has('soffice') }, async () => {
  writeFileSync(join(dir, 'lo.html'), '<html><body style="font-family:Liberation Serif"><h1>Quarterly note</h1><p>The committee will meet on Monday to discuss the annual budget and the office lease.</p><table border=1><tr><td>Item</td><td>Cost</td></tr><tr><td>Desk</td><td>4500</td></tr></table></body></html>');
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf:writer_web_pdf_Export', '--outdir', dir, join(dir, 'lo.html')], { stdio: 'pipe' });
  const b = new Uint8Array(readFileSync(join(dir, 'lo.pdf'))), t = (await E.targets(b, 0)).text.find((x) => /committee/.test(x.text));
  let r = await E.setText(b, { page: 0, objs: t.objs, text: t.text.replace('Monday', 'the same day') }); valid(r.bytes); assert.match((await text(r.bytes))[0].replace(/\s+/g, ' '), /meet on the same day/);
  r = await E.setText(b, { page: 0, objs: t.objs, text: t.text.replace('Monday', 'JQZ 789') }); assert.match((await text(r.bytes))[0], /JQZ 789/); assert.equal(r.swapped, true);
});
test('Hindi in a PDF made by Chrome reads and edits correctly', async () => {
  const b = new Uint8Array(readFileSync(new URL('./chrome-hindi.pdf', import.meta.url))), t = (await E.targets(b, 0)).text.find((x) => /नौ/.test(x.text));
  assert.equal(t.text, 'यह कार्यालय सुबह नौ बजे खुलता है।');
  const r = await E.setText(b, { page: 0, objs: t.objs, text: t.text.replace('नौ', 'दस') }); valid(r.bytes);
  const out = (await text(r.bytes))[0]; assert.match(out, /यह कार्यालय सुबह दस बजे खुलता है।/); assert.match(out, /office opens at nine/);
});
test('editing leaves neighbours in the same stored piece alone', async () => {
  const { create, save, Ink } = await import('../src/engine/core.js'), d = await create(), p = d.addPage([500, 200]), k = new Ink(d);
  await k.text('x', -50, -50, 12); // makes the font known to the page
  const f = [...k.fonts.keys()][0]; k.raw(`BT /${f} 12 Tf 1 0 0 1 60 100 Tm [(Medicine Bow) -9000 (936)] TJ ET`); k.layer(p);
  const b = await save(d), t = (await E.targets(b, 0)).text.find((x) => /Medicine/.test(x.text)); assert.equal(t.text, 'Medicine Bow');
  for (const s of ['Medicine Bow', 'Zebra Bow', 'नमस्ते', '']) { const o = (await pages((await E.setText(b, { page: 0, objs: t.objs, v: t.v, text: s })).bytes))[0], n = o.words.find((w) => w.t === '936'), was = (await pages(b))[0].words.find((w) => w.t === '936'); assert.ok(n, s); assert.ok(Math.abs(n.v[0] - was.v[0]) < 1); }
});
test('print colours survive editing and redaction', async () => {
  const { create, save, Ink, S, N } = await import('../src/engine/core.js'), { changedOutside } = await import('../src/engine/surgery.js'), d = await create(), p = d.addPage([300, 200]), k = new Ink(d), c = d.context;
  const fn = c.register(c.obj({ FunctionType: 2, Domain: [0, 1], C0: [1, 1, 1], C1: [0.9, 0.2, 0.1], N: 1 }));
  p.node.normalize(); p.node.Resources().set(N('ColorSpace'), c.obj({ Spot: ['Separation', 'MyRed', 'DeviceRGB', fn] }));
  k.raw('/Spot cs 1 scn 50 40 120 60 re f'); await k.text('Hello poster world', 50, 150, 14); k.layer(p); const b = await save(d);
  const t = (await E.targets(b, 0)).text[0], e = await E.setText(b, { page: 0, objs: t.objs, v: t.v, text: 'Zebra' }); assert.ok((await changedOutside(b, e.bytes, 0, [[40, 20, 260, 70]])) < 0.001);
  const r = await Pr.applyRedactions((await Pr.markMatches(b, { find: 'poster' })).bytes); assert.ok((await changedOutside(b, r.bytes, 0, [[40, 20, 260, 70]])) < 0.005); assert.ok(!(await text(r.bytes)).join().includes('poster'));
  void S;
});
test('links and objects', async () => {
  let b = await E.autoLinks(base); const l = await E.readLinks(await load(b)); assert.deepEqual(l.map((x) => x.url).sort(), ['https://www.example.com/rent', 'mailto:asha@example.com']);
  b = await E.link(b, { page: 0, v: [60, 60, 200, 80], to: 3 }); assert.equal((await E.readLinks(await load(b))).find((x) => x.to === 2)?.to, 2); valid(b); assert.equal((await E.readLinks(await load(await E.clearLinks(b)))).length, 0);
});
const redacted = async (src, args, opt) => Pr.applyRedactions((await Pr.markMatches(src, args)).bytes, opt);
test('redaction leaves nothing behind', async () => {
  let src = await M.add(base, { list: [{ page: 0, type: 'note', points: [[300, 180]], text: 'PAN is ABCDE1234F' }] });
  const r = await redacted(src, { patterns: ['PAN', 'Aadhaar number', 'Phone number'], find: 'Asha Verma' }); valid(r.bytes);
  const t = (await text(r.bytes)).join('\n'); for (const s of ['ABCDE1234F', '4321', '8765', '98765', 'Asha', 'Verma']) assert.ok(!t.includes(s), s);
  assert.match(t, /monthly rent is 18500/); assert.match(t, /between/);
  const q = raw(r.bytes); assert.ok(!q.includes('ABCDE1234F')); assert.ok(!(await load(r.bytes)).getTitle()?.includes('Asha'));
  if (has('pdftotext')) assert.ok(!/ABCDE1234F|Asha|2109/.test(execFileSync('pdftotext', [file(r.bytes), '-']).toString()));
});
test('redaction over a picture turns that page into a picture', async () => {
  const b = await M.add(base, { list: [{ page: 0, type: 'redact', rects: [[100, 300, 200, 360]] }] }), r = await Pr.applyRedactions(b); valid(r.bytes);
  assert.deepEqual(r.pictures, [1]); assert.match((await text(r.bytes))[0], /monthly/); assert.match((await text(r.bytes))[1], /April/);
});
test('redaction on rotated, cropped pages', async () => {
  for (const o of [{ rotate: 90 }, { rotate: 180, crop: true }, { rotate: 270 }]) { const r = await redacted(await sample(o), { find: 'monthly rent' }); const t = (await text(r.bytes))[0]; assert.ok(!/monthly/.test(t), JSON.stringify(o)); assert.match(t, /rupees/); }
});
test('redaction removes form answers beneath', async () => {
  let b = await F.add(base, { list: [{ page: 2, type: 'text', name: 'Secret', v: [60, 300, 260, 320] }] }); b = await F.fill(b, { values: { Secret: 'TOPSECRET99' } });
  b = await M.add(b, { list: [{ page: 2, type: 'redact', rects: [[50, 290, 280, 330]] }] }); const r = await Pr.applyRedactions(b); assert.ok(!raw(r.bytes).includes('TOPSECRET99')); assert.ok(!(await text(r.bytes)).join().includes('TOPSECRET')); valid(r.bytes);
});
test('finds text hidden under a drawn box', async () => {
  const { change, Ink } = await import('../src/engine/core.js'), b = (await change(base, (d) => { const k = new Ink(d); k.fill('#000000').rect(58, 710, 300, 14); k.layer(d.getPage(0)); })).bytes;
  const f = await Pr.fakeRedactions(b); assert.ok(f.some((x) => /monthly/.test(x.text)), JSON.stringify(f)); const r = await Pr.applyRedactions(await Pr.coversToMarks(b)); assert.ok(!/monthly/.test((await text(r.bytes))[0]));
});
test('passwords and hidden data', async () => {
  const b = await Pr.encrypt(base, { user: 'chai', owner: 'boss', perms: { print: true } });
  await assert.rejects(Pr.unlock(b), /password/i); await assert.rejects(Pr.unlock(b, 'x'), /not right/); const u = await Pr.unlock(b, 'chai'); assert.ok(u.locked); assert.match((await text(u.bytes))[0], /Asha/); valid(u.bytes);
  if (has('qpdf')) { valid(b, '--password=chai'); const s = execFileSync('qpdf', ['--show-encryption', '--password=chai', file(b)]).toString(); assert.match(s, /AESv3/); assert.match(s, /extract for any purpose: not allowed/); assert.match(s, /print high resolution: allowed/); }
  let h = await D.attach(base, { file: new Uint8Array([1, 2, 3]), fileName: 'a.bin' }); assert.ok((await Pr.hidden(h)).find((x) => x.id === 'files').found);
  h = await Pr.cleanHidden(h, {}); const rows = await Pr.hidden(h); assert.ok(!rows.find((x) => x.id === 'files').found); assert.ok(!rows.find((x) => x.id === 'info').found, JSON.stringify(rows[0])); valid(h);
});
test('certificate signature verifies', async () => {
  const k = forge.pki.rsa.generateKeyPair(2048), c = forge.pki.createCertificate(); c.publicKey = k.publicKey; c.serialNumber = '01'; c.validity.notBefore = new Date(Date.now() - 1e8); c.validity.notAfter = new Date(Date.now() + 1e10); const a = [{ name: 'commonName', value: 'Test Signer' }]; c.setSubject(a); c.setIssuer(a); c.sign(k.privateKey, forge.md.sha256.create());
  const p12 = Uint8Array.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], 'pw', { algorithm: '3des' })).getBytes(), (x) => x.charCodeAt(0));
  await assert.rejects(Pr.certSign(base, { p12, password: 'no' }), /password/); const r = await Pr.certSign(base, { p12, password: 'pw', page: 3, v: [60, 400, 260, 460], reason: 'I agree' }); assert.equal(r.who, 'Test Signer'); valid(r.bytes);
  if (has('pdfsig')) assert.match(execFileSync('pdfsig', ['-nocert', file(r.bytes)]).toString(), /Signature is Valid/);
});
test('forms', async () => {
  let r = await F.detect(base), fs = F.readFields(await load(r.bytes)); assert.deepEqual(fs.map((f) => [f.name, f.type]).sort(), [['Date', 'text'], ['I agree to the', 'checkbox'], ['Name', 'text']].sort(), JSON.stringify(fs.map((f) => [f.name, f.type, f.v])));
  let b = await F.fill(r.bytes, { values: { Name: 'प्रह्लाद Singh', Date: '25/12/2026', 'I agree to the': true } }); valid(b); assert.match((await text(await F.flatten(b)))[3], /25\/12\/2026/);
  b = await F.props(b, { name: 'Date', rename: 'Signed on', required: true, tip: 'Date of signing' }); assert.ok(F.readFields(await load(b)).find((f) => f.name === 'Signed on').required);
  b = await F.add(b, { list: [{ page: 3, type: 'dropdown', name: 'City', options: ['Gurgaon', 'Bareilly'], v: [60, 300, 200, 320] }, { page: 3, type: 'radio', name: 'Pay', option: 'UPI', v: [60, 340, 74, 354] }, { page: 3, type: 'radio', name: 'Pay', option: 'Cash', v: [90, 340, 104, 354] }] });
  b = await F.fill(b, { values: { City: 'Bareilly', Pay: 'Cash' } }); fs = F.readFields(await load(b)); assert.equal(fs.find((f) => f.name === 'City').value, 'Bareilly'); assert.equal(fs.filter((f) => f.name === 'Pay').length, 2); valid(await F.tabOrder(b, {}));
  assert.ok(!F.readFields(await load(await F.remove(b, { name: 'Pay' }))).some((f) => f.name === 'Pay')); valid(await F.clear(b)); valid(await F.tips(b));
  const mm = await F.mailMerge(r.bytes, { rows: [{ Name: 'Ravi' }, { Name: 'सीता' }], nameBy: 'Name' }); assert.deepEqual(mm.map((x) => x.name), ['Ravi.pdf', 'सीता.pdf']); assert.match((await text(mm[0].bytes))[3], /Ravi/);
  const j = await P.merge([{ name: 'a.pdf', bytes: b }, { name: 'b.pdf', bytes: b }]); assert.equal(F.readFields(await load(j)).length, 2 * F.readFields(await load(b)).length); assert.ok(F.readFields(await load(j)).some((f) => f.name === 'City 2')); valid(j);
});
test('compress, exact KB, repair, scans', async () => {
  const big = await P.fromImages([{ bytes: await photo(3000, 2000) }, { bytes: await photo(3000, 2000) }], {}); assert.ok(big.length > 2e6);
  const c = await D.compress(big, { level: 'medium' }); assert.ok(c.length < big.length / 2); valid(c);
  for (const kb of [500, 200, 100]) { const r = await D.compressTo(big, { kb }); assert.ok(r.bytes.length <= kb * 1024, `${kb}: ${r.bytes.length}`); valid(r.bytes); assert.equal(await count(r.bytes), 2); }
  await assert.rejects(D.compressTo(big, { kb: 1 }), /smallest/); const old = await (await load(base)).save({ useObjectStreams: false, rewrite: true }), fixed = await D.repair(old.slice(0, old.length - 200)); valid(fixed); assert.equal(await count(fixed), 4);
  const s = await D.cleanScan(base, { mode: 'clean paper', deskew: true, pages: '1' }); valid(s); assert.match((await text(s))[0], /monthly/);
  assert.deepEqual(await D.pagesWithoutText(big), [0, 1]); const o = await D.ocrApply(big, { pages: [{ page: 0, words: [{ t: 'नमस्ते', v: [50, 50, 120, 70] }, { t: 'Hello', v: [130, 50, 180, 70] }] }] }); valid(o); const w = (await pages(o))[0].words.find((x) => x.t === 'Hello'); assert.ok(Math.abs(w.v[0] - 130) < 3 && Math.abs(w.v[2] - 180) < 3);
});
test('OCR reads only what is not text yet', async () => {
  const plan = await D.ocrPlan(base); assert.deepEqual(plan.map((p) => p.page), [0]); assert.equal(plan[0].whole, false); // the one picture, on a page that also has typed text
  const [a] = plan[0].areas; [60, 262, 380, 462].forEach((n, k) => assert.ok(Math.abs(a[k] - n) < 2, String(a)));
  const word = { t: 'Kirana', v: [100, 300, 160, 316] }, typed = plan[0].taken[0];
  assert.deepEqual(newWords([word, { t: 'again', v: typed }], plan[0].taken), [word]);
  const once = await D.ocrApply(base, { pages: [{ page: 0, words: [word] }] }); valid(once); assert.match((await text(once))[0], /Kirana/);
  assert.deepEqual(await D.ocrPlan(once), []); // not offered twice
  const again = await D.ocrPlan(once, { pages: [0] }); assert.equal(again[0].whole, true); assert.equal(again[0].taken.length, plan[0].taken.length); // the old reading does not block a new one
  const twice = await D.ocrApply(once, { pages: [{ page: 0, whole: true, words: [word] }] }); valid(twice); assert.equal((await text(twice))[0].match(/Kirana/g).length, 1);
  for (const o of [{ rotate: 90 }, { crop: true }]) { const s = await sample(o), [p] = await D.ocrPlan(s), pg = (await pages(s))[0]; assert.ok(p.areas[0][0] >= 0 && p.areas[0][2] <= pg.w && p.areas[0][3] <= pg.h); }
});
test('accessibility', async () => {
  let b = await D.autoOutline(base); assert.equal(D.readOutline(await load(b)).length, 4); b = await D.tag(b, { lang: 'en-IN' }); valid(b); assert.deepEqual((await text(b))[0], (await text(base))[0]);
  const f = D.readFigures(await load(b)); assert.equal(f.length, 1); b = await D.alt(b, { alts: ['Colour pattern'] }); b = await D.info(b, { Title: 'Lease' }); const c = await D.check(b); assert.ok(c.filter((x) => x.ok).length >= 7, JSON.stringify(c.filter((x) => !x.ok)));
  if (has('pdfinfo')) assert.match(execFileSync('pdfinfo', ['-struct', file(b)]).toString(), /H1[\s\S]*Figure/);
});
test('compare', async () => {
  const b = (await E.replaceAll(base, { find: '18500', replace: '20000', pages: '2' })).bytes, r = await compare(base, b); assert.equal(r.changes.length, 1); assert.deepEqual([r.changes[0].from, r.changes[0].to, r.changes[0].pageA], ['18500', '20000', 1]); assert.equal((await compare(base, base)).changes.length, 0);
});
test('exports open in Office', async () => {
  const d = await X.docx(base), x = await X.xlsx(base), p = await X.pptx(base), e = await X.pptx(base, { exact: true }); const dx = strFromU8(unzipSync(d)['word/document.xml']); assert.match(dx, /Heading1/); assert.match(dx, /<w:tbl>/); assert.match(dx, /<w:drawing>/); assert.match(strFromU8(unzipSync(x)['xl/worksheets/sheet1.xml']), /<v>18500<\/v>/);
  assert.match(strFromU8(await X.md(base)), /# Rent agreement[\s\S]*\| April \| 18,500/); assert.match(strFromU8(await X.csv(base)), /June,"19,250",No/); assert.match(strFromU8(await X.html(base)), /<h1>Payments/); assert.match(strFromU8(await X.txt(base)), /House rules/); assert.equal((await X.pics(base, { dpi: 72 })).length, 4);
  if (has('soffice')) for (const [n, b] of [['d.docx', d], ['x.xlsx', x], ['p.pptx', p], ['e.pptx', e]]) { file(b, n); execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, join(dir, n)], { stdio: 'pipe' }); const t = execFileSync('pdftotext', [join(dir, n.replace(/\w+$/, 'pdf')), '-']).toString(); if (n !== 'e.pptx') assert.match(t, /April/, n); }
});
test('new files', async () => {
  valid(await P.fromText({ text: '# शीर्षक\n\nनमस्ते **दुनिया**\n- one\n- दो\n1. first\n' + 'long text '.repeat(900), title: 'नोट' })); const ph = await photo(860, 540), b = await P.idCard({ front: ph, back: ph, note: 'For KYC only' }); valid(b); assert.equal(await count(b), 1); valid(await St.place(b, { items: [{ page: 0, v: [50, 50, 250, 90], text: 'Signed नमस्ते', size: 14 }, { page: 0, v: [50, 100, 150, 140], bytes: ph }] })); valid(await P.blankFile({ pages: 3 }));
});
