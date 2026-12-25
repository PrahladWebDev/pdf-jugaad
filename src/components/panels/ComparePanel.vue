<script setup>
import { computed } from 'vue';
import { S, doc, bytes, busy, call, download, openBytes, pageLabel, switchTo, addMarks } from '../../lib/store.js';
import { baseName, pick, PDF, read } from '../../lib/files.js';
const others = computed(() => S.docs.filter((d) => d.id !== S.id)), c = computed(() => S.compare);
const start = (d) => busy('Comparing', async () => { const b = d.steps[d.at].bytes, r = await call('compare', b, bytes()); S.compare = { ...r, before: { name: d.name, bytes: b, key: `cmp${d.id}:${d.steps[d.at].id}`, pages: d.pages }, at: 0 }; S.panel = true; });
async function choose() { const [f] = await pick(PDF); if (!f) return; const me = S.id; let d; await busy('Opening', async () => { d = await openBytes(f.name, await read(f), { task: 'compare' }); }); if (d) { await switchTo(me); start(d); } }
const csv = async () => download(`${baseName(doc.value.name)} changes.csv`, await call('csv', [['Change', 'Page before', 'Page after', 'Before', 'After'], ...c.value.changes.map((x) => [x.kind, x.pageA + 1, x.pageB + 1, x.from, x.to])]), 'text/csv');
async function mark() { const list = c.value.changes.flatMap((x) => { const by = {}; x.b.forEach((w) => { (by[w.page] ??= []).push(w.v); }); return Object.entries(by).map(([p, rects]) => ({ page: +p, type: 'highlight', rects, color: '#8edcc6', text: x.from ? `Was: ${x.from}` : 'Added', author: 'Compare' })); }); S.compare = null; S.task = 'comment'; await addMarks(list, 'Changes marked'); }
</script>
<template>
  <div class="part">
    <template v-if="!c"><p>Open the newer version here, then choose the older one. Words that changed are shown side by side.</p><button class="btn go wide" @click="choose">Choose the older file</button><template v-if="others.length"><h3>Or one that is already open</h3><button v-for="d in others" :key="d.id" class="btn" @click="start(d)"><span class="cut">{{ d.name }}</span></button></template></template>
    <template v-else><p class="note"><b>{{ c.changes.length || 'No' }} change{{ c.changes.length === 1 ? '' : 's' }}</b> in the words. Pictures and layout are not compared.</p><div class="chips"><button v-if="c.changes.length" class="chip" @click="mark">Mark them as comments</button><button v-if="c.changes.length" class="chip" @click="csv">Save as CSV</button><button class="chip" @click="S.compare = null">Finish</button></div><ol class="list"><li v-for="(x, i) in c.changes" :key="i"><button class="ch" :class="{ on: S.compare.at === i }" @click="S.compare.at = i"><b>{{ { changed: 'Changed', added: 'Added', removed: 'Removed' }[x.kind] }}, page {{ pageLabel(x.pageB) }}</b><del v-if="x.from">{{ x.from.slice(0, 160) }}</del><ins v-if="x.to">{{ x.to.slice(0, 160) }}</ins></button></li></ol></template>
  </div>
</template>
<style scoped>.ch { display: grid; gap: 2px; width: 100%; padding: 9px 8px; border-left: 4px solid transparent; overflow-wrap: anywhere; } .ch b { font-weight: 600; } .ch.on { border-color: var(--gold); background: var(--wash); } del { color: var(--red); } ins { color: var(--green); text-decoration: none; } .btn .cut { max-width: 240px; }</style>
