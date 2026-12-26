<script setup>
import { computed, ref } from 'vue';
import ScanDemo from './ScanDemo.vue';
import { S, openDialog, openFiles, openBytes, ask, busy, call } from '../lib/store.js';
import { pick, PDF, prefs } from '../lib/files.js';
import { PhArrowRight, PhFolderOpen, PhLockSimple, PhMagnifyingGlass, PhMoon, PhSun } from '@phosphor-icons/vue';

const on = (task, tool, extra) => async () => { const f = await pick(PDF); if (!f.length) return; await openFiles(f, { task }); if (extra) S.tool = extra; S.openTool = tool || null; S.panel = true; };
const jobs = [
  ['Most used', [
    ['Join PDFs', 'Put several files into one', () => ask('merge')],
    ['Make it under 100 KB', 'Or 200, 500, any size a form asks for', on('size', 'doc.compressTo')],
    ['Sign a PDF', 'Draw, type or use a photo of your signature', on('sign')],
    ['Photos to PDF', 'JPG, PNG and iPhone photos', () => ask('images')],
    ['ID card on one page', 'Front and back, real size, ready to print', () => ask('idcard')],
  ]],
  ['Change a file', [
    ['Edit text', 'In English or Hindi', on('edit', null, 'editText')],
    ['Split or delete pages', '', on('pages')],
    ['Fill a form', '', on('sign', null, 'fill')],
    ['Add page numbers or a watermark', '', on('stamp')],
    ['Write a new PDF', '', () => ask('newtext')],
  ]],
  ['Convert and protect', [
    ['PDF to Word, Excel or JPG', '', on('convert')],
    ['Copy text from a scan or picture', 'Hindi and English', on('size', 'ocr')],
    ['Black out private details', 'Aadhaar, PAN, phone numbers', on('protect')],
    ['Add or remove a password', '', on('protect', 'password')],
    ['Compare two versions', '', on('compare')],
  ]],
];
const sample = () => busy('Opening the sample', async () => {
  const text = '# Rent agreement\n\nThis agreement is made between Asha Verma, the tenant, and Ravi Kumar, the owner, for the flat at 14 Station Road, Bareilly.\n\nकिरायेदार का नाम: आशा वर्मा\n\n## Payments\n\nThe monthly rent is 18500 rupees. It is paid before the fifth day of each month by bank transfer or UPI.\n\nPAN: ABCDE1234F\nPhone: 98765 43210\nEmail: asha@example.com\n\n## House rules\n\n- The tenant keeps the flat clean.\n- Two months of notice are needed to leave.\n- Repairs over 2000 rupees are paid by the owner.\n\n## Signatures\n\nTenant: ______________________________\n\nOwner: ______________________________\n\nDate: ____________________';
  await openBytes('Sample rent agreement.pdf', await call('new.text', { text, title: 'Sample rent agreement' }));
});
const q = ref('');
const WORDS = { 'Join PDFs': 'merge combine', 'Make it under 100 KB': 'compress reduce size small', 'Photos to PDF': 'image jpg convert', 'ID card on one page': 'aadhaar pan print', 'Split or delete pages': 'rotate reorder extract', 'Copy text from a scan or picture': 'ocr read image photo', 'Black out private details': 'redact hide', 'Add or remove a password': 'lock unlock protect encrypt', 'PDF to Word, Excel or JPG': 'convert export powerpoint', 'Compare two versions': 'difference', 'Sign a PDF': 'signature esign' };
const shown = computed(() => { const w = q.value.toLowerCase().split(/\s+/).filter(Boolean); return jobs.map(([t, l]) => [t, l.filter(([n, note]) => w.every((k) => `${n} ${note} ${WORDS[n] || ''}`.toLowerCase().includes(k)))]).filter(([, l]) => l.length); });
const first = () => { if (q.value.trim()) shown.value[0]?.[1][0]?.[2](); };
const theme = () => { prefs.theme = document.documentElement.hasAttribute('data-dark') ? 'light' : 'dark'; };
</script>

<template>
  <div class="home">
    <header class="bar"><span class="logo">PDF Jugaad</span><button class="icon" aria-label="Switch between light and dark" @click="theme"><PhMoon v-if="prefs.theme !== 'dark'" :size="22" /><PhSun v-else :size="22" /></button></header>
    <section class="hero">
      <div>
        <h1>Any PDF job, done on your device</h1>
        <p class="say">Edit, sign, shrink and protect PDFs in English and Hindi. Nothing is uploaded.</p>
        <div class="row wrap cta"><button class="open" @click="openDialog()"><PhFolderOpen :size="24" weight="bold" /> Open a PDF</button><button class="try" @click="sample">Try a sample</button></div>
        <p class="safe"><PhLockSimple :size="18" weight="bold" /> You can also drop files anywhere on this page.</p>
      </div>
      <ScanDemo class="pic" />
    </section>
    <main>
      <form class="ask" role="search" @submit.prevent="first"><PhMagnifyingGlass :size="24" /><input v-model="q" type="search" placeholder="What do you need to do?" aria-label="Find a job"></form>
      <div class="jobs">
        <section v-for="[title, list] in shown" :key="title"><h2>{{ title }}</h2><ul><li v-for="[name, note, go] in list" :key="name"><button @click="go"><span><b>{{ name }}</b><small v-if="note">{{ note }}</small></span><PhArrowRight :size="20" /></button></li></ul></section>
        <p v-if="!shown.length" class="none">No job matches that. Open your PDF to see every tool.</p>
      </div>
    </main>
    <footer class="dim">Built by <a class="link" href="https://prahladsingh.in" target="_blank" rel="noopener">Prahlad Singh</a> with open-source software. <a class="link" href="/licences.txt" target="_blank">Licences</a></footer>
  </div>
</template>

<style scoped>
.home { height: 100%; overflow: hidden auto; --edge: clamp(20px, 6vw, 104px); }
.bar { display: flex; justify-content: space-between; align-items: center; padding: 18px var(--edge) 0; } .logo { font: 750 21px var(--sign); font-stretch: 122%; letter-spacing: -.02em; }
.hero { display: grid; grid-template-columns: minmax(0, 1.250fr) minmax(280px, 1fr); gap: clamp(28px, 6vw, 96px); align-items: center; padding: clamp(20px, 3vw, 36px) var(--edge) clamp(44px, 6vw, 76px); max-width: 1500px; margin: auto; } .pic { justify-self: center; }
h1 { font: 750 clamp(40px, 5.900vw, 88px)/.98 var(--sign); font-stretch: 125%; letter-spacing: -.035em; text-wrap: balance; }
.say { margin-top: 22px; max-width: 34ch; font-size: clamp(18px, 1.700vw, 23px); line-height: 1.38; color: var(--soft); }
.cta { margin-top: 30px; gap: 12px 24px; } .open { display: inline-flex; align-items: center; gap: 11px; min-height: 60px; padding: 8px 30px; border-radius: 20px; background: var(--gold); color: var(--on-gold); font-size: 20px; font-weight: 650; transition: background .15s, transform .1s; } .open:hover { background: #ff7440; } .open:active { transform: scale(.98); }
.try { min-height: 48px; font-weight: 600; font-size: 18px; text-decoration: underline; text-decoration-color: var(--gold); text-decoration-thickness: 2px; text-underline-offset: 6px; }
.safe { display: flex; gap: 8px; margin-top: 24px; color: var(--soft); } .safe svg { flex: none; margin-top: 1px; }
main { margin: 0 10px; padding: clamp(24px, 4vw, 48px) calc(var(--edge) - 10px) clamp(28px, 4vw, 52px); border-radius: 34px; background: var(--card); box-shadow: var(--shadow); }
.ask { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid var(--ink); } .ask:focus-within { border-color: var(--gold); } .ask input { border: 0; background: none; padding: 0; min-height: 62px; font-size: clamp(21px, 2.400vw, 30px); font-weight: 500; } .ask input:focus-visible { outline: none; } .ask input::placeholder { color: var(--soft); opacity: 1; }
.jobs { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(290px, 100%), 1fr)); gap: 34px clamp(24px, 4vw, 56px); margin-top: 34px; } .jobs h2 { margin-bottom: 8px; } ul { list-style: none; margin: 0 -14px; padding: 0; }
.jobs button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 60px; padding: 8px 14px; border-radius: 15px; transition: background .12s; } .jobs button b { display: block; font-size: 18px; font-weight: 600; line-height: 1.25; } small { font-size: 15px; color: var(--soft); line-height: 1.3; } .jobs svg { flex: none; opacity: .35; transition: translate .15s; } .jobs button:hover { background: var(--gold); color: var(--on-gold); } .jobs button:hover small { color: inherit; } .jobs button:hover svg { opacity: 1; translate: 3px; }
.none { padding: 20px 0; } footer { padding: 26px; text-align: center; }
@media (max-width: 800px) { .hero { grid-template-columns: minmax(0, 1fr); } .pic { width: min(320px, 86%); } main { border-radius: 26px; } }
</style>
