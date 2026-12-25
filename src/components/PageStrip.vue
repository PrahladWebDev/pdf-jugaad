<script setup>
import { nextTick, onMounted, reactive, ref, watch } from 'vue';
import { S, doc, draw, viewKey, ready, goPage, run, pageLabel } from '../lib/store.js';
import { PhArrowClockwise, PhTrash } from '@phosphor-icons/vue';
const el = ref(null), from = ref(null), at = ref(null), done = reactive({});
let io;
async function paint(node) {
  const i = +node.dataset.i, k = ready.value, c = node.querySelector('canvas');
  if (!c || done[i] === k || k !== viewKey.value) return;
  done[i] = k;
  const p = doc.value.pages[i];
  if (!p) return;
  const bmp = await draw('view.render', k, i, (112 * Math.min(2, devicePixelRatio)) / p.w).catch(() => null);
  if (!bmp || k !== viewKey.value) { delete done[i]; return; }
  c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
}
const observe = async () => { await nextTick(); io.disconnect(); el.value?.querySelectorAll('.thumb').forEach((n) => io.observe(n)); };
onMounted(() => { io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && paint(e.target)), { root: el.value, rootMargin: '300px' }); observe(); });
watch(ready, () => { for (const k in done) delete done[k]; observe(); });
watch(() => S.page, async (p) => { await nextTick(); el.value?.querySelector(`[data-i="${p}"]`)?.scrollIntoView({ block: 'nearest' }); });
function click(e, i) {
  if (e.shiftKey && S.picked.length) { const a = S.picked.at(-1), [x, y] = a < i ? [a, i] : [i, a]; S.picked = [...new Set([...S.picked, ...Array.from({ length: y - x + 1 }, (_, k) => x + k)])]; } else if (e.ctrlKey || e.metaKey) S.picked = S.picked.includes(i) ? S.picked.filter((x) => x !== i) : [...S.picked, i];
  else { S.picked = []; goPage(i); }
}
const tick = (i) => { S.picked = S.picked.includes(i) ? S.picked.filter((x) => x !== i) : [...S.picked, i]; };
function drop(i) {
  const a = from.value; from.value = at.value = null;
  if (a == null) return;
  const move = S.picked.includes(a) ? [...S.picked].sort((x, y) => x - y) : [a], n = doc.value.pages.length, order = [];
  for (let k = 0; k <= n; k++) { if (k === i) order.push(...move); if (k < n && !move.includes(k)) order.push(k); }
  if (order.some((v, k) => v !== k)) run('pages.order', { order }, { label: 'Pages moved', quiet: true });
}
</script>
<template>
  <aside ref="el" class="strip" aria-label="Pages">
    <div v-if="S.picked.length" class="bulk"><b>{{ S.picked.length }} chosen</b><button class="icon" aria-label="Rotate chosen pages" title="Rotate" @click="run('pages.rotate', { pages: [...S.picked], by: 90 })"><PhArrowClockwise :size="19" /></button><button class="icon" aria-label="Delete chosen pages" title="Delete" @click="run('pages.delete', { pages: [...S.picked] })"><PhTrash :size="19" /></button></div>
    <div v-for="(p, i) in doc.pages" :key="i" class="thumb" :data-i="i" :class="{ on: i === S.page, picked: S.picked.includes(i), before: at === i }" draggable="true" @dragstart="from = i; $event.dataTransfer.effectAllowed = 'move'" @dragend="from = at = null" @dragover.prevent.stop="from != null && (at = $event.offsetY > $event.currentTarget.offsetHeight / 2 ? i + 1 : i)" @drop.prevent.stop="drop(at ?? i)">
      <button class="pic" :aria-label="`Page ${pageLabel(i)}`" :aria-current="i === S.page" @click="click($event, i)"><canvas :style="{ aspectRatio: `${p.w} / ${p.h}` }" /></button>
      <label><input type="checkbox" :checked="S.picked.includes(i)" :aria-label="`Choose page ${pageLabel(i)}`" @change="tick(i)">{{ pageLabel(i) }}</label>
    </div>
    <div class="end" :class="{ before: at === doc.pages.length }" @dragover.prevent.stop="at = doc.pages.length" @drop.prevent.stop="drop(doc.pages.length)" />
  </aside>
</template>
<style scoped>
.strip { grid-area: strip; overflow-y: auto; padding: 12px 14px; background: var(--card); border-radius: var(--round); box-shadow: var(--shadow); }
.thumb { padding-top: 12px; position: relative; }
.pic { display: block; width: 100%; border: 2px solid transparent; border-radius: 6px; overflow: hidden; outline: 1px solid var(--line); background: #fff; } canvas { display: block; width: 100%; background: #fff; }
.on .pic { border-color: var(--gold); outline-color: var(--gold); } .picked .pic { box-shadow: 0 0 0 3px var(--ink); }
label { display: flex; justify-content: center; align-items: center; gap: 7px; min-height: 30px; font-size: 14.500px; } label input { width: 17px; height: 17px; } .on label { font-weight: 600; }
.before::before { content: ''; position: absolute; left: -8px; right: -8px; top: 3px; height: 4px; border-radius: 2px; background: var(--gold); } .end { height: 40px; position: relative; }
.bulk { position: sticky; top: -12px; z-index: 2; margin: -12px -14px 0; padding: 6px 8px 6px 14px; display: flex; align-items: center; background: var(--ink); color: var(--paper); font-size: 14px; } .bulk b { flex: 1; font-weight: 600; } .bulk .icon { width: 34px; } .bulk .icon:hover { background: #fff3; }
@media (max-width: 860px) { .strip { display: none; } }
</style>
