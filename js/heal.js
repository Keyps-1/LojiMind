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

// Kare çekirdekli genişletme (maske kenarlarını, gölge ve hale artıklarını da kapsamak için)
function dilate(mask, w, h, r) {
  if (r < 1) return mask;
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let cnt = 0;
    const row = y * w;
    for (let x = -r; x < w; x++) {
      if (x + r < w && mask[row + x + r]) cnt++;
      if (x - r - 1 >= 0 && mask[row + x - r - 1]) cnt--;
      if (x >= 0) tmp[row + x] = cnt > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let cnt = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h && tmp[(y + r) * w + x]) cnt++;
      if (y - r - 1 >= 0 && tmp[(y - r - 1) * w + x]) cnt--;
      if (y >= 0) out[y * w + x] = cnt > 0 ? 1 : 0;
    }
  }
  return out;
}

// Deliği çevreleyen halkadaki renk sapması düşükse (düz yüzey) true döner
function isFlatSurround(data, mask, w, h) {
  const ring = dilate(mask, w, h, Math.max(4, Math.round(Math.max(w, h) * 0.02)));
  let n = 0;
  const s1 = [0, 0, 0], s2 = [0, 0, 0];
  for (let i = 0; i < w * h; i++) {
    if (!ring[i] || mask[i]) continue;
    for (let c = 0; c < 3; c++) { const v = data[i * 4 + c]; s1[c] += v; s2[c] += v * v; }
    n++;
  }
  if (n < 20) return false;
  let sd = 0;
  for (let c = 0; c < 3; c++) sd += Math.sqrt(Math.max(0, s2[c] / n - (s1[c] / n) ** 2));
  return sd / 3 < 6;
}

const imgCache = new Map();
function loadImg(src) {
  if (!imgCache.has(src)) {
    const im = new Image();
    im.src = src;
    imgCache.set(src, im.decode().then(() => im));
    if (imgCache.size > 30) imgCache.delete(imgCache.keys().next().value);
  }
  return imgCache.get(src);
}

/**
 * Silme işlemlerini sırayla tuvale uygular (tuvali yerinde değiştirir).
 *  Fırça:  { pts: [[x,y]...] kaynak-normalize, r: yarıçap / uzun kenar, ai? }
 *  Maske:  { type: 'mask', box: [x,y,w,h] kaynak-normalize, png: dataURL, dil: genişletme / uzun kenar, ai? }
 * ai=true ise üretken YZ (MI-GAN) ile, aksi halde PatchMatch doku sentezi ile doldurulur.
 * opts.ai: YZ sarmalayıcısı; opts.onFallback: YZ başarısız olup doku yöntemine düşüldüğünde çağrılır.
 */
export async function applyRemovals(canvas, strokes, opts = {}) {
  if (!strokes || !strokes.length) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width, H = canvas.height, L = Math.max(W, H);
  for (let k = 0; k < strokes.length; k++) {
    const st = strokes[k];
    let x0, y0, x1, y1, pts, r, img;
    if (st.type === 'mask') {
      const dil = Math.max(1, Math.round((st.dil || 0) * L));
      x0 = st.box[0] * W - dil; y0 = st.box[1] * H - dil;
      x1 = (st.box[0] + st.box[2]) * W + dil; y1 = (st.box[1] + st.box[3]) * H + dil;
      img = await loadImg(st.png);
    } else {
      r = Math.max(1.5, st.r * L);
      pts = st.pts.map(([x, y]) => [x * W, y * H]);
      x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      x0 -= r; y0 -= r; x1 += r; y1 += r;
    }
    const margin = Math.max(24, Math.round(Math.max(x1 - x0, y1 - y0) * (st.ai ? 0.6 : 1.1)));
    const rx0 = Math.max(0, Math.floor(x0 - margin)), ry0 = Math.max(0, Math.floor(y0 - margin));
    const rx1 = Math.min(W, Math.ceil(x1 + margin)), ry1 = Math.min(H, Math.ceil(y1 + margin));
    const rw = rx1 - rx0, rh = ry1 - ry0;
    if (rw < 4 || rh < 4) continue;
    const region = ctx.getImageData(rx0, ry0, rw, rh);
    const mk = document.createElement('canvas');
    mk.width = rw; mk.height = rh;
    const mc = mk.getContext('2d', { willReadFrequently: true });
    mc.translate(-rx0, -ry0);
    if (st.type === 'mask') {
      mc.imageSmoothingEnabled = true;
      mc.drawImage(img, st.box[0] * W, st.box[1] * H, st.box[2] * W, st.box[3] * H);
    } else {
      mc.strokeStyle = mc.fillStyle = '#fff';
      mc.lineCap = 'round'; mc.lineJoin = 'round';
      const rr = r + 1.5; // kenar artefaktlarını önlemek için hafif genişlet
      mc.lineWidth = rr * 2;
      mc.beginPath();
      if (pts.length === 1) { mc.arc(pts[0][0], pts[0][1], rr, 0, Math.PI * 2); mc.fill(); }
      else { mc.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) mc.lineTo(x, y); mc.stroke(); }
    }
    const md = mc.getImageData(0, 0, rw, rh).data;
    let mask = new Uint8Array(rw * rh);
    let any = 0;
    const thr = st.type === 'mask' ? 127 : 30;
    for (let i = 0; i < mask.length; i++) if (md[i * 4 + 3] > thr) { mask[i] = 1; any++; }
    if (!any) continue;
    if (st.type === 'mask') mask = dilate(mask, rw, rh, Math.max(1, Math.round((st.dil || 0) * L)));
    let out = null;
    // Düz, tekdüze çevrelerde (gökyüzü, duvar) doku sentezi üretken modelden daha temiz sonuç verir
    if (st.ai && opts.ai && !isFlatSurround(region.data, mask, rw, rh)) {
      try { out = await opts.ai.inpaint(region, mask); }
      catch (e) { console.warn('YZ doldurma başarısız, doku yöntemine geçiliyor', e); opts.onFallback && opts.onFallback(e); }
    }
    if (!out) out = await runInpaint(region.data, rw, rh, mask, 7919 * (k + 1));
    ctx.putImageData(new ImageData(out, rw, rh), rx0, ry0);
    opts.onProgress && opts.onProgress(k + 1, strokes.length);
  }
  return canvas;
}

export function copyCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
