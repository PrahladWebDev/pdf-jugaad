<script setup>
import { computed, ref } from 'vue';
import { S, doc, bytes, busy, call, commit, toast, undo, flush } from '../../lib/store.js';
import { kb } from '../../lib/files.js';
import { recognise } from '../../lib/ocr.js';
import FoldItem from '../FoldItem.vue';
const langs = ref(['eng', 'hin']), which = ref('scans'), size = computed(() => doc.value.steps[doc.value.at].size);
async function ocr() {
  if (doc.value.limited) { toast('The owner of this file does not allow changes.', { bad: true }); return; }
  await flush({ place: true });
  await busy('Reading the pictures', async (p) => {
    const b = bytes(), n = doc.value.pages.length, only = which.value === 'this' ? [S.page] : which.value === 'all' ? Array.from({ length: n }, (_, i) => i) : undefined;
    const plan = await call('doc.ocrPlan', b, { pages: only });
    if (!plan.length) throw new Error('There are no unread pictures in this file. To read a page again, choose “This page” or “All pages”.');
    const pages = (await recognise(b, plan, [...langs.value], p)).filter((x) => x.words.length), words = pages.reduce((s, x) => s + x.words.length, 0);
    if (!words) throw new Error('No new words were found in the pictures. If the scan is faint, try “Clean up scanned pages” first.');
    await commit(await call('doc.ocrApply', b, { pages }), 'Text in pictures read');
    toast(`Read ${words} words on ${pages.length} page${pages.length > 1 ? 's' : ''}. You can now search and copy them.`, { action: { text: 'Undo', fn: undo } });
  });
}
</script>
<template>
  <p class="now">This file is <b>{{ kb(size) }}</b></p>
  <FoldItem id="ocr" title="Read text in pictures and scans (OCR)"><form class="stack" @submit.prevent="ocr"><p class="dim">Finds words inside pictures and scanned pages and adds them as invisible text, so you can search, copy and convert them. Typed text is left alone. Runs on this device. Check names and numbers: it can misread.</p><div class="field"><span>Languages</span><label class="check"><input v-model="langs" type="checkbox" value="eng">English</label><label class="check"><input v-model="langs" type="checkbox" value="hin">Hindi</label></div><label class="field"><span>Pages</span><select v-model="which"><option value="scans">Pictures and scans not read yet</option><option value="this">This page</option><option value="all">All pages</option></select></label><button class="btn go wide" :disabled="!langs.length">Read the text</button></form></FoldItem>
</template>
<style scoped>.now { font-size: 18px; margin-bottom: 14px; }</style>
