// qpdf rewrites a file cleanly: repairs it, drops unused objects, squeezes streams.
import createModule from '@neslinesli93/qpdf-wasm';
import { env } from './env.js';
import { load, save } from './core.js';
import { openRaw, saveRaw } from './pdfium.js';

async function once(bytes, args = []) {
  const log = [];
  const q = await createModule({
    locateFile: () => env.url('qpdf.wasm'), noInitialRun: true,
    print: (s) => log.push(s), printErr: (s) => log.push(s),
  });
  q.FS.writeFile('/in.pdf', bytes);
  let code;
  try { code = q.callMain(['/in.pdf', '--warning-exit-0', ...args, '/out.pdf']); } catch (e) { code = e?.status ?? 1; log.push(String(e)); }
  let out = null;
  try { out = new Uint8Array(q.FS.readFile('/out.pdf')); } catch { /* reported below */ }
  if (!out?.length) throw new Error(`The file could not be rewritten. ${log.filter(Boolean).pop() || `(${code})`}`);
  return out;
}
// This build of qpdf cannot repair a broken index by itself, so another reader rewrites the file first.
export async function qpdf(bytes, args) {
  const ways = [() => bytes, async () => save(await load(bytes)), async () => { const d = await openRaw(bytes); try { return saveRaw(d); } finally { d.close(); } }];
  let err;
  for (const way of ways) { try { return await once(await way(), args); } catch (e) { err ??= e; } }
  throw err;
}
// Drop everything no longer referenced, e.g. the contents of deleted pages.
export const tidy = (bytes) => qpdf(bytes, ['--object-streams=generate']);
