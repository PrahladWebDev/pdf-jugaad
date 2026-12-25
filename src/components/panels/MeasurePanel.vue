<script setup>
import { computed, ref } from 'vue';
import { S, doc, run, goPage, call, download, pageLabel, toast } from '../../lib/store.js';
import { baseName } from '../../lib/files.js';
import ToolRow from '../ToolRow.vue';
const real = ref(''), unit = ref(S.measure.unit), ratio = ref(''), list = computed(() => doc.value.marks.filter((m) => ['distance', 'area', 'perimeter'].includes(m.type)));
const set = (f) => { S.measure.factor = f; S.measure.unit = unit.value; S.measure.draw = null; S.tool = 'distance'; toast('Scale set for new measurements'); };
const known = () => { if (+real.value > 0) set(+real.value / S.measure.draw); };
const byRatio = () => { const n = +ratio.value; if (n > 0) set((n / 72) * { in: 1, ft: 1 / 12, mm: 25.4, cm: 2.54, m: 0.0254 }[unit.value]); };
const csv = async () => download(`${baseName(doc.value.name)} measurements.csv`, await call('csv', [['Page', 'Kind', 'Value'], ...list.value.map((m) => [pageLabel(m.page), m.type, m.text])]), 'text/csv');
</script>
<template>
  <div class="part">
    <ToolRow :tools="[['distance', 'Distance'], ['perimeter', 'Perimeter'], ['area', 'Area']]" label="Measure" />
    <p class="dim">{{ S.tool === 'distance' ? 'Drag from one point to the other.' : ['area', 'perimeter'].includes(S.tool) ? 'Click each corner, then double-click to finish.' : 'Choose what to measure.' }} The pointer snaps to drawn corners. Hold Shift for a straight line.</p>
    <div class="note stack"><h3>Scale</h3><p>{{ S.measure.factor ? `1 inch on paper = ${(S.measure.factor * 72).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${S.measure.unit}` : 'Not set. Sizes are in millimetres on paper.' }}</p>
      <label class="field"><span>Unit</span><select v-model="unit"><option v-for="u in ['ft', 'in', 'm', 'cm', 'mm']" :key="u">{{ u }}</option></select></label>
      <button class="chip" :aria-pressed="S.tool === 'scale'" @click="S.tool = 'scale'">Set from a known length</button>
      <p v-if="S.tool === 'scale' && !S.measure.draw">Drag along something whose real length you know.</p>
      <form v-if="S.measure.draw" class="row" @submit.prevent="known"><input v-model="real" type="number" step="any" aria-label="Real length" placeholder="Real length"><span>{{ unit }}</span><button class="btn go">Set</button></form>
      <form class="row" @submit.prevent="byRatio"><span>1 :</span><input v-model="ratio" type="number" aria-label="Drawing ratio" placeholder="100"><button class="btn">Set</button></form></div>
    <label class="row">Colour <input v-model="S.style.color" type="color"></label>
    <template v-if="list.length"><div class="row"><h3 class="grow">Measurements</h3><button class="link" @click="csv">Save as CSV</button></div><ul class="list"><li v-for="m in list" :key="m.ref" class="row"><button class="grow" style="padding: 9px 0" @click="goPage(m.page, m.v)"><b>{{ m.text }}</b> <span class="dim">{{ m.type }}, page {{ pageLabel(m.page) }}</span></button><button class="link" @click="run('mark.delete', { refs: [m.ref] }, { label: 'Measurement deleted' })">Delete</button></li></ul></template>
  </div>
</template>
