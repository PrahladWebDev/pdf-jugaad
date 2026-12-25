<script setup>
// Right-click, or press and hold on a phone, to get eight tools around the pointer.
import { computed, nextTick, onMounted, ref } from 'vue';
import { S, doc, run, undo, pageLabel } from '../lib/store.js';
import { PhArrowClockwise, PhArrowUUpLeft, PhChatText, PhEraser, PhHighlighter, PhPencilSimple, PhPenNib, PhRuler, PhSignature, PhTextT, PhTrash, PhX } from '@phosphor-icons/vue';
const el = ref(null), on = ref(-1), R = 104, BOX = 150;
const go = (task, tool) => () => { S.task = task; S.tool = tool; S.panel = innerWidth > 860; };
const items = computed(() => {
  const m = S.wheel.mark, page = S.wheel.page;
  const base = [
    ['Highlight', PhHighlighter, go('comment', 'highlight')], ['Note', PhChatText, go('comment', 'note')], ['Edit text', PhPencilSimple, go('edit', 'editText')], ['Sign', PhSignature, () => { S.task = 'sign'; S.tool = 'select'; S.panel = true; S.wantSign = Date.now(); }],
    ['Draw', PhPenNib, go('comment', 'ink')], ['Redact', PhEraser, go('protect', 'redactText')], ['Measure', PhRuler, go('measure', 'distance')], ['Turn page', PhArrowClockwise, () => run('pages.rotate', { pages: [page], by: 90 })],
  ];
  if (m) { base[1] = ['Open comment', PhTextT, () => { S.task = 'comment'; S.tool = 'select'; S.mark = m; S.panel = true; }]; base[7] = ['Delete comment', PhTrash, () => run('mark.delete', { refs: [m.ref] }, { label: 'Comment deleted' })]; }
  return base.map(([name, icon, fn], i) => { const a = (i / 8) * 2 * Math.PI - Math.PI / 2; return { name, icon, fn, x: Math.cos(a) * R, y: Math.sin(a) * R }; });
});
const pos = computed(() => ({ left: `${Math.max(BOX, Math.min(innerWidth - BOX, S.wheel.x))}px`, top: `${Math.max(BOX, Math.min(innerHeight - BOX, S.wheel.y))}px` }));
// The finger that opened the wheel is still down. Its release must not press whatever sits beneath it.
const armed = ref(false);
const arm = () => { armed.value = true; };
const fresh = (e, fn) => { if (armed.value || !e.detail) fn(); };
const shut = () => { S.wheel = null; };
const pick = (t) => { const p = S.wheel.page; shut(); if (p !== S.page) S.page = p; t.fn(); };
function key(e) {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); shut(); } else if (d) { e.preventDefault(); on.value = (on.value + d + 8) % 8; nextTick(() => el.value.querySelectorAll('[role=menuitem]')[on.value].focus()); }
}
onMounted(() => el.value.focus());
const undoable = computed(() => doc.value?.at > 0);
</script>
<template>
  <div class="veil" @pointerdown.capture="arm" @pointerdown.self="shut" @contextmenu.prevent="armed && shut()" @wheel="shut">
    <div ref="el" class="wheel" role="menu" tabindex="-1" :aria-label="`Quick tools for page ${pageLabel(S.wheel.page)}`" :style="pos" @keydown="key">
      <button v-for="(t, i) in items" :key="t.name" role="menuitem" class="petal" :style="{ '--x': `${t.x}px`, '--y': `${t.y}px` }" @pointerenter="on = i" @focus="on = i" @click="fresh($event, () => pick(t))"><component :is="t.icon" :size="22" /><span>{{ t.name }}</span></button>
      <button class="hub" :aria-label="undoable ? 'Undo' : 'Close'" @click="fresh($event, () => { shut(); undoable && undo(); })"><PhArrowUUpLeft v-if="undoable" :size="22" /><PhX v-else :size="22" /><span>{{ undoable ? 'Undo' : 'Close' }}</span></button>
    </div>
  </div>
</template>
<style scoped>
.veil { position: fixed; inset: 0; z-index: 45; } .wheel { position: absolute; width: 0; height: 0; outline: none; }
button { position: absolute; display: grid; place-items: center; align-content: center; gap: 1px; border: 1px solid var(--line); background: var(--card); box-shadow: var(--shadow); font-size: 13px; font-weight: 600; line-height: 1.1; text-align: center; }
.petal { width: 76px; height: 64px; left: calc(var(--x) - 38px); top: calc(var(--y) - 32px); border-radius: 20px; } .petal:hover, .petal:focus-visible { background: var(--gold); border-color: var(--gold); color: var(--on-gold); }
.hub { width: 72px; height: 72px; left: -36px; top: -36px; border-radius: 50%; background: var(--ink); color: var(--paper); border: 0; box-shadow: 0 0 0 3px var(--gold), var(--beam); }
@media (prefers-reduced-motion: no-preference) { .petal { animation: open .16s ease-out; } @keyframes open { from { opacity: 0; transform: translate(calc(var(--x) * -.6), calc(var(--y) * -.6)) scale(.7); } } }
</style>
