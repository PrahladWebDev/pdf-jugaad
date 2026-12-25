<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { S, bytes, busy, call, doc, openBytes, toast } from '../lib/store.js';
import { baseName, IMG, kb, pick, picture, PDF, read } from '../lib/files.js';
import SignPad from './SignPad.vue';
import { PhArrowDown, PhArrowUp, PhTrash, PhX } from '@phosphor-icons/vue';
const el = ref(null), name = S.dialog.name, p = S.dialog.props, finish = S.dialog.done;
const TITLE = { password: 'This file has a password', merge: 'Join PDFs', images: 'Photos to PDF', idcard: 'ID card on one page', newtext: 'Write a new PDF', signature: 'Your signature', placetext: 'Add text', link: 'Where should it go?', crop: 'Crop to this box?', field: 'New form field', alts: 'Describe the pictures' };
const v = reactive({ text: p.value || '', pw: '', files: [], bookmarks: true, size: 'A4', margin: 10, title: '', family: 'sans', font: 12, color: '#1b2a6b', bold: false, front: null, back: null, note: '', url: '', to: '', name: '', option: '', options: 'Option 1\nOption 2', required: false, multiline: false, alts: (p.figures || []).map((f) => f.alt) });
onMounted(() => { el.value.showModal(); if (name === 'merge' && p.withOpen) v.files.push({ name: doc.value.name, bytes: bytes(), pages: '' }); });
const title = computed(() => p.title || TITLE[name]);
const done = (x) => { el.value?.close(); finish(x); };
const cancel = () => finish(null);
const move = (i, d) => { const [x] = v.files.splice(i, 1); v.files.splice(i + d, 0, x); };
async function addPdfs(list) {
  for (const f of list || (await pick(PDF, true))) { try { const b = await read(f), u = await call('protect.unlock', b, ''); if (u.locked && !u.owner && (u.perms & 0x3c) !== 0x3c) throw new Error('its owner does not allow changes'); v.files.push({ name: f.name, bytes: u.bytes, pages: '' }); } catch (e) { toast(`${f.name} was left out: ${e.name === 'PasswordError' ? 'open it on its own first and remove the password' : e.message}`, { bad: true }); } }
}
async function addPics() { for (const f of await pick(IMG, true)) { try { v.files.push(await picture(f)); } catch (e) { toast(e.message, { bad: true }); } } }
const one = async (k) => { const [f] = await pick(IMG); if (f) { try { v[k] = await picture(f); } catch (e) { toast(e.message, { bad: true }); } } };
const make = async (label, file, fn) => { done(null); await busy(label, async () => { await openBytes(file, await fn()); }); };
const raw = (l) => l.map((f) => ({ name: f.name, bytes: f.bytes, pages: f.pages || undefined }));
const join = () => make('Joining', `${baseName(v.files[0].name)} joined.pdf`, () => call('pages.merge', raw(v.files), { bookmarks: v.bookmarks }));
const pics = () => make('Making the PDF', `${baseName(v.files[0].name)}.pdf`, () => call('new.images', raw(v.files), { size: v.size, margin: +v.margin }));
const card = () => make('Making the page', 'ID card.pdf', () => call('new.idcard', { front: v.front?.bytes, back: v.back?.bytes, note: v.note }));
const write = () => make('Making the PDF', `${v.title || 'Untitled'}.pdf`, () => call('new.text', { text: v.text, title: v.title, size: v.size, font: +v.font, family: v.family }));
const blank = () => make('Making the PDF', 'Blank.pdf', () => call('new.blank', { size: v.size }));
</script>
<template>
  <dialog ref="el" class="dlg" :class="{ big: ['merge', 'images', 'idcard', 'newtext', 'signature'].includes(name) }" @cancel="cancel">
    <header><h2>{{ title }}</h2><button class="icon" aria-label="Close" @click="done(null)"><PhX :size="20" /></button></header>

    <div v-if="name === 'confirm'" class="stack"><p>{{ p.body }}</p><div class="row end"><button class="btn" autofocus @click="done(false)">Cancel</button><button class="btn go" @click="done(true)">{{ p.ok }}</button></div></div>
    <form v-else-if="name === 'password'" class="stack" @submit.prevent="done(v.pw)"><p class="cut">{{ p.name }}</p><p v-if="p.wrong" class="err" role="alert">That password is not right. Try again.</p><label class="field"><span>Password</span><input v-model="v.pw" type="password" autofocus autocomplete="off"></label><p class="dim">It is only used on this device.</p><button class="btn go">Open</button></form>
    <form v-else-if="name === 'write'" class="stack" @submit.prevent="v.text.trim() && done(v.text)"><label class="field"><span>{{ p.label }}</span><input v-if="p.line" v-model="v.text" autofocus><textarea v-else v-model="v.text" rows="3" autofocus @keydown.ctrl.enter="v.text.trim() && done(v.text)" /></label><button class="btn go" :disabled="!v.text.trim()">{{ p.ok }}</button></form>
    <form v-else-if="name === 'link'" class="stack" @submit.prevent="done(v.url ? { url: v.url.trim() } : { to: +v.to })"><label class="field"><span>Web address or email</span><input v-model="v.url" autofocus placeholder="example.com"></label><label class="field"><span>Or a page in this file</span><input v-model="v.to" type="number" min="1" :max="p.max" :disabled="!!v.url"></label><button class="btn go" :disabled="!v.url.trim() && !v.to">Add link</button></form>
    <div v-else-if="name === 'crop'" class="stack"><p>Cropping hides the edges. It does not delete what is there.</p><div class="row end"><button class="btn" @click="done('one')">This page</button><button class="btn go" @click="done('all')">Every page</button></div></div>
    <form v-else-if="name === 'field'" class="stack" @submit.prevent="done({ name: v.name, option: v.option, options: v.options.split('\n').map((x) => x.trim()).filter(Boolean), required: v.required, multiline: v.multiline })"><label class="field"><span>Name</span><input v-model="v.name" autofocus required></label><label v-if="p.type === 'radio'" class="field"><span>This choice is called</span><input v-model="v.option" required><small class="dim">Use the same name for every choice in the group.</small></label><label v-if="p.type === 'dropdown'" class="field"><span>Choices, one per line</span><textarea v-model="v.options" rows="3" /></label><label v-if="p.type === 'text'" class="check"><input v-model="v.multiline" type="checkbox">Several lines</label><label class="check"><input v-model="v.required" type="checkbox">Must be filled</label><button class="btn go">Add field</button></form>
    <form v-else-if="name === 'alts'" class="stack" @submit.prevent="done([...v.alts])"><label v-for="(f, i) in p.figures" :key="i" class="field"><span>Picture on page {{ f.page + 1 }}</span><input v-model="v.alts[i]" placeholder="What does it show?"></label><button class="btn go">Save</button></form>
    <form v-else-if="name === 'placetext'" class="stack" @submit.prevent="v.text.trim() && done({ text: v.text, size: +v.font || 12, color: v.color, family: v.family, bold: v.bold })"><label class="field"><span>Text</span><textarea v-model="v.text" rows="3" autofocus /></label><div class="two"><label class="field"><span>Size</span><input v-model="v.font" type="number" min="4"></label><label class="field"><span>Font</span><select v-model="v.family"><option value="sans">Plain</option><option value="serif">Book</option><option value="mono">Typewriter</option></select></label></div><div class="row"><input v-model="v.color" type="color" aria-label="Colour"><label class="check"><input v-model="v.bold" type="checkbox">Bold</label></div><button class="btn go" :disabled="!v.text.trim()">Place it</button></form>
    <SignPad v-else-if="name === 'signature'" @done="done" />

    <div v-else-if="name === 'merge'" class="stack" @dragover.prevent @drop.prevent.stop="addPdfs([...$event.dataTransfer.files].filter((f) => /\.pdf$/i.test(f.name)))">
      <ul v-if="v.files.length" class="list"><li v-for="(f, i) in v.files" :key="i" class="row f"><b class="grow cut">{{ f.name }}</b><span class="dim">{{ kb(f.bytes.length) }}</span><input v-model="f.pages" class="pg" :aria-label="`Pages from ${f.name}`" placeholder="All pages"><button class="icon" :disabled="!i" aria-label="Move up" @click="move(i, -1)"><PhArrowUp :size="18" /></button><button class="icon" :disabled="i === v.files.length - 1" aria-label="Move down" @click="move(i, 1)"><PhArrowDown :size="18" /></button><button class="icon" aria-label="Remove" @click="v.files.splice(i, 1)"><PhTrash :size="18" /></button></li></ul>
      <p v-else class="dim">Choose the files, or drop them here. They are joined in the order shown.</p>
      <label class="check"><input v-model="v.bookmarks" type="checkbox">Add a bookmark for each file</label>
      <div class="row end"><button class="btn" @click="addPdfs()">Add files</button><button class="btn go" :disabled="v.files.length < 2" @click="join">Join {{ v.files.length > 1 ? `${v.files.length} files` : '' }}</button></div>
    </div>
    <div v-else-if="name === 'images'" class="stack">
      <div v-if="v.files.length" class="pics"><figure v-for="(f, i) in v.files" :key="i"><img :src="f.url" alt=""><figcaption><button class="icon" :disabled="!i" aria-label="Move earlier" @click="move(i, -1)"><PhArrowUp :size="16" style="rotate: -90deg" /></button><span>{{ i + 1 }}</span><button class="icon" aria-label="Remove" @click="v.files.splice(i, 1)"><PhTrash :size="16" /></button></figcaption></figure></div>
      <p v-else class="dim">Each photo becomes one page. JPG, PNG, WebP and iPhone HEIC all work.</p>
      <div class="two"><label class="field"><span>Paper</span><select v-model="v.size"><option>A4</option><option>A5</option><option>Letter</option><option>Same as picture</option></select></label><label class="field"><span>Margin</span><div class="unit"><input v-model="v.margin" type="number" min="0"><i>mm</i></div></label></div>
      <div class="row end"><button class="btn" @click="addPics">Add photos</button><button class="btn go" :disabled="!v.files.length" @click="pics">Make the PDF</button></div>
    </div>
    <div v-else-if="name === 'idcard'" class="stack">
      <p class="dim">Prints at the real card size, 85.6 × 54 mm. Crop each photo to the edges of the card first. In the print window, choose “Actual size”.</p>
      <div class="two"><button v-for="[k, t] in [['front', 'Front'], ['back', 'Back']]" :key="k" class="cardslot" @click="one(k)"><img v-if="v[k]" :src="v[k].url" :alt="t"><span v-else>{{ t }}<small class="dim">Choose a photo</small></span></button></div>
      <label class="field"><span>Line under the cards (optional)</span><input v-model="v.note" placeholder="Copy given to ABC Bank for KYC only, 25/12/2026"></label>
      <div class="row end"><button class="btn go" :disabled="!v.front" @click="card">Make the page</button></div>
    </div>
    <form v-else-if="name === 'newtext'" class="stack" @submit.prevent="write"><label class="field"><span>File name</span><input v-model="v.title" placeholder="Untitled"></label><label class="field"><span>Text</span><textarea v-model="v.text" rows="9" autofocus placeholder="# Heading&#10;&#10;Write here, in English or हिन्दी.&#10;- A list item" /></label><div class="two"><label class="field"><span>Paper</span><select v-model="v.size"><option>A4</option><option>A5</option><option>Letter</option><option>Legal</option></select></label><label class="field"><span>Font</span><select v-model="v.family"><option value="sans">Plain</option><option value="serif">Book</option></select></label></div><div class="row end"><button type="button" class="btn" @click="blank">Blank page</button><button class="btn go" :disabled="!v.text.trim()">Make the PDF</button></div></form>
  </dialog>
</template>
<style scoped>
.dlg { width: min(440px, calc(100vw - 20px)); max-height: calc(100dvh - 24px); overflow: auto; padding: 18px 20px 20px; border: 0; border-radius: 22px; background: var(--card); color: var(--ink); box-shadow: var(--shadow); } .big { width: min(640px, calc(100vw - 20px)); } .dlg::backdrop { background: #0a0d1280; }
header { display: flex; justify-content: space-between; align-items: center; margin: -4px -8px 10px 0; } .end { justify-content: flex-end; } .err { color: var(--red); font-weight: 600; }
.f { min-height: 52px; } .f b { font-weight: 600; } .pg { width: 104px !important; flex: none; } .pics { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; max-height: 40vh; overflow: auto; } figure { margin: 0; } figure img { width: 100%; height: 110px; object-fit: contain; background: var(--desk); border-radius: 6px; } figcaption { display: flex; justify-content: space-between; align-items: center; }
.cardslot { aspect-ratio: 85.6 / 54; border: 2px dashed var(--soft); border-radius: 8px; overflow: hidden; display: grid; place-items: center; text-align: center; font-weight: 600; } .cardslot span { display: grid; } .cardslot:hover { border-color: var(--gold-deep); background: var(--wash); } .cardslot img { width: 100%; height: 100%; object-fit: cover; }
@media (max-width: 560px) { .f { flex-wrap: wrap; padding: 8px 0; } .f b { flex-basis: 70%; } }
</style>
