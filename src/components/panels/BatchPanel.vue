<script setup>
import { computed, reactive, ref } from 'vue';
import { bytes, busy, call, doc, download, plain, toast, commit, flush } from '../../lib/store.js';
import { baseName, kb, pick, PDF, prefs, read } from '../../lib/files.js';
import { TOOLS, tool, defaults } from '../../catalog.js';
import OpForm from '../OpForm.vue';
import { PhArrowUp, PhTrash } from '@phosphor-icons/vue';
const steps = ref([]), files = ref([]), add = ref(''), open = ref(-1), name = ref(''), log = ref([]);
const can = computed(() => TOOLS.filter((t) => t.batch)), groups = computed(() => Object.entries(Object.groupBy ? Object.groupBy(can.value, (t) => t.task) : can.value.reduce((o, t) => { (o[t.task] ??= []).push(t); return o; }, {})));
const NAMES = { pages: 'Pages', stamp: 'Stamp', edit: 'Edit', comment: 'Comment', size: 'Size & scan', protect: 'Protect', sign: 'Forms', check: 'Check' };
const READY = [['Ready to share', [['protect.clean', {}], ['doc.compress', { level: 'medium' }]]], ['Court or office bundle', [['pages.resize', { size: 'A4' }], ['stamp.bates', { prefix: '', digits: 5 }], ['doc.compress', { level: 'light' }]]], ['Draft copy', [['stamp.watermark', { text: 'DRAFT' }], ['stamp.numbers', { format: '1 of 10' }]]], ['Under 200 KB', [['doc.compressTo', { kb: 200 }]]]];
const make = ([id, args]) => reactive({ id, args: { ...defaults(tool(id)), ...args } });
const push = () => { if (!add.value) return; steps.value.push(make([add.value, {}])); open.value = tool(add.value).fields.length ? steps.value.length - 1 : -1; add.value = ''; };
const saveIt = () => { const n = name.value.trim(); if (!n) return; if (steps.value.some((s) => Object.values(s.args).some((v) => v instanceof Uint8Array))) { toast('Recipes with a picture or file inside cannot be saved.', { bad: true }); return; } prefs.recipes = [...prefs.recipes.filter((r) => r[0] !== n), [n, steps.value.map((s) => [s.id, { ...s.args }])]]; name.value = ''; toast('Recipe saved in this browser'); };
const pickFiles = async () => { files.value.push(...(await pick(PDF, true))); };
async function through(b, p) { for (const [k, s] of steps.value.entries()) { p?.(k / steps.value.length); const r = await call(s.id, b, plain(s.args)); b = r instanceof Uint8Array ? r : r.bytes; } return b; }
const here = async () => { await flush({ place: true }); if (doc.value.limited) { toast('The owner of this file does not allow changes.', { bad: true }); return; } busy('Running the recipe', async (p) => { await commit(await through(bytes(), p), 'Recipe run'); toast('Recipe finished'); }); };
const all = () => busy('Running the recipe', async (p) => {
  const out = []; log.value = [];
  for (const [i, f] of files.value.entries()) {
    p(i / files.value.length);
    try { const u = await call('protect.unlock', await read(f), ''); if (u.locked && !u.owner && (u.perms & 0x3c) !== 0x3c) throw new Error('The owner does not allow changes.'); const b = await through(u.bytes); out.push({ name: f.name, bytes: b }); log.value.push({ name: f.name, ok: true, text: `${kb(f.size)} to ${kb(b.length)}` }); } catch (e) { log.value.push({ name: f.name, text: e.message }); }
  }
  if (!out.length) throw new Error('None of the files could be finished. The reasons are listed below.');
  const seen = {}; out.forEach((f) => { seen[f.name] = (seen[f.name] || 0) + 1; if (seen[f.name] > 1) f.name = `${baseName(f.name)} (${seen[f.name]}).pdf`; });
  if (out.length === 1) download(out[0].name, out[0].bytes); else download('PDF Jugaad batch.zip', await call('zip', out), 'application/zip');
  toast(`Finished ${out.length} of ${files.value.length} files`);
});
</script>
<template>
  <div class="part">
    <p class="dim">Line up a few tools and run them on many files at once.</p>
    <div class="chips"><button v-for="r in [...READY, ...prefs.recipes]" :key="r[0]" class="chip" @click="steps = r[1].map(make); open = -1">{{ r[0] }}</button></div>
    <ol v-if="steps.length" class="list"><li v-for="(s, i) in steps" :key="i"><div class="row"><button class="grow s" :aria-expanded="open === i" @click="open = open === i ? -1 : i">{{ i + 1 }}. {{ tool(s.id).title }}</button><button class="icon" :disabled="!i" aria-label="Move up" @click="steps.splice(i - 1, 0, steps.splice(i, 1)[0]); open = -1"><PhArrowUp :size="18" /></button><button class="icon" aria-label="Remove step" @click="steps.splice(i, 1); open = -1"><PhTrash :size="18" /></button></div><OpForm v-if="open === i" :tool="tool(s.id)" :start="s.args" ok="Keep these settings" class="f" @done="s.args = $event; open = -1" /></li></ol>
    <label class="field"><span>Add a step</span><select v-model="add" @change="push"><option value="">Choose a tool</option><optgroup v-for="[g, l] in groups" :key="g" :label="NAMES[g]"><option v-for="t in l" :key="t.id" :value="t.id">{{ t.title }}</option></optgroup></select></label>
    <template v-if="steps.length"><form class="row" @submit.prevent="saveIt"><input v-model="name" aria-label="Recipe name" placeholder="Name this recipe"><button class="btn">Save</button></form><h3>Files</h3><ul v-if="files.length" class="list"><li v-for="(f, i) in files" :key="i" class="row"><span class="grow cut">{{ f.name }}</span><button class="icon" aria-label="Remove file" @click="files.splice(i, 1)"><PhTrash :size="18" /></button></li></ul><button class="btn wide" @click="pickFiles">Add files</button><button v-if="files.length" class="btn go wide" @click="all">Run on {{ files.length }} file{{ files.length > 1 ? 's' : '' }}</button><button class="btn wide" @click="here">Run on the open file</button></template>
    <ul v-if="log.length" class="list"><li v-for="l in log" :key="l.name" class="lg"><b :class="{ no: !l.ok }">{{ l.name }}</b><br><span class="dim">{{ l.text }}</span></li></ul>
  </div>
</template>
<style scoped>.s { min-height: 44px; font-weight: 600; } .f { padding: 4px 0 14px; } .lg { padding: 7px 0; overflow-wrap: anywhere; } .no { color: var(--red); }</style>
