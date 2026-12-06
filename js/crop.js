// Kırpma katmanı: tutamaçlarla kırpma dikdörtgeni, en-boy oranı kilidi, 90° döndürme.
import { orientedSize } from './renderer.js';

const MIN = 0.05;

function ratioOf(key, ow, oh) {
  if (key === 'free') return null;
  if (key === 'orig') return ow / oh;
  const [a, b] = key.split(':').map(Number);
  return a / b;
}

export function createCrop(ed) {
  const overlay = document.getElementById('cropOverlay');
  const box = document.getElementById('cropBox');
  const canvas = document.getElementById('glCanvas');

  const dims = () => orientedSize(ed.renderer.srcW, ed.renderer.srcH, ed.s.geo.rot);
  // normalize koordinatlarda en/boy oranı (w_n / h_n)
  const normRatio = () => {
    const [ow, oh] = dims();
    const r = ratioOf(ed.s.geo.aspect || 'free', ow, oh);
    return r ? r * oh / ow : null;
  };

  function layout() {
    if (overlay.classList.contains('hidden')) return;
    const L = canvas.offsetLeft, T = canvas.offsetTop, W = canvas.offsetWidth, H = canvas.offsetHeight;
    Object.assign(overlay.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
    const c = ed.s.geo.crop;
    Object.assign(box.style, { left: c.x * W + 'px', top: c.y * H + 'px', width: c.w * W + 'px', height: c.h * H + 'px' });
  }

  function fitAspect() {
    const rn = normRatio();
    const c = ed.s.geo.crop;
    if (!rn) return;
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    let w = 1, h = w / rn;
    if (h > 1) { h = 1; w = rn; }
    // mevcut merkezi koru, sınırlar içinde tut
    const x = Math.min(1 - w, Math.max(0, cx - w / 2));
    const y = Math.min(1 - h, Math.max(0, cy - h / 2));
    ed.s.geo.crop = { x, y, w, h };
  }

  function setAspect(key) {
    ed.s.geo.aspect = key;
    if (key === 'free') return layout();
    ed.s.geo.crop = { x: 0, y: 0, w: 1, h: 1 };
    fitAspect();
    ed.update();
    layout();
  }

  function rotate90() {
    const g = ed.s.geo;
    const oneFlip = g.flipH !== g.flipV;
    g.rot = (g.rot + (oneFlip ? 3 : 1)) % 4;
    // en-boy oranını yönle birlikte çevir
    if (g.aspect && g.aspect.includes(':')) { const [a, b] = g.aspect.split(':'); g.aspect = `${b}:${a}`; }
    g.crop = { x: 0, y: 0, w: 1, h: 1 };
    fitAspect();
    // maskeleri de saat yönünde döndür
    for (const m of ed.s.masks) {
      if (m.type === 'radial') { const [cx, cy, rx, ry] = m.a; m.a = [1 - cy, cx, ry, rx]; }
      else { const [x1, y1, x2, y2] = m.a; m.a = [1 - y1, x1, 1 - y2, x2]; }
    }
    ed.update();
    requestAnimationFrame(layout);
    ed.refreshPanel();
  }

  function flip(axis) {
    const g = ed.s.geo;
    if (axis === 'h') g.flipH = !g.flipH; else g.flipV = !g.flipV;
    const c = g.crop;
    if (axis === 'h') c.x = 1 - c.x - c.w; else c.y = 1 - c.y - c.h;
    for (const m of ed.s.masks) {
      const a = m.a;
      if (axis === 'h') { a[0] = 1 - a[0]; if (m.type === 'linear') a[2] = 1 - a[2]; }
      else { a[1] = 1 - a[1]; if (m.type === 'linear') a[3] = 1 - a[3]; }
    }
    ed.update();
    layout();
  }

  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    box.setPointerCapture(e.pointerId);
    drag = { h: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, start: { ...ed.s.geo.crop } };
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const W = canvas.offsetWidth, H = canvas.offsetHeight;
    const dx = (e.clientX - drag.x) / W, dy = (e.clientY - drag.y) / H;
    const s = drag.start;
    let { x, y, w, h } = s;
    const rn = normRatio();
    const hd = drag.h;
    if (hd === 'move') {
      x = Math.min(1 - w, Math.max(0, s.x + dx));
      y = Math.min(1 - h, Math.max(0, s.y + dy));
    } else {
      let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
      if (hd.includes('w')) x0 = Math.min(x1 - MIN, Math.max(0, s.x + dx));
      if (hd.includes('e')) x1 = Math.max(x0 + MIN, Math.min(1, s.x + s.w + dx));
      if (hd.includes('n')) y0 = Math.min(y1 - MIN, Math.max(0, s.y + dy));
      if (hd.includes('s')) y1 = Math.max(y0 + MIN, Math.min(1, s.y + s.h + dy));
      x = x0; y = y0; w = x1 - x0; h = y1 - y0;
      if (rn) {
        if (hd.length === 2) {
          // köşe: genişliği esas al, karşı köşeyi sabit tut
          let nw = w, nh = nw / rn;
          const maxH = hd.includes('n') ? s.y + s.h : 1 - s.y;
          const maxW = hd.includes('w') ? s.x + s.w : 1 - s.x;
          if (nh > maxH) { nh = maxH; nw = nh * rn; }
          if (nw > maxW) { nw = maxW; nh = nw / rn; }
          nw = Math.max(nw, MIN); nh = nw / rn;
          w = nw; h = nh;
          x = hd.includes('w') ? s.x + s.w - w : s.x;
          y = hd.includes('n') ? s.y + s.h - h : s.y;
        } else if (hd === 'e' || hd === 'w') {
          const cy = s.y + s.h / 2;
          h = w / rn;
          const maxH = 2 * Math.min(cy, 1 - cy);
          if (h > maxH) { h = maxH; const nw = h * rn; if (hd === 'w') x = x + w - nw; w = nw; }
          y = cy - h / 2;
        } else {
          const cx = s.x + s.w / 2;
          w = h * rn;
          const maxW = 2 * Math.min(cx, 1 - cx);
          if (w > maxW) { w = maxW; const nh = w / rn; if (hd === 'n') y = y + h - nh; h = nh; }
          x = cx - w / 2;
        }
      }
    }
    ed.s.geo.crop = { x, y, w, h };
    layout();
  });
  const end = () => { if (drag) { drag = null; ed.commit(); } };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);

  return {
    show(on) { overlay.classList.toggle('hidden', !on); if (on) requestAnimationFrame(layout); },
    layout, setAspect, rotate90, flip,
  };
}
