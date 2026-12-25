import { S } from './store.js';
// Without a set scale, sizes are those of the paper itself, in millimetres.
export const unitOf = () => S.measure.factor ? S.measure.unit : 'mm';
const f = () => S.measure.factor || 25.4 / 72;
const show = (n) => n.toLocaleString('en-IN', { maximumFractionDigits: n < 10 ? 2 : 1 });
export function value(type, pts) {
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (type === 'area') return (Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2) * f() ** 2;
  return pts.slice(1).reduce((s, p, i) => s + len(pts[i], p), 0) * f();
}
export const measure = (type, pts) => `${show(value(type, pts))} ${type === 'area' ? (unitOf() === 'ft' ? 'sq ft' : `${unitOf()}²`) : unitOf()}`;
