<script setup>
import { computed, ref, watch } from 'vue';
import { S, doc, run, goPage, ask, call, download, pageLabel } from '../../lib/store.js';
import { baseName, prefs } from '../../lib/files.js';
import ToolRow from '../ToolRow.vue';
import { PhTrash } from '@phosphor-icons/vue';
const marker = ref(S.style.marker || '#ffc93c'), stamp = ref(S.style.stamp || 'Approved'), txt = ref('');
watch(marker, (v) => { S.style.marker = v; }); watch(stamp, (v) => { S.style.stamp = v; });
const cur = computed(() => doc.value.marks.find((m) => m.ref === S.mark?.ref));
watch(cur, (m) => { txt.value = m?.text || ''; }, { immediate: true });
const list = computed(() => doc.value.marks.filter((m) => !m.replyTo && m.kind !== 'Redact')), replies = (ref) => doc.value.marks.filter((m) => m.replyTo === ref);
const NAMES = { highlight: 'Highlight', underline: 'Underline', strike: 'Strike-through', squiggly: 'Squiggle', note: 'Note', text: 'Text', callout: 'Callout', ink: 'Drawing', rect: 'Box', ellipse: 'Circle', cloud: 'Cloud', line: 'Line', arrow: 'Arrow', polygon: 'Shape', polyline: 'Path', stamp: 'Stamp', distance: 'Distance', area: 'Area', perimeter: 'Perimeter' };
async function reply(m) { const t = await ask('write', { title: 'Reply', label: 'Reply', ok: 'Reply' }); if (t) run('mark.reply', { ref: m.ref, text: t, author: prefs.author }, { label: 'Reply added', quiet: true }); }
const csv = async () => download(`${baseName(doc.value.name)} comments.csv`, await call('csv', [['Page', 'Kind', 'Author', 'Text'], ...doc.value.marks.filter((m) => m.kind !== 'Redact').map((m) => [pageLabel(m.page), m.replyTo ? 'Reply' : NAMES[m.type] || m.type, m.author, m.text])]), 'text/csv');
</script>
<template>
  <div class="part">
    <ToolRow :tools="[['highlight', 'Highlight'], ['underline', 'Underline'], ['strike', 'Strike'], ['squiggly', 'Squiggle']]" label="Mark text" />
    <ToolRow :tools="[['note', 'Note'], ['text', 'Text'], ['callout', 'Callout'], ['ink', 'Draw'], ['stamp', 'Stamp']]" label="Write" />
    <ToolRow :tools="[['arrow', 'Arrow'], ['line', 'Line'], ['rect', 'Box'], ['ellipse', 'Circle'], ['cloud', 'Cloud'], ['polygon', 'Shape'], ['polyline', 'Path']]" label="Shapes" />
    <p v-if="['polygon', 'polyline'].includes(S.tool)" class="dim">Click each corner, then double-click to finish.</p>
    <p v-if="S.tool === 'callout'" class="dim">Start on the thing you mean and drag to where the note goes.</p>
    <label v-if="S.tool === 'stamp'" class="field"><span>Stamp says</span><input v-model="stamp" list="stamps"><datalist id="stamps"><option v-for="s in ['Approved', 'Draft', 'Received', 'Paid', 'Rejected', 'Confidential', 'स्वीकृत', 'गोपनीय']" :key="s" :value="s" /></datalist></label>
    <div class="row wrap"><label class="row">Colour <input v-if="S.tool === 'highlight'" v-model="marker" type="color"><input v-else v-model="S.style.color" type="color"></label><label class="row grow">Line <input v-model.number="S.style.width" type="range" min="0.5" max="12" step="0.5"></label></div>
    <div v-if="cur" class="note stack"><div class="row"><h3 class="grow">{{ NAMES[cur.type] || cur.type }}</h3><button class="link" @click="S.mark = null">Close</button></div><label class="field"><span>Comment</span><textarea v-model="txt" rows="2" /></label><div class="row wrap"><button class="btn go" :disabled="txt === cur.text" @click="run('mark.update', { ref: cur.ref, text: txt }, { label: 'Comment changed', quiet: true })">Save</button><button class="btn" @click="reply(cur)">Reply</button><button class="btn" @click="run('mark.delete', { refs: [cur.ref] }, { label: 'Comment deleted' })">Delete</button><input v-if="cur.own" type="color" aria-label="Colour" :value="cur.color" @change="run('mark.update', { ref: cur.ref, color: $event.target.value }, { label: 'Colour changed', quiet: true })"></div></div>
    <div class="row"><h3 class="grow">All comments</h3><button v-if="list.length" class="link" @click="csv">Save as CSV</button></div>
    <ul v-if="list.length" class="list"><li v-for="m in list" :key="m.ref" class="row"><button class="grow item" @click="S.mark = m; S.tool = 'select'; goPage(m.page, m.v)"><b><i :style="{ background: m.color }" />{{ NAMES[m.type] || m.type }}, page {{ pageLabel(m.page) }}</b><span v-if="m.text">{{ m.text }}</span><span v-for="r in replies(m.ref)" :key="r.ref" class="dim">↳ {{ r.author }}: {{ r.text }}</span></button><button class="icon" aria-label="Delete comment" @click="run('mark.delete', { refs: [m.ref] }, { label: 'Comment deleted' })"><PhTrash :size="18" /></button></li></ul>
    <p v-else class="dim">No comments yet. Choose a tool above and use it on the page.</p>
    <label class="field"><span>Your name on comments</span><input v-model="prefs.author" placeholder="Me"></label>
  </div>
</template>
<style scoped>.item { display: grid; padding: 9px 0; overflow-wrap: anywhere; } .item b { font-weight: 600; } .item i { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 7px; }</style>
