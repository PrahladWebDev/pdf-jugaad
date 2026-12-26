// Two coordinate systems are used everywhere:
//   pdf  - PDF user space, origin wherever the file puts it, y going up
//   view - what the reader sees: points, origin top-left, y going down, after rotation
// `info` is { box: [x0, y0, x1, y1], rot: 0 | 90 | 180 | 270 }.

export const viewSize = ({ box, rot }) => {
  const w = box[2] - box[0], h = box[3] - box[1];
  return rot % 180 ? [h, w] : [w, h];
};

export function toView({ box, rot }, [x, y]) {
  const [x0, y0, x1, y1] = box;
  if (rot === 90) return [y - y0, x - x0];
  if (rot === 180) return [x1 - x, y - y0];
  if (rot === 270) return [y1 - y, x1 - x];
  return [x - x0, y1 - y];
}

export function toPdf({ box, rot }, [x, y]) {
  const [x0, y0, x1, y1] = box;
  if (rot === 90) return [y + x0, x + y0];
  if (rot === 180) return [x1 - x, y + y0];
  if (rot === 270) return [x1 - y, y1 - x];
  return [x + x0, y1 - y];
}

export const norm = ([a, b, c, d]) => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
const rect = (fn) => (info, r) => norm([...fn(info, [r[0], r[1]]), ...fn(info, [r[2], r[3]])]);
export const rectToView = rect(toView);
export const rectToPdf = rect(toPdf);

// Matrix that lets us draw in "upright" space (view size, origin bottom-left, y up).
export function uprightMatrix({ box, rot }) {
  const [x0, y0, x1, y1] = box;
  if (rot === 90) return [0, 1, -1, 0, x1, y0];
  if (rot === 180) return [-1, 0, 0, -1, x1, y1];
  if (rot === 270) return [0, -1, 1, 0, x0, y1];
  return [1, 0, 0, 1, x0, y0];
}

export const hit = (a, b, pad = 0) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
export const inside = (a, b, pad = 0) => a[0] >= b[0] - pad && a[1] >= b[1] - pad && a[2] <= b[2] + pad && a[3] <= b[3] + pad;
export const union = (rs) => [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
export const area = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
export const overlap = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
// Words that do not sit on text the page already has.
export const newWords = (words, taken) => words.filter(({ v }) => !taken.some((r) => overlap(v, r) > Math.min(area(v), area(r)) * 0.4));
