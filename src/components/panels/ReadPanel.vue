<script setup>
import { computed, onUnmounted, ref } from 'vue';
import { S, doc, bytes, call, busy, goPage, goTo, run, ask, download, pageLabel, toast } from '../../lib/store.js';
import { kb } from '../../lib/files.js';
import FoldItem from '../FoldItem.vue';
const flat = (l, d = 0, path = []) => l.flatMap((b, i) => [{ ...b, d, path: [...path, i] }, ...flat(b.kids, d + 1, [...path, i])]);
const marks = computed(() => flat(doc.value.outline));
const talking = ref(false), text = ref(null), stats = ref(null);
const edit = (path, fn) => { const list = JSON.parse(JSON.stringify(doc.value.outline)); let at = list; path.slice(0, -1).forEach((i) => { at = at[i].kids; }); fn(at, path.at(-1)); run('doc.outline', { list }, { label: 'Bookmarks changed', quiet: true }); };
async function add() { const t = await ask('write', { title: `Bookmark page ${pageLabel(S.page)}`, label: 'Name', ok: 'Add bookmark', line: true }); if (!t) return; const list = JSON.parse(JSON.stringify(doc.value.outline)); const i = list.findIndex((b) => b.page > S.page); list.splice(i < 0 ? list.length : i, 0, { title: t, page: S.page, kids: [] }); run('doc.outline', { list }, { label: 'Bookmark added', quiet: true }); }
async function rename(b) { const t = await ask('write', { title: 'Rename bookmark', label: 'Name', ok: 'Rename', value: b.title, line: true }); if (t) edit(b.path, (l, i) => { l[i].title = t; }); }
const view = () => busy('Reading the text', async () => { text.value = await call('reader', bytes()); });
async function speak() {
  if (talking.value) { speechSynthesis.cancel(); talking.value = false; return; }
  const t = await call('plainText', bytes(), S.page).catch(() => '');
  if (!t.trim()) { toast('There is no text on this page to read aloud.'); return; }
  const hi = (t.match(/[\u0900-\u097f]/g) || []).length > t.length / 4, voices = speechSynthesis.getVoices();
  talking.value = true;
  const parts = t.replace(/\n/g, ' ').match(/[^.!?।]+[.!?।]*/g) || [t];
  parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p); u.lang = hi ? 'hi-IN' : 'en-IN'; u.voice = voices.find((v) => v.lang.replace('_', '-') === u.lang) || null; if (i === parts.length - 1) u.onend = () => { talking.value = false; }; speechSynthesis.speak(u); });
}
onUnmounted(() => speechSynthesis?.cancel());
async function copyAll() {
  if (doc.value.limited && !doc.value.prot?.copy) { toast('The owner of this file does not allow copying its content.', { bad: true }); return; }
  await busy('Copying the text', async () => {
    const t = new TextDecoder().decode(await call('export.txt', bytes())).trim(), unread = await call('doc.ocrPlan', bytes()), ocr = { text: 'Read them', fn: () => { S.task = 'size'; S.openTool = 'ocr'; S.panel = true; } };
    if (!t) { toast(unread.length ? 'There is only text inside pictures here. Read it first, then copy.' : 'There is no text in this file.', unread.length ? { action: ocr } : {}); return; }
    await navigator.clipboard.writeText(t).catch(() => { throw new Error('The browser did not allow copying. Save as text under Convert instead.'); });
    toast(unread.length ? 'Text copied. Words inside pictures are not included until you read them.' : 'All text copied', unread.length ? { action: ocr } : {});
  });
}
const count = () => busy('Counting', async () => { stats.value = await call('doc.stats', bytes()); });
const getFile = async (i) => { const f = await call('attachment', bytes(), i); download(f.name, f.bytes); };
</script>
<template>
  <div class="part">
    <div class="chips"><button class="chip" @click="speak">{{ talking ? 'Stop reading' : 'Read this page aloud' }}</button><button class="chip" @click="copyAll">Copy all text</button><button class="chip" @click="view">Text view</button><button class="chip" @click="count">Count words</button></div>
    <p v-if="stats" class="note"><b>{{ stats.words.toLocaleString('en-IN') }}</b> words, {{ stats.chars.toLocaleString('en-IN') }} letters, about {{ Math.max(1, Math.round(stats.words / 200)) }} min to read</p>
    <div class="row"><h3 class="grow">Bookmarks</h3><button class="link" @click="add">Add here</button></div>
    <ul v-if="marks.length" class="list"><li v-for="b in marks" :key="b.path.join()" class="row bm" :style="{ paddingLeft: `${b.d * 16}px` }"><button class="grow cut" :title="b.title" :disabled="b.page == null" @click="goPage(b.page)">{{ b.title }}</button><button class="link" @click="rename(b)">Rename</button><button class="link" @click="edit(b.path, (l, i) => l.splice(i, 1, ...l[i].kids))">Delete</button></li></ul>
    <p v-else class="dim">None yet. Add one for this page, or make them from the headings under Edit.</p>
    <template v-if="doc.files.length"><h3>Attached files</h3><ul class="list"><li v-for="(f, i) in doc.files" :key="i" class="row bm"><span class="grow cut">{{ f.name }}</span><span class="dim">{{ kb(f.size) }}</span><button class="link" @click="getFile(i)">Save</button></li></ul></template>
    <h3>Changes</h3>
    <ol class="list"><li v-for="(s, i) in doc.steps" :key="s.id"><button class="step" :class="{ on: i === doc.at, after: i > doc.at }" :aria-current="i === doc.at" @click="goTo(i)"><span class="grow">{{ s.label }}</span><span class="dim">{{ kb(s.size) }}</span></button></li></ol>
  </div>
  <FoldItem id="props" title="Document properties"><dl><template v-for="(v, k) in doc.info" :key="k"><template v-if="v"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></template><dt>Pages</dt><dd>{{ doc.pages.length }}</dd><dt>Page size</dt><dd>{{ Math.round(doc.pages[S.page].w / 2.83465) }} × {{ Math.round(doc.pages[S.page].h / 2.83465) }} mm</dd></dl></FoldItem>
  <Teleport v-if="text" to="body"><div class="reader" role="dialog" aria-label="Text view"><article><button class="btn" @click="text = null">Close text view</button><template v-for="p in text" :key="p.page"><template v-for="(b, i) in p.blocks" :key="i"><table v-if="b.table"><tr v-for="(r, k) in b.table" :key="k"><td v-for="(c, n) in r" :key="n">{{ c }}</td></tr></table><component :is="b.level ? `h${b.level + 1}` : 'p'" v-else>{{ b.text }}</component></template></template></article></div></Teleport>
</template>
<style scoped>
.bm { min-height: 42px; } .bm .link { font-size: 14px; } .step { display: flex; width: 100%; min-height: 40px; align-items: center; padding: 0 8px; border-left: 4px solid transparent; } .step.on { border-color: var(--gold); font-weight: 600; } .step.after { opacity: .5; } .step:hover { background: var(--wash); }
dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0; } dt { color: var(--soft); } dd { margin: 0; overflow-wrap: anywhere; }
.reader { position: fixed; inset: 0; z-index: 40; overflow: auto; background: var(--paper); padding: 24px 20px 80px; } article { max-width: 64ch; margin: auto; font-size: 20px; line-height: 1.65; display: grid; gap: 14px; } article .btn { justify-self: start; font-size: 16px; position: sticky; top: 0; } td { border: 1px solid var(--line); padding: 4px 10px; } table { border-collapse: collapse; }
</style>
