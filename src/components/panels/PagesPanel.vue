<script setup>
import { reactive } from 'vue';
import { S, doc, bytes, call, busy, ask, download, openBytes, toast, run } from '../../lib/store.js';
import { baseName } from '../../lib/files.js';
import FoldItem from '../FoldItem.vue';
const a = reactive({ how: 'every', every: 1, ranges: '1-2\n3-4', mb: 5 });
const split = () => busy('Splitting', async () => { const base = baseName(doc.value.name), files = await call('pages.split', bytes(), { ...a }, base); if (files.length === 1) download(files[0].name, files[0].bytes); else download(`${base} split.zip`, await call('zip', files), 'application/zip'); toast(`Made ${files.length} file${files.length > 1 ? 's' : ''}`); });
const extract = () => busy('Taking out pages', async () => { const pages = [...S.picked].sort((x, y) => x - y); await openBytes(`${baseName(doc.value.name)} pages.pdf`, await call('pages.extract', bytes(), { pages })); });
</script>
<template>
  <div class="part">
    <p class="dim">Drag pages in the strip on the left to reorder them. Tick pages there to use a tool on just those.</p>
    <div class="chips"><button class="chip" @click="ask('merge', { withOpen: true })">Join with other PDFs</button><button class="chip" :aria-pressed="S.tool === 'crop'" @click="S.tool = S.tool === 'crop' ? 'select' : 'crop'">Crop by drawing</button><button class="chip" @click="run('pages.rotate', { pages: [S.page], by: 90 })">Turn this page</button><button v-if="S.picked.length" class="chip" @click="extract">Open {{ S.picked.length }} chosen as a new file</button></div>
    <p v-if="S.tool === 'crop'" class="note">Draw a box around the part to keep.</p>
  </div>
  <FoldItem id="split" title="Split into several files">
    <form class="stack" @submit.prevent="split">
      <label class="field"><span>Split</span><select v-model="a.how"><option value="every">Every few pages</option><option value="ranges">By page ranges</option><option value="bookmarks">At each bookmark</option><option value="size">By file size</option></select></label>
      <label v-if="a.how === 'every'" class="field"><span>Pages in each file</span><input v-model="a.every" type="number" min="1"></label>
      <label v-if="a.how === 'ranges'" class="field"><span>One file per line</span><textarea v-model="a.ranges" rows="3" /></label>
      <label v-if="a.how === 'size'" class="field"><span>Largest file</span><div class="unit"><input v-model="a.mb" type="number" min="0.1" step="any"><i>MB</i></div></label>
      <button class="btn go wide">Split and save</button>
    </form>
  </FoldItem>
</template>
