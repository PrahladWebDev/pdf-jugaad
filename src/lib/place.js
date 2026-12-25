import { S, doc } from './store.js';
// Puts a new signature, picture or text in the middle of what is on screen, ready to drag.
export function putOnPage(item, w, h) {
  const p = doc.value.pages[S.page], view = document.querySelector('.scroll')?.getBoundingClientRect(), page = document.querySelectorAll('.page')[S.page]?.getBoundingClientRect();
  let y = p.h * 0.4;
  if (view && page) y = ((Math.max(view.top, page.top) + Math.min(view.bottom, page.bottom)) / 2 - page.top) / S.scale - h / 2;
  const x = Math.max(0, (p.w - w) / 2);
  y = Math.max(0, Math.min(p.h - h, y));
  S.placing.push({ id: `p${Date.now()}${S.placing.length}`, page: S.page, v: [x, y, x + w, y + h], ...item });
  if (innerWidth <= 860) S.panel = false;
}
