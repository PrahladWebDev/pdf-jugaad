<script setup>
import { computed } from 'vue';
import { S, doc } from '../lib/store.js';
import { TASKS } from '../catalog.js';
import OpList from './OpList.vue';
import { PhX } from '@phosphor-icons/vue';
import ReadPanel from './panels/ReadPanel.vue'; import PagesPanel from './panels/PagesPanel.vue'; import SignPanel from './panels/SignPanel.vue'; import EditPanel from './panels/EditPanel.vue'; import CommentPanel from './panels/CommentPanel.vue'; import SizePanel from './panels/SizePanel.vue'; import ProtectPanel from './panels/ProtectPanel.vue'; import ConvertPanel from './panels/ConvertPanel.vue'; import MeasurePanel from './panels/MeasurePanel.vue'; import ComparePanel from './panels/ComparePanel.vue'; import CheckPanel from './panels/CheckPanel.vue'; import BatchPanel from './panels/BatchPanel.vue';
const top = computed(() => ({ read: ReadPanel, pages: PagesPanel, sign: SignPanel, edit: EditPanel, comment: CommentPanel, size: SizePanel, protect: ProtectPanel, convert: ConvertPanel, measure: MeasurePanel, compare: ComparePanel, check: CheckPanel, batch: BatchPanel })[S.task]);
const name = computed(() => TASKS.find((t) => t.id === S.task).name);
</script>
<template>
  <aside class="panel" :aria-label="name">
    <div class="head"><h2>{{ name }}</h2><button class="icon m" aria-label="Close" @click="S.panel = false"><PhX :size="20" /></button></div>
    <p v-if="doc.limited && !['read', 'protect', 'convert'].includes(S.task)" class="note">The owner of this file does not allow changes. If it is yours, enter the owner password under Protect.</p>
    <component :is="top" v-if="top" />
    <OpList :task="S.task" />
  </aside>
</template>
<style>
.panel { grid-area: panel; overflow-y: auto; padding: 18px 18px 40px; background: var(--card); border-radius: var(--round); box-shadow: var(--shadow); min-width: 0; } .panel > .head { display: flex; justify-content: space-between; margin-bottom: 14px; } .panel .m { display: none; } .panel > .part { display: grid; gap: 14px; margin-bottom: 20px; }
@media (max-width: 860px) { .panel { max-height: 48dvh; border-radius: 22px 22px 0 0; padding: 10px 18px 20px; box-shadow: 0 -6px 20px #10141b22; z-index: 3; } .panel .m { display: grid; } .panel > .head { position: sticky; top: -10px; background: var(--card); z-index: 1; margin: 0 -18px 8px; padding: 6px 8px 0 18px; align-items: center; } }
</style>
