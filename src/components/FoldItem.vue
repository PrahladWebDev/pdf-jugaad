<script setup>
import { computed } from 'vue';
import { S } from '../lib/store.js';
import { PhCaretDown } from '@phosphor-icons/vue';
const props = defineProps({ id: String, title: String });
const open = computed(() => S.openTool === props.id);
</script>
<template><section class="fold" :class="{ open }"><button :aria-expanded="open" @click="S.openTool = open ? null : id"><h3>{{ title }}</h3><PhCaretDown :size="18" /></button><div v-if="open" class="body"><slot /></div></section></template>
<style scoped>.fold { border-top: 1px solid var(--line); margin: 0 -18px; } button[aria-expanded] { display: flex; justify-content: space-between; align-items: center; width: 100%; min-height: 48px; padding: 6px 18px; } button[aria-expanded]:hover { background: var(--wash); } button[aria-expanded] svg { transition: rotate .15s; } .open > button svg { rotate: 180deg; } .body { padding: 4px 18px 20px; } button[aria-expanded]:focus-visible { outline-offset: -3px; }</style>
