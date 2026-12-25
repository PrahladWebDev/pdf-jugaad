<script setup>
import { computed, reactive, ref } from 'vue';
import { S, doc, run, bytes, call, busy, toast, ownerUnlock, confirm, goPage, pageLabel } from '../../lib/store.js';
import ToolRow from '../ToolRow.vue';
import FoldItem from '../FoldItem.vue';
const KINDS = ['Aadhaar number', 'PAN', 'Phone number', 'Email', 'Card number', 'IFSC code', 'UPI ID', 'GSTIN', 'Date'];
const pats = ref(['Aadhaar number', 'PAN', 'Phone number', 'Email']), words = ref(''), label = ref(''), fill = ref('#000000'), report = ref(null), covers = ref(null), hid = ref(null), what = ref([]);
const marks = computed(() => doc.value.marks.filter((m) => m.kind === 'Redact'));
async function apply() {
  if (!(await confirm('Remove this content for good?', 'Everything under the marks is deleted from the file. You can undo until you close it, but not after you save and close.', 'Remove it'))) return;
  const r = await run('redact.apply', { label: label.value, fill: fill.value });
  if (r) report.value = r;
}
const audit = () => busy('Looking under the boxes', async () => { covers.value = await call('redact.fake', bytes()); });
const look = () => busy('Looking for hidden information', async () => { hid.value = await call('protect.hidden', bytes()); what.value = hid.value.filter((h) => h.found && ['info', 'xmp', 'files', 'js', 'thumbs', 'private'].includes(h.id)).map((h) => h.id); });
const wipe = async () => { if (await run('protect.clean', { what: [...what.value] })) await look(); };
const p = reactive({ user: '', again: '', owner: '', print: true, copy: true, edit: true }), own = ref('');
function lock() {
  if (p.user !== p.again) { toast('The two passwords do not match.', { bad: true }); return; }
  if (!p.user && !p.owner) { toast('Write a password first.', { bad: true }); return; }
  if ((!p.print || !p.copy || !p.edit) && (!p.owner || p.owner === p.user)) { toast('To limit printing, copying or changes, add a different owner password.', { bad: true }); return; }
  doc.value.prot = { user: p.user, owner: p.owner, perms: { print: p.print, copy: p.copy, edit: p.edit, comment: p.edit, fill: p.edit } }; doc.value.saved = -1;
  Object.assign(p, { user: '', again: '', owner: '' }); toast('The password is added when you press Save.');
}
const unlock = () => { doc.value.prot = null; doc.value.saved = -1; toast('The password will be gone when you press Save.'); };
</script>
<template>
  <div class="part">
    <h3>Redact</h3>
    <p class="dim">Mark what should go, then apply. The words are deleted from the file, not just covered.</p>
    <ToolRow :tools="[['redactText', 'Mark text'], ['redactBox', 'Mark a box']]" label="Redact" />
    <details><summary>Find private details</summary><div class="stack"><label v-for="k in KINDS" :key="k" class="check"><input v-model="pats" type="checkbox" :value="k">{{ k }}</label><label class="field"><span>Or these words, one per line</span><textarea v-model="words" rows="2" /></label><button class="btn" @click="run('redact.find', { patterns: [...pats], find: words })">Mark all matches</button></div></details>
    <div v-if="marks.length" class="note stack"><b>{{ marks.length }} mark{{ marks.length > 1 ? 's' : '' }} waiting</b><label class="field"><span>Write on the box (optional)</span><input v-model="label" placeholder="REDACTED"></label><div class="row"><button class="btn bad grow" @click="apply">Apply redactions</button><button class="btn" @click="run('mark.delete', { refs: marks.map((m) => m.ref) }, { label: 'Marks removed' })">Clear</button></div></div>
    <div v-if="report" class="note stack tight"><b>Redacted and checked.</b><span>{{ report.areas }} area{{ report.areas > 1 ? 's' : '' }} removed. No readable text is left under the boxes.</span><span v-if="report.pictures.length">Page {{ report.pictures.join(', ') }} became a picture, because something there could not be cut out cleanly.</span><span v-if="report.elsewhere.length">Some of the removed words still appear on page {{ report.elsewhere.join(', ') }}. Mark them too if they are private.</span><span v-if="report.attachments">Attached files were not checked.</span></div>
  </div>
  <FoldItem id="password" title="Password"><div class="stack">
    <template v-if="doc.limited"><p class="note">The owner limits what can be done with this file.</p><label class="field"><span>Owner password</span><input v-model="own" type="password" autocomplete="off"></label><button class="btn go" @click="ownerUnlock(own)">Unlock editing</button></template>
    <template v-else-if="doc.prot"><p class="note">This file is saved with a password.</p><button class="btn" @click="unlock">Remove the password</button></template>
    <form v-else class="stack" @submit.prevent="lock"><label class="field"><span>Password to open it</span><input v-model="p.user" type="password" autocomplete="new-password"></label><label class="field"><span>Same password again</span><input v-model="p.again" type="password" autocomplete="new-password"></label><details><summary>Limit what others can do</summary><div class="stack"><label class="check"><input v-model="p.print" type="checkbox">Allow printing</label><label class="check"><input v-model="p.copy" type="checkbox">Allow copying text</label><label class="check"><input v-model="p.edit" type="checkbox">Allow changes</label><label class="field"><span>Owner password</span><input v-model="p.owner" type="password" autocomplete="new-password"></label><p class="dim">PDF apps are asked to respect these limits, but not all of them do.</p></div></details><button class="btn go">Add the password</button><p class="dim">Strong AES-256 lock. If you forget the password, nobody can open the file.</p></form>
  </div></FoldItem>
  <FoldItem id="hidden" title="Hidden information"><div class="stack"><button class="btn" @click="look">See what is hidden</button><template v-if="hid"><p v-if="!hid.some((h) => h.found)" class="note">Nothing hidden was found.</p><label v-for="h in hid.filter((x) => x.found)" :key="h.id" class="check top"><input v-model="what" type="checkbox" :value="h.id" :disabled="h.id === 'layers'"><span><b>{{ h.title }}</b><br><span class="dim wrapany">{{ h.detail }}</span></span></label><button v-if="hid.some((h) => h.found)" class="btn go" :disabled="!what.length" @click="wipe">Remove the ticked items</button></template></div></FoldItem>
  <FoldItem id="covers" title="Find fake redactions"><div class="stack"><p class="dim">A black box drawn over text hides it from view, but the words can still be copied. This finds them.</p><button class="btn" @click="audit">Check this file</button><template v-if="covers"><p v-if="!covers.length" class="note">No covered text was found.</p><template v-else><ul class="list"><li v-for="(c, i) in covers" :key="i"><button class="hiddenline" @click="goPage(c.page, c.v)">Page {{ pageLabel(c.page) }}: {{ c.text }}</button></li></ul><button class="btn go" @click="run('redact.covers', {}, { label: 'Covered text marked' }); covers = null">Mark them for redaction</button></template></template></div></FoldItem>
</template>
<style scoped>summary { cursor: pointer; font-weight: 600; min-height: 36px; padding: 5px 0; } .top { align-items: start; padding: 4px 0; } .wrapany { overflow-wrap: anywhere; } .hiddenline { padding: 8px 0; }</style>
