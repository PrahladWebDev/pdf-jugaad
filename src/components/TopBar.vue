<script setup>
import { ref } from 'vue';
import { S, doc, dirty, undo, redo, save, switchTo, close, openDialog, find, stepFind } from '../lib/store.js';
import { PhArrowUUpLeft, PhArrowUUpRight, PhCaretDown, PhCaretUp, PhListMagnifyingGlass, PhDownloadSimple, PhPlus, PhX, PhMagnifyingGlass } from '@phosphor-icons/vue';
const q = ref(''), small = ref(false);
const go = (e) => (q.value === S.find.q && S.find.hits.length ? stepFind(e.shiftKey ? -1 : 1) : find(q.value));
</script>
<template>
  <header class="top" :class="{ seeking: small }">
    <button class="logo" aria-label="PDF Jugaad: open another file" title="Open another file" @click="openDialog()">PDF Jugaad</button>
    <div class="files" role="tablist" aria-label="Open files">
      <div v-for="d in S.docs" :key="d.id" class="file" :class="{ on: d.id === S.id }"><button role="tab" :aria-selected="d.id === S.id" class="cut" :title="d.name" @click="switchTo(d.id)">{{ d.name }}<i v-if="dirty(d)" title="Not saved"> •</i></button><button class="x" :aria-label="`Close ${d.name}`" @click="close(d.id)"><PhX :size="15" weight="bold" /></button></div>
      <button class="icon" aria-label="Open another file" title="Open another file" @click="openDialog()"><PhPlus :size="20" /></button>
    </div>
    <form class="seek" role="search" @submit.prevent="go">
      <PhMagnifyingGlass :size="18" /><input id="find" v-model="q" type="search" placeholder="Find in this file" aria-label="Find in this file" @keydown.enter.prevent="go" @input="q || find('')" @blur="small = false">
      <template v-if="S.find.q && q"><span class="dim" aria-live="polite">{{ S.find.hits.length ? `${S.find.at + 1}/${S.find.hits.length}` : 'None' }}</span><button type="button" aria-label="Previous match" @click="stepFind(-1)"><PhCaretUp :size="18" /></button><button type="button" aria-label="Next match" @click="stepFind(1)"><PhCaretDown :size="18" /></button></template>
    </form>
    <button class="icon m" aria-label="Find in this file" @click="small = true; $nextTick(() => $el.querySelector('#find').focus())"><PhMagnifyingGlass :size="20" /></button>
    <button class="icon" aria-label="Find any tool" title="Find any tool (Ctrl K)" @click="S.palette = true"><PhListMagnifyingGlass :size="20" /></button>
    <button class="icon" :disabled="!doc.at" aria-label="Undo" :title="doc.at ? `Undo: ${doc.steps[doc.at].label}` : 'Undo'" @click="undo"><PhArrowUUpLeft :size="20" /></button>
    <button class="icon d" :disabled="doc.at >= doc.steps.length - 1" aria-label="Redo" title="Redo" @click="redo"><PhArrowUUpRight :size="20" /></button>
    <button class="btn go" @click="save"><PhDownloadSimple :size="20" weight="bold" /> Save</button>
  </header>
</template>
<style scoped>
.top { grid-area: top; display: flex; align-items: center; gap: 4px; padding: 0 6px 0 16px; background: var(--card); border-radius: var(--round); box-shadow: var(--shadow); min-width: 0; }
.logo { font: 750 19px var(--sign); font-stretch: 122%; letter-spacing: -.02em; padding: 0 16px 0 0; white-space: nowrap; }
.files { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; overflow-x: auto; scrollbar-width: none; }
.file { display: flex; align-items: center; max-width: 230px; min-width: 90px; border-radius: 11px; } .file > button:first-child { padding: 7px 0 7px 12px; } .file.on { background: var(--wash); font-weight: 600; } .file i { color: var(--gold-deep); font-style: normal; }
.x { padding: 9px 10px; flex: none; opacity: .7; } .x:hover { opacity: 1; }
.seek { display: flex; align-items: center; gap: 6px; padding: 0 8px; height: 40px; border: 1px solid var(--line); border-radius: 12px; width: 250px; background: var(--card); } .seek input { border: 0; padding: 0; min-height: 36px; background: none; outline-offset: 3px; } .seek:focus-within { border-color: var(--gold-deep); } .seek input:focus-visible { outline: none; }
.m { display: none; }
@media (max-width: 1100px) { .seek { width: 190px; } }
@media (max-width: 860px) { .logo, .d, .seek { display: none; } .m { display: grid; } .top { padding: 0 8px; gap: 0; border-radius: 0; } .btn { padding: 6px 12px; margin-left: 4px; } .seeking .files, .seeking .icon { display: none; } .seeking .seek { display: flex; flex: 1; } }
</style>
