// Yapay zeka worker'ı (ES modülü): tek bir ONNX Runtime ile iki model çalıştırır
//  - SlimSAM: dokunulan nesneyi otomatik seçer (Segment Anything'in hafif sürümü, ~14 MB)
//  - MI-GAN: seçilen alanı içerik üreterek doldurur (~28 MB)
// Modeller ilk kullanımda indirilir ve tarayıcı önbelleğinde saklanır (sonra çevrimdışı çalışır).
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

const HF = 'https://huggingface.co';
const MODELS = {
  samEncoder: { url: `${HF}/Xenova/slimsam-77-uniform/resolve/main/onnx/vision_encoder_quantized.onnx`, size: 8882165, label: 'Nesne seçme modeli (1/2)' },
  samDecoder: { url: `${HF}/Xenova/slimsam-77-uniform/resolve/main/onnx/prompt_encoder_mask_decoder_quantized.onnx`, size: 4903810, label: 'Nesne seçme modeli (2/2)' },
  migan: { url: `${HF}/andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx`, size: 28079181, label: 'Doldurma modeli' },
};
const CACHE = 'lojimind-ai-models-v1';
const sessions = {};
const loading = {};

function progress(key, loaded, total) {
  self.postMessage({ type: 'progress', key, label: MODELS[key].label, loaded, total });
}

async function fetchModel(key) {
  const { url, size } = MODELS[key];
  const cache = self.caches ? await caches.open(CACHE).catch(() => null) : null;
  if (cache) {
    const hit = await cache.match(url);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model indirilemedi (${res.status})`);
  const total = Number(res.headers.get('content-length')) || size;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0, lastPost = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (loaded - lastPost > 262144) { lastPost = loaded; progress(key, loaded, total); }
  }
  const buf = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  progress(key, loaded, loaded);
  if (cache) await cache.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return buf;
}

function session(key) {
  if (sessions[key]) return Promise.resolve(sessions[key]);
  if (!loading[key]) {
    loading[key] = fetchModel(key)
      .then(buf => ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }))
      .then(s => { sessions[key] = s; return s; })
      .catch(e => { delete loading[key]; throw e; });
  }
  return loading[key];
}

/* ---------------- SAM: görüntü kodlama + nokta ile maske ---------------- */
let emb = null; // { key, w, h, image_embeddings, image_positional_embeddings }

async function encode({ key, data, width, height }) {
  if (emb && emb.key === key) return { cached: true };
  const enc = await session('samEncoder');
  // SAM ön işleme: uzun kenar 1024 (ana iş parçacığında küçültüldü), ImageNet normalizasyonu, sağ/alt dolgu
  const S = 1024;
  const px = new Float32Array(3 * S * S);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, o = y * S + x;
    for (let c = 0; c < 3; c++) px[c * S * S + o] = (data[i + c] / 255 - mean[c]) / std[c];
  }
  const out = await enc.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, S, S]) });
  emb = { key, w: width, h: height, image_embeddings: out.image_embeddings, image_positional_embeddings: out.image_positional_embeddings };
  return { cached: false };
}

async function segment({ key, points }) {
  if (!emb || emb.key !== key) throw new Error('Görüntü henüz analiz edilmedi');
  const dec = await session('samDecoder');
  const n = points.length;
  const coords = new Float32Array(n * 2), labels = new BigInt64Array(n);
  points.forEach((p, i) => { coords[i * 2] = p.x * emb.w; coords[i * 2 + 1] = p.y * emb.h; labels[i] = BigInt(p.label); });
  const out = await dec.run({
    input_points: new ort.Tensor('float32', coords, [1, 1, n, 2]),
    input_labels: new ort.Tensor('int64', labels, [1, 1, n]),
    image_embeddings: emb.image_embeddings,
    image_positional_embeddings: emb.image_positional_embeddings,
  });
  const scores = out.iou_scores.data;
  // Tek noktada en küçük maske çoğu zaman nesnenin bir parçasıdır: puanı en yüksek olanı seç
  let best = 0;
  for (let i = 1; i < 3; i++) if (scores[i] > scores[best]) best = i;
  const low = out.pred_masks.data.subarray(best * 256 * 256, (best + 1) * 256 * 256);
  // 256x256 (1024 dolgulu uzay) → w x h, çift doğrusal örnekleme, eşik 0
  const { w, h } = emb;
  const mask = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(255, Math.max(0, (y + 0.5) / 4 - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(255, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(255, Math.max(0, (x + 0.5) / 4 - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(255, x0 + 1), tx = fx - x0;
      const v = (low[y0 * 256 + x0] * (1 - tx) + low[y0 * 256 + x1] * tx) * (1 - ty) + (low[y1 * 256 + x0] * (1 - tx) + low[y1 * 256 + x1] * tx) * ty;
      if (v > 0) { mask[y * w + x] = 1; count++; }
    }
  }
  return { mask, w, h, score: scores[best], count };
}

/* ---------------- MI-GAN: üretken doldurma ---------------- */
async function inpaint({ data, w, h, mask }) {
  const s = await session('migan');
  const img = new Uint8Array(3 * w * h), mk = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    img[i] = data[i * 4]; img[w * h + i] = data[i * 4 + 1]; img[2 * w * h + i] = data[i * 4 + 2];
    mk[i] = mask[i] ? 0 : 255; // MI-GAN: 255 = korunacak, 0 = doldurulacak
  }
  const out = await s.run({ image: new ort.Tensor('uint8', img, [1, 3, h, w]), mask: new ort.Tensor('uint8', mk, [1, 1, h, w]) });
  const r = out[s.outputNames[0]].data;
  harmonize(r, data, mask, w, h);
  const res = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    // yalnızca delik piksellerini al; model dışarıdaki pikselleri de hafifçe değiştirebiliyor
    if (mask[i]) { res[i * 4] = r[i]; res[i * 4 + 1] = r[w * h + i]; res[i * 4 + 2] = r[2 * w * h + i]; }
    else { res[i * 4] = data[i * 4]; res[i * 4 + 1] = data[i * 4 + 1]; res[i * 4 + 2] = data[i * 4 + 2]; }
    res[i * 4 + 3] = 255;
  }
  return res;
}

// Ton eşleştirme: doldurulan alanın sınırındaki renk farkını (orijinal - üretilen) Laplace denklemiyle
// deliğin içine yumuşakça yayar; böylece düz yüzeylerde (gökyüzü, duvar) yama izi kalmaz.
function harmonize(r, data, mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return;
  const N = w * h;
  const f = Math.max(1, Math.ceil(Math.max(x1 - x0 + 1, y1 - y0 + 1) / 64));
  const gw = Math.ceil(w / f), gh = Math.ceil(h / f), G = gw * gh;
  const hole = new Uint8Array(G), fixed = new Uint8Array(G);
  const sum = new Float32Array(G * 3), cnt = new Float32Array(G);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    const g = ((y / f) | 0) * gw + ((x / f) | 0);
    hole[g] = 1;
    let dr = 0, dg = 0, db = 0, n = 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || mask[j]) continue;
      dr += data[j * 4] - r[i]; dg += data[j * 4 + 1] - r[N + i]; db += data[j * 4 + 2] - r[2 * N + i]; n++;
    }
    if (n) { sum[g * 3] += dr / n; sum[g * 3 + 1] += dg / n; sum[g * 3 + 2] += db / n; cnt[g]++; }
  }
  const c = new Float32Array(G * 3);
  let mr = 0, mg = 0, mb = 0, mn = 0;
  for (let g = 0; g < G; g++) if (cnt[g]) {
    fixed[g] = 1;
    c[g * 3] = sum[g * 3] / cnt[g]; c[g * 3 + 1] = sum[g * 3 + 1] / cnt[g]; c[g * 3 + 2] = sum[g * 3 + 2] / cnt[g];
    mr += c[g * 3]; mg += c[g * 3 + 1]; mb += c[g * 3 + 2]; mn++;
  }
  if (!mn) return;
  for (let g = 0; g < G; g++) if (hole[g] && !fixed[g]) { c[g * 3] = mr / mn; c[g * 3 + 1] = mg / mn; c[g * 3 + 2] = mb / mn; }
  for (let it = 0; it < 400; it++) {
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const g = gy * gw + gx;
      if (!hole[g] || fixed[g]) continue;
      let a = 0, b = 0, d = 0, n = 0;
      for (const k of [gx > 0 ? g - 1 : -1, gx < gw - 1 ? g + 1 : -1, gy > 0 ? g - gw : -1, gy < gh - 1 ? g + gw : -1]) {
        if (k < 0 || !hole[k]) continue;
        a += c[k * 3]; b += c[k * 3 + 1]; d += c[k * 3 + 2]; n++;
      }
      if (n) { c[g * 3] = a / n; c[g * 3 + 1] = b / n; c[g * 3 + 2] = d / n; }
    }
  }
  // düzeltmeyi tam çözünürlüğe taşı (komşu delik hücrelerinin çift doğrusal ağırlıklı ortalaması)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    const fx = Math.max(0, (x + 0.5) / f - 0.5), fy = Math.max(0, (y + 0.5) / f - 0.5);
    const ax = Math.min(gw - 1, fx | 0), ay = Math.min(gh - 1, fy | 0);
    const tx = fx - ax, ty = fy - ay;
    let a = 0, b = 0, d = 0, ws = 0;
    for (const [gx, gy, wt] of [[ax, ay, (1 - tx) * (1 - ty)], [ax + 1, ay, tx * (1 - ty)], [ax, ay + 1, (1 - tx) * ty], [ax + 1, ay + 1, tx * ty]]) {
      if (gx >= gw || gy >= gh) continue;
      const g = gy * gw + gx;
      if (!hole[g] || wt <= 0) continue;
      a += c[g * 3] * wt; b += c[g * 3 + 1] * wt; d += c[g * 3 + 2] * wt; ws += wt;
    }
    if (!ws) continue;
    r[i] = Math.max(0, Math.min(255, r[i] + a / ws));
    r[N + i] = Math.max(0, Math.min(255, r[N + i] + b / ws));
    r[2 * N + i] = Math.max(0, Math.min(255, r[2 * N + i] + d / ws));
  }
}

const handlers = {
  warm: async ({ models }) => { await Promise.all(models.map(session)); return {}; },
  encode, segment, inpaint,
  status: async () => {
    const cached = {};
    const cache = self.caches ? await caches.open(CACHE).catch(() => null) : null;
    for (const k of Object.keys(MODELS)) cached[k] = !!sessions[k] || !!(cache && await cache.match(MODELS[k].url));
    return { cached };
  },
};

self.onmessage = async (e) => {
  const { id, type, args } = e.data;
  try {
    const res = await handlers[type](args || {});
    const transfer = [];
    if (res && res.mask) transfer.push(res.mask.buffer);
    if (res instanceof Uint8ClampedArray) transfer.push(res.buffer);
    self.postMessage({ id, ok: true, res }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
