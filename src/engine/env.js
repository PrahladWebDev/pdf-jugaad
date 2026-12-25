// The few things that differ between the browser worker and the Node tests.
const cache = new Map();
export const env = {
  url: (name) => new URL(`${import.meta.env.BASE_URL}assets/${name}`, self.location.origin).href,
  async asset(name) {
    const res = await fetch(env.url(name));
    if (!res.ok) throw new Error(`Could not load ${name}. Check your connection and try again.`);
    return new Uint8Array(await res.arrayBuffer());
  },
  // -> { w, h, data: RGBA }
  async decode(bytes, type = '') {
    const bmp = await createImageBitmap(new Blob([bytes], { type }));
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    bmp.close();
    return { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
  },
  // scales, flattens onto white for JPEG, and encodes
  async encode({ w, h, data }, type = 'image/jpeg', quality = 0.8, scale = 1) {
    const src = new OffscreenCanvas(w, h);
    src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4), w, h), 0, 0);
    const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    const out = new OffscreenCanvas(W, H), g = out.getContext('2d');
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, W, H);
    const blob = await out.convertToBlob({ type, quality });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H };
  },
  progress() {},
};
export const asset = (name) => {
  if (!cache.has(name)) cache.set(name, env.asset(name).catch((e) => { cache.delete(name); throw e; }));
  return cache.get(name);
};
