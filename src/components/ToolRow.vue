<script setup>
import { S } from '../lib/store.js';
defineProps({ tools: Array, label: String });
</script>
<template><div class="chips" role="group" :aria-label="label"><button v-for="[id, name] in tools" :key="id" class="chip" :aria-pressed="S.tool === id" @click="S.tool = S.tool === id ? 'select' : id">{{ name }}</button></div></template>
