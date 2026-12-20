// Düzenleme panelleri: Öneriler, Akıllı Sil, Işık, Renk, Efektler, Ayrıntı, Eğri, Kırp, Maskeler, Hazır Ayarlar
import { el, slider, segmented, toggle, icon, toast, prompt, confirmSheet } from './ui.js';
import { HSL_BANDS, PRESETS, applyPreset, lerpSettings, adjustmentsOnly, clone, defaultSettings } from './settings.js';
import { makeInterpolator, IDENTITY } from './curve.js';
import { hueCss } from './color.js';

const TRACK_TEMP = 'linear-gradient(90deg,#3f7cff,#c9c9c9,#ffb02e)';
const TRACK_TINT = 'linear-gradient(90deg,#3fcf5a,#c9c9c9,#e040c8)';

// ayara bağlı kaydırıcı (nesne her seferinde ed.s'den taze alınır)
function S(ed, label, pick, key, extra = {}) {
  return slider({
    label, get: () => pick()[key], set: (v) => { pick()[key] = v; },
    onInput: () => ed.update(), onCommit: () => ed.commit(), ...extra,
  });
}

export const TOOLS = [
  { id: 'suggest', label: 'Öneriler', icon: 'suggest' },
  { id: 'presets', label: 'Hazır Ayarlar', icon: 'presets' },
  { id: 'remove', label: 'Akıllı Sil', icon: 'heal' },
  { id: 'crop', label: 'Kırp', icon: 'crop' },
  { id: 'masks', label: 'Maskeleme', icon: 'masks' },
  { id: 'auto', label: 'Otomatik', icon: 'auto' },
  { id: 'light', label: 'Işık', icon: 'light' },
  { id: 'color', label: 'Renk', icon: 'color' },
  { id: 'curve', label: 'Eğri', icon: 'curve' },
  { id: 'effects', label: 'Efektler', icon: 'effects' },
  { id: 'detail', label: 'Ayrıntı', icon: 'detail' },
];

// Hangi araç değiştirilmiş? (araç çubuğundaki nokta göstergesi)
export function toolChanged(id, s) {
  const d = defaultSettings();
  const keys = {
    light: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
    color: ['temp', 'tint', 'vibrance', 'saturation', 'hsl', 'grade'],
    effects: ['texture', 'clarity', 'dehaze', 'vignette', 'grain'],
    detail: ['sharpen', 'noise'],
    curve: ['curve'],
  }[id];
  if (keys) return keys.some(k => JSON.stringify(s[k]) !== JSON.stringify(d[k]));
  if (id === 'crop') return JSON.stringify(s.geo) !== JSON.stringify(d.geo);
  if (id === 'masks') return s.masks.length > 0;
  if (id === 'remove') return (s.removals || []).length > 0;
  return false;
}

export function buildPanel(ed, id) {
  const fn = { light, color, effects, detail, curve, crop, masks, presets, suggest, remove }[id];
  return fn ? fn(ed) : null;
}

function head(title, ...right) {
  return el('div', { class: 'panel-head' }, el('h3', {}, title), el('div', { class: 'btnrow', style: { margin: 0 } }, ...right));
}

function resetBtn(onClick) {
  return el('button', { class: 'btn', onclick: onClick }, icon('reset'), 'Sıfırla');
}

function resetKeys(ed, keys) {
  const d = defaultSettings();
  for (const k of keys) ed.s[k] = clone(d[k]);
  ed.update(); ed.commit(); ed.refreshPanel();
}

/* ---------------- IŞIK ---------------- */
function light(ed) {
  const s = () => ed.s;
  return el('div', {},
    head('Işık', el('button', { class: 'btn', onclick: () => ed.auto() }, icon('auto'), 'Otomatik'),
      resetBtn(() => resetKeys(ed, ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']))),
    el('div', { class: 'panel-inner' },
      S(ed, 'Pozlama', s, 'exposure', { min: -5, max: 5, step: 0.01, format: v => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' }),
      S(ed, 'Kontrast', s, 'contrast'),
      S(ed, 'Vurgular', s, 'highlights'),
      S(ed, 'Gölgeler', s, 'shadows'),
      S(ed, 'Beyazlar', s, 'whites'),
      S(ed, 'Siyahlar', s, 'blacks'),
    ));
}

/* ---------------- RENK ---------------- */
function color(ed) {
  const tab = ed.ui.colorTab || 'basic';
  const wrap = el('div', {});
  wrap.append(head('Renk', resetBtn(() => resetKeys(ed, ['temp', 'tint', 'vibrance', 'saturation', 'hsl', 'grade']))));
  const inner = el('div', { class: 'panel-inner' });
  inner.append(segmented([['basic', 'Temel'], ['mix', 'Karışım'], ['grade', 'Derecelendirme']], tab, (k) => { ed.ui.colorTab = k; ed.refreshPanel(); }));
  const s = () => ed.s;
  if (tab === 'basic') {
    inner.append(
      S(ed, 'Sıcaklık', s, 'temp', { track: TRACK_TEMP }),
      S(ed, 'Renk tonu', s, 'tint', { track: TRACK_TINT }),
      S(ed, 'Canlılık', s, 'vibrance', { track: 'linear-gradient(90deg,#8a8a8a,#ff6a3d,#ffd23d,#3dd6ff)' }),
      S(ed, 'Doygunluk', s, 'saturation', { track: 'linear-gradient(90deg,#8a8a8a,#ff3d6a,#3dff8a,#3d8bff)' }));
  } else if (tab === 'mix') {
    const bi = ed.ui.hslBand ?? 0;
    const sw = el('div', { class: 'swatches' });
    HSL_BANDS.forEach((b, i) => {
      const v = ed.s.hsl[i];
      sw.append(el('button', {
        class: 'swatch' + (i === bi ? ' on' : '') + (v.h || v.s || v.l ? ' mod' : ''),
        style: { background: hueCss(b.hue, 85, 52) }, 'aria-label': b.name,
        onclick: () => { ed.ui.hslBand = i; ed.refreshPanel(); },
      }));
    });
    const band = HSL_BANDS[bi];
    const pick = () => ed.s.hsl[bi];
    inner.append(sw, el('div', { class: 'section-title' }, band.name),
      S(ed, 'Ton', pick, 'h', { track: `linear-gradient(90deg,${hueCss(band.hue - 40)},${hueCss(band.hue)},${hueCss(band.hue + 40)})` }),
      S(ed, 'Doygunluk', pick, 's', { track: `linear-gradient(90deg,#888,${hueCss(band.hue)})` }),
      S(ed, 'Parlaklık', pick, 'l', { track: `linear-gradient(90deg,#000,${hueCss(band.hue)},#fff)` }));
  } else {
    const gk = ed.ui.gradeKey || 'shadows';
    inner.append(el('div', { class: 'chips' }, ...[['shadows', 'Gölgeler'], ['midtones', 'Orta tonlar'], ['highlights', 'Vurgular'], ['global', 'Genel']]
      .map(([k, l]) => el('button', { class: 'chip' + (k === gk ? ' on' : ''), onclick: () => { ed.ui.gradeKey = k; ed.refreshPanel(); } }, l))));
    const pick = () => ed.s.grade[gk];
    const hueS = S(ed, 'Ton', pick, 'h', { min: 0, max: 360, def: pick().h, track: 'linear-gradient(90deg,hsl(0,80%,55%),hsl(60,80%,55%),hsl(120,80%,55%),hsl(180,80%,55%),hsl(240,80%,55%),hsl(300,80%,55%),hsl(360,80%,55%))', format: v => Math.round(v) + '°' });
    const satS = S(ed, 'Doygunluk', pick, 's', { min: 0, max: 100 });
    const wheel = colorWheel(() => pick(), () => { ed.update(); hueS.sync(); satS.sync(); }, () => ed.commit());
    inner.append(el('div', { class: 'wheel-wrap' }, wheel, el('div', { class: 'wheel-side' }, hueS, satS)));
    inner.append(S(ed, 'Parlaklık', pick, 'l', { track: 'linear-gradient(90deg,#000,#fff)' }));
    inner.append(S(ed, 'Denge', () => ed.s.grade, 'balance'));
    const origSet = [hueS, satS];
    origSet.forEach(x => x.querySelector('input').addEventListener('input', () => wheel.sync()));
  }
  wrap.append(inner);
  return wrap;
}

function colorWheel(get, onChange, onCommit) {
  const knob = el('div', { class: 'knob' });
  const w = el('div', { class: 'wheel' }, knob);
  const sync = () => {
    const g = get();
    const a = g.h * Math.PI / 180, r = g.s / 100 * 50;
    knob.style.left = (50 + Math.cos(a) * r) + '%';
    knob.style.top = (50 - Math.sin(a) * r) + '%';
    knob.style.background = g.s > 0 ? hueCss(g.h, g.s, 55) : '#999';
  };
  const move = (e) => {
    const r = w.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    const g = get();
    g.h = Math.round(((Math.atan2(-y, x) * 180 / Math.PI) + 360) % 360);
    g.s = Math.round(Math.min(1, Math.hypot(x, y) * 2) * 100);
    sync(); onChange();
  };
  w.addEventListener('pointerdown', (e) => { w.setPointerCapture(e.pointerId); move(e); });
  w.addEventListener('pointermove', (e) => { if (w.hasPointerCapture(e.pointerId)) move(e); });
  w.addEventListener('pointerup', () => onCommit());
  w.sync = sync;
  sync();
  return w;
}

/* ---------------- EFEKTLER ---------------- */
function effects(ed) {
  const s = () => ed.s;
  return el('div', {},
    head('Efektler', resetBtn(() => resetKeys(ed, ['texture', 'clarity', 'dehaze', 'vignette', 'vigMid', 'vigFeather', 'grain', 'grainSize']))),
    el('div', { class: 'panel-inner' },
      S(ed, 'Doku', s, 'texture'),
      S(ed, 'Netlik', s, 'clarity'),
      S(ed, 'Puslanmayı gider', s, 'dehaze'),
      el('div', { class: 'section-title' }, 'Vinyet'),
      S(ed, 'Miktar', s, 'vignette', { track: 'linear-gradient(90deg,#000,#777,#fff)' }),
      S(ed, 'Orta nokta', s, 'vigMid', { min: 0, max: 100, def: 50 }),
      S(ed, 'Geçiş yumuşaklığı', s, 'vigFeather', { min: 0, max: 100, def: 50 }),
      el('div', { class: 'section-title' }, 'Gren'),
      S(ed, 'Miktar', s, 'grain', { min: 0, max: 100 }),
      S(ed, 'Boyut', s, 'grainSize', { min: 0, max: 100, def: 25 }),
    ));
}

/* ---------------- AYRINTI ---------------- */
function detail(ed) {
  const s = () => ed.s;
  return el('div', {},
    head('Ayrıntı', resetBtn(() => resetKeys(ed, ['sharpen', 'noise']))),
    el('div', { class: 'panel-inner' },
      S(ed, 'Keskinleştirme', s, 'sharpen', { min: 0, max: 100 }),
      S(ed, 'Gürültü azaltma', s, 'noise', { min: 0, max: 100 }),
      el('p', { style: { color: 'var(--muted)', fontSize: '12px', margin: '10px 0 0' } }, 'İpucu: Ayrıntıyı doğru görmek için fotoğrafı iki parmakla yakınlaştırın.'),
    ));
}

/* ---------------- EĞRİ ---------------- */
function curve(ed) {
  const ch = ed.ui.curveCh || 'rgb';
  const colors = { rgb: '#ffffff', r: '#ff4d4d', g: '#3ddc6a', b: '#4d8bff' };
  const box = el('div', { class: 'curve-box' });
  const cv = el('canvas');
  box.append(cv);
  const dots = el('div', { class: 'curve-dots' }, ...['rgb', 'r', 'g', 'b'].map(k => el('button', {
    class: 'cdot' + (k === ch ? ' on' : ''), 'aria-label': k.toUpperCase(),
    style: { background: k === 'rgb' ? 'conic-gradient(#ff4d4d 0 33%, #3ddc6a 0 66%, #4d8bff 0)' : colors[k] },
    onclick: () => { ed.ui.curveCh = k; ed.refreshPanel(); },
  })));
  const pts = () => ed.s.curve[ch];
  let drag = -1;
  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const W = box.clientWidth || 300;
    cv.width = W * dpr; cv.height = W * dpr;
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    c.clearRect(0, 0, W, W);
    c.strokeStyle = 'rgba(255,255,255,.08)'; c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const p = Math.round(W * i / 4) + .5; c.beginPath(); c.moveTo(p, 0); c.lineTo(p, W); c.moveTo(0, p); c.lineTo(W, p); c.stroke(); }
    if (ed.histData) {
      const h = ed.histData.l; const mx = Math.max(...h) || 1;
      c.fillStyle = 'rgba(255,255,255,.07)'; c.beginPath(); c.moveTo(0, W);
      for (let i = 0; i < 256; i++) c.lineTo(i / 255 * W, W - Math.sqrt(h[i] / mx) * W * 0.9);
      c.lineTo(W, W); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.moveTo(0, W); c.lineTo(W, 0); c.stroke();
    // diğer kanallar soluk
    for (const k of ['rgb', 'r', 'g', 'b']) {
      if (k === ch) continue;
      const pp = ed.s.curve[k]; if (pp.length === 2 && pp[0][1] === 0 && pp[1][1] === 1) continue;
      drawCurve(c, W, pp, colors[k] + '55');
    }
    drawCurve(c, W, pts(), colors[ch], 2);
    c.fillStyle = '#fff';
    for (const [x, y] of pts()) { c.beginPath(); c.arc(x * W, (1 - y) * W, 6, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#000'; c.lineWidth = 1; c.stroke(); }
  };
  const toXY = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    const [x, y] = toXY(e);
    const p = pts();
    const W = cv.getBoundingClientRect().width;
    let best = -1, bd = 24 / W;
    p.forEach(([px, py], i) => { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) {
      const nx = Math.min(0.99, Math.max(0.01, x));
      if (p.some(([px]) => Math.abs(px - nx) < 0.02)) return;
      p.push([nx, Math.min(1, Math.max(0, y))]);
      p.sort((a, b) => a[0] - b[0]);
      best = p.findIndex(q => q[0] === nx);
      ed.update();
    }
    drag = best; draw();
  });
  cv.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const [x, y] = toXY(e);
    const p = pts();
    const last = p.length - 1;
    if (drag > 0 && drag < last && (y < -0.12 || y > 1.12)) { p.splice(drag, 1); drag = -1; ed.update(); draw(); return; }
    const lo = drag === 0 ? 0 : p[drag - 1][0] + 0.01;
    const hi = drag === last ? 1 : p[drag + 1][0] - 0.01;
    const nx = drag === 0 ? Math.min(Math.max(0, x), hi) : drag === last ? Math.max(Math.min(1, x), lo) : Math.min(hi, Math.max(lo, x));
    p[drag] = [Math.round(nx * 1000) / 1000, Math.round(Math.min(1, Math.max(0, y)) * 1000) / 1000];
    ed.update(); draw();
  });
  const end = () => { if (drag >= 0) { drag = -1; ed.commit(); } };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  requestAnimationFrame(draw);
  ed.onHistogram = draw;
  return el('div', {},
    head('Ton eğrisi', resetBtn(() => { ed.s.curve[ch] = IDENTITY(); ed.update(); ed.commit(); draw(); })),
    el('div', { class: 'panel-inner' }, dots, box,
      el('p', { style: { color: 'var(--muted)', fontSize: '12px', textAlign: 'center', margin: '4px 0 0' } }, 'Nokta eklemek için dokunun, silmek için noktayı kutunun dışına sürükleyin.')));
}

function drawCurve(c, W, pts, color, lw = 1.5) {
  const f = makeInterpolator(pts);
  c.strokeStyle = color; c.lineWidth = lw; c.beginPath();
  for (let i = 0; i <= 200; i++) { const x = i / 200; const y = Math.min(1, Math.max(0, f(x))); i ? c.lineTo(x * W, (1 - y) * W) : c.moveTo(x * W, (1 - y) * W); }
  c.stroke();
}

/* ---------------- KIRP ---------------- */
export const ASPECTS = [['free', 'Serbest'], ['orig', 'Orijinal'], ['1:1', '1:1'], ['4:5', '4:5'], ['5:4', '5:4'], ['3:2', '3:2'], ['2:3', '2:3'], ['16:9', '16:9'], ['9:16', '9:16']];
function crop(ed) {
  const g = () => ed.s.geo;
  const cur = g().aspect || 'free';
  const chips = el('div', { class: 'chips' }, ...ASPECTS.map(([k, l]) => el('button', {
    class: 'chip' + (k === cur ? ' on' : ''), onclick: () => { ed.crop.setAspect(k); ed.commit(); ed.refreshPanel(); },
  }, l)));
  const straighten = slider({
    label: 'Düzelt', min: -45, max: 45, step: 0.1, get: () => g().angle, set: (v) => { g().angle = v; },
    onInput: () => ed.update(), onCommit: () => ed.commit(), format: v => (v > 0 ? '+' : '') + v.toFixed(1) + '°',
  });
  return el('div', {},
    head('Kırp ve döndür', resetBtn(() => { ed.s.geo = defaultSettings().geo; ed.crop.layout(); ed.update(); ed.commit(); ed.refreshPanel(); })),
    el('div', { class: 'panel-inner' }, chips,
      el('div', { class: 'btnrow' },
        el('button', { class: 'btn', onclick: () => { ed.crop.rotate90(); ed.commit(); } }, icon('rotate'), 'Döndür'),
        el('button', { class: 'btn' + (g().flipH ? ' on' : ''), onclick: (e) => { ed.crop.flip('h'); e.currentTarget.classList.toggle('on'); ed.commit(); } }, icon('flipH'), 'Yatay çevir'),
        el('button', { class: 'btn' + (g().flipV ? ' on' : ''), onclick: (e) => { ed.crop.flip('v'); e.currentTarget.classList.toggle('on'); ed.commit(); } }, icon('flipV'), 'Dikey çevir')),
      straighten));
}

/* ---------------- MASKELER ---------------- */
const MASK_ADJ = [
  ['exposure', 'Pozlama', { min: -4, max: 4, step: 0.01, format: v => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' }],
  ['contrast', 'Kontrast'], ['highlights', 'Vurgular'], ['shadows', 'Gölgeler'],
  ['temp', 'Sıcaklık', { track: TRACK_TEMP }], ['tint', 'Renk tonu', { track: TRACK_TINT }],
  ['saturation', 'Doygunluk'], ['clarity', 'Netlik'],
];

export function newMask(type) {
  const m = { type, feather: 50, invert: false, exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0, clarity: 0 };
  m.a = type === 'radial' ? [0.5, 0.5, 0.25, 0.25] : [0.5, 0.25, 0.5, 0.6];
  return m;
}

function masks(ed) {
  const wrap = el('div', {});
  const list = ed.s.masks;
  const add = (type) => {
    if (list.length >= 4) { toast('En fazla 4 maske eklenebilir'); return; }
    const m = newMask(type);
    if (type === 'radial') {
      // yönlendirilmiş görüntüde dairesel görünsün
      const [ow, oh] = ed.orientedDims();
      const r = 0.22 * Math.min(ow, oh);
      m.a = [0.5, 0.5, r / ow, r / oh];
    }
    list.push(m);
    ed.ui.maskSel = list.length - 1;
    ed.ui.maskShow = true;
    ed.update(); ed.commit(); ed.refreshPanel();
  };
  wrap.append(head('Maskeleme',
    el('button', { class: 'btn', onclick: () => add('radial') }, icon('radial'), 'Radyal'),
    el('button', { class: 'btn', onclick: () => add('linear') }, icon('linear'), 'Doğrusal')));
  const inner = el('div', { class: 'panel-inner' });
  wrap.append(inner);
  if (!list.length) {
    inner.append(el('p', { style: { color: 'var(--muted)', fontSize: '13px' } },
      'Fotoğrafın yalnızca bir bölümünü düzenlemek için radyal ya da doğrusal degrade maske ekleyin. Maskeyi tutamaklarından sürükleyerek konumlandırın.'));
    return wrap;
  }
  let si = ed.ui.maskSel ?? 0;
  if (si >= list.length) si = ed.ui.maskSel = list.length - 1;
  inner.append(el('div', { class: 'mask-list' }, ...list.map((m, i) => el('button', {
    class: 'mask-item' + (i === si ? ' on' : ''), onclick: () => { ed.ui.maskSel = i; ed.update(); ed.refreshPanel(); },
  }, icon(m.type === 'radial' ? 'radial' : 'linear'), `Maske ${i + 1}`))));
  const m = () => ed.s.masks[si];
  inner.append(
    toggle('Maske alanını göster', !!ed.ui.maskShow, (v) => { ed.ui.maskShow = v; ed.update(); }),
    toggle('Tersine çevir', !!m().invert, (v) => { m().invert = v; ed.update(); ed.commit(); }));
  if (m().type === 'radial') inner.append(S(ed, 'Yumuşak geçiş', m, 'feather', { min: 0, max: 100, def: 50 }));
  for (const [k, l, extra] of MASK_ADJ) inner.append(S(ed, l, m, k, extra || {}));
  inner.append(el('div', { class: 'btnrow' },
    el('button', { class: 'btn', onclick: () => { list.push(clone(m())); ed.ui.maskSel = list.length - 1; ed.update(); ed.commit(); ed.refreshPanel(); } }, icon('copy'), 'Çoğalt'),
    el('button', { class: 'btn danger', onclick: () => { list.splice(si, 1); ed.ui.maskSel = Math.max(0, si - 1); ed.update(); ed.commit(); ed.refreshPanel(); } }, icon('trash'), 'Maskeyi sil')));
  return wrap;
}

/* ---------------- HAZIR AYARLAR ---------------- */
export function userPresets() {
  try { return JSON.parse(localStorage.getItem('lm-user-presets') || '[]'); } catch { return []; }
}
function saveUserPresets(list) { localStorage.setItem('lm-user-presets', JSON.stringify(list)); }

function presets(ed) {
  const users = userPresets().map(p => ({ ...p, cat: 'Kullanıcı', user: true }));
  const all = [...users, ...PRESETS];
  const cats = [...new Set(all.map(p => p.cat))];
  let cat = ed.ui.presetCat && cats.includes(ed.ui.presetCat) ? ed.ui.presetCat : (users.length ? 'Kullanıcı' : cats[0]);
  const wrap = el('div', {});
  wrap.append(head('Hazır ayarlar', el('button', {
    class: 'btn', onclick: async () => {
      const name = await prompt('Hazır ayar oluştur', 'Ayar adı');
      if (!name) return;
      const list = userPresets(); list.unshift({ name, s: adjustmentsOnly(ed.s) }); saveUserPresets(list);
      ed.ui.presetCat = 'Kullanıcı'; toast('Hazır ayar kaydedildi'); ed.refreshPanel();
    },
  }, icon('save'), 'Kaydet')));
  const inner = el('div', { class: 'panel-inner' });
  inner.append(el('div', { class: 'chips' }, ...cats.map(c => el('button', {
    class: 'chip' + (c === cat ? ' on' : ''), onclick: () => { ed.ui.presetCat = c; ed.refreshPanel(); },
  }, c))));
  presetGrid(ed, all.filter(p => p.cat === cat), inner);
  if (cat === 'Kullanıcı') inner.append(el('p', { style: { color: 'var(--muted)', fontSize: '12px' } }, 'Silmek için hazır ayara basılı tutun.'));
  wrap.append(inner);
  return wrap;
}

// Hazır ayar / öneri ızgarası: canlı küçük resimler + miktar kaydırıcısı
function presetGrid(ed, items, inner, showDesc = false) {
  const grid = el('div', { class: 'presets' + (showDesc ? ' wide' : '') });
  const ps = ed.presetState;
  const thumbs = [];
  for (const p of items) {
    const cv = el('canvas', { width: 1, height: 1 });
    const item = el('button', { class: 'preset' + (ps && ps.name === p.name && ps.cat === p.cat ? ' on' : '') },
      cv, el('span', { class: 'pname' }, p.name), showDesc && p.desc ? el('span', { class: 'pdesc' }, p.desc) : null);
    item.addEventListener('click', () => {
      const base = ed.presetState ? ed.presetState.base : clone(ed.s);
      ed.presetState = { base, target: applyPreset(base, p.s), name: p.name, cat: p.cat, amount: 100 };
      ed.s = clone(ed.presetState.target);
      ed.update(); ed.commit(); ed.refreshPanel();
    });
    if (p.user) {
      let t;
      item.addEventListener('pointerdown', () => { t = setTimeout(async () => {
        if (await confirmSheet('Hazır ayarı sil', `"${p.name}" silinsin mi?`, 'Sil', true)) {
          saveUserPresets(userPresets().filter(x => x.name !== p.name)); ed.refreshPanel();
        }
      }, 650); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => item.addEventListener(ev, () => clearTimeout(t)));
    }
    grid.append(item);
    thumbs.push([cv, p]);
  }
  if (ps && items.some(p => p.cat === ps.cat)) {
    inner.append(slider({
      label: `Miktar · ${ps.name}`, min: 0, max: 200, step: 1, def: 100,
      get: () => ed.presetState.amount, set: (v) => { ed.presetState.amount = v; ed.s = lerpSettings(ed.presetState.base, ed.presetState.target, v / 100); },
      onInput: () => ed.update(), onCommit: () => ed.commit(), format: v => Math.round(v) + '%',
    }));
  }
  inner.append(grid);
  requestAnimationFrame(() => ed.renderPresetThumbs(thumbs));
}

/* ---------------- ÖNERİLER ---------------- */
const BAND_HUES = [0, 30, 55, 120, 180, 225, 275, 315];
function suggest(ed) {
  const an = ed.getAnalysis();
  const wrap = el('div', {});
  const applyAll = () => {
    for (const f of an.fixes) ed.s[f.key] = f.value;
    ed.presetState = null; ed.update(); ed.commit(); ed.refreshPanel();
    toast('Önerilen düzeltmeler uygulandı');
  };
  wrap.append(head('Akıllı öneriler', an.fixes.length ? el('button', { class: 'btn primary', onclick: applyAll }, icon('auto'), 'Tümünü uygula') : null));
  const inner = el('div', { class: 'panel-inner' });

  // Analiz kartı
  const card = el('div', { class: 'insights' });
  for (const it of an.insights) {
    card.append(el('div', { class: 'insight ' + it.tone },
      el('span', { class: 'idot' }), el('span', { class: 'ilbl' }, it.label),
      el('span', { class: 'ival' }, it.swatches ? it.swatches.map(i => el('i', { class: 'isw', style: { background: hueCss(BAND_HUES[i], 80, 52) } })) : null, it.value)));
  }
  inner.append(el('div', { class: 'section-title' }, 'Fotoğraf analizi'), card);

  // Hızlı düzeltmeler
  inner.append(el('div', { class: 'section-title' }, 'Önerilen düzeltmeler'));
  if (!an.fixes.length) inner.append(el('p', { class: 'muted-note' }, 'Pozlama, kontrast ve renk dengesi zaten iyi görünüyor. Aşağıdaki görünümleri deneyebilirsiniz.'));
  const d = defaultSettings();
  const list = el('div', { class: 'fixes' });
  for (const f of an.fixes) {
    const applied = Math.abs((ed.s[f.key] ?? 0) - f.value) < 1e-6;
    const val = (f.value > 0 ? '+' : '') + (f.key === 'exposure' ? f.value.toFixed(2) : f.value) + (f.unit || '');
    list.append(el('button', {
      class: 'fix' + (applied ? ' on' : ''),
      onclick: () => {
        ed.s[f.key] = applied ? d[f.key] : f.value;
        ed.presetState = null; ed.update(); ed.commit(); ed.refreshPanel();
      },
    }, el('span', { class: 'fx-main' }, el('b', {}, f.label), el('span', { class: 'fx-val' }, val)),
      el('span', { class: 'fx-why' }, f.reason), el('span', { class: 'fx-check' }, applied ? '✓' : '+')));
  }
  inner.append(list);

  inner.append(el('div', { class: 'section-title' }, 'Bu fotoğraf için görünümler'));
  presetGrid(ed, an.looks.map(l => ({ ...l, cat: 'Öneri' })), inner, true);
  wrap.append(inner);
  return wrap;
}

/* ---------------- AKILLI SİLME ---------------- */
function remove(ed) {
  const n = ed.s.removals.length;
  const mode = ed.ui.removeMode || 'magic';
  const wrap = el('div', {});
  wrap.append(head('Akıllı silme', n ? resetBtn(() => { ed.s.removals = []; ed.magic = null; ed.update(); ed.commit(); ed.refreshPanel(); }) : null));
  const inner = el('div', { class: 'panel-inner' });
  inner.append(segmented([['magic', '✨ Sihirli seçim (YZ)'], ['brush', 'Fırça']], mode, (k) => {
    ed.ui.removeMode = k; ed.magic = null; ed.clearBrush(); ed.refreshPanel();
    if (k === 'magic') ed.ensureEncoded().catch((e) => { ed.aiHint(null); toast('Yapay zeka yüklenemedi: ' + e.message); });
  }));
  if (mode === 'magic') {
    const m = ed.magic;
    const has = !!(m && m.mask && m.count);
    inner.append(
      el('p', { class: 'muted-note' }, has
        ? 'Seçim kırmızıyla gösteriliyor. Eksik kalan yerlere “Ekle” ile, fazladan seçilen yerlere “Çıkar” ile dokunarak düzeltin.'
        : 'Silmek istediğiniz nesneye, kişiye ya da yazıya dokunun. Yapay zeka nesnenin sınırlarını otomatik bulur.'),
      el('div', { class: 'chips' },
        el('button', { class: 'chip' + (ed.ui.magicSub !== 'minus' ? ' on' : ''), onclick: () => { ed.ui.magicSub = 'plus'; ed.refreshPanel(); } }, '＋ Ekle'),
        el('button', { class: 'chip' + (ed.ui.magicSub === 'minus' ? ' on' : ''), onclick: () => { ed.ui.magicSub = 'minus'; ed.refreshPanel(); } }, '－ Çıkar'),
        m && m.points.length ? el('button', { class: 'chip', onclick: () => ed.clearMagic() }, 'Seçimi temizle') : null),
      slider({ label: 'Kenar payı', min: 0, max: 30, step: 1, def: 8, get: () => ed.ui.magicGrow ?? 8, set: (v) => { ed.ui.magicGrow = v; }, format: v => Math.round(v) }),
      el('div', { class: 'btnrow' },
        el('button', { class: 'btn primary', style: { flex: 1, justifyContent: 'center', opacity: has ? 1 : 0.45 }, disabled: !has, onclick: () => ed.applyMagic() }, icon('heal'), 'Seçili nesneyi sil')));
  } else {
    inner.append(
      el('p', { class: 'muted-note' }, 'Kaldırmak istediğiniz nesnenin, lekenin veya kişinin üzerini parmağınızla boyayın. Yakınlaştırmak için iki parmak kullanın.'),
      slider({ label: 'Fırça boyutu', min: 6, max: 120, step: 1, def: 28, get: () => ed.ui.brush ?? 28, set: (v) => { ed.ui.brush = v; }, onInput: () => ed.showBrushPreview(), onCommit: () => ed.hideBrushPreview() }));
  }
  inner.append(
    toggle('Yapay zeka ile doldur (üretken)', ed.ui.aiFill !== false, (v) => { ed.ui.aiFill = v; localStorage.setItem('lm-aifill', v ? '1' : '0'); }),
    el('p', { class: 'muted-note', style: { marginTop: 0 } }, ed.ui.aiFill !== false
      ? 'Boşluk, sahneyi anlayan bir YZ modeliyle yeniden çizilir. Modeller ilk kullanımda bir kez indirilir (~42 MB), sonra çevrimdışı çalışır.'
      : 'Boşluk, fotoğrafın başka yerlerinden doku kopyalanarak doldurulur (internet gerekmez).'),
    el('div', { class: 'toggle-row' }, el('span', { style: { color: 'var(--muted)' } }, n ? `${n} silme işlemi uygulandı` : 'Henüz silme yok'),
      n ? el('button', { class: 'btn', onclick: () => { ed.s.removals.pop(); ed.update(); ed.commit(); ed.refreshPanel(); } }, icon('reset'), 'Sonuncuyu kaldır') : null));
  wrap.append(inner);
  return wrap;
}
