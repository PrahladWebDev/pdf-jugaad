<script setup>
import { computed } from 'vue';
import { S, run } from '../lib/store.js';
import { TOOLS } from '../catalog.js';
import OpForm from './OpForm.vue';
import FoldItem from './FoldItem.vue';
const props = defineProps({ task: String });
const list = computed(() => TOOLS.filter((t) => t.task === props.task && !t.hide));
const picked = () => (S.picked.length ? { pages: [...S.picked].sort((a, b) => a - b).map((i) => i + 1).join(', ') } : {});
</script>
<template>
  <FoldItem v-for="t in list" :id="t.id" :key="t.id" :title="t.title"><OpForm :key="S.picked.length" :tool="t" :start="t.fields.some((f) => f.k === 'pages') && !t.fields.some((f) => f.k === 'file' && f.need) ? picked() : {}" :ok="t.title" @done="run(t.id, $event)" /></FoldItem>
</template>
