// Two copies of the same worker: one does the work, the other keeps the pages drawing meanwhile.
function start() {
  let worker, seq = 0;
  const waiting = new Map();
  let lastOpen = null;
  const boot = () => {
    worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      if ('progress' in data) { w.onProgress?.(data.progress); return; }
      waiting.delete(data.id);
      // A badly damaged file can crash the PDF engine. Start a clean one so the next job still works.
      if (data.crashed) { data.error.message = 'Something in this file crashed the PDF engine. Try “Repair the file” under Size & scan.'; const rest = [...waiting.values()]; waiting.clear(); worker.terminate(); worker = null; rest.forEach((x) => x.reject(new Error('Stopped, because the PDF engine had to restart.'))); }
      if (data.error) { const e = new Error(data.error.message); e.name = data.error.name || 'Error'; w.reject(e); } else w.resolve(data.value);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      const all = [...waiting.values()]; waiting.clear(); worker.terminate(); worker = null;
      all.forEach((w) => w.reject(new Error('The PDF engine stopped. The file may be too large for this device’s memory. Your open file is unchanged.')));
    };
  };
  return (name, args, onProgress) => new Promise((resolve, reject) => {
    if (!worker) { boot(); if (lastOpen && name !== 'view.open') { const back = ++seq; waiting.set(back, { resolve() {}, reject() {} }); worker.postMessage({ id: back, name: 'view.open', args: lastOpen }); } }
    if (name === 'view.open') lastOpen = args;
    const id = ++seq;
    waiting.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, name, args });
  });
}
const work = start(), view = start();
export const call = (name, ...args) => work(name, args);
export const callWithProgress = (onProgress, name, ...args) => work(name, args, onProgress);
export const draw = (name, ...args) => view(name, args);
