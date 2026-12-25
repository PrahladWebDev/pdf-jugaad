<script setup>
// Rulers along the top and left edge of the document. Drag out of one to make a guide line.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { S, doc, viewKey } from '../lib/store.js';
import { prefs } from '../lib/files.js';
const props = defineProps({ scroll: Object, scale: Number });
const top = ref(null), left = ref(null), at = ref(null), ghost = ref(null), T = 22;
const PER = { mm: 72 / 25.4, cm: 72 / 2.54, in: 72, pt: 1 };
const NEXT = { mm: 'cm', cm: 'in', in: 'pt', pt: 'mm' };
const unit = computed(() => (PER[prefs.unit] ? prefs.unit : 'mm'));
let ro, queued = 0;

// The page the rulers measure, as positions inside the ruler area.
function origin() {
  const host = props.scroll?.getBoundingClientRect(), p = props.scroll?.querySelectorAll('.page')[S.page]?.getBoundingClientRect();
  return host && p ? { x: p.left - host.left, y: p.top - host.top, w: p.width, h: p.height, host } : null;
}
function step() { // the smallest round number whose marks stay readable
  const px = PER[unit.value] * props.scale;
  for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]) if (s * px >= 46) return s;
  return 2000;
}
function paint(cv, horizontal, start, length) {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = r.width * d; cv.height = r.height * d;
  const g = cv.getContext('2d'), css = getComputedStyle(document.documentElement), ink = css.getPropertyValue('--ink'), soft = css.getPropertyValue('--soft'), long = horizontal ? r.width : r.height;
  g.scale(d, d);
  g.fillStyle = css.getPropertyValue('--card'); g.fillRect(0, 0, r.width, r.height);
  g.fillStyle = css.getPropertyValue('--paper');
  if (horizontal) g.fillRect(start, 0, length, T); else g.fillRect(0, start, T, length);
  const s = step(), px = PER[unit.value] * props.scale, parts = s * px > 90 ? 10 : 5;
  g.font = '11px Anek, sans-serif'; g.strokeStyle = soft; g.lineWidth = 1; g.beginPath();
  for (let k = Math.floor(-start / (s * px)) * parts; ; k++) {
    const pos = start + (k / parts) * s * px;
    if (pos > long) break;
    const big = k % parts === 0, len = big ? 11 : 5, p = Math.round(pos) + 0.5;
    if (horizontal) { g.moveTo(p, T); g.lineTo(p, T - len); } else { g.moveTo(T, p); g.lineTo(T - len, p); }
    if (big) {
      const t = String(Math.round((k / parts) * s * 100) / 100);
      g.fillStyle = ink;
      if (horizontal) g.fillText(t, pos + 3, 10); else { g.save(); g.translate(10, pos + 3); g.rotate(Math.PI / 2); g.fillText(t, 0, 0); g.restore(); }
    }
  }
  g.stroke();
  if (at.value) { g.strokeStyle = css.getPropertyValue('--red'); g.beginPath(); const p = (horizontal ? at.value[0] : at.value[1]) + 0.5; if (horizontal) { g.moveTo(p, 0); g.lineTo(p, T); } else { g.moveTo(0, p); g.lineTo(T, p); } g.stroke(); }
}
const redraw = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { const o = origin(); if (!o || !top.value) return; paint(top.value, true, o.x, o.w); paint(left.value, false, o.y, o.h); }); };
const track = (e) => { const r = props.scroll?.getBoundingClientRect(); if (!r) return; at.value = [e.clientX - r.left, e.clientY - r.top]; redraw(); };
watch(() => [props.scale, S.page, viewKey.value, unit.value, prefs.theme, S.strip, S.panel], () => nextTick(redraw));
onMounted(() => { redraw(); props.scroll.addEventListener('scroll', redraw, { passive: true }); addEventListener('pointermove', track, { passive: true }); ro = new ResizeObserver(redraw); ro.observe(props.scroll); });
onUnmounted(() => { props.scroll?.removeEventListener('scroll', redraw); removeEventListener('pointermove', track); ro?.disconnect(); });

function pull(e, axis) {
  if (e.button) return;
  e.preventDefault();
  const move = (ev) => { const o = origin(); ghost.value = { axis, at: axis === 'y' ? ev.clientY - o.host.top : ev.clientX - o.host.left }; };
  const end = (ev) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); ghost.value = null;
    const o = origin(), v = axis === 'y' ? (ev.clientY - o.host.top - o.y) / props.scale : (ev.clientX - o.host.left - o.x) / props.scale, max = axis === 'y' ? doc.value.pages[S.page].h : doc.value.pages[S.page].w;
    if (v > 0 && v < max) (doc.value.guides ??= []).push({ page: S.page, axis, at: v, id: Math.random() });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', end);
}
</script>
<template>
  <canvas ref="top" class="rule t" title="Drag down to add a guide line" aria-hidden="true" @pointerdown="pull($event, 'y')" />
  <canvas ref="left" class="rule l" title="Drag right to add a guide line" aria-hidden="true" @pointerdown="pull($event, 'x')" />
  <button class="corner" :title="`Rulers in ${unit}. Click to change.`" :aria-label="`Ruler unit: ${unit}. Click to change.`" @click="prefs.unit = NEXT[unit]">{{ unit }}</button>
  <div v-if="ghost" class="pulling" :style="ghost.axis === 'y' ? { top: `${ghost.at + 22}px`, left: '22px', right: 0, height: '1px' } : { left: `${ghost.at + 22}px`, top: '22px', bottom: 0, width: '1px' }" />
</template>
<style scoped>
.rule { position: absolute; z-index: 3; touch-action: none; } .t { left: 22px; right: 0; top: 0; width: calc(100% - 22px); height: 22px; cursor: row-resize; } .l { left: 0; top: 22px; width: 22px; height: calc(100% - 22px); cursor: col-resize; }
.corner { position: absolute; z-index: 4; left: 0; top: 0; width: 22px; height: 22px; text-align: center; font-size: 11px; font-weight: 600; background: var(--ink); color: var(--paper); }
.pulling { position: absolute; z-index: 9; background: var(--red); pointer-events: none; }
</style>
