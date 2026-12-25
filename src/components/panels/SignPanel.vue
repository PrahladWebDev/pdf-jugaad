<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { S, doc, ask, run, busy, bytes, call, download, toast, pageLabel } from '../../lib/store.js';
import { baseName, parseCsv, pick, picture, read } from '../../lib/files.js';
import { putOnPage } from '../../lib/place.js';
import ToolRow from '../ToolRow.vue';
import FoldItem from '../FoldItem.vue';
const names = computed(() => [...new Set(doc.value.fields.map((f) => f.name))]);
const put = (item, w, h) => { putOnPage(item, w, h); S.tool = 'select'; };
async function sign() { const r = await ask('signature'); if (!r) return; const w = 170; put({ bytes: r.bytes, url: r.url, sign: true }, w, (w * r.h) / r.w); }
async function text() { const r = await ask('placetext'); if (r) put({ ...r, bytes: undefined }, 240, r.size * 1.4 * Math.max(1, r.text.split('\n').length)); }
async function image() { const [f] = await pick('image/*,.heic,.heif'); if (!f) return; try { const r = await picture(f), w = 180; put({ bytes: r.bytes, url: r.url }, w, (w * r.h) / r.w); } catch (e) { toast(e.message, { bad: true }); } }
watch(() => S.wantSign, (v) => { if (v) { S.wantSign = 0; sign(); } }, { immediate: true });
const today = () => put({ text: new Date().toLocaleDateString('en-IN'), size: 12, color: '#1b2a6b' }, 80, 17);

const field = computed(() => doc.value.fields.find((f) => f.name === S.mark?.field)), fp = reactive({});
watch(field, (f) => { if (f) Object.assign(fp, { rename: f.name, tip: f.tip, required: f.required, readOnly: f.readOnly, multiline: f.multiline, max: f.max || '', options: f.options.join('\n') }); }, { immediate: true });
const saveField = () => run('form.props', { name: field.value.name, ...fp, options: ['dropdown', 'list'].includes(field.value.type) ? fp.options.split('\n').map((x) => x.trim()).filter(Boolean) : undefined }, { label: 'Field changed' });

const c = reactive({ p12: null, file: '', password: '', reason: '', place: '' });
const cert = async () => { const [f] = await pick('.p12,.pfx'); if (f) { c.p12 = await read(f); c.file = f.name; } };
const certSign = async () => { const at = S.certBox || {}; const r = await run('protect.sign', { p12: c.p12, password: c.password, reason: c.reason, place: c.place, page: at.page ?? S.page, v: at.v }, { label: 'Signed with a certificate' }); if (r) { c.password = ''; S.certBox = null; } };
const template = async () => download(`${baseName(doc.value.name)} template.csv`, await call('csv', [names.value]), 'text/csv');
const flat = ref(true);
async function many() {
  const [f] = await pick('.csv'); if (!f) return;
  await busy('Making the copies', async () => {
    const [head, ...rows] = parseCsv(await f.text()), use = head.filter((h) => names.value.includes(h.trim()));
    if (!use.length) throw new Error('No column name matches a field name. Save the template to see them.');
    if (rows.length > 500) throw new Error('Use up to 500 rows at a time.');
    const files = await call('form.mailMerge', bytes(), { rows: rows.map((r) => Object.fromEntries(use.map((h) => [h.trim(), r[head.indexOf(h)] ?? '']))), flat: flat.value, nameBy: use[0].trim() });
    download(`${baseName(doc.value.name)} copies.zip`, await call('zip', files), 'application/zip'); toast(`Made ${files.length} copies`);
  });
}
</script>
<template>
  <div class="part">
    <button class="btn go wide" @click="sign">Add your signature</button>
    <div class="chips"><button class="chip" @click="text">Text</button><button class="chip" @click="today">Today’s date</button><button class="chip" @click="image">Photo or picture</button></div>
    <form v-if="field" class="stack note" @submit.prevent="saveField"><div class="row"><h3 class="grow">Field settings</h3><button type="button" class="link" @click="S.mark = null">Close</button></div><label class="field"><span>Name</span><input v-model="fp.rename"></label><label class="field"><span>Description</span><input v-model="fp.tip"></label><label v-if="['dropdown', 'list'].includes(field.type)" class="field"><span>Choices, one per line</span><textarea v-model="fp.options" rows="3" /></label><label v-if="field.type === 'text'" class="field"><span>Most letters allowed</span><input v-model="fp.max" type="number" min="0"></label><label class="check"><input v-model="fp.required" type="checkbox">Must be filled</label><label class="check"><input v-model="fp.readOnly" type="checkbox">Cannot be changed</label><label v-if="field.type === 'text'" class="check"><input v-model="fp.multiline" type="checkbox">Several lines</label><div class="row"><button class="btn go grow">Save</button><button type="button" class="btn" @click="run('form.delete', { name: field.name }, { label: 'Field deleted' })">Delete</button></div></form>
    <template v-if="names.length"><p class="dim">This form has {{ names.length }} field{{ names.length > 1 ? 's' : '' }}. Type into them on the page.</p><div class="chips"><button class="chip" :aria-pressed="S.tool === 'fill'" @click="S.tool = 'fill'">Fill in</button><button class="chip" :aria-pressed="S.tool === 'select'" @click="S.tool = 'select'">Change fields</button><button class="chip" @click="run('form.flatten')">Make answers permanent</button><button class="chip" @click="run('form.clear')">Clear all</button></div></template>
    <template v-else><p class="dim">No form fields here yet. If the page has blank lines or boxes, let us find them.</p><button class="btn wide" @click="run('form.detect').then((r) => r && (S.tool = 'fill'))">Find the blanks</button></template>
  </div>
  <FoldItem id="fields" title="Add form fields"><div class="stack"><p class="dim">Choose a kind, then draw it on the page.</p><ToolRow :tools="[['field:text', 'Text'], ['field:checkbox', 'Tick box'], ['field:radio', 'One of many'], ['field:dropdown', 'Dropdown'], ['field:signature', 'Signature']]" label="Field kinds" /><button v-if="names.length" class="btn" @click="run('form.detect')">Find more blanks</button><button v-if="names.length" class="btn" @click="run('form.tab', { mode: 'rows' }, { label: 'Tab order set' })">Tab through in reading order</button></div></FoldItem>
  <FoldItem id="mailmerge" title="Fill many copies from a CSV"><div class="stack"><p class="dim">One filled PDF for each row. Column names must match the field names.</p><label class="check"><input v-model="flat" type="checkbox">Make answers permanent</label><button class="btn" :disabled="!names.length" @click="template">Save a template</button><button class="btn go" :disabled="!names.length" @click="many">Choose the CSV</button></div></FoldItem>
  <FoldItem id="certsign" title="Sign with a certificate"><form class="stack" @submit.prevent="certSign"><p class="dim">For a .p12 or .pfx file. USB-token certificates do not work in a browser. Do this last: any later change makes the signature invalid.</p><button type="button" class="btn" @click="cert"><span class="cut">{{ c.file || 'Choose the certificate' }}</span></button><label class="field"><span>Its password</span><input v-model="c.password" type="password" autocomplete="off"></label><label class="field"><span>Reason</span><input v-model="c.reason"></label><label class="field"><span>Place</span><input v-model="c.place"></label><button type="button" class="chip" :aria-pressed="S.tool === 'certBox'" @click="S.tool = 'certBox'">{{ S.certBox ? `Shown on page ${pageLabel(S.certBox.page)}` : 'Draw where it shows' }}</button><button class="btn go" :disabled="!c.p12">Sign</button></form></FoldItem>
</template>
