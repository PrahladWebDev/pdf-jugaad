<script setup>
import { onMounted, ref } from 'vue';
import { pick, read } from '../lib/files.js';
import { toast } from '../lib/store.js';
const emit = defineEmits(['done']);
const how = ref('draw'), cv = ref(null), name = ref(''), color = ref('#1b2a6b'), empty = ref(true), strength = ref(50), photo = ref(null);
const W = 1000, H = 360; let g, last, base = null;
onMounted(() => { g = cv.value.getContext('2d', { willReadFrequently: true }); });
const pos = (e) => { const r = cv.value.getBoundingClientRect(); return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height]; };
const down = (e) => { if (how.value !== 'draw') return; cv.value.setPointerCapture(e.pointerId); last = pos(e); dot(last, 5); empty.value = false; };
const dot = ([x, y], w) => { g.fillStyle = color.value; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill(); };
const move = (e) => { if (!last) return; for (const ev of e.getCoalescedEvents?.() || [e]) { const p = pos(ev), d = Math.hypot(p[0] - last[0], p[1] - last[1]); g.strokeStyle = color.value; g.lineCap = 'round'; g.lineWidth = Math.max(3, 8 - d * 0.12); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; } };
const clear = () => { g.clearRect(0, 0, W, H); empty.value = true; base = photo.value = null; };
async function typed() { clear(); if (!name.value.trim()) return; const f = /[\u0900-\u097f]/.test(name.value) ? "'Yatra One'" : "'Segoe Script', 'Snell Roundhand', 'Dancing Script', 'Yatra One', cursive"; let s = 170; g.font = `${s}px ${f}`; while (g.measureText(name.value).width > W - 80 && s > 30) { s -= 6; g.font = `${s}px ${f}`; } g.fillStyle = color.value; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name.value, W / 2, H / 2); empty.value = false; }
// A photo of ink on paper: keep the dark strokes, make the paper see-through.
async function upload() { const [f] = await pick('image/*'); if (!f) return; try { const b = await createImageBitmap(f); clear(); const k = Math.min(W / b.width, H / b.height); g.drawImage(b, (W - b.width * k) / 2, (H - b.height * k) / 2, b.width * k, b.height * k); base = g.getImageData(0, 0, W, H); photo.value = f.name; lift(); empty.value = false; } catch { toast('That picture could not be opened.', { bad: true }); } }
function lift() { if (!base) return; const o = new ImageData(new Uint8ClampedArray(base.data), W, H), d = o.data; let sum = 0, n = 0; for (let i = 0; i < d.length; i += 40) if (d[i + 3]) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; } const paper = sum / (n || 1), cut = paper * (0.45 + strength.value / 200), [r, gg, b] = [1, 3, 5].map((k) => parseInt(color.value.slice(k, k + 2), 16)); for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3, a = d[i + 3] ? Math.max(0, Math.min(1, (cut - v) / (paper * 0.18))) : 0; d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = a * 255; } g.putImageData(o, 0, 0); }
async function use() {
  const { data } = g.getImageData(0, 0, W, H); let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 12) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (x1 <= x0) { toast('Nothing to use yet. Draw your signature first.'); return; }
  const c = document.createElement('canvas'), p = 8; c.width = x1 - x0 + 2 * p; c.height = y1 - y0 + 2 * p; c.getContext('2d').drawImage(cv.value, p - x0, p - y0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png')); emit('done', { bytes: await read(blob), url: URL.createObjectURL(blob), w: c.width, h: c.height });
}
const recolor = () => { if (how.value === 'type') typed(); if (how.value === 'photo') lift(); };
</script>
<template>
  <div class="stack">
    <div class="chips"><button v-for="[k, t] in [['draw', 'Draw'], ['type', 'Type'], ['photo', 'From a photo']]" :key="k" class="chip" :aria-pressed="how === k" @click="how = k; clear()">{{ t }}</button></div>
    <label v-if="how === 'type'" class="field"><span>Your name</span><input v-model="name" @input="typed"></label>
    <div v-if="how === 'photo'" class="row wrap"><button class="btn" @click="upload">{{ photo ? 'Choose another photo' : 'Choose a photo' }}</button><label v-if="photo" class="row grow">Ink <input v-model.number="strength" type="range" min="0" max="100" @input="lift"></label></div>
    <canvas ref="cv" :width="W" :height="H" role="img" aria-label="Signature area" @pointerdown="down" @pointermove="move" @pointerup="last = null" @pointercancel="last = null" />
    <div class="row"><input v-model="color" type="color" aria-label="Ink colour" @input="recolor"><button class="btn" @click="clear">Clear</button><span class="grow" /><button class="btn go" :disabled="empty" @click="use">Use this signature</button></div>
    <p class="dim">This places a picture of your signature. It is not stored after you close the page.</p>
  </div>
</template>
<style scoped>canvas { width: 100%; aspect-ratio: 1000 / 360; background: linear-gradient(#0000 72%, #b9c1cd 72% 72.6%, #0000 72.6%) #fff; border: 1px solid var(--line); border-radius: 8px; touch-action: none; cursor: crosshair; }</style>
