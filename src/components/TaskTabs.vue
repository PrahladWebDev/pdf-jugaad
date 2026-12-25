<script setup>
import { S } from '../lib/store.js';
import { TASKS } from '../catalog.js';
import * as I from '../lib/icons.js';
const start = { edit: 'editText', sign: 'fill', measure: 'distance', protect: 'redactText' };
function go(id) {
  const again = S.task === id && S.panel && innerWidth <= 860;
  S.task = id; S.tool = start[id] || 'select'; S.openTool = null; S.mark = S.target = S.sel = null; S.panel = !again;
}
</script>
<template>
  <nav class="tabs" aria-label="Tasks"><button v-for="t in TASKS" :key="t.id" :aria-current="S.task === t.id ? 'page' : null" @click="go(t.id)"><component :is="I[t.icon]" :size="23" :weight="S.task === t.id ? 'fill' : 'regular'" /><span>{{ t.name }}</span></button></nav>
</template>
<style scoped>
.tabs { grid-area: tabs; justify-self: center; display: flex; gap: 2px; max-width: 100%; overflow-x: auto; scrollbar-width: none; padding: 6px; background: var(--card); border-radius: 22px; box-shadow: var(--shadow); }
.tabs button { flex: none; display: grid; justify-items: center; align-content: center; gap: 2px; min-width: 78px; padding: 0 10px; border-radius: 16px; color: var(--soft); font-size: 13.500px; line-height: 1.1; white-space: nowrap; transition: background .15s, color .15s; }
.tabs button:hover { color: var(--ink); background: var(--paper); } .tabs [aria-current] { background: var(--gold); color: var(--on-gold); font-weight: 650; } .tabs [aria-current]:hover { background: var(--gold); color: var(--on-gold); } .tabs :focus-visible { outline-offset: -3px; }
@media (max-width: 1130px) { .tabs { justify-self: stretch; } } @media (max-width: 860px) { .tabs { border-radius: 0; padding: 5px; box-shadow: 0 -1px 0 var(--line); } .tabs button { min-width: 72px; } }
</style>
