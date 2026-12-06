// Akıllı silme: çok ölçekli PatchMatch tabanlı içerik duyarlı doldurma (Wexler/Barnes yaklaşımı).
// Ana iş parçacığını kilitlememek için Web Worker içinde çalışır.
self.onmessage = (e) => {
  const { id, data, w, h, mask, seed } = e.data;
  try {
    const out = inpaint(new Uint8ClampedArray(data), w, h, new Uint8Array(mask), seed || 1);
    self.postMessage({ id, data: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function holeBox(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) {
    n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { n, x0, y0, x1, y1, side: n ? Math.max(x1 - x0 + 1, y1 - y0 + 1) : 0 };
}

// 2x küçültme: yalnızca geçerli (delik olmayan) pikselleri ortalar
function down(L) {
  const w = Math.max(1, L.w >> 1), h = Math.max(1, L.h >> 1);
  const img = new Float32Array(w * h * 3), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const sx = 2 * x + dx, sy = 2 * y + dy;
      if (sx >= L.w || sy >= L.h) continue;
      const i = sy * L.w + sx;
      if (L.mask[i]) continue;
      r += L.img[i * 3]; g += L.img[i * 3 + 1]; b += L.img[i * 3 + 2]; c++;
    }
    const o = y * w + x;
    if (c) { img[o * 3] = r / c; img[o * 3 + 1] = g / c; img[o * 3 + 2] = b / c; } else mask[o] = 1;
  }
  return { w, h, img, mask };
}

// Kaba seviyede başlangıç: delik kenardan içe doğru komşu ortalamasıyla doldurulur
function onionFill(L) {
  const { w, h, img } = L;
  const known = new Uint8Array(w * h);
  let left = 0;
  for (let i = 0; i < w * h; i++) { known[i] = L.mask[i] ? 0 : 1; if (!known[i]) left++; }
  while (left > 0) {
    const fill = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (known[i]) continue;
      let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (!known[j]) continue;
        r += img[j * 3]; g += img[j * 3 + 1]; b += img[j * 3 + 2]; c++;
      }
      if (c) fill.push(i, r / c, g / c, b / c);
    }
    if (!fill.length) { for (let i = 0; i < w * h; i++) if (!known[i]) { img[i * 3] = img[i * 3 + 1] = img[i * 3 + 2] = 128; } break; }
    for (let k = 0; k < fill.length; k += 4) {
      const i = fill[k]; img[i * 3] = fill[k + 1]; img[i * 3 + 1] = fill[k + 2]; img[i * 3 + 2] = fill[k + 3]; known[i] = 1; left--;
    }
  }
}

function integral(mask, w, h) {
  const I = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += mask[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  }
  return (x0, y0, x1, y1) => I[(y1 + 1) * (w + 1) + x1 + 1] - I[y0 * (w + 1) + x1 + 1] - I[(y1 + 1) * (w + 1) + x0] + I[y0 * (w + 1) + x0];
}

function solveLevel(L, prev, rng, emIters, finest) {
  const { w, h, img, mask } = L;
  const hp = Math.min(w, h) >= 40 ? 3 : 2;
  const sumMask = integral(mask, w, h);
  const valid = new Uint8Array(w * h);
  const validList = [];
  const isTarget = new Uint8Array(w * h);
  const targets = [];
  for (let y = hp; y < h - hp; y++) for (let x = hp; x < w - hp; x++) {
    const holes = sumMask(x - hp, y - hp, x + hp, y + hp);
    const i = y * w + x;
    if (holes === 0) { valid[i] = 1; validList.push(i); } else { isTarget[i] = 1; targets.push(i); }
  }
  if (!validList.length || !targets.length) return null;
  const nn = new Int32Array(w * h).fill(-1);
  const cost = new Float32Array(w * h);
  const randValid = () => validList[(rng() * validList.length) | 0];

  // NNF başlangıcı: önceki seviyeden büyütülerek, yoksa rastgele
  for (const p of targets) {
    let q = -1;
    if (prev) {
      const x = p % w, y = (p / w) | 0;
      const px = Math.min(prev.w - 1, x >> 1), py = Math.min(prev.h - 1, y >> 1);
      const pq = prev.nn[py * prev.w + px];
      if (pq >= 0) {
        const qx = Math.min(w - 1 - hp, Math.max(hp, (pq % prev.w) * 2 + (x & 1)));
        const qy = Math.min(h - 1 - hp, Math.max(hp, ((pq / prev.w) | 0) * 2 + (y & 1)));
        const c = qy * w + qx;
        if (valid[c]) q = c;
      }
    }
    nn[p] = q >= 0 ? q : randValid();
  }

  const dist = (p, q, best) => {
    let d = 0;
    for (let dy = -hp; dy <= hp; dy++) {
      const rp = p + dy * w, rq = q + dy * w;
      for (let dx = -hp; dx <= hp; dx++) {
        const i = (rp + dx) * 3, j = (rq + dx) * 3;
        const a = img[i] - img[j], b = img[i + 1] - img[j + 1], c = img[i + 2] - img[j + 2];
        d += a * a + b * b + c * c;
      }
      if (d >= best) return d;
    }
    return d;
  };

  const maxR = Math.max(w, h);
  const acc = new Float32Array(w * h * 3), wacc = new Float32Array(w * h);
  // oylama: her delik pikseli, onu kapsayan yamaların önerdiği renklerin ağırlıklı ortalaması
  const vote = (q, uniform) => {
    let sigma2 = 1;
    if (!uniform) {
      const sample = [];
      for (let k = 0; k < targets.length; k += Math.max(1, (targets.length / 400) | 0)) sample.push(cost[targets[k]]);
      sample.sort((x, y) => x - y);
      sigma2 = Math.max(1, sample[(sample.length * q) | 0] || 1);
    }
    acc.fill(0); wacc.fill(0);
    for (const p of targets) {
      const wt = uniform ? 1 : Math.exp(-cost[p] / (2 * sigma2)) + 1e-6;
      const src = nn[p];
      for (let dy = -hp; dy <= hp; dy++) for (let dx = -hp; dx <= hp; dx++) {
        const o = dy * w + dx, t = p + o;
        if (!mask[t]) continue;
        const sI = (src + o) * 3;
        acc[t * 3] += wt * img[sI]; acc[t * 3 + 1] += wt * img[sI + 1]; acc[t * 3 + 2] += wt * img[sI + 2];
        wacc[t] += wt;
      }
    }
    for (let i = 0; i < w * h; i++) if (mask[i] && wacc[i] > 0) {
      img[i * 3] = acc[i * 3] / wacc[i]; img[i * 3 + 1] = acc[i * 3 + 1] / wacc[i]; img[i * 3 + 2] = acc[i * 3 + 2] / wacc[i];
    }
  };
  // üst seviyeden gelen eşleşme haritasıyla deliği kaynaktan yeniden kur (dokuyu korur)
  if (prev) vote(0, true);
  for (let em = 0; em < emIters; em++) {
    for (const p of targets) cost[p] = dist(p, nn[p], Infinity);
    const pmIters = em === 0 ? 4 : 2;
    for (let it = 0; it < pmIters; it++) {
      const fwd = (it & 1) === 0;
      const step = fwd ? -1 : 1;
      for (let k = 0; k < targets.length; k++) {
        const p = targets[fwd ? k : targets.length - 1 - k];
        let best = nn[p], bc = cost[p];
        // yayılım: komşunun eşleşmesini kaydırarak dene
        const a = p + step;
        if (isTarget[a]) {
          const c = nn[a] - step;
          if (c >= 0 && c < w * h && valid[c] && c !== best && ((c % w) - (nn[a] % w)) === -step) {
            const d = dist(p, c, bc); if (d < bc) { bc = d; best = c; }
          }
        }
        const bI = p + step * w;
        if (bI >= 0 && bI < w * h && isTarget[bI]) {
          const c = nn[bI] - step * w;
          if (c >= 0 && c < w * h && valid[c] && c !== best) {
            const d = dist(p, c, bc); if (d < bc) { bc = d; best = c; }
          }
        }
        // rastgele arama: azalan yarıçapla
        let bx = best % w, by = (best / w) | 0;
        for (let r = maxR; r >= 1; r >>= 1) {
          const cx = Math.min(w - 1 - hp, Math.max(hp, bx + Math.round((rng() * 2 - 1) * r)));
          const cy = Math.min(h - 1 - hp, Math.max(hp, by + Math.round((rng() * 2 - 1) * r)));
          const c = cy * w + cx;
          if (!valid[c] || c === best) continue;
          const d = dist(p, c, bc);
          if (d < bc) { bc = d; best = c; bx = cx; by = cy; }
        }
        nn[p] = best; cost[p] = bc;
      }
    }
    vote(em === emIters - 1 && finest ? 0.25 : 0.5);
  }
  if (finest) {
    // Son geçiş: ortalama ince dokuyu yumuşatır; en iyi eşleşmenin merkez pikselini kopyalayarak keskinliği koru
    for (const p of targets) cost[p] = dist(p, nn[p], Infinity);
    const snap = img.slice();
    for (const p of targets) {
      if (!mask[p]) continue;
      // komşu yamalar arasında en düşük maliyetli olanın önerdiği pikseli seç
      let bestC = Infinity, src = -1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * w + dx;
        if (!isTarget[q]) continue;
        if (cost[q] < bestC) { bestC = cost[q]; src = nn[q] - dy * w - dx; }
      }
      if (src < 0) continue;
      img[p * 3] = snap[src * 3]; img[p * 3 + 1] = snap[src * 3 + 1]; img[p * 3 + 2] = snap[src * 3 + 2];
    }
  }
  return { w, h, nn };
}

function inpaint(rgba, w, h, mask, seed) {
  const rng = makeRng(seed);
  const img = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { img[i * 3] = rgba[i * 4]; img[i * 3 + 1] = rgba[i * 4 + 1]; img[i * 3 + 2] = rgba[i * 4 + 2]; }
  const base = { w, h, img, mask };
  if (!holeBox(mask, w, h).n) return rgba;
  const levels = [base];
  while (true) {
    const L = levels[levels.length - 1];
    const hb = holeBox(L.mask, L.w, L.h);
    if (!hb.n || hb.side <= 10 || Math.min(L.w, L.h) < 48) break;
    levels.push(down(L));
  }
  const coarse = levels[levels.length - 1];
  onionFill(coarse);
  let prev = null;
  for (let li = levels.length - 1; li >= 0; li--) {
    const L = levels[li];
    if (li < levels.length - 1) {
      // bir önceki (kaba) seviyenin sonucunu deliğe büyüt (çift doğrusal)
      const C = levels[li + 1];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x;
        if (!L.mask[i]) continue;
        const fx = Math.min(C.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), fy = Math.min(C.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(C.w - 1, x0 + 1), y1 = Math.min(C.h - 1, y0 + 1);
        const tx = fx - x0, ty = fy - y0;
        for (let c = 0; c < 3; c++) {
          const v00 = C.img[(y0 * C.w + x0) * 3 + c], v10 = C.img[(y0 * C.w + x1) * 3 + c];
          const v01 = C.img[(y1 * C.w + x0) * 3 + c], v11 = C.img[(y1 * C.w + x1) * 3 + c];
          L.img[i * 3 + c] = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
        }
      }
    }
    const finest = li === 0;
    const em = li === levels.length - 1 ? 6 : finest ? 3 : 4;
    const r = solveLevel(L, prev, rng, em, finest);
    prev = r;
  }
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < w * h; i++) if (mask[i]) {
    out[i * 4] = img[i * 3]; out[i * 4 + 1] = img[i * 3 + 1]; out[i * 4 + 2] = img[i * 3 + 2]; out[i * 4 + 3] = 255;
  }
  return out;
}
