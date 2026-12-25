<script setup>
// The home screen's picture: a page being worked on by the beam. It follows the pointer when you move over it.
import { onMounted, onUnmounted, ref } from 'vue';
const el = ref(null), y = ref(56), held = ref(false);
let raf = 0, t0 = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function tick(t) { t0 ||= t; if (!held.value) { const goal = 50 - 50 * Math.cos((t - t0) / 1900 + 1.7); y.value += (goal - y.value) * 0.08; } raf = document.hidden ? 0 : requestAnimationFrame(tick); }
const wake = () => { if (!calm && !raf && !document.hidden) raf = requestAnimationFrame(tick); };
const follow = (e) => { const r = el.value.getBoundingClientRect(); held.value = true; y.value = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)); };
onMounted(() => { wake(); document.addEventListener('visibilitychange', wake); });
onUnmounted(() => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', wake); });
</script>
<template>
  <div ref="el" class="demo" aria-hidden="true" @pointermove="follow" @pointerleave="held = false">
    <div class="sheet raw"><b>Rent agreement</b><p>Tenant: Asha Verma<br>Aadhaar: 4321 8765 2109<br>Phone: 98765 43210</p><p>The monthly rent is 18,500 rupees, paid before the fifth day of each month.</p><p class="hi">किराया हर महीने देना होगा।</p><p class="sig">Signature<span /></p><em>4.2 MB</em></div>
    <div class="sheet done" :style="{ clipPath: `inset(0 0 ${100 - y}% 0)` }"><b>Rent agreement</b><p>Tenant: Asha Verma<br>Aadhaar: <u>4321 8765 2109</u><br>Phone: <u>98765 43210</u></p><p><mark>The monthly rent is 21,000 rupees,</mark> paid before the fifth day of each month.</p><p class="hi">किराया हर महीने देना होगा।</p><p class="sig">Signature<span><svg viewBox="0 0 150 46"><path d="M4 34C14 6 24 4 22 22s-12 20-6 14 16-26 22-20-8 20 0 18 12-18 18-16-4 16 4 14 10-14 16-12 0 12 8 10 12-16 20-14 6 10 40-6" /></svg></span></p><em>98 KB</em></div>
    <i class="beam" :style="{ top: `${y}%` }" />
  </div>
</template>
<style scoped>
.demo { position: relative; width: min(400px, 100%); aspect-ratio: 210 / 262; rotate: 2deg; touch-action: pan-y; }
.sheet { position: absolute; inset: 0; padding: 10% 11%; border-radius: 10px; background: #fff; color: #10141b; font-size: clamp(14px, 1.300vw, 17px); line-height: 1.5; } .raw { box-shadow: 0 30px 70px -24px #10182866; color: #6a7382; }
b { display: block; font-size: 1.700em; font-weight: 700; font-stretch: 118%; line-height: 1.1; margin-bottom: .7em; } p { margin: 0 0 .8em; }
u { background: #10141b; color: #10141b; text-decoration: none; border-radius: 2px; } mark { background: #ffd2bf; color: inherit; }
.sig { position: absolute; left: 11%; right: 11%; bottom: 7%; margin: 0; font-size: .85em; } .sig span { display: block; height: 3.200em; width: 60%; border-bottom: 1.500px solid #b9c1cd; } svg { width: 100%; height: 100%; fill: none; stroke: #1b2f8f; stroke-width: 2.600; stroke-linecap: round; }
em { position: absolute; right: 11%; bottom: 8%; font-style: normal; font-weight: 700; font-stretch: 120%; font-size: 1.500em; } .done em { color: #b23300; }
.beam { position: absolute; left: -9%; right: -9%; height: 3px; margin-top: -1px; border-radius: 2px; background: #ff5a1f; box-shadow: var(--beam); }
</style>
