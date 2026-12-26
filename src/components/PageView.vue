<script setup>
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { S, doc, draw, call, bytes, viewKey, ready, run, addMarks, soon, flush, draft, ask, toast } from '../lib/store.js';
import { hit, norm, union, toView } from '../lib/geometry.js';
import { measure } from '../lib/measure.js';

const props = defineProps({ index: Number, page: Object, scale: Number });
const el = ref(null), cv = ref(null), near = ref(false), words = shallowRef([]), wordsKey = ref(''), targets = shallowRef(null), corners = shallowRef(null);
const drag = ref(null), poly = ref([]), hover = ref(null), text = ref('');
const i = props.index;
let io, painted = '', job = 0;

async function paint() {
  const k = ready.value;
  if (!near.value || !cv.value || k !== viewKey.value) return;
  const dpr = Math.min(2, devicePixelRatio || 1), s = Math.min(props.scale * dpr, 5000 / Math.max(props.page.w, props.page.h)), want = `${k}@${s.toFixed(3)}`;
  if (painted === want) return;
  const me = ++job, bmp = await draw('view.render', k, i, s).catch(() => null);
  if (!bmp || me !== job || !cv.value) return;
  cv.value.width = bmp.width; cv.value.height = bmp.height;
  cv.value.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
  painted = want;
  if (wordsKey.value !== k) { const w = await draw('view.words', k, i).catch(() => []); if (k === viewKey.value) { words.value = w; wordsKey.value = k; } }
}
let wait; const later = () => { clearTimeout(wait); wait = setTimeout(paint, 90); };
watch([ready, near], paint); watch(() => props.scale, later);
onMounted(() => { io = new IntersectionObserver(([e]) => { near.value = e.isIntersecting; if (!near.value && cv.value) { painted = ''; cv.value.width = cv.value.height = 1; } }, { root: el.value.parentElement, rootMargin: '900px' }); io.observe(el.value); });
onUnmounted(() => io?.disconnect());

const editing = computed(() => ['editText', 'object'].includes(S.tool));
watch([editing, near, ready], async () => { if (!editing.value || !near.value) { targets.value = null; return; } const k = ready.value; const t = await call('edit.targets', bytes(), i).catch(() => null); if (k === ready.value && editing.value) targets.value = t; }, { immediate: true });
watch([() => S.task === 'measure', near, ready], async ([m]) => { if (!m || !near.value) { corners.value = null; return; } const c = await call('doc.corners', bytes(), i).catch(() => null); corners.value = c ? c.points.map((p) => toView(c.info, p)) : null; }, { immediate: true });

const guides = computed(() => (doc.value.guides || []).filter((g) => g.page === i));
const TEXT = { highlight: 1, underline: 1, strike: 1, squiggly: 1, redactText: 1 };
const BOX = { rect: 1, ellipse: 1, cloud: 1, text: 1, stamp: 1, redactBox: 1, link: 1, crop: 1 };
const LINE = { line: 1, arrow: 1, distance: 1, scale: 1, callout: 1 };
const POLY = { polygon: 1, polyline: 1, perimeter: 1, area: 1 };
const isBox = computed(() => BOX[S.tool] || S.tool.startsWith('field:') || S.tool === 'certBox');
const cursor = computed(() => (S.tool === 'select' ? 'text' : TEXT[S.tool] ? 'text' : S.tool === 'fill' || editing.value ? 'default' : 'crosshair'));

const at = (e) => { const r = el.value.getBoundingClientRect(); return [Math.max(0, Math.min(props.page.w, (e.clientX - r.left) / props.scale)), Math.max(0, Math.min(props.page.h, (e.clientY - r.top) / props.scale))]; };
function snap(p, e) {
  for (const g of guides.value) { const k = g.axis === 'x' ? 0 : 1; if (Math.abs(p[k] - g.at) < 5 / props.scale) { p = [...p]; p[k] = g.at; } }
  if (S.task !== 'measure') return p;
  const from = poly.value.at(-1) || drag.value?.a;
  let best = null, d = 9 / props.scale;
  for (const c of corners.value || []) { const k = Math.hypot(c[0] - p[0], c[1] - p[1]); if (k < d) { d = k; best = c; } }
  if (best) return best;
  if (e?.shiftKey && from) return Math.abs(p[0] - from[0]) > Math.abs(p[1] - from[1]) ? [p[0], from[1]] : [from[0], p[1]];
  return p;
}
const nearest = ([x, y], far = 1e9) => { let b = -1, d = far; words.value.forEach((w, k) => { const dx = Math.max(w.v[0] - x, 0, x - w.v[2]), dy = Math.max(w.v[1] - y, 0, y - w.v[3]) * 3, n = dx + dy; if (n < d) { d = n; b = k; } }); return b; };
const range = (a, b) => { const [x, y] = a < b ? [a, b] : [b, a]; return words.value.slice(x, y + 1); };
const lines = (ws) => { const out = []; for (const w of ws) { const l = out.at(-1), side = w.dir % 180; if (l && l.dir === w.dir && (side ? Math.abs(l.v[0] - w.v[0]) < 4 : Math.abs((l.v[1] + l.v[3] - w.v[1] - w.v[3]) / 2) < (w.v[3] - w.v[1]) * 0.5)) l.v = union([l.v, w.v]); else out.push({ v: [...w.v], dir: w.dir }); } return out.map((l) => l.v); };
const selRects = computed(() => (S.sel?.page === i ? S.sel.rects : []));

// Right-click opens the tool wheel. On a phone, so does pressing and holding still.
let hold = 0, holdAt = null;
function openWheel(x, y) {
  const p = at({ clientX: x, clientY: y }), mark = doc.value.marks.findLast((m) => m.page === i && !m.replyTo && p[0] >= m.v[0] - 3 && p[0] <= m.v[2] + 3 && p[1] >= m.v[1] - 3 && p[1] <= m.v[3] + 3);
  drag.value = null; S.wheel = { x, y, page: i, mark: mark || null };
}
function menu(e) { if (e.target.closest('input, textarea, select, .typer, a.go') || e.shiftKey) return; e.preventDefault(); if (!S.busy?.label) openWheel(e.clientX, e.clientY); }
const still = (e) => { if (holdAt && Math.hypot(e.clientX - holdAt[0], e.clientY - holdAt[1]) > 8) clearTimeout(hold); };
function down(e) {
  if (e.button || S.busy?.label) return;
  clearTimeout(hold);
  if (e.pointerType === 'touch' && e.isPrimary && ['select', 'fill'].includes(S.tool) && !e.target.closest('.live')) { holdAt = [e.clientX, e.clientY]; hold = setTimeout(() => openWheel(...holdAt), 550); }
  if (e.target.closest('.live')) return;
  const t = S.tool, p = snap(at(e), e);
  S.mark = null;
  if (t === 'fill' || editing.value) { S.target = null; return; }
  if (t === 'note') { ask('write', { title: 'Add a note', label: 'Note', ok: 'Add note' }).then((v) => v && addMarks([{ page: i, type: 'note', points: [p], text: v, color: S.style.color }])); return; }
  if (POLY[t]) { if (e.detail > 1) return; const f = poly.value[0]; if (poly.value.length > 2 && Math.hypot(f[0] - p[0], f[1] - p[1]) < 8 / props.scale) finish(); else poly.value = [...poly.value, p]; return; }
  if ((t === 'select' || TEXT[t]) && e.pointerType === 'touch' && t === 'select') return; // let the finger scroll
  el.value.setPointerCapture(e.pointerId);
  if (t === 'select' || TEXT[t]) { const k = nearest(p, t === 'select' ? 30 : 1e9); S.sel = null; drag.value = k < 0 ? (t === 'select' ? { miss: true, a: p, b: p } : null) : { k, a: p, b: p }; if (k < 0 && TEXT[t]) toast('There is no text to select here. For a scan, use Box, or read the text first under Size & scan.'); return; }
  if (t === 'ink') { drag.value = { ink: [p] }; clearTimeout(0); return; }
  drag.value = { a: p, b: p };
}
function move(e) {
  still(e);
  const p = snap(at(e), e); hover.value = p;
  const d = drag.value; if (!d) return;
  if (d.ink) { const q = d.ink.at(-1); if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.8) d.ink.push(p); return; }
  d.b = p;
  if (d.k != null) { const n = nearest(p), ws = range(d.k, n); d.moved ||= Math.hypot(p[0] - d.a[0], p[1] - d.a[1]) > 3; if (d.moved) S.sel = { page: i, rects: lines(ws), text: ws.map((w, k) => (k && !w.glue ? ' ' : '') + w.t).join('') }; }
}
async function up() {
  clearTimeout(hold);
  const d = drag.value, t = S.tool; drag.value = null;
  if (!d) return;
  if (d.ink) { const b = draft.ink; if (b && b.page !== i) await flush(); draft.ink = { page: i, type: 'ink', color: S.style.color, width: S.style.width, points: [...(draft.ink?.points || []), d.ink] }; soon(1400); return; }
  if (d.k != null) { if (TEXT[t] && S.sel) applyText(t); return; }
  if (d.miss) {
    if (Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) < 20 / props.scale || doc.value.told) return;
    doc.value.told = true; // said once per file
    toast('No text to select here. If it is a picture, its words can be read first.', { action: { text: 'Read them', fn: () => { S.task = 'size'; S.openTool = 'ocr'; S.panel = true; } } });
    return;
  }
  const small = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) < 6;
  let v = norm([...d.a, ...d.b]);
  if (LINE[t]) {
    if (small) return;
    if (t === 'scale') { S.measure.draw = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]); return; }
    if (t === 'callout') { const txt = await ask('write', { title: 'Add a callout', label: 'Text', ok: 'Add callout' }); if (txt) { const [x, y] = d.b, L = Math.max(0, Math.min(props.page.w - 160, x - 80)); addMarks([{ page: i, type: 'callout', points: [d.a], v: [L, Math.max(0, y - 18), L + 160, Math.max(36, y + 18 + Math.floor(txt.length / 26) * 16)], text: txt, color: S.style.color }]); } return; }
    addMarks([{ page: i, type: t, points: [d.a, d.b], color: S.style.color, width: S.style.width, label: t === 'distance' ? measure(t, [d.a, d.b]) : undefined }], t === 'distance' ? 'Measured' : undefined); return;
  }
  if (small) { const [x, y] = d.a, [w, h] = { text: [200, 40], stamp: [150, 46], 'field:checkbox': [14, 14], 'field:radio': [14, 14], 'field:text': [180, 22], 'field:dropdown': [140, 22], 'field:signature': [180, 48], certBox: [200, 62] }[t] || [0, 0]; if (!w) return; v = [x, y, Math.min(props.page.w, x + w), Math.min(props.page.h, y + h)]; }
  if (t === 'text') { const txt = await ask('write', { title: 'Add a text comment', label: 'Text', ok: 'Add text' }); if (txt) addMarks([{ page: i, type: 'text', v, text: txt, size: 12, color: S.style.color }]); return; }
  if (t === 'stamp') { addMarks([{ page: i, type: 'stamp', v, text: S.style.stamp || 'Approved', color: S.style.color }]); return; }
  if (t === 'redactBox') { run('mark.add', { list: [{ page: i, type: 'redact', rects: [v] }] }, { label: 'Marked for redaction', quiet: true }); return; }
  if (t === 'link') { const r = await ask('link', { max: doc.value.pages.length }); if (r) run('link.add', { page: i, v, ...r }, { label: 'Link added' }); return; }
  if (t === 'crop') { const r = await ask('crop'); if (r) { await run('pages.crop', { pages: r === 'all' ? '' : [i], rect: v }, { label: 'Page cropped' }); S.tool = 'select'; } return; }
  if (t === 'certBox') { S.certBox = { page: i, v }; S.tool = 'select'; return; }
  if (t.startsWith('field:')) { const type = t.slice(6), r = await ask('field', { type }); if (r) { await run('form.add', { list: [{ page: i, type, v, ...r }] }, { label: 'Field added', quiet: true }); } return; }
  addMarks([{ page: i, type: t, v, color: S.style.color, width: S.style.width, fill: S.style.fill || undefined }]);
}
function finish() {
  const pts = poly.value.filter((p, k, a) => !k || Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) > 1), t = S.tool; poly.value = [];
  if (pts.length < (['polyline', 'perimeter'].includes(t) ? 2 : 3)) return;
  addMarks([{ page: i, type: t, points: pts, color: S.style.color, width: S.style.width, label: ['area', 'perimeter'].includes(t) ? measure(t, pts) : undefined }], ['area', 'perimeter'].includes(t) ? 'Measured' : undefined);
}
watch(() => S.tool, () => { poly.value = []; });
const esc = (e) => { if (e.key === 'Escape') poly.value = []; if (e.key === 'Enter' && poly.value.length && !/INPUT|TEXTAREA/.test(e.target.tagName)) finish(); };
onMounted(() => addEventListener('keydown', esc)); onUnmounted(() => removeEventListener('keydown', esc));
function applyText(type) {
  const s = S.sel; if (!s) return; S.sel = null;
  if (type === 'redactText') run('mark.add', { list: [{ page: s.page, type: 'redact', rects: s.rects }] }, { label: 'Marked for redaction', quiet: true });
  else addMarks([{ page: s.page, type, rects: s.rects, text: '', color: type === 'highlight' ? (S.style.marker || '#ffc93c') : S.style.color }]);
}
const copy = () => { navigator.clipboard?.writeText(S.sel.text).then(() => toast('Copied')); S.sel = null; };
const onCopy = (e) => { if (S.sel?.page === i && !String(getSelection())) { e.clipboardData.setData('text/plain', S.sel.text); e.preventDefault(); } };
onMounted(() => document.addEventListener('copy', onCopy)); onUnmounted(() => document.removeEventListener('copy', onCopy));

const box = (v, pad = 0) => ({ left: `${(v[0] - pad) * props.scale}px`, top: `${(v[1] - pad) * props.scale}px`, width: `${(v[2] - v[0] + pad * 2) * props.scale}px`, height: `${(v[3] - v[1] + pad * 2) * props.scale}px` });
const marks = computed(() => (S.tool === 'select' ? doc.value.marks.filter((m) => m.page === i && !m.replyTo && (S.task === 'comment' || S.task === 'protect' || S.task === 'measure' || S.mark?.ref === m.ref)) : []));
const links = computed(() => (S.tool === 'select' && S.task === 'read' ? doc.value.links.filter((l) => l.page === i && (l.to != null || /^(https?|mailto|tel):/i.test(l.url || ''))) : []));
const fields = computed(() => (S.task === 'sign' ? doc.value.fields.filter((f) => f.page === i) : []));
const hits = computed(() => S.find.hits.map((h, n) => ({ ...h, n })).filter((h) => h.page === i));
const placing = computed(() => S.placing.filter((x) => x.page === i));

// Things being dragged click onto a nearby guide line by either edge or the middle.
function toGuides(v) {
  const out = [...v], near = 6 / props.scale;
  for (const [axis, a, b] of [['x', 0, 2], ['y', 1, 3]]) { let best = near, by = 0; for (const g of guides.value) if (g.axis === axis) for (const p of [v[a], (v[a] + v[b]) / 2, v[b]]) if (Math.abs(g.at - p) < best) { best = Math.abs(g.at - p); by = g.at - p; } out[a] += by; out[b] += by; }
  return out;
}
// Dragging or resizing something that already sits on the page.
const ghost = ref(null);
function slideGuide(e, g) {
  e.preventDefault(); e.stopPropagation();
  const mv = (ev) => { const r = el.value.getBoundingClientRect(); g.at = (g.axis === 'y' ? ev.clientY - r.top : ev.clientX - r.left) / props.scale; };
  const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); if (g.at < 0 || g.at > (g.axis === 'y' ? props.page.h : props.page.w)) doc.value.guides = doc.value.guides.filter((x) => x !== g); };
  addEventListener('pointermove', mv); addEventListener('pointerup', end);
}
function grab(e, item, mode, done) {
  if (e.button) return;
  e.preventDefault(); e.stopPropagation();
  const [sx, sy] = [e.clientX, e.clientY], v0 = [...item.v], ratio = (v0[2] - v0[0]) / (v0[3] - v0[1]); let moved = false;
  const mv = (ev) => {
    const dx = (ev.clientX - sx) / props.scale, dy = (ev.clientY - sy) / props.scale; moved ||= Math.hypot(ev.clientX - sx, ev.clientY - sy) > 3;
    if (!moved) return;
    let v; if (mode === 'size') { const w = Math.max(10, v0[2] - v0[0] + dx), h = item.free && !ev.shiftKey ? Math.max(8, v0[3] - v0[1] + dy) : w / ratio; v = [v0[0], v0[1], v0[0] + w, v0[1] + h]; } else v = [v0[0] + dx, v0[1] + dy, v0[2] + dx, v0[3] + dy];
    if (mode === 'move' && guides.value.length) v = toGuides(v);
    ghost.value = { key: item.key, v }; item.live?.(v);
  };
  const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); const g = ghost.value; ghost.value = null; done(moved && g ? g.v : null); };
  addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
const grabMark = (e, m) => grab(e, { key: m.ref, v: m.v }, 'move', (v) => { if (v) run('mark.update', { ref: m.ref, dx: v[0] - m.v[0], dy: v[1] - m.v[1] }, { label: 'Comment moved', quiet: true }); else { S.mark = m; S.panel = true; } });
const grabObj = (e, o, mode = 'move') => grab(e, { key: `o${o.index}`, v: o.v, free: true }, mode, (v) => { if (v) run('edit.object', { page: i, index: o.index, to: v }, { label: mode === 'size' ? 'Object resized' : 'Object moved', quiet: true }); else S.target = { kind: 'object', page: i, ...o }; });
const grabPlace = (e, p, mode = 'move') => grab(e, { key: p.id, v: p.v, free: !!p.text, live: (v) => { p.v = v; } }, mode, () => {});
const shown = (key, v) => (ghost.value?.key === key ? ghost.value.v : v);
function openText(b) { if (b.nested || !b.objs.length) { toast('This text sits inside a grouped drawing, so it cannot be edited in place.'); return; } S.target = { kind: 'text', page: i, ...b }; text.value = b.text; S.panel = true; }
const saveText = () => { const t = S.target; S.target = null; if (text.value === t.text && !t.dirty) return; run('edit.text', { page: i, objs: t.objs, v: t.v, text: text.value, size: t.newSize, color: t.newColor }, { label: 'Text changed' }); };
const answer = (f, v) => { draft.answers[f.name] = v; soon(); };
const val = (f) => draft.answers[f.name] ?? f.value;
const vFocus = { mounted: (n) => { n.focus(); n.select?.(); } };
const pathOf = (pts) => pts.map((p, k) => `${k ? 'L' : 'M'}${p[0]} ${p[1]}`).join('');
const shape = computed(() => { const d = drag.value; if (!d || d.k != null || d.miss) return null; if (d.ink) return { path: pathOf(d.ink) }; if (LINE[S.tool]) return { path: pathOf([d.a, d.b]), tip: S.tool === 'distance' ? measure('distance', [d.a, d.b]) : '' }; const v = norm([...d.a, ...d.b]); return { v, round: S.tool === 'ellipse' }; });
void hit;
</script>

<template>
  <section ref="el" class="page" :aria-label="`Page ${index + 1}`" :style="{ width: `${page.w * scale}px`, height: `${page.h * scale}px`, cursor, touchAction: S.tool === 'select' || S.tool === 'fill' || editing ? 'auto' : 'none' }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="drag = null; still({ clientX: 1e9, clientY: 0 })" @contextmenu="menu" @dblclick="POLY[S.tool] && finish()">
    <canvas ref="cv" />
    <div v-for="h in hits" :key="`h${h.n}`" class="hit" :class="{ now: h.n === S.find.at }" :style="box(h.v, 1)" />
    <div v-for="(r, k) in selRects" :key="`s${k}`" class="sel" :style="box(r)" />
    <a v-for="(l, k) in links" :key="`l${k}`" class="live go" :href="l.url || `#page${l.to + 1}`" :target="l.url ? '_blank' : null" rel="noopener noreferrer" :aria-label="l.url || `Go to page ${l.to + 1}`" :title="l.url || `Page ${l.to + 1}`" :style="box(l.v)" @click="l.url || ($event.preventDefault(), S.jump = { page: l.to, n: Math.random() })" />
    <button v-for="m in marks" :key="m.ref" class="live mark" :class="{ on: S.mark?.ref === m.ref }" :style="box(shown(m.ref, m.v), 2)" :aria-label="`${m.type} comment: ${m.text || 'no text'}`" @pointerdown="grabMark($event, m)" @keydown.enter="S.mark = m" />

    <template v-if="editing && targets">
      <template v-if="S.tool === 'editText'">
        <button v-for="(b, k) in targets.text" v-show="!(S.target?.kind === 'text' && S.target.page === i && S.target.objs[0] === b.objs[0])" :key="`t${k}`" class="live block" :style="box(b.v, 2)" :aria-label="`Edit: ${b.text.slice(0, 60)}`" @click="openText(b)" />
        <form v-if="S.target?.kind === 'text' && S.target.page === i" class="live typer" :style="{ ...box(S.target.v, 4), height: 'auto', minWidth: '220px' }" @submit.prevent="saveText">
          <textarea v-model="text" v-focus :rows="Math.max(1, S.target.lines)" aria-label="Text on the page" :style="{ fontSize: `${Math.max(13, (S.target.newSize || S.target.size) * scale)}px`, color: S.target.newColor || S.target.color, fontWeight: S.target.bold ? 600 : 400 }" @keydown.ctrl.enter="saveText" @keydown.meta.enter="saveText" @keydown.esc.stop="S.target = null" />
          <div class="row"><button class="btn go">Change text</button><button type="button" class="btn" @click="S.target = null">Cancel</button></div>
        </form>
      </template>
      <div v-for="o in S.tool === 'object' ? targets.objs : []" :key="`o${o.index}`" class="live obj" :class="{ on: S.target?.index === o.index && S.target?.page === i }" :style="box(shown(`o${o.index}`, o.v), 2)" tabindex="0" role="button" :aria-label="o.kind" @pointerdown="grabObj($event, o)" @keydown.enter="S.target = { kind: 'object', page: i, ...o }"><span v-if="S.target?.index === o.index && S.target?.page === i" class="knob" @pointerdown="grabObj($event, o, 'size')" /></div>
    </template>

    <template v-for="f in fields" :key="f.ref">
      <div v-if="S.tool !== 'fill'" class="live fbox" :class="{ on: S.mark?.field === f.name }" :style="box(f.v)" role="button" tabindex="0" :aria-label="`Field ${f.name}`" @pointerdown.stop="S.tool === 'select' && (S.mark = { field: f.name })" @keydown.enter="S.mark = { field: f.name }" />
      <input v-else-if="f.type === 'checkbox' || f.type === 'radio'" class="live tick" :type="f.type" :name="f.name" :disabled="f.readOnly" :style="box(f.v)" :aria-label="f.tip || f.name" :title="f.tip || f.name" :checked="f.type === 'radio' ? val(f) === f.on || val(f) === f.options[+f.on] : [true, f.on].includes(val(f))" @change="answer(f, f.type === 'radio' ? (f.options[+f.on] ?? f.on) : $event.target.checked)">
      <select v-else-if="f.type === 'dropdown' || f.type === 'list'" class="live fin" :disabled="f.readOnly" :style="{ ...box(f.v), fontSize: `${Math.min(14, (f.v[3] - f.v[1]) * 0.62) * scale}px` }" :aria-label="f.tip || f.name" :value="val(f)" @change="answer(f, $event.target.value)"><option value="" /><option v-for="o in f.options" :key="o">{{ o }}</option></select>
      <component :is="f.multiline ? 'textarea' : 'input'" v-else-if="f.type === 'text'" class="live fin" :disabled="f.readOnly" :maxlength="f.max" :required="f.required" :style="{ ...box(f.v), fontSize: `${(f.multiline ? 11 : Math.min(12, (f.v[3] - f.v[1]) * 0.62)) * scale}px` }" :aria-label="f.tip || f.name" :title="f.tip || f.name" :value="val(f)" @input="answer(f, $event.target.value)" />
    </template>

    <div v-for="p in placing" :key="p.id" class="live put" :style="box(p.v)" tabindex="0" :aria-label="p.text || 'Picture to place'" @pointerdown="grabPlace($event, p)" @keydown.delete="S.placing = S.placing.filter((x) => x !== p)"><img v-if="p.url" :src="p.url" alt="" draggable="false"><span v-else class="ptext" :style="{ fontSize: `${p.size * scale}px`, color: p.color, fontWeight: p.bold ? 600 : 400 }">{{ p.text }}</span><span class="knob" @pointerdown="grabPlace($event, p, 'size')" /></div>

    <div v-for="g in guides" :key="g.id" class="live guide" :class="g.axis" title="Drag to move. Drag off the page to remove." :style="g.axis === 'y' ? { top: `${g.at * scale - 3}px` } : { left: `${g.at * scale - 3}px` }" @pointerdown="slideGuide($event, g)" @dblclick.stop="doc.guides = doc.guides.filter((x) => x !== g)" />
    <svg v-if="shape || poly.length || (draft.ink && draft.ink.page === i)" class="over" :viewBox="`0 0 ${page.w} ${page.h}`" :style="{ '--c': S.style.color, '--w': S.style.width }">
      <template v-if="draft.ink && draft.ink.page === i"><path v-for="(s, k) in draft.ink.points" :key="k" :d="pathOf(s)" /></template>
      <path v-if="shape?.path" :d="shape.path" />
      <ellipse v-else-if="shape?.round" :cx="(shape.v[0] + shape.v[2]) / 2" :cy="(shape.v[1] + shape.v[3]) / 2" :rx="(shape.v[2] - shape.v[0]) / 2" :ry="(shape.v[3] - shape.v[1]) / 2" />
      <rect v-else-if="shape" :x="shape.v[0]" :y="shape.v[1]" :width="shape.v[2] - shape.v[0]" :height="shape.v[3] - shape.v[1]" />
      <path v-if="poly.length" :d="pathOf([...poly, hover || poly.at(-1)])" /><circle v-for="(p, k) in poly" :key="k" :cx="p[0]" :cy="p[1]" :r="4 / scale" class="dot" />
    </svg>
    <span v-if="shape?.tip" class="tip" :style="{ left: `${drag.b[0] * scale + 14}px`, top: `${drag.b[1] * scale + 10}px` }">{{ shape.tip }}</span>
    <div v-if="S.sel?.page === i && !drag && !TEXT[S.tool]" class="live selbar rise" :style="{ left: `${Math.max(0, S.sel.rects[0][0] * scale)}px`, top: `${S.sel.rects.at(-1)[3] * scale + 8}px` }">
      <button @click="copy">Copy</button><button @click="applyText('highlight')">Highlight</button><button @click="applyText('underline')">Underline</button><button @click="applyText('strike')">Strike</button><button @click="applyText('redactText')">Redact</button>
    </div>
  </section>
</template>

<style scoped>
.page { position: relative; flex: none; background: #fff; box-shadow: var(--shadow); user-select: none; -webkit-user-select: none; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.page > div, .page > a, .page > button, .page > input, .page > select, .page > textarea, .page > form { position: absolute; }
.hit { background: #ffc93c66; mix-blend-mode: multiply; } .hit.now { outline: 2px solid #d63f00; background: #ffb0208c; }
.sel { background: #ff5a1f4d; mix-blend-mode: multiply; }
.go:hover { background: #ff5a1f2b; }
.mark { cursor: move; border-radius: 3px; touch-action: none; } .mark:hover, .mark.on { outline: 2px solid #d63f00; }
.block { cursor: text; outline: 1px dashed #b2330070; border-radius: 2px; } .block:hover { background: #ff5a1f1c; outline: 2px solid #d63f00; }
.typer { z-index: 5; display: grid; gap: 6px; padding: 4px; background: #ffffff; border-radius: 4px; outline: 2px solid #d63f00; box-shadow: var(--shadow); color: #10141b; } .typer textarea { background: #fff; line-height: 1.3; padding: 2px 4px; min-height: 0; field-sizing: content; } .typer .btn { background: #ffffff; border-color: #cfd5de; min-height: 36px; } .typer .btn.go { background: var(--gold); }
.obj { cursor: move; outline: 1px dashed #d63f00; touch-action: none; } .obj:hover, .obj.on { outline: 2px solid #d63f00; background: #ff5a1f1f; }
.fbox { outline: 1px dashed #0c6b58; background: #0c6b5814; } .fbox.on { outline: 2px solid #0c6b58; }
.page > .fin { padding: 0 3px; min-height: 0; border: 0; border-radius: 0; background: #ffeadf; color: #111; line-height: 1.2; resize: none; } .page > .fin:focus { outline: 2px solid #d63f00; } .page > .tick { width: auto; margin: 0; }
.put { cursor: move; outline: 2px dashed #d63f00; touch-action: none; z-index: 4; } .put img { width: 100%; height: 100%; display: block; } .ptext { white-space: pre-wrap; line-height: 1.3; color: #111; display: block; }
.guide { z-index: 3; touch-action: none; } .guide::after { content: ''; position: absolute; background: #c22f1f; } .guide.y { left: 0; right: 0; height: 7px; cursor: row-resize; } .guide.y::after { left: 0; right: 0; top: 3px; height: 1px; } .guide.x { top: 0; bottom: 0; width: 7px; cursor: col-resize; } .guide.x::after { top: 0; bottom: 0; left: 3px; width: 1px; }
.knob { position: absolute; right: -9px; bottom: -9px; width: 18px; height: 18px; border-radius: 50%; background: #ff5a1f; border: 2px solid #10141b; cursor: nwse-resize; touch-action: none; }
.over { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; fill: none; stroke: var(--c); stroke-width: var(--w); stroke-linecap: round; stroke-linejoin: round; } .dot { fill: var(--c); stroke: none; }
.tip { position: absolute; padding: 2px 8px; border-radius: 4px; background: #10141b; color: #f4f6fa; font-size: 14px; font-weight: 600; pointer-events: none; white-space: nowrap; }
.page > .selbar { z-index: 6; display: flex; border-radius: 6px; background: #10141b; color: #f4f6fa; box-shadow: var(--shadow); } .selbar button { padding: 8px 12px; font-size: 14.500px; font-weight: 600; } .selbar button:hover { color: #ff5a1f; }
</style>
