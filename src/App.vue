<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { S, doc, dirty, undo, redo, save, openFiles, openDialog, goPage, stepFind, flush } from './lib/store.js';
import { prefs, savePrefs } from './lib/files.js';
import HomeScreen from './components/HomeScreen.vue';
import TopBar from './components/TopBar.vue';
import TaskTabs from './components/TaskTabs.vue';
import PageStrip from './components/PageStrip.vue';
import DocViewer from './components/DocViewer.vue';
import ToolPanel from './components/ToolPanel.vue';
import Dialogs from './components/Dialogs.vue';
import CommandPalette from './components/CommandPalette.vue';
import ToolWheel from './components/ToolWheel.vue';
import CompareView from './components/CompareView.vue';
import { PhSpinnerGap, PhX } from '@phosphor-icons/vue';

const dark = matchMedia('(prefers-color-scheme: dark)');
const paint = () => document.documentElement.toggleAttribute('data-dark', prefs.theme === 'dark' || (prefs.theme === 'auto' && dark.matches));
watch(prefs, () => { savePrefs(); paint(); }, { deep: true });
watch(() => S.style.color, (c) => { prefs.color = c; });
watch(() => [S.task, S.tool], () => flush());

const dropping = ref(false);
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
function keys(e) {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (S.dialog || S.wheel) return;
  if (mod && k === 'k') { e.preventDefault(); S.palette = !S.palette; return; }
  if (mod && k === 'o') { e.preventDefault(); openDialog(); return; }
  if (!doc.value) return;
  if (mod && k === 's') { e.preventDefault(); save(); return; }
  if (mod && k === 'f') { e.preventDefault(); document.getElementById('find')?.focus(); return; }
  if (typing(e)) return;
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); } else if (mod && k === 'z') { e.preventDefault(); undo(); }
  else if (k === 'escape') { S.tool = 'select'; S.sel = S.mark = S.target = null; }
  else if (k === 'pagedown') { e.preventDefault(); goPage(S.page + 1); } else if (k === 'pageup') { e.preventDefault(); goPage(S.page - 1); }
  else if (e.key === 'R') prefs.rulers = !prefs.rulers;
  else if (k === 'home') goPage(0); else if (k === 'end') goPage(1e9); else if (k === 'f3') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
}
const leave = (e) => { if (S.docs.some(dirty)) e.preventDefault(); };
let depth = 0;
const over = (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); if (e.type === 'dragenter') depth++; dropping.value = true; } };
const out = () => { if (--depth <= 0) { depth = 0; dropping.value = false; } };
const drop = (e) => { depth = 0; dropping.value = false; if (e.dataTransfer?.files.length && !S.dialog) { e.preventDefault(); openFiles(e.dataTransfer.files); } };
onMounted(() => { paint(); dark.addEventListener('change', paint); addEventListener('keydown', keys); addEventListener('beforeunload', leave); addEventListener('dragenter', over); addEventListener('dragover', over); addEventListener('dragleave', out); addEventListener('drop', drop); });
onUnmounted(() => { removeEventListener('keydown', keys); removeEventListener('beforeunload', leave); });
const wide = computed(() => S.task === 'compare' && S.compare);
</script>

<template>
  <HomeScreen v-if="!doc" />
  <div v-else class="shop" :class="{ nostrip: !S.strip || wide, nopanel: !S.panel }">
    <TopBar />
    <TaskTabs />
    <!-- Keyed by file, so switching files never shows the last one's pages. -->
    <PageStrip v-if="S.strip && !wide" :key="S.id" />
    <CompareView v-if="wide" /><DocViewer v-else :key="S.id" />
    <ToolPanel v-if="S.panel" :key="S.task" />
  </div>

  <ToolWheel v-if="S.wheel && doc" />
  <CommandPalette v-if="S.palette" />
  <Dialogs v-if="S.dialog" :key="S.dialog.name" />
  <div v-if="S.busy?.label" class="busy" role="status">
    <i class="scan" /><div class="busybox"><PhSpinnerGap :size="24" class="spin" /><span class="grow">{{ S.busy.label }}</span><b v-if="S.busy.p">{{ Math.round(S.busy.p * 100) }}%</b></div>
  </div>
  <div v-if="dropping" class="dropall"><p>Drop to open</p></div>
  <div class="toasts" aria-live="polite">
    <div v-for="t in S.toasts" :key="t.id" class="toast rise" :class="{ bad: t.bad }"><span class="grow">{{ t.text }}</span><button v-if="t.action" class="act" @click="t.action.fn(); S.toasts = S.toasts.filter((x) => x.id !== t.id)">{{ t.action.text }}</button><button aria-label="Dismiss" @click="S.toasts = S.toasts.filter((x) => x.id !== t.id)"><PhX :size="18" /></button></div>
  </div>
</template>

<style>
.shop { height: 100dvh; display: grid; gap: 10px; padding: 10px; grid-template: 52px minmax(0, 1fr) 66px / 140px minmax(0, 1fr) 336px; grid-template-areas: 'top top top' 'strip view panel' 'tabs tabs tabs'; }
.shop.nostrip { grid-template: 52px minmax(0, 1fr) 66px / minmax(0, 1fr) 336px; grid-template-areas: 'top top' 'view panel' 'tabs tabs'; }
.shop.nopanel { grid-template: 52px minmax(0, 1fr) 66px / 140px minmax(0, 1fr); grid-template-areas: 'top top' 'strip view' 'tabs tabs'; } .shop.nostrip.nopanel { grid-template: 52px minmax(0, 1fr) 66px / minmax(0, 1fr); grid-template-areas: 'top' 'view' 'tabs'; }
.busy { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: #0a0d1240; }
/* The scanner beam passes over the work while a job runs. */
.scan { position: absolute; left: 0; right: 0; top: 0; height: 2px; background: var(--gold); box-shadow: var(--beam); } @media (prefers-reduced-motion: no-preference) { .scan { animation: scan 1.5s cubic-bezier(.45, 0, .55, 1) infinite alternate; } @keyframes scan { to { top: 100%; } } } @media (prefers-reduced-motion: reduce) { .scan { display: none; } }
.busybox { position: relative; display: flex; gap: 12px; align-items: center; min-width: 260px; max-width: 86vw; padding: 16px 20px; border-radius: var(--round); background: var(--card); box-shadow: var(--shadow); font-weight: 600; }
.dropall { position: fixed; inset: 14px; z-index: 70; display: grid; place-items: center; border: 2px solid var(--gold); border-radius: 26px; background: color-mix(in srgb, var(--paper) 88%, transparent); box-shadow: inset 0 0 80px #ff5a1f55; font: 700 52px var(--sign); font-stretch: 125%; pointer-events: none; }
.toasts { position: fixed; z-index: 80; left: 50%; bottom: 146px; translate: -50%; display: grid; gap: 8px; width: min(480px, calc(100vw - 24px)); }
.toast { display: flex; gap: 12px; align-items: center; padding: 11px 16px; border-radius: 14px; background: var(--ink); color: var(--paper); box-shadow: var(--shadow); } .toast.bad { background: var(--red); color: var(--card); } .toast .act { color: #ff8a5e; font-weight: 600; } .toast.bad .act { color: inherit; } [data-dark] .toast .act { color: #b23300; }
@media (max-width: 860px) {
  .shop, .shop.nostrip, .shop.nopanel, .shop.nostrip.nopanel { gap: 0; padding: 0; grid-template: 54px minmax(0, 1fr) auto 62px / minmax(0, 1fr); grid-template-areas: 'top' 'view' 'panel' 'tabs'; padding-bottom: env(safe-area-inset-bottom); }
  .toasts { bottom: 128px; }
}
</style>
