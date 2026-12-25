<script setup>
import { S, run, ask, doc, toast } from '../../lib/store.js';
import { pick, picture } from '../../lib/files.js';
import { putOnPage } from '../../lib/place.js';
import ToolRow from '../ToolRow.vue';
const put = putOnPage;
async function text() { const r = await ask('placetext'); if (r) put(r, 240, r.size * 1.4 * Math.max(1, r.text.split('\n').length)); }
async function image() { const [f] = await pick('image/*,.heic,.heif'); if (!f) return; try { const r = await picture(f); put({ bytes: r.bytes, url: r.url }, 220, (220 * r.h) / r.w); } catch (e) { toast(e.message, { bad: true }); } }
const del = () => { const t = S.target; run('edit.object', { page: t.page, index: t.index, remove: true }, { label: 'Object deleted' }); };
</script>
<template>
  <div class="part">
    <ToolRow :tools="[['editText', 'Change text'], ['object', 'Move pictures and shapes'], ['link', 'Add a link']]" label="Edit" />
    <p v-if="S.tool === 'editText' && !S.target" class="dim">Click any text on the page to change it. If the file’s own font lacks a letter, the closest built-in font is used. Hindi uses Mukta.</p>
    <p v-if="S.tool === 'object' && !S.target" class="dim">Drag an object to move it. Click it to resize or delete.</p>
    <p v-if="S.tool === 'link'" class="dim">Draw a box where the link should be.</p>
    <div v-if="S.target?.kind === 'text'" class="note stack"><h3>This text</h3><div class="two"><label class="field"><span>Size</span><input type="number" step="any" :value="S.target.newSize || S.target.size" @input="S.target.newSize = +$event.target.value; S.target.dirty = true"></label><label class="field"><span>Colour</span><input type="color" :value="S.target.newColor || S.target.color" @input="S.target.newColor = $event.target.value; S.target.dirty = true"></label></div><p class="dim cut">Font: {{ S.target.font || 'unknown' }}</p><button class="btn" @click="run('edit.text', { page: S.target.page, objs: S.target.objs, v: S.target.v, text: '' }, { label: 'Text deleted' })">Delete this text</button></div>
    <div v-if="S.target?.kind === 'object'" class="note stack"><h3>This object</h3><button class="btn" @click="del">Delete it</button></div>
    <div class="chips"><button class="chip" @click="text">Add text</button><button class="chip" @click="image">Add a picture</button></div>
  </div>
</template>
