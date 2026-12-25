<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { S, bytes, doc, draw, viewKey } from '../lib/store.js';
const a = ref(null), b = ref(null), host = ref(null), w = ref(500);
const c = computed(() => S.compare), now = computed(() => c.value?.changes[c.value.at]);
const pa = computed(() => now.value?.pageA ?? 0), pb = computed(() => now.value?.pageB ?? 0);
const size = (p) => (Math.max(200, w.value - 24)) / p.w;
async function side(cv, key, data, i, p) { await draw('view.open', key, data); const m = await draw('view.render', key, i, size(p) * Math.min(2, devicePixelRatio)); if (m && cv) { cv.width = m.width; cv.height = m.height; cv.getContext('2d').drawImage(m, 0, 0); m.close(); } }
async function show() { await nextTick(); if (!c.value) return; await side(a.value, c.value.before.key, c.value.before.bytes, pa.value, c.value.before.pages[pa.value]); await side(b.value, viewKey.value, bytes(), pb.value, doc.value.pages[pb.value]); host.value?.querySelector('.hl.now')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
watch(() => [c.value?.at, w.value], show);
onMounted(() => { const r = new ResizeObserver(([e]) => { w.value = e.contentRect.width / (innerWidth > 860 ? 2 : 1); }); r.observe(host.value); });
const st = (v, p) => ({ left: `${v[0] * size(p) - 1}px`, top: `${v[1] * size(p) - 1}px`, width: `${(v[2] - v[0]) * size(p) + 2}px`, height: `${(v[3] - v[1]) * size(p) + 2}px` });
const words = (k, page) => c.value.changes.flatMap((x, n) => x[k].filter((q) => q.page === page).map((q) => ({ v: q.v, n })));
</script>
<template>
  <main ref="host" class="cmp">
    <template v-if="c">
    <figure><figcaption>Older: {{ c.before.name }}, page {{ pa + 1 }}</figcaption><div class="sheet" :style="{ width: `${c.before.pages[pa].w * size(c.before.pages[pa])}px`, height: `${c.before.pages[pa].h * size(c.before.pages[pa])}px` }"><canvas ref="a" /><i v-for="(q, k) in words('a', pa)" :key="k" class="hl old" :class="{ now: q.n === c.at }" :style="st(q.v, c.before.pages[pa])" /></div></figure>
    <figure><figcaption>Newer: {{ doc.name }}, page {{ pb + 1 }}</figcaption><div class="sheet" :style="{ width: `${doc.pages[pb].w * size(doc.pages[pb])}px`, height: `${doc.pages[pb].h * size(doc.pages[pb])}px` }"><canvas ref="b" /><i v-for="(q, k) in words('b', pb)" :key="k" class="hl new" :class="{ now: q.n === c.at }" :style="st(q.v, doc.pages[pb])" /></div></figure>
    </template>
  </main>
</template>
<style scoped>.cmp { grid-area: view; overflow: auto; display: grid; grid-template-columns: 1fr 1fr; align-items: start; background: var(--desk); border-radius: var(--round); } figure { margin: 0; padding: 12px; } figcaption { font-weight: 600; margin-bottom: 8px; overflow-wrap: anywhere; } .sheet { position: relative; background: #fff; box-shadow: var(--shadow); } canvas { width: 100%; height: 100%; } .hl { position: absolute; mix-blend-mode: multiply; border-radius: 2px; } .old { background: #f6a79c; } .new { background: #8edcc6; } .hl.now { outline: 2px solid #10141b; } @media (max-width: 860px) { .cmp { grid-template-columns: 1fr; } }</style>
