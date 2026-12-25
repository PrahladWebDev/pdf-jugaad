<script setup>
import { onMounted, ref, watch } from 'vue';
import { S, ready, bytes, call, run, ask } from '../../lib/store.js';
import { tool } from '../../catalog.js';
import OpForm from '../OpForm.vue';
import { PhCheckCircle, PhWarning } from '@phosphor-icons/vue';
const rows = ref(null), open = ref('');
const look = async () => { rows.value = await call('doc.check', bytes()).catch(() => []); };
onMounted(look); watch(ready, look);
async function fix(r) {
  if (r.fix === 'doc.ocr') { S.task = 'size'; S.openTool = 'ocr'; return; }
  if (r.fix === 'doc.alt') { const f = await call('figures', bytes()); if (!f.length) return; const alts = await ask('alts', { figures: f }); if (alts) run('doc.alt', { alts }, { label: 'Pictures described' }); return; }
  if (r.fix === 'pages.resize') { S.task = 'pages'; S.openTool = r.fix; return; }
  if (tool(r.fix).fields.length) { open.value = open.value === r.fix ? '' : r.fix; return; }
  run(r.fix);
}
</script>
<template>
  <div class="part"><p class="dim">Things that make a PDF easier to read for everyone, including people who use a screen reader. A person should still check the reading order.</p>
    <ul v-if="rows" class="list"><li v-for="r in rows" :key="r.title" class="r"><div class="row"><PhCheckCircle v-if="r.ok" :size="22" weight="fill" class="ok" /><PhWarning v-else :size="22" weight="fill" class="no" /><span class="grow"><b>{{ r.title }}</b><br><span class="dim">{{ r.detail }}</span></span><button v-if="!r.ok && r.fix" class="btn" @click="fix(r)">Fix</button></div><OpForm v-if="open === r.fix && !r.ok" :tool="tool(r.fix)" class="f" ok="Save" @done="run(r.fix, $event); open = ''" /></li></ul><p v-else>Checking…</p></div>
</template>
<style scoped>.r { padding: 11px 0; } .r b { font-weight: 600; } .ok { color: var(--green); flex: none; } .no { color: var(--gold-deep); flex: none; } .f { margin-top: 10px; }</style>
