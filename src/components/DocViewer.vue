<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { S, doc, goPage, pageLabel, flush } from '../lib/store.js';
import PageView from './PageView.vue';
import PageRulers from './PageRulers.vue';
import { prefs } from '../lib/files.js';
import { PhCaretLeft, PhCaretRight, PhMinus, PhPlus, PhRuler, PhSidebar, PhSidebarSimple } from '@phosphor-icons/vue';
const el = ref(null), typed = ref('');
const size = ref({ w: 800, h: 600 });
let ro, quiet = 0;
const phone = matchMedia('(max-width: 860px)'), small = ref(phone.matches);
phone.addEventListener('change', (e) => { small.value = e.matches; });
const ruled = computed(() => prefs.rulers && !small.value);
const scale = computed(() => {
  const p = doc.value.pages[S.page] || doc.value.pages[0], pad = size.value.w < 600 ? 20 : 56;
  if (typeof S.zoom === 'number') return S.zoom;
  const w = (size.value.w - pad) / Math.max(...doc.value.pages.map((x) => x.w));
  return Math.max(0.1, Math.min(4, S.zoom === 'page' ? Math.min((size.value.w - pad) / p.w, (size.value.h - 40) / p.h) : Math.min(w, 1.7)));
});
watch(scale, (v) => { S.scale = v; }, { immediate: true });
const zoom = (k) => { const c = el.value, r = (c.scrollTop + c.clientHeight / 2) / c.scrollHeight; S.zoom = Math.max(0.15, Math.min(6, scale.value * k)); nextTick(() => { c.scrollTop = r * c.scrollHeight - c.clientHeight / 2; }); };
function scrolled() {
  if (Date.now() < quiet) return;
  const c = el.value, mid = c.scrollTop + c.clientHeight * 0.4, ps = [...c.querySelectorAll('.page')], i = ps.findIndex((p) => p.offsetTop + p.offsetHeight > mid);
  if (i >= 0) S.page = i;
}
async function jump(j) {
  if (!j) return;
  await nextTick();
  const p = el.value?.querySelectorAll('.page')[j.page];
  if (!p) return;
  quiet = Date.now() + 250;
  el.value.scrollTo({ top: p.offsetTop - 16 + (j.v ? Math.max(0, j.v[1] * scale.value - el.value.clientHeight * 0.3) : 0) });
}
watch(() => S.jump, jump);
const wheel = (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); } };
// two-finger zoom on phones
let pinch = null;
const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const touch = (e) => { if (e.touches.length !== 2) { pinch = null; return; } e.preventDefault(); const d = dist(e.touches); if (pinch && Math.abs(d / pinch - 1) > 0.06) { zoom(d / pinch); pinch = d; } else pinch ??= d; };
onMounted(() => { ro = new ResizeObserver(([e]) => { size.value = { w: e.contentRect.width, h: e.contentRect.height }; }); ro.observe(el.value); el.value.addEventListener('wheel', wheel, { passive: false }); el.value.addEventListener('touchmove', touch, { passive: false }); el.value.addEventListener('touchend', () => { pinch = null; }); });
onUnmounted(() => ro?.disconnect());
const setPage = () => { const t = typed.value.trim(), i = doc.value.labels?.indexOf(t) ?? -1; goPage(i >= 0 ? i : (parseInt(t, 10) || S.page + 1) - 1); typed.value = ''; };
</script>
<template>
  <main class="desk" :class="{ ruled }">
    <PageRulers v-if="ruled && el" :scroll="el" :scale="scale" />
    <div ref="el" class="scroll" tabindex="0" aria-label="Document" @scroll.passive="scrolled">
      <PageView v-for="(p, i) in doc.pages" :key="i" :index="i" :page="p" :scale="scale" />
    </div>
    <div v-if="S.placing.length" class="place rise"><span>Drag it into place</span><button class="btn" @click="S.placing = []">Cancel</button><button class="btn go" @click="flush({ place: true })">Put it on the page</button></div>
    <div v-else class="bar">
      <button class="icon d" :aria-pressed="S.strip" aria-label="Show or hide pages" title="Show or hide pages" @click="S.strip = !S.strip"><PhSidebar :size="20" /></button>
      <button class="icon" :disabled="!S.page" aria-label="Previous page" @click="goPage(S.page - 1)"><PhCaretLeft :size="20" /></button>
      <form @submit.prevent="setPage"><input :value="typed || pageLabel(S.page)" aria-label="Page" inputmode="numeric" @focus="$event.target.select()" @input="typed = $event.target.value" @change="setPage"> of {{ doc.pages.length }}</form>
      <button class="icon" :disabled="S.page >= doc.pages.length - 1" aria-label="Next page" @click="goPage(S.page + 1)"><PhCaretRight :size="20" /></button>
      <i />
      <button class="icon" aria-label="Zoom out" @click="zoom(1 / 1.2)"><PhMinus :size="20" /></button>
      <button class="pct" title="Fit width or whole page" @click="S.zoom = S.zoom === 'width' ? 'page' : 'width'">{{ Math.round(scale * 100) }}%</button>
      <button class="icon" aria-label="Zoom in" @click="zoom(1.2)"><PhPlus :size="20" /></button>
      <button class="icon d" :aria-pressed="prefs.rulers" aria-label="Show or hide rulers" title="Rulers (Shift R). Drag from a ruler to add a guide line." @click="prefs.rulers = !prefs.rulers"><PhRuler :size="20" /></button>
      <button v-if="doc.guides?.length" class="pct d" @click="doc.guides = []">Clear guides</button>
      <button class="icon d flip" :aria-pressed="S.panel" aria-label="Show or hide tools" title="Show or hide tools" @click="S.panel = !S.panel"><PhSidebarSimple :size="20" /></button>
    </div>
  </main>
</template>
<style scoped>
.desk { grid-area: view; position: relative; min-width: 0; min-height: 0; background: var(--desk); border-radius: var(--round); overflow: hidden; }
.scroll { height: 100%; overflow: auto; padding: 16px 0 76px; display: flex; flex-direction: column; gap: 16px; align-items: safe center; position: relative; } .desk.ruled { border-top-left-radius: 7px; } .ruled .scroll { position: absolute; inset: 22px 0 0 22px; height: auto; } .scroll:focus-visible { outline-offset: -3px; }
.bar, .place { position: absolute; z-index: 10; bottom: 14px; left: 50%; translate: -50%; display: flex; align-items: center; padding: 4px; border-radius: 16px; background: var(--card); box-shadow: var(--shadow); white-space: nowrap; }
.bar i { width: 1px; height: 24px; background: var(--line); margin: 0 4px; } form input { width: 52px; min-height: 34px; padding: 2px 6px; text-align: center; } .pct { min-width: 52px; height: 40px; text-align: center; font-variant-numeric: tabular-nums; } .icon[aria-pressed=true] { color: var(--gold-deep); } .pct:hover { color: var(--gold-deep); } .flip svg { transform: scaleX(-1); }
.place { gap: 8px; padding: 8px 8px 8px 16px; font-weight: 600; }
@media (max-width: 860px) { .desk { border-radius: 0; } .d { display: none; } .bar { bottom: 8px; } }
</style>
