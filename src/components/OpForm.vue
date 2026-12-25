<script setup>
import { reactive, ref } from 'vue';
import { defaults } from '../catalog.js';
import { doc } from '../lib/store.js';
import { pick, picture, read } from '../lib/files.js';
const props = defineProps({ tool: Object, start: Object, ok: { type: String, default: 'Apply' } });
const emit = defineEmits(['done']);
const a = reactive({ ...defaults(props.tool, doc.value?.info), ...props.start }), err = ref('');
const opt = (o) => (typeof o === 'object' ? o : { v: o, t: String(o) });
async function choose(f) { const [x] = await pick(f.accept); if (!x) return; try { a[f.k] = f.picture ? (await picture(x)).bytes : await read(x); a.fileName = x.name; a.type = x.type; err.value = ''; } catch (e) { err.value = e.message; } }
function go() {
  const miss = props.tool.fields.find((f) => f.need && !(a[f.k] instanceof Uint8Array) && !String(a[f.k] ?? '').trim());
  if (miss) { err.value = miss.type === 'file' ? 'Choose a file first.' : `${miss.label}: this is needed.`; return; }
  err.value = ''; emit('done', { ...a });
}
</script>
<template>
  <form class="stack" @submit.prevent="go">
    <p v-if="tool.note" class="dim">{{ tool.note }}</p>
    <div :class="tool.fields.filter((f) => f.type === 'number').length > 1 ? 'mix' : 'stack'">
      <template v-for="f in tool.fields" :key="f.k">
        <label v-if="f.type === 'check'" class="check full"><input v-model="a[f.k]" type="checkbox">{{ f.label }}</label>
        <div v-else-if="f.type === 'kb'" class="field full"><label :for="`${tool.id}-kb`">{{ f.label }}</label><div class="chips"><button v-for="n in [50, 100, 200, 300, 500, 1000]" :key="n" type="button" class="chip" :aria-pressed="+a.kb === n" @click="a.kb = n">{{ n }}</button></div><div class="unit"><input :id="`${tool.id}-kb`" v-model="a.kb" type="number" min="10"><i>KB</i></div></div>
        <div v-else-if="f.type === 'file'" class="field full"><span>{{ f.label }}</span><button type="button" class="btn wide" @click="choose(f)"><span class="cut">{{ a[f.k] ? a.fileName : 'Choose a file' }}</span></button></div>
        <label v-else class="field" :class="{ full: f.type !== 'number' }"><span>{{ f.label }}</span>
          <select v-if="f.type === 'select'" v-model="a[f.k]"><option v-for="o in f.options.map(opt)" :key="o.v" :value="o.v">{{ o.t }}</option></select>
          <input v-else-if="f.type === 'color'" v-model="a[f.k]" type="color">
          <div v-else-if="f.type === 'number'" class="unit"><input v-model="a[f.k]" type="number" step="any"><i>{{ f.unit }}</i></div>
          <input v-else v-model="a[f.k]" type="text" :placeholder="f.type === 'pages' ? f.hint : ''">
          <small v-if="f.hint && f.type !== 'pages'" class="dim">{{ f.hint }}</small>
        </label>
      </template>
    </div>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <button class="btn go wide">{{ ok }}</button>
  </form>
</template>
<style scoped>.mix { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 10px; } .full { grid-column: 1 / -1; } .err { color: var(--red); font-weight: 600; } .chips { margin-bottom: 4px; } .btn .cut { max-width: 230px; }</style>
