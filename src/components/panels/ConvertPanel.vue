<script setup>
import { ref } from 'vue';
import { doc, bytes, busy, callWithP, call, download, toast, flush } from '../../lib/store.js';
import { baseName } from '../../lib/files.js';
import { EXPORTS } from '../../catalog.js';
const pages = ref(''), dpi = ref(150);
async function go(x) {
  if (doc.value.limited && !doc.value.prot?.copy) { toast('The owner of this file does not allow copying its content.', { bad: true }); return; }
  await flush({ place: true });
  await busy(`Making ${x.name}`, async (p) => {
    const b = bytes(), base = baseName(doc.value.name), a = { pages: pages.value };
    if (x.id === 'png' || x.id === 'jpg') { const f = await callWithP(p, 'export.pics', b, { ...a, dpi: dpi.value, type: x.id }); if (f.length === 1) download(`${base}.${x.id}`, f[0].bytes); else download(`${base} pictures.zip`, await call('zip', f), 'application/zip'); } else download(`${base}.${x.ext}`, await callWithP(p, `export.${x.ext}`, b, { ...a, exact: x.id === 'pptx-exact' }));
    toast(`Saved as ${x.name}`);
  });
}
</script>
<template>
  <div class="part"><div class="two"><label class="field"><span>Pages</span><input v-model="pages" placeholder="All"></label><label class="field"><span>Picture sharpness</span><select v-model.number="dpi"><option :value="96">96 dpi</option><option :value="150">150 dpi</option><option :value="300">300 dpi</option></select></label></div>
    <ul class="list"><li v-for="x in EXPORTS" :key="x.id"><button class="x" @click="go(x)"><b>{{ x.name }}</b><span v-if="x.note" class="dim">{{ x.note }}</span></button></li></ul>
    <p class="dim">For a scan, read its text first under Size &amp; scan. Always check the result against the PDF.</p></div>
</template>
<style scoped>.x { display: grid; width: 100%; min-height: 48px; align-content: center; padding: 7px 0; } .x b { font-weight: 600; } .x:hover b { color: var(--gold-deep); text-decoration: underline; text-underline-offset: 3px; }</style>
