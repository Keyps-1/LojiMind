// Akıllı silme: fırça darbelerini kaynak koordinatlarına çevirir ve doldurmayı worker'a yaptırır.
import { orientedSize, straightenScale } from './renderer.js';

let worker = null, reqId = 0;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./inpaint-worker.js', import.meta.url));
    worker.onmessage = (e) => {
      const { id, data, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (error) p.rej(new Error(error)); else p.res(new Uint8ClampedArray(data));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.rej(new Error(e.message || 'Worker hatası'));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

function runInpaint(data, w, h, mask, seed) {
  return new Promise((res, rej) => {
    const id = ++reqId;
    pending.set(id, { res, rej });
    getWorker().postMessage({ id, data: data.buffer, w, h, mask: mask.buffer, seed }, [data.buffer, mask.buffer]);
  });
}

/**
 * Ekrandaki (kırpılmış, düzeltilmiş, döndürülmüş) çıktı koordinatını (u,v ∈ 0..1)
 * kaynak görüntünün normalize koordinatına çevirir. Shader'daki eşlemenin aynısıdır.
 */
export function displayToSource(u, v, s, srcW, srcH) {
  const g = s.geo;
  const [ow, oh] = orientedSize(srcW, srcH, g.rot);
  const ox = g.crop.x + u * g.crop.w, oy = g.crop.y + v * g.crop.h;
  const dx = (ox - 0.5) * ow, dy = (oy - 0.5) * oh;
  const a = g.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  const sc = straightenScale(ow, oh, g.angle);
  let x = (ca * dx + sa * dy) / sc / ow + 0.5;
  let y = (-sa * dx + ca * dy) / sc / oh + 0.5;
  if (g.flipH) x = 1 - x;
  if (g.flipV) y = 1 - y;
  let sx = x, sy = y;
  if (g.rot === 1) { sx = y; sy = 1 - x; }
  else if (g.rot === 2) { sx = 1 - x; sy = 1 - y; }
  else if (g.rot === 3) { sx = 1 - y; sy = x; }
  return [sx, sy, sc];
}

/**
 * Silme darbelerini sırayla tuvale uygular (tuvali yerinde değiştirir).
 * stroke: { pts: [[x,y]...] kaynak-normalize, r: yarıçap / uzun kenar }
 */
export async function applyRemovals(canvas, strokes, onProgress) {
  if (!strokes || !strokes.length) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width, H = canvas.height, L = Math.max(W, H);
  for (let k = 0; k < strokes.length; k++) {
    const st = strokes[k];
    const r = Math.max(1.5, st.r * L);
    const pts = st.pts.map(([x, y]) => [x * W, y * H]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 -= r; y0 -= r; x1 += r; y1 += r;
    const margin = Math.max(24, Math.round(Math.max(x1 - x0, y1 - y0) * 1.1));
    const rx0 = Math.max(0, Math.floor(x0 - margin)), ry0 = Math.max(0, Math.floor(y0 - margin));
    const rx1 = Math.min(W, Math.ceil(x1 + margin)), ry1 = Math.min(H, Math.ceil(y1 + margin));
    const rw = rx1 - rx0, rh = ry1 - ry0;
    if (rw < 4 || rh < 4) continue;
    const img = ctx.getImageData(rx0, ry0, rw, rh);
    const mk = document.createElement('canvas');
    mk.width = rw; mk.height = rh;
    const mc = mk.getContext('2d', { willReadFrequently: true });
    mc.translate(-rx0, -ry0);
    mc.strokeStyle = mc.fillStyle = '#fff';
    mc.lineCap = 'round'; mc.lineJoin = 'round';
    const rr = r + 1.5; // kenar artefaktlarını önlemek için hafif genişlet
    mc.lineWidth = rr * 2;
    mc.beginPath();
    if (pts.length === 1) { mc.arc(pts[0][0], pts[0][1], rr, 0, Math.PI * 2); mc.fill(); }
    else { mc.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) mc.lineTo(x, y); mc.stroke(); }
    const md = mc.getImageData(0, 0, rw, rh).data;
    const mask = new Uint8Array(rw * rh);
    let any = 0;
    for (let i = 0; i < mask.length; i++) if (md[i * 4 + 3] > 30) { mask[i] = 1; any++; }
    if (!any) continue;
    const out = await runInpaint(img.data, rw, rh, mask, 7919 * (k + 1));
    ctx.putImageData(new ImageData(out, rw, rh), rx0, ry0);
    onProgress && onProgress(k + 1, strokes.length);
  }
  return canvas;
}

export function copyCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
