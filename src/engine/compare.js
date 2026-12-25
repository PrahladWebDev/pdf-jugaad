import { withDoc } from './pdfium.js';
import { readAll } from './text.js';

// Myers' shortest edit script over words.
function diff(a, b) {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const A = a.slice(s, ea), B = b.slice(s, eb), n = A.length, m = B.length, max = n + m, v = new Map([[1, 0]]), trace = [];
  const ops = [];
  if (max) {
    let D = -1;
    outer: for (let d = 0; d <= Math.min(max, 6000); d++) {
      trace.push(new Map(v));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) ?? 0 : (v.get(k - 1) ?? 0) + 1, y = x - k;
        while (x < n && y < m && A[x] === B[y]) { x++; y++; }
        v.set(k, x);
        if (x >= n && y >= m) { D = d; break outer; }
      }
    }
    if (D < 0) { for (let i = 0; i < n; i++) ops.push(['-', s + i]); for (let i = 0; i < m; i++) ops.push(['+', s + i]); }
    else {
      let x = n, y = m;
      for (let d = D; d > 0; d--) {
        const pv = trace[d], k = x - y, pk = k === -d || (k !== d && (pv.get(k - 1) ?? -1) < (pv.get(k + 1) ?? -1)) ? k + 1 : k - 1, px = pv.get(pk) ?? 0, py = px - pk;
        while (x > px && y > py) { x--; y--; ops.push(['=', s + x, s + y]); }
        if (x === px) { y--; ops.push(['+', s + y, s + x]); } else { x--; ops.push(['-', s + x, s + y]); }
      }
      ops.reverse();
    }
  }
  return ops;
}
export async function compare(before, after) {
  const read = (b) => withDoc(b, async (m, d) => (await readAll(m, d)).flatMap((p, i) => p.words.map((w) => ({ t: w.t, v: w.v, page: i }))));
  const [a, b] = [await read(before), await read(after)];
  if (!a.length || !b.length) throw new Error('One of the files has no readable text. Use “Read scanned text” on it first.');
  const changes = [];
  let cur = null, lastA = 0, lastB = 0;
  const end = () => { if (cur) { changes.push({ kind: cur.a.length && cur.b.length ? 'changed' : cur.a.length ? 'removed' : 'added', from: cur.a.map((w) => w.t).join(' '), to: cur.b.map((w) => w.t).join(' '), a: cur.a, b: cur.b, pageA: cur.a[0]?.page ?? cur.pa, pageB: cur.b[0]?.page ?? cur.pb }); cur = null; } };
  for (const [op, i, j] of diff(a.map((w) => w.t), b.map((w) => w.t))) {
    if (op === '=') { end(); lastA = i; lastB = j; continue; }
    cur ??= { a: [], b: [], pa: a[op === '-' ? i : Math.min(lastA, a.length - 1)]?.page ?? 0, pb: b[op === '+' ? i : Math.min(lastB, b.length - 1)]?.page ?? 0 };
    (op === '-' ? cur.a : cur.b).push(op === '-' ? a[i] : b[i]);
  }
  end();
  return { changes, words: [a.length, b.length] };
}
