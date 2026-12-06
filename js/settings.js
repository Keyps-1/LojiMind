// Düzenleme ayarlarının veri modeli, hazır ayarlar ve yardımcılar.
import { IDENTITY, makeInterpolator } from './curve.js';

export const HSL_BANDS = [
  { key: 'red', name: 'Kırmızı', hue: 0 },
  { key: 'orange', name: 'Turuncu', hue: 30 },
  { key: 'yellow', name: 'Sarı', hue: 55 },
  { key: 'green', name: 'Yeşil', hue: 120 },
  { key: 'aqua', name: 'Camgöbeği', hue: 180 },
  { key: 'blue', name: 'Mavi', hue: 225 },
  { key: 'purple', name: 'Mor', hue: 275 },
  { key: 'magenta', name: 'Macenta', hue: 315 },
];

export function defaultSettings() {
  return {
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    temp: 0, tint: 0, vibrance: 0, saturation: 0,
    hsl: HSL_BANDS.map(() => ({ h: 0, s: 0, l: 0 })),
    grade: {
      shadows: { h: 220, s: 0, l: 0 }, midtones: { h: 30, s: 0, l: 0 },
      highlights: { h: 45, s: 0, l: 0 }, global: { h: 30, s: 0, l: 0 }, balance: 0,
    },
    texture: 0, clarity: 0, dehaze: 0,
    vignette: 0, vigMid: 50, vigFeather: 50,
    grain: 0, grainSize: 25,
    sharpen: 0, noise: 0,
    curve: { rgb: IDENTITY(), r: IDENTITY(), g: IDENTITY(), b: IDENTITY() },
    geo: { crop: { x: 0, y: 0, w: 1, h: 1 }, rot: 0, flipH: false, flipV: false, angle: 0, aspect: 'free' },
    masks: [],
    removals: [],
  };
}

export const clone = (o) => JSON.parse(JSON.stringify(o));

// Geometri ve maskeler hariç "renk/ton" ayarlarını döndürür (kopyala/yapıştır ve hazır ayarlar için)
export function adjustmentsOnly(s) {
  const c = clone(s);
  delete c.geo; delete c.masks; delete c.removals;
  return c;
}

export function deepMerge(base, patch) {
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') deepMerge(base[k], v);
    else if (Array.isArray(v) && k === 'hsl') v.forEach((b, i) => b && Object.assign(base.hsl[i], b));
    else base[k] = clone(v);
  }
  return base;
}

// Hazır ayar: geometri/maskeleri koru, diğer her şeyi varsayılana döndürüp yamayı uygula
export function applyPreset(current, preset) {
  const out = defaultSettings();
  out.geo = clone(current.geo);
  out.masks = clone(current.masks);
  out.removals = clone(current.removals || []);
  return deepMerge(out, preset);
}

function lerpCurve(a, b, t) {
  const fa = makeInterpolator(a), fb = makeInterpolator(b);
  const pts = [];
  for (let i = 0; i <= 8; i++) { const x = i / 8; pts.push([x, fa(x) + (fb(x) - fa(x)) * t]); }
  return pts;
}

export function lerpSettings(a, b, t) {
  const walk = (x, y, path) => {
    if (typeof x === 'number' && typeof y === 'number') return x + (y - x) * t;
    if (path.startsWith('curve.')) return lerpCurve(x, y, t);
    if (Array.isArray(x) && Array.isArray(y) && path === 'hsl') return x.map((v, i) => walk(v, y[i], 'hsl.' + i));
    if (x && y && typeof x === 'object' && !Array.isArray(x)) {
      const o = {};
      for (const k of Object.keys(x)) o[k] = (k in y) ? walk(x[k], y[k], path ? path + '.' + k : k) : clone(x[k]);
      return o;
    }
    return clone(t < 0.5 ? x : y);
  };
  const out = walk(a, b, '');
  out.geo = clone(b.geo);
  out.masks = clone(b.masks);
  out.removals = clone(b.removals || []);
  // ton açıları sarmalı ama küçük karışımlarda kabul edilebilir; hue değerini hedefinkine sabitle
  for (const k of ['shadows', 'midtones', 'highlights', 'global']) out.grade[k].h = b.grade[k].h;
  return out;
}

export function isEdited(s) {
  const d = defaultSettings();
  return JSON.stringify(s) !== JSON.stringify(d);
}

const c = (pts) => pts;
export const PRESETS = [
  { cat: 'Sinematik', name: 'Turuncu & Camgöbeği', s: { contrast: 15, highlights: -25, shadows: 15, temp: 5, vibrance: 10,
    grade: { shadows: { h: 195, s: 35 }, highlights: { h: 35, s: 30 } }, hsl: [{ s: 10 }, { s: 15 }, { s: -20 }, { s: -30, h: 20 }, { s: 10 }], vignette: -15 } },
  { cat: 'Sinematik', name: 'Gece Mavisi', s: { exposure: -0.3, contrast: 20, highlights: -30, temp: -20, saturation: -15,
    grade: { shadows: { h: 220, s: 40 }, midtones: { h: 210, s: 10 } }, curve: { rgb: c([[0, 0.06], [0.3, 0.25], [0.75, 0.8], [1, 0.95]]) }, vignette: -25 } },
  { cat: 'Sinematik', name: 'Soluk Film', s: { contrast: -10, highlights: -20, shadows: 20, saturation: -20, clarity: 5,
    curve: { rgb: c([[0, 0.1], [0.25, 0.24], [0.75, 0.78], [1, 0.92]]) }, grade: { shadows: { h: 200, s: 15 }, highlights: { h: 45, s: 15 } }, grain: 20 } },
  { cat: 'Sinematik', name: 'Altın Saat', s: { exposure: 0.15, temp: 30, tint: 5, highlights: -20, shadows: 20, vibrance: 20,
    grade: { highlights: { h: 40, s: 30 }, midtones: { h: 30, s: 10 } }, vignette: -10 } },

  { cat: 'Portre', name: 'Yumuşak Ten', s: { exposure: 0.1, contrast: -5, highlights: -15, shadows: 15, texture: -20, clarity: -10,
    temp: 5, hsl: [{ s: -5 }, { s: -10, l: 10 }], vibrance: 10 } },
  { cat: 'Portre', name: 'Parlak & Temiz', s: { exposure: 0.25, contrast: 10, highlights: -10, whites: 15, blacks: -5, vibrance: 15, clarity: 5, hsl: [null, { l: 8 }] } },
  { cat: 'Portre', name: 'Sıcak Portre', s: { temp: 20, tint: 5, contrast: 8, shadows: 10, vibrance: 8, grade: { midtones: { h: 25, s: 12 } }, vignette: -12 } },

  { cat: 'Vintage', name: 'Polaroid', s: { contrast: -15, highlights: -10, saturation: -15, temp: 10,
    curve: { rgb: c([[0, 0.12], [0.5, 0.5], [1, 0.9]]), b: c([[0, 0.12], [1, 0.88]]) }, grain: 25, vignette: -20 } },
  { cat: 'Vintage', name: '70ler', s: { temp: 25, tint: 10, contrast: 5, saturation: -10, hsl: [{ h: 10 }, { h: -5, s: 10 }, { h: -15 }, { h: -30, s: -25 }],
    grade: { shadows: { h: 30, s: 20 }, highlights: { h: 50, s: 20 } }, grain: 30, curve: { rgb: c([[0, 0.08], [1, 0.94]]) } } },
  { cat: 'Vintage', name: 'Sepya', s: { saturation: -100, contrast: 10, grade: { global: { h: 35, s: 35 } }, grain: 15, vignette: -20 } },

  { cat: 'Siyah & Beyaz', name: 'Klasik S&B', s: { saturation: -100, contrast: 20, clarity: 10 } },
  { cat: 'Siyah & Beyaz', name: 'Yüksek Kontrast', s: { saturation: -100, contrast: 50, whites: 20, blacks: -25, clarity: 25,
    curve: { rgb: c([[0, 0], [0.25, 0.18], [0.75, 0.85], [1, 1]]) } } },
  { cat: 'Siyah & Beyaz', name: 'Mat S&B', s: { saturation: -100, contrast: -10, shadows: 20, curve: { rgb: c([[0, 0.12], [0.5, 0.48], [1, 0.92]]) }, grain: 25 } },
  { cat: 'Siyah & Beyaz', name: 'Selenyum', s: { saturation: -100, contrast: 25, grade: { shadows: { h: 260, s: 25 }, highlights: { h: 40, s: 10 } } } },

  { cat: 'Doğa', name: 'Canlı Manzara', s: { contrast: 15, highlights: -35, shadows: 25, clarity: 20, dehaze: 15, vibrance: 30,
    hsl: [null, null, { s: 10 }, { s: 15, l: -5 }, { s: 10 }, { s: 20, l: -15 }] } },
  { cat: 'Doğa', name: 'Sonbahar', s: { temp: 15, vibrance: 20, hsl: [{ s: 15 }, { s: 25 }, { h: -20, s: 20 }, { h: -45, s: -10 }], contrast: 10 } },
  { cat: 'Doğa', name: 'Sisli Orman', s: { dehaze: -15, contrast: -10, temp: -5, saturation: -20, hsl: [null, null, null, { h: 15, s: -20 }],
    grade: { shadows: { h: 170, s: 15 } } } },
  { cat: 'Doğa', name: 'Derin Mavi', s: { highlights: -30, dehaze: 25, clarity: 15, hsl: [null, null, null, null, { s: 20 }, { s: 25, l: -20 }], vibrance: 15 } },

  { cat: 'Şehir', name: 'Gece Neonu', s: { contrast: 25, highlights: -20, temp: -15, tint: 15, vibrance: 30, clarity: 15,
    hsl: [{ s: 20 }, null, null, null, { s: 25 }, { s: 20 }, { s: 30 }, { s: 30 }], vignette: -20 } },
  { cat: 'Şehir', name: 'Gri Beton', s: { saturation: -40, contrast: 20, clarity: 30, texture: 20, temp: -10 } },
  { cat: 'Şehir', name: 'Sokak', s: { contrast: 30, blacks: -15, clarity: 20, saturation: -15, grain: 20,
    grade: { shadows: { h: 200, s: 15 }, highlights: { h: 40, s: 10 } }, vignette: -25 } },
];

// Otomatik ton: küçük kaynaktan istatistik çıkarıp temel ayarları belirler
export function autoTone(imageData) {
  const d = imageData.data;
  const hist = new Uint32Array(256);
  let sum = 0, n = 0, sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    hist[l]++; sum += l; n++;
    sr += d[i]; sg += d[i + 1]; sb += d[i + 2];
  }
  const pct = (p) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * p) return i / 255; } return 1; };
  const mean = sum / n / 255;
  const lin = (v) => Math.pow(v, 2.2);
  const exposure = Math.max(-2, Math.min(2, Math.log2(lin(0.46) / Math.max(lin(mean), 1e-4)) * 0.6));
  const p1 = pct(0.01), p99 = pct(0.99);
  const r = sr / n, g = sg / n, b = sb / n;
  const temp = Math.max(-30, Math.min(30, ((b - r) / Math.max(1, (r + g + b) / 3)) * 60));
  const round = (v) => Math.round(v);
  return {
    exposure: Math.round(exposure * 100) / 100,
    contrast: 12,
    highlights: round(p99 > 0.95 ? -40 : -15),
    shadows: round(p1 < 0.05 ? 30 : 12),
    whites: round(Math.max(-20, Math.min(40, (0.97 - p99) * 120))),
    blacks: round(Math.max(-30, Math.min(20, (0.02 - p1) * 150 - 5))),
    vibrance: 15,
    temp: round(temp),
  };
}
