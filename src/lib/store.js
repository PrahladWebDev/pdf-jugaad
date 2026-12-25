import { computed, markRaw, reactive, shallowRef } from 'vue';
import { call, callWithProgress, draw } from './engine.js';
import { baseName, download, IMG, kb, PDF, pick, picture, prefs, read } from './files.js';
import { tool as toolById } from '../catalog.js';

export const S = reactive({
  docs: [], id: null, page: 0, zoom: 'width', scale: 1,
  task: 'read', tool: 'select', openTool: null,
  busy: null, toasts: [], dialog: null, palette: false, panel: true, strip: true,
  style: { color: prefs.color, width: 2, fill: '' },
  find: { q: '', hits: [], at: -1 }, sel: null, mark: null, target: null, placing: [], measure: { factor: null, unit: 'ft', real: '' }, compare: null, picked: [], jump: null, wheel: null, wantSign: 0,
});
export const doc = computed(() => S.docs.find((d) => d.id === S.id) || null);
export const bytes = () => doc.value.steps[doc.value.at].bytes;
export const dirty = (d) => d && d.at !== d.saved;

let seq = 0;
export function toast(text, { bad = false, action, ms } = {}) {
  const t = { id: ++seq, text, bad, action };
  // Only the newest message may offer Undo, or an old one would undo the wrong step.
  S.toasts = [...S.toasts.filter((x) => x.bad).slice(-1), t];
  setTimeout(() => { S.toasts = S.toasts.filter((x) => x.id !== t.id); }, ms || (bad ? 8000 : action ? 9000 : 4000));
}
export const ask = (name, props = {}) => new Promise((resolve) => { S.dialog = { name, props: markRaw(props), done: (v) => { S.dialog = null; resolve(v); } }; });
export const confirm = (title, body, ok = 'Continue') => ask('confirm', { title, body, ok });

// Shows progress and turns failures into a message. Resolves to undefined on failure.
export async function busy(label, fn) {
  if (S.busy) { toast('Please wait for the current job to finish.'); return undefined; }
  S.busy = { label, p: 0 }; // an empty label shows nothing
  try { return await fn((p) => { if (S.busy) S.busy.p = p; }); } catch (e) { console.warn(e); toast(e.message || 'Something went wrong.', { bad: true }); return undefined; } finally { S.busy = null; }
}

const key = (d) => `${d.id}:${d.steps[d.at].id}`;
export const viewKey = computed(() => (doc.value ? key(doc.value) : ''));
export const ready = shallowRef('');
async function show(d) {
  const b = d.steps[d.at].bytes, k = key(d), [sum] = await Promise.all([call('summary', b), draw('view.open', k, b)]);
  Object.assign(d, { pages: markRaw(sum.pages), marks: markRaw(sum.marks), fields: markRaw(sum.fields), outline: markRaw(sum.outline), labels: sum.labels, info: sum.info, links: markRaw(sum.links), files: sum.files });
  ready.value = k;
  S.page = Math.min(S.page, d.pages.length - 1);
}
const reset = () => { Object.assign(S, { wheel: null, sel: null, mark: null, target: null, placing: [], picked: [] }); S.find.hits = []; S.find.at = -1; };

export async function openBytes(name, b, { password, task } = {}) {
  let file = b, prot = null;
  for (let pw = password || '', tries = 0; ;) {
    try {
      const u = await call('protect.unlock', file, pw);
      file = u.bytes;
      try { await call('view.check', file); } catch { file = await call('doc.repair', file); await call('view.check', file); toast(`${name} was damaged. A repaired copy is open.`); }
      if (u.locked) prot = { user: pw, owner: pw, was: true, limited: !u.owner && (u.perms & 0x3c) !== 0x3c, copy: !!(u.owner || u.perms & 16) };
      break;
    } catch (e) {
      if (e.name !== 'PasswordError') {
        const fixed = await call('doc.repair', file).catch(() => { throw e; });
        if (tries++ > 2) throw e;
        file = fixed; toast(`${name} was damaged. A repaired copy is open.`);
        continue;
      }
      const label = S.busy; S.busy = null;
      pw = await ask('password', { name, wrong: !!pw });
      S.busy = label;
      if (pw == null) return null;
    }
  }
  // The author limited what may be done. Being able to open the file does not lift that.
  if (prot?.limited) toast('The owner has limited changes to this file. Enter the owner password under Protect to edit it.', { ms: 9000 });
  else if (prot && !prot.user) prot = null;
  const d = reactive({ id: ++seq, name, at: 0, saved: 0, steps: [], pages: [], marks: [], fields: [], outline: [], links: [], files: [], labels: null, info: {}, guides: [], prot, limited: !!prot?.limited });
  d.steps.push(Object.freeze({ id: ++seq, label: 'Original', bytes: file, size: file.length })); // frozen, so Vue leaves the bytes alone
  if (prot?.limited) d.source = Object.freeze({ b });
  await show(d);
  S.docs.push(d); S.id = d.id; S.page = 0; reset();
  const broken = d.pages.flatMap((p, i) => (p.broken ? [i + 1] : []));
  if (broken.length) toast(`Page ${broken.slice(0, 6).join(', ')} of this file is damaged and shows as blank.`, { bad: true });
  if (task) S.task = task; else if (innerWidth <= 860) S.panel = false;
  return d;
}
export async function openFiles(files, opts) {
  const list = [...files];
  if (!list.length) return;
  await busy(list.length > 1 ? 'Opening files' : `Opening ${list[0].name}`, async () => {
    const pics = list.filter((f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name)), texts = list.filter((f) => /\.(txt|md)$/i.test(f.name)), pdfs = list.filter((f) => !pics.includes(f) && !texts.includes(f));
    for (const f of pdfs) await openBytes(f.name, await read(f), opts);
    for (const f of texts) await openBytes(`${baseName(f.name)}.pdf`, await call('new.text', { text: await f.text(), title: baseName(f.name) }), opts);
    if (pics.length) { const p = []; for (const f of pics) p.push(await picture(f)); await openBytes(`${baseName(pics[0].name)}.pdf`, await call('new.images', p.map(({ name, bytes: b }) => ({ name, bytes: b })), {}), opts); }
  });
}
export const openDialog = async (opts) => openFiles(await pick(`${PDF},${IMG},.txt,.md`, true), opts);

export async function switchTo(id) { const d = S.docs.find((x) => x.id === id); if (!d || id === S.id) return; S.id = id; S.page = 0; S.compare = null; reset(); await show(d); }
export async function close(id) {
  const d = S.docs.find((x) => x.id === id);
  if (dirty(d) && !(await confirm(`Close ${d.name} without saving?`, 'Your changes will be lost.', 'Close without saving'))) return;
  const i = S.docs.indexOf(d);
  S.docs.splice(i, 1);
  if (S.id === id) { const n = S.docs[Math.max(0, i - 1)]; S.id = null; reset(); if (n) await switchTo(n.id); else S.task = 'read'; }
}

const LIMIT = 400 * 1024 * 1024; // undo history kept in memory
export async function commit(b, label, { signed = false } = {}) {
  const d = doc.value;
  d.steps.splice(d.at + 1);
  if (d.saved > d.at) d.saved = -1;
  d.steps.push(Object.freeze({ id: ++seq, label, bytes: b, size: b.length, signed }));
  d.at = d.steps.length - 1;
  while (d.steps.length > 2 && d.steps.reduce((s, x) => s + x.size, 0) > LIMIT) { d.steps.splice(1, 1); d.at--; d.saved--; }
  reset();
  await show(d);
}
export async function ownerUnlock(pw) {
  const d = doc.value;
  await busy('Checking the password', async () => {
    const u = await call('protect.unlock', d.source.b, pw);
    if (!u.owner) throw new Error('That is the opening password, not the owner password.');
    d.limited = false; d.prot = { ...d.prot, limited: false, copy: true, owner: pw };
    toast('Unlocked. You can edit this file now.');
  });
}

// Answers, pen strokes and placed pictures are gathered for a moment, then written together.
export const draft = reactive({ answers: {}, ink: null });
let timer = null;
export const soon = (ms = 1100) => { clearTimeout(timer); timer = setTimeout(() => flush(), ms); };
export async function flush({ place = false } = {}) {
  clearTimeout(timer);
  if (S.busy) { soon(300); return; }
  if (Object.keys(draft.answers).length) {
    const values = plain(draft.answers);
    await busy('', async () => { const b = await call('form.fill', bytes(), { values }); for (const k in values) if (draft.answers[k] === values[k]) delete draft.answers[k]; await commit(b, 'Form filled'); }) ;
    if (S.toasts.at(-1)?.bad) draft.answers = {};
  }
  if (draft.ink) { const m = draft.ink; draft.ink = null; await busy('', async () => commit(await call('mark.add', bytes(), { list: plain([{ author: prefs.author || 'Me', ...m }]) }), 'Drawing added')); }
  if (place && S.placing.length) { const items = plain(S.placing).map(({ url, id, ...x }) => x); await busy('Placing', async () => commit(await call('edit.place', bytes(), { items }), items.some((i) => i.sign) ? 'Signed' : 'Placed on the page')); }
}
async function mayChange() {
  const d = doc.value;
  if (d.limited) { toast('This file’s owner does not allow changes. Enter the owner password under Protect.', { bad: true }); return false; }
  if (d.steps[d.at].signed) return confirm('This file has a certificate signature', 'Any change will make that signature invalid. You can undo later.', 'Change anyway');
  return true;
}
// Run one tool on the open file. Returns the raw engine result, or undefined if it failed.
export async function run(id, args = {}, { label, quiet = false } = {}) {
  await flush({ place: id !== 'edit.place' });
  if (!(await mayChange())) return undefined;
  const t = toolById(id), name = label || t?.done || 'Changed';
  return busy(t ? `${t.title}…` : 'Working…', async (p) => {
    const b = bytes(), before = b.length, r = await callWithProgress(p, id, b, plain(args)), out = r instanceof Uint8Array ? r : r.bytes;
    if (out === b || (id.startsWith('doc.compress') && out.length >= before)) { toast('This file is already as small as it gets.'); return r; }
    await commit(out, name, { signed: id === 'protect.sign' });
    if (!quiet) toast(id.startsWith('doc.compress') ? `${kb(before)} is now ${kb(out.length)}${r.note === 'raster' ? '. Pages became pictures to reach this size.' : ''}` : r.count ? `${name}: ${r.count}${r.skipped ? `. ${r.skipped} could not be changed safely.` : ''}` : name, { action: { text: 'Undo', fn: undo } });
    return r;
  });
}
// Vue proxies cannot be posted to a worker.
export function plain(v) {
  if (v instanceof Uint8Array || v instanceof Blob || v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(plain);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
}
export async function goTo(i) { const d = doc.value; if (!d || i < 0 || i >= d.steps.length || S.busy) return; d.at = i; reset(); await show(d); }
export const undo = () => goTo(doc.value?.at - 1);
export const redo = () => goTo(doc.value?.at + 1);

export async function output(d = doc.value) {
  if (d.limited) return d.source.b; // hand back exactly what came in
  const b = d.steps[d.at].bytes;
  if (!d.prot || d.prot.off) return b;
  if (d.steps[d.at].signed) { toast('A signed file cannot also be given a password. Saved without one.'); return b; }
  return call('protect.encrypt', b, plain({ user: d.prot.user, owner: d.prot.owner, perms: d.prot.perms || { print: 1, copy: 1, edit: 1, comment: 1, fill: 1 } }));
}
export async function save() {
  const d = doc.value;
  if (!d) return;
  await flush({ place: true });
  if (d.marks.some((m) => m.kind === 'Redact') && !(await confirm('Some redactions are only marked', 'The words under the red boxes are still in the file. Use Apply redactions before you share it.', 'Save anyway'))) { S.task = 'protect'; return; }
  await busy('Saving', async () => { const b = await output(d); download(/\.pdf$/i.test(d.name) ? d.name : `${d.name}.pdf`, b); d.saved = d.at; toast(`Saved ${d.name} (${kb(b.length)})`); });
}
export function goPage(i, v) { const d = doc.value; if (!d) return; S.page = Math.max(0, Math.min(d.pages.length - 1, i)); S.jump = { page: S.page, v, n: ++seq }; }
export async function find(q, opts = {}) {
  S.find.q = q;
  if (!q.trim() || !doc.value) { S.find.hits = []; S.find.at = -1; return; }
  const h = await call('search', bytes(), q, opts).catch((e) => { toast(e.message, { bad: true }); return []; });
  if (S.find.q !== q) return;
  S.find.hits = markRaw(h); S.find.at = -1; stepFind(1);
}
export function stepFind(by) { const n = S.find.hits.length; if (!n) return; S.find.at = (S.find.at + by + n) % n; const h = S.find.hits[S.find.at]; goPage(h.page, h.v); }
export const addMarks = (list, label = 'Comment added') => run('mark.add', { list: list.map((m) => ({ author: prefs.author || 'Me', ...m })) }, { label, quiet: true });
export const pageLabel = (i) => doc.value?.labels?.[i] || String(i + 1);
export const callWithP = callWithProgress;
export { call, draw, download };
