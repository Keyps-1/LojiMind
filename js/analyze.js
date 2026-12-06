// Görüntü analizi: istatistiklerden fotoğrafa özel düzeltme ve görünüm önerileri üretir.

const BAND_NAMES = ['Kırmızı', 'Turuncu', 'Sarı', 'Yeşil', 'Camgöbeği', 'Mavi', 'Mor', 'Macenta'];
// bant indeksleri: 0 kırmızı, 1 turuncu, 2 sarı, 3 yeşil, 4 camgöbeği, 5 mavi, 6 mor, 7 macenta
function bandOf(h) {
  if (h < 15 || h >= 345) return 0;
  if (h < 45) return 1;
  if (h < 75) return 2;
  if (h < 155) return 3;
  if (h < 200) return 4;
  if (h < 260) return 5;
  if (h < 295) return 6;
  return 7;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lin = (v) => Math.pow(v, 2.2);
const pct = (v) => Math.round(v * 100);

export function analyzeImage(imgData) {
  const d = imgData.data, W = imgData.width, H = imgData.height;
  const hist = new Uint32Array(256);
  const bands = new Float64Array(8);
  let n = 0, sum = 0, sum2 = 0, satSum = 0;
  let clipHi = 0, clipLo = 0, skin = 0, skyTop = 0, topN = 0;
  let nr = 0, ng = 0, nb = 0, nn = 0; // yaklaşık nötr piksellerin ortalaması (beyaz dengesi)
  let detail = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    hist[Math.round(L * 255)]++;
    n++; sum += L; sum2 += L * L;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    const sat = mx > 0 ? c / mx : 0;
    satSum += sat;
    if (mx >= 0.985) clipHi++;
    if (L <= 0.02) clipLo++;
    if (y < H / 3) topN++;
    if (c > 0.04) {
      let h;
      if (mx === r) h = ((g - b) / c) % 6; else if (mx === g) h = (b - r) / c + 2; else h = (r - g) / c + 4;
      h = (h * 60 + 360) % 360;
      if (sat > 0.18 && L > 0.08) {
        const bi = bandOf(h);
        bands[bi]++;
        if ((bi === 4 || bi === 5) && y < H / 3 && L > 0.3) skyTop++;
      }
      if (h > 5 && h < 45 && sat > 0.18 && sat < 0.65 && L > 0.25 && L < 0.9) skin++;
    }
    if (sat < 0.3 && L > 0.15 && L < 0.92) { nr += r; ng += g; nb += b; nn++; }
    if (x > 0 && y > 0) {
      const j = i - 4, k = i - W * 4;
      const Lx = 0.2126 * d[j] / 255 + 0.7152 * d[j + 1] / 255 + 0.0722 * d[j + 2] / 255;
      const Ly = 0.2126 * d[k] / 255 + 0.7152 * d[k + 1] / 255 + 0.0722 * d[k + 2] / 255;
      detail += Math.abs(L - Lx) + Math.abs(L - Ly);
    }
  }
  const P = (p) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * p) return i / 255; } return 1; };
  const mean = sum / n;
  const st = {
    mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)),
    p1: P(0.01), p5: P(0.05), p50: P(0.5), p95: P(0.95), p99: P(0.99),
    clipHi: clipHi / n, clipLo: clipLo / n, sat: satSum / n,
    bands: [...bands].map(v => v / n), skin: skin / n, sky: topN ? skyTop / topN : 0,
    detail: detail / n,
  };
  st.green = st.bands[3] + st.bands[2] * 0.3;
  if (nn > n * 0.05) {
    const m = (nr + ng + nb) / 3 / nn;
    st.castT = (nb - nr) / nn / Math.max(0.05, m);              // + ise soğuk (mavi) kayma
    st.castG = (ng - (nr + nb) / 2) / nn / Math.max(0.05, m);  // + ise yeşil kayma
  } else { st.castT = 0; st.castG = 0; }
  st.warmth = (st.bands[0] + st.bands[1] + st.bands[2]) - (st.bands[4] + st.bands[5]);
  st.lowLight = st.mean < 0.22;
  st.hdr = (st.clipHi > 0.01 && st.p5 < 0.06) || st.std > 0.3;
  st.hazy = st.p1 > 0.1 && st.std < 0.2;
  st.portrait = st.skin > 0.06;

  return { stats: st, insights: insights(st), fixes: fixes(st), looks: looks(st) };
}

function insights(st) {
  const out = [];
  const bright = st.mean < 0.3 ? ['Karanlık', 'warn'] : st.mean > 0.65 ? ['Çok parlak', 'warn'] : ['Dengeli', 'ok'];
  out.push({ label: 'Parlaklık', value: `${bright[0]} (%${pct(st.mean)})`, tone: bright[1] });
  const con = st.std < 0.16 ? ['Düşük – görüntü düz', 'warn'] : st.std > 0.3 ? ['Çok yüksek', 'warn'] : ['Normal', 'ok'];
  out.push({ label: 'Kontrast', value: con[0], tone: con[1] });
  if (st.clipHi > 0.004) out.push({ label: 'Patlamış vurgular', value: `%${(st.clipHi * 100).toFixed(1)} alan`, tone: 'warn' });
  if (st.clipLo > 0.01) out.push({ label: 'Gömülmüş gölgeler', value: `%${(st.clipLo * 100).toFixed(1)} alan`, tone: 'warn' });
  let wb = 'Nötr', wbTone = 'ok';
  if (st.castT > 0.06) { wb = 'Soğuk / mavi kayma'; wbTone = 'warn'; }
  else if (st.castT < -0.08) { wb = 'Sıcak / sarı kayma'; wbTone = 'warn'; }
  if (st.castG > 0.04) { wb += ', yeşil kayma'; wbTone = 'warn'; }
  else if (st.castG < -0.05) { wb += ', macenta kayma'; wbTone = 'warn'; }
  out.push({ label: 'Beyaz dengesi', value: wb.replace(/^Nötr, /, ''), tone: wbTone });
  const sat = st.sat < 0.2 ? ['Soluk', 'warn'] : st.sat > 0.5 ? ['Çok yoğun', 'info'] : ['Normal', 'ok'];
  out.push({ label: 'Doygunluk', value: sat[0], tone: sat[1] });
  const top = st.bands.map((v, i) => [v, i]).filter(([v]) => v > 0.06).sort((a, b) => b[0] - a[0]).slice(0, 3);
  if (top.length) out.push({ label: 'Baskın renkler', value: top.map(([, i]) => BAND_NAMES[i]).join(', '), tone: 'info', swatches: top.map(([, i]) => i) });
  const tags = [];
  if (st.sky > 0.25) tags.push('Gökyüzü');
  if (st.green > 0.15) tags.push('Doğa / bitki');
  if (st.portrait) tags.push('Ten / portre');
  if (st.lowLight) tags.push('Düşük ışık');
  if (st.hazy) tags.push('Puslu');
  if (st.hdr) tags.push('Yüksek dinamik aralık');
  if (tags.length) out.push({ label: 'Algılanan sahne', value: tags.join(' · '), tone: 'info' });
  return out;
}

// Hızlı düzeltmeler: { key, label, value, reason }
function fixes(st) {
  const f = [];
  const add = (key, label, value, reason, unit = '') => f.push({ key, label, value, reason, unit });
  const e = clamp(Math.log2(lin(0.46) / Math.max(1e-4, lin(st.p50 * 0.5 + st.mean * 0.5))) * 0.65, -2, 2);
  if (Math.abs(e) >= 0.12) add('exposure', 'Pozlama', Math.round(e * 100) / 100, e > 0 ? 'Fotoğraf olması gerekenden karanlık' : 'Fotoğraf olması gerekenden parlak', ' EV');
  if (st.std < 0.16) add('contrast', 'Kontrast', Math.round(Math.min(35, (0.22 - st.std) * 300)), 'Tonlar dar bir aralıkta, görüntü düz görünüyor');
  else if (st.std > 0.31) add('contrast', 'Kontrast', -Math.round(Math.min(25, (st.std - 0.28) * 150)), 'Kontrast sert, ayrıntılar kayboluyor');
  if (st.clipHi > 0.004 || st.p99 > 0.97) add('highlights', 'Vurgular', -Math.round(clamp(30 + st.clipHi * 1500, 30, 80)), 'Parlak alanlarda ayrıntı kurtarılabilir');
  if (st.clipLo > 0.01 || st.p5 < 0.05) add('shadows', 'Gölgeler', Math.round(clamp(25 + st.clipLo * 800, 25, 70)), 'Koyu alanlarda gizli ayrıntı var');
  if (st.p99 < 0.88 && st.clipHi < 0.001) add('whites', 'Beyazlar', Math.round(Math.min(40, (0.95 - st.p99) * 160)), 'En parlak nokta tam beyaza ulaşmıyor');
  if (st.p1 > 0.07) add('blacks', 'Siyahlar', -Math.round(Math.min(40, st.p1 * 220)), 'Siyahlar gri kalıyor');
  if (Math.abs(st.castT) > 0.06) add('temp', 'Sıcaklık', Math.round(clamp(st.castT * 90, -30, 30)), st.castT > 0 ? 'Nötr tonlarda mavi kayma var' : 'Nötr tonlarda sarı/turuncu kayma var');
  if (Math.abs(st.castG) > 0.04) add('tint', 'Renk tonu', Math.round(clamp(st.castG * 120, -25, 25)), st.castG > 0 ? 'Nötr tonlarda yeşil kayma var' : 'Nötr tonlarda macenta kayma var');
  if (st.sat < 0.28) add('vibrance', 'Canlılık', Math.round(Math.min(35, (0.38 - st.sat) * 120)), 'Renkler soluk');
  if (st.hazy) add('dehaze', 'Puslanmayı gider', Math.round(Math.min(30, st.p1 * 150)), 'Görüntüde pus / sis etkisi var');
  if (st.detail < 0.035 && !st.portrait) add('clarity', 'Netlik', 12, 'Ayrıntı ve doku zayıf');
  if (st.lowLight) add('noise', 'Gürültü azaltma', 25, 'Düşük ışıkta gürültü artar', '');
  return f;
}

function hsl(map) { const a = Array(8).fill(null); for (const [k, v] of Object.entries(map)) a[k] = v; return a; }

function looks(st) {
  const base = {};
  for (const fx of fixes(st)) base[fx.key] = fx.value;
  const B = (k) => base[k] || 0;
  const L = [];
  const push = (score, name, desc, s) => L.push({ score, name, desc, s: { ...base, ...s } });

  push(1000, 'Dengeli', 'Pozlama, kontrast ve beyaz dengesi bu fotoğrafa göre düzeltilir.', {});
  if (st.sky > 0.2) push(80 + st.sky * 40, 'Dramatik gökyüzü', 'Gökyüzünü koyulaştırıp bulut ayrıntısını ortaya çıkarır.', {
    highlights: Math.min(B('highlights'), -55), dehaze: Math.max(B('dehaze'), 15), clarity: 10,
    hsl: hsl({ 4: { s: 10, l: -10 }, 5: { s: 25, l: -28 } }), vibrance: Math.max(B('vibrance'), 15),
  });
  if (st.green > 0.12) push(75 + st.green * 60, 'Canlı doğa', 'Yeşillikleri ve sarıları zenginleştirir, dokuyu belirginleştirir.', {
    vibrance: Math.max(B('vibrance'), 25), clarity: 12, texture: 10,
    hsl: hsl({ 2: { s: 10, h: -8 }, 3: { s: 20, l: -6 }, 4: { s: 10 } }),
  });
  if (st.portrait) push(78 + st.skin * 80, 'Doğal portre', 'Ten tonlarını yumuşatır ve aydınlatır, cildi pürüzsüzleştirir.', {
    texture: -20, clarity: -6, temp: B('temp') + 4, shadows: Math.max(B('shadows'), 12),
    hsl: hsl({ 0: { s: -6 }, 1: { s: -10, l: 12 } }), vibrance: Math.max(B('vibrance'), 8),
  });
  if (st.lowLight) push(85, 'Gece aydınlatma', 'Gölgeleri açar, gürültüyü azaltır, ışık kaynaklarını korur.', {
    exposure: Math.max(B('exposure'), 0.4), shadows: 55, highlights: Math.min(B('highlights'), -40), noise: 35, vibrance: 12,
  });
  if (st.hdr) push(70, 'HDR görünüm', 'Vurgu ve gölge ayrıntısını en üst düzeye çıkarır.', {
    highlights: -80, shadows: 70, clarity: 25, whites: 10, blacks: -12, vibrance: Math.max(B('vibrance'), 15),
  });
  if (st.sat < 0.3) push(60 + (0.3 - st.sat) * 150, 'Canlı renkler', 'Soluk renklere güç katar, ten tonlarını korur.', {
    vibrance: 40, saturation: 10, contrast: Math.max(B('contrast'), 10),
  });
  if (st.warmth > 0.05) push(55, 'Sıcak sinematik', 'Gölgelere camgöbeği, vurgulara turuncu katarak film havası verir.', {
    contrast: B('contrast') + 12, highlights: Math.min(B('highlights'), -20),
    grade: { shadows: { h: 190, s: 30 }, highlights: { h: 35, s: 25 } }, hsl: hsl({ 3: { s: -20 } }), vignette: -15,
  });
  else push(55, 'Soğuk sinematik', 'Mavi gölgeler ve hafif sıcak vurgularla serin bir atmosfer.', {
    contrast: B('contrast') + 15, temp: B('temp') - 10, saturation: -10,
    grade: { shadows: { h: 215, s: 30 }, highlights: { h: 40, s: 12 } }, vignette: -18,
  });
  if (st.mean > 0.45 && !st.lowLight) push(45, 'Yumuşak pastel', 'Hafif soluk, aydınlık ve yumuşak tonlar.', {
    contrast: -15, highlights: -20, shadows: 20, saturation: -15, exposure: B('exposure') + 0.1,
    curve: { rgb: [[0, 0.1], [0.5, 0.52], [1, 0.95]] },
  });
  // Siyah-beyaz: baskın renklere göre parlaklık karışımı
  const bw = { saturation: -100, contrast: st.std < 0.2 ? 35 : 18, clarity: 10, hsl: hsl({}) };
  if (st.sky > 0.2) bw.hsl[5] = { l: -35 };
  if (st.portrait) bw.hsl[1] = { l: 15 };
  if (st.green > 0.12) bw.hsl[3] = { l: 10 };
  push(st.sat < 0.18 ? 70 : 40, 'Siyah & Beyaz', 'Bu fotoğrafın renklerine göre ayarlanmış tek renkli dönüşüm.', bw);

  return L.sort((a, b) => b.score - a.score).slice(0, 7);
}
