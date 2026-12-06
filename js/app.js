// LojiMind Foto — ana uygulama denetleyicisi
import { Renderer, downscale, orientedSize } from './renderer.js';
import { db } from './db.js';
import { defaultSettings, clone, adjustmentsOnly, deepMerge, isEdited, autoTone } from './settings.js';
import { TOOLS, buildPanel, toolChanged } from './panels.js';
import { createCrop } from './crop.js';
import { createMaskOverlay } from './masks.js';
import { el, icon, toast, openSheet, menuItem, busy, confirmSheet, slider, segmented } from './ui.js';
import { applyRemovals, displayToSource, copyCanvas } from './heal.js';
import { analyzeImage } from './analyze.js';

const $ = (id) => document.getElementById(id);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

async function decode(blob) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* yedek yol */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

const canvasToBlob = (c, type = 'image/jpeg', q = 0.9) => new Promise((res) => c.toBlob(res, type, q));

/* ======================= KÜTÜPHANE ======================= */
const lib = {
  selecting: false,
  selected: new Set(),
  urls: [],
  records: [],

  async refresh() {
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls = [];
    this.records = await db.all();
    const grid = $('grid');
    grid.innerHTML = '';
    grid.classList.toggle('selecting', this.selecting);
    $('emptyState').classList.toggle('hidden', this.records.length > 0);
    $('libMeta').textContent = this.records.length ? `${this.records.length} fotoğraf` : '';
    $('libSelectBtn').classList.toggle('hidden', !this.records.length);
    for (const r of this.records) {
      const url = URL.createObjectURL(r.thumb || r.blob);
      this.urls.push(url);
      const cell = el('div', { class: 'cell' + (this.selected.has(r.id) ? ' sel' : '') },
        el('img', { src: url, alt: r.name || '', loading: 'lazy' }),
        r.edited ? el('span', { class: 'badge' }, 'Düzenlendi') : null,
        el('span', { class: 'check' }));
      cell.addEventListener('click', () => {
        if (this.selecting) {
          this.selected.has(r.id) ? this.selected.delete(r.id) : this.selected.add(r.id);
          cell.classList.toggle('sel');
        } else editor.open(r.id);
      });
      grid.append(cell);
    }
  },

  async importFiles(files) {
    const list = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/i.test(f.name));
    if (!list.length) return;
    busy(true);
    let ok = 0, lastId = null;
    for (const f of list) {
      try {
        const bmp = await decode(f);
        const thumb = await canvasToBlob(downscale(bmp, 480), 'image/jpeg', 0.85);
        const rec = { id: uid(), name: f.name, blob: f, thumb, settings: defaultSettings(), created: Date.now() + ok, edited: false, w: bmp.width, h: bmp.height };
        if (bmp.close) bmp.close();
        await db.put(rec);
        lastId = rec.id; ok++;
      } catch (e) {
        console.error(e);
        toast(`${f.name} açılamadı`);
      }
    }
    busy(false);
    await this.refresh();
    if (ok === 1 && lastId) editor.open(lastId);
    else if (ok > 1) toast(`${ok} fotoğraf eklendi`);
  },

  setSelecting(on) {
    this.selecting = on;
    this.selected.clear();
    $('libSelectBtn').textContent = on ? 'Bitti' : 'Seç';
    $('selBar').classList.toggle('hidden', !on);
    $('fab').classList.toggle('hidden', on);
    this.refresh();
  },

  async selAction(kind) {
    const ids = [...this.selected];
    if (!ids.length) { toast('Önce fotoğraf seçin'); return; }
    if (kind === 'delete') {
      if (!await confirmSheet('Fotoğrafları sil', `${ids.length} fotoğraf bu cihazdan silinecek.`, 'Sil', true)) return;
      for (const id of ids) await db.del(id);
    } else {
      const clip = editor.clipboard;
      if (kind === 'paste' && !clip) { toast('Önce bir fotoğrafın ayarlarını kopyalayın'); return; }
      busy(true);
      for (const id of ids) {
        const r = await db.get(id);
        const base = defaultSettings();
        base.geo = r.settings.geo; base.masks = r.settings.masks; base.removals = r.settings.removals || [];
        r.settings = kind === 'paste' ? deepMerge(base, clone(clip)) : defaultSettings();
        r.edited = isEdited(r.settings);
        r.thumb = await editor.renderThumb(r);
        await db.put(r);
      }
      busy(false);
      toast(kind === 'paste' ? 'Ayarlar yapıştırıldı' : 'Fotoğraflar sıfırlandı');
    }
    this.setSelecting(false);
  },
};

/* ======================= DÜZENLEYİCİ ======================= */
const editor = {
  s: defaultSettings(),
  ui: {},
  record: null,
  bitmap: null,
  preview: null,
  history: [], hIndex: -1,
  tool: null,
  before: false,
  presetState: null,
  clipboard: JSON.parse(localStorage.getItem('lm-clipboard') || 'null'),
  histData: null,
  onHistogram: null,
  showHisto: localStorage.getItem('lm-histo') === '1',

  init() {
    this.canvas = $('glCanvas');
    try {
      this.renderer = new Renderer(this.canvas);
    } catch (e) {
      alert(e.message);
      throw e;
    }
    this.thumbCanvas = document.createElement('canvas');
    this.thumbRenderer = new Renderer(this.thumbCanvas);
    this.crop = createCrop(this);
    this.maskUI = createMaskOverlay(this);
    this.buildTools();
    this.bindTopbar();
    this.bindViewport();
    $('histo').classList.toggle('hidden', !this.showHisto);
    $('histBtn').classList.toggle('on', this.showHisto);
    window.addEventListener('resize', () => this.relayout());
  },

  orientedDims() { return orientedSize(this.renderer.srcW, this.renderer.srcH, this.s.geo.rot); },

  async open(id) {
    busy(true);
    try {
      const rec = await db.get(id);
      this.record = rec;
      const bmp = await decode(rec.blob);
      this.bitmap = bmp;
      const maxTex = this.renderer.maxTex;
      const pmax = Math.min(maxTex, 2048);
      this.preview = Math.max(bmp.width, bmp.height) > pmax ? downscale(bmp, pmax) : downscale(bmp, Math.max(bmp.width, bmp.height));
      this.healCanvas = null; this.healApplied = []; this.healKey = '[]'; this._healPending = null;
      this._healChain = Promise.resolve();
      this._an = null;
      this.setSource(this.preview);
      this.s = deepMerge(defaultSettings(), clone(rec.settings || {}));
      this.history = [JSON.stringify(this.s)]; this.hIndex = 0;
      this.ui = { colorTab: 'basic', hslBand: 0, gradeKey: 'shadows', curveCh: 'rgb', maskSel: 0 };
      this.presetState = null;
      this.resetZoom();
      showView('editor');
      history.pushState({ editor: true }, '');
      this.tool = null;
      this.setTool(rec.edited ? 'light' : 'suggest');
      this.updateUndo();
      this.renderNow();
    } catch (e) {
      console.error(e);
      toast('Fotoğraf açılamadı');
    } finally { busy(false); }
  },

  // İşlenecek kaynak görüntüyü (orijinal ya da silme uygulanmış) GPU'ya yükler
  setSource(src) {
    this.renderer.setImage(src);
    this.blur = this.renderer.blurCanvas;
    this.small = downscale(src, 200);
    this.thumbRenderer.setImage(this.small, this.blur);
  },

  /* ---------- akıllı silme ---------- */
  syncHeal() {
    const key = JSON.stringify(this.s.removals || []);
    if (key === this.healKey || key === this._healPending) return;
    this._healPending = key;
    this._healChain = this._healChain.then(() => this._doHeal()).catch((e) => {
      console.error(e);
      this.healCanvas = null; this.healApplied = []; this.healKey = null; this._healPending = null;
      $('hintTag').classList.add('hidden');
      toast('Silme işlemi başarısız oldu');
    });
  },

  async _doHeal() {
    const target = clone(this.s.removals || []);
    const key = JSON.stringify(target);
    if (key === this.healKey || !this.record) return;
    const recId = this.record.id;
    const applied = this.healApplied || [];
    let base = null, start = 0;
    if (target.length) {
      if (this.healCanvas && applied.length <= target.length && JSON.stringify(target.slice(0, applied.length)) === JSON.stringify(applied)) {
        base = this.healCanvas; start = applied.length;
      } else base = copyCanvas(this.preview);
      if (target.length > start) {
        const hint = $('hintTag');
        hint.textContent = 'Siliniyor…'; hint.classList.remove('hidden');
        await applyRemovals(base, target.slice(start));
        hint.classList.add('hidden');
      }
    }
    if (!this.record || this.record.id !== recId) return;
    this.healCanvas = base; this.healApplied = target; this.healKey = key;
    if (this._healPending === key) this._healPending = null;
    this.setSource(base || this.preview);
    this.clearBrush();
    this.renderNow();
    if (this.tool === 'suggest' || this.tool === 'presets') this.refreshPanel();
  },

  getAnalysis() {
    if (!this._an || this._anKey !== this.healKey) {
      const ctx = this.small.getContext('2d', { willReadFrequently: true });
      this._an = analyzeImage(ctx.getImageData(0, 0, this.small.width, this.small.height));
      this._anKey = this.healKey;
    }
    return this._an;
  },

  /* ---------- fırça ---------- */
  brushLayout() {
    const bl = $('brushLayer');
    const c = this.canvas;
    Object.assign(bl.style, { left: c.offsetLeft + 'px', top: c.offsetTop + 'px', width: c.offsetWidth + 'px', height: c.offsetHeight + 'px' });
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.offsetWidth * dpr), h = Math.round(c.offsetHeight * dpr);
    if (bl.width !== w || bl.height !== h) { bl.width = w; bl.height = h; this.drawStroke(); }
  },
  clearBrush() { const bl = $('brushLayer'); bl.getContext('2d').clearRect(0, 0, bl.width, bl.height); this.stroke = null; },
  drawStroke(preview) {
    const bl = $('brushLayer');
    const ctx = bl.getContext('2d');
    ctx.clearRect(0, 0, bl.width, bl.height);
    const st = this.stroke || preview;
    if (!st) return;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = ctx.fillStyle = '#ff3b5c';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const r = st.r * bl.width;
    ctx.lineWidth = r * 2;
    const P = st.pts.map(([u, v]) => [u * bl.width, v * bl.height]);
    ctx.beginPath();
    if (P.length === 1) { ctx.arc(P[0][0], P[0][1], r, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.moveTo(P[0][0], P[0][1]); for (const [x, y] of P.slice(1)) ctx.lineTo(x, y); ctx.stroke(); }
    ctx.restore();
  },
  brushUV() { const rect = this.canvas.getBoundingClientRect(); return (this.ui.brush ?? 28) / rect.width; },
  showBrushPreview() { this.brushLayout(); this.drawStroke({ pts: [[0.5, 0.5]], r: this.brushUV() }); },
  hideBrushPreview() { setTimeout(() => { if (!this.stroke) this.clearBrush(); }, 600); },
  strokePoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
  },
  finishStroke() {
    const st = this.stroke;
    if (!st) return;
    const W = this.renderer.srcW, H = this.renderer.srcH;
    let sc = 1;
    const pts = [];
    let last = null;
    for (const [u, v] of st.pts) {
      if (last && Math.hypot(u - last[0], v - last[1]) < st.r * 0.35) continue;
      const [x, y, s] = displayToSource(u, v, this.s, W, H);
      sc = s; last = [u, v];
      pts.push([Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
    }
    // yarıçap: çıktı tuvali pikseli -> kaynak pikseli -> uzun kenara göre normalize
    const r = st.r * this.canvas.width / sc / Math.max(W, H);
    this.s.removals.push({ pts, r: Math.round(r * 1e5) / 1e5 });
    this.commit();
    this.refreshPanel();
    this.renderNow();
  },

  async close(fromPop = false) {
    if (!this.record) return;
    await this.save(true);
    this.record = null;
    if (this.bitmap && this.bitmap.close) this.bitmap.close();
    this.bitmap = null;
    showView('library');
    if (!fromPop && history.state && history.state.editor) history.back();
    lib.refresh();
  },

  async save(withThumb) {
    if (!this.record) return;
    const r = this.record;
    if (withThumb) { try { await this._healChain; } catch { /* yoksay */ } }
    r.settings = clone(this.s);
    r.edited = isEdited(this.s);
    if (withThumb) r.thumb = await this.renderThumb(r, true);
    await db.put(r);
  },

  // Kütüphane küçük resmini düzenlenmiş haliyle üretir
  async renderThumb(rec, current = false) {
    let rnd = this.thumbRenderer;
    if (!current) {
      const bmp = await decode(rec.blob);
      const small = downscale(bmp, 480);
      if (bmp.close) bmp.close();
      await applyRemovals(small, (rec.settings || {}).removals);
      rnd.setImage(small);
    } else {
      rnd.setImage(downscale(this.healCanvas || this.preview, 480), this.blur);
    }
    rnd.render(rec.settings || this.s);
    const blob = await canvasToBlob(this.thumbCanvas, 'image/jpeg', 0.85);
    if (current) rnd.setImage(this.small, this.blur);
    return blob;
  },

  /* ---------- işleme ---------- */
  update() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.renderNow(); });
  },

  renderNow() {
    if (!this.record) return;
    this.syncHeal();
    const cropMode = this.tool === 'crop';
    const showMask = this.tool === 'masks' && this.ui.maskShow && this.s.masks.length ? (this.ui.maskSel ?? 0) : -1;
    this.renderer.render(this.s, { ignoreCrop: cropMode, bypass: this.before, showMask });
    this.relayout();
    clearTimeout(this._histT);
    this._histT = setTimeout(() => this.computeHistogram(), 120);
  },

  relayout() {
    if (this.tool === 'crop') this.crop.layout();
    if (this.tool === 'masks') this.maskUI.draw();
    if (this.tool === 'remove') this.brushLayout();
  },

  computeHistogram() {
    const c = this._hc || (this._hc = document.createElement('canvas'));
    const W = 160, H = Math.max(1, Math.round(W * this.canvas.height / this.canvas.width));
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.canvas, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++;
      l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
    }
    this.histData = { r, g, b, l };
    if (this.showHisto) this.drawHistogram();
    if (this.tool === 'curve' && this.onHistogram) this.onHistogram();
  },

  drawHistogram() {
    const cv = $('histo');
    const ctx = cv.getContext('2d');
    const { r, g, b } = this.histData;
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    let mx = 1;
    for (let i = 2; i < 254; i++) mx = Math.max(mx, r[i], g[i], b[i]);
    ctx.globalCompositeOperation = 'lighter';
    for (const [arr, col] of [[r, 'rgba(255,60,60,.75)'], [g, 'rgba(60,220,90,.75)'], [b, 'rgba(70,120,255,.75)']]) {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let i = 0; i < 256; i++) ctx.lineTo(i / 255 * W, H - Math.min(1, arr[i] / mx) * (H - 4));
      ctx.lineTo(W, H); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  },

  /* ---------- geçmiş ---------- */
  commit() {
    const snap = JSON.stringify(this.s);
    if (snap === this.history[this.hIndex]) return;
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(snap);
    if (this.history.length > 100) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.updateUndo();
    this.markTools();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.save(false), 800);
  },

  undo() { if (this.hIndex > 0) { this.hIndex--; this.restore(); } },
  redo() { if (this.hIndex < this.history.length - 1) { this.hIndex++; this.restore(); } },
  restore() {
    this.s = JSON.parse(this.history[this.hIndex]);
    this.presetState = null;
    this.updateUndo(); this.markTools(); this.refreshPanel(); this.renderNow();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.save(false), 800);
  },
  updateUndo() {
    $('undoBtn').disabled = this.hIndex <= 0;
    $('redoBtn').disabled = this.hIndex >= this.history.length - 1;
  },

  /* ---------- araçlar ---------- */
  buildTools() {
    const nav = $('tools');
    nav.innerHTML = '';
    for (const t of TOOLS) {
      const b = el('button', { class: 'tool', 'data-tool': t.id, onclick: () => this.setTool(t.id) }, icon(t.icon), el('span', {}, t.label), el('span', { class: 'dot' }));
      nav.append(b);
    }
  },

  markTools() {
    document.querySelectorAll('#tools .tool').forEach(b => {
      const id = b.dataset.tool;
      b.classList.toggle('active', id === this.tool);
      b.classList.toggle('changed', toolChanged(id, this.s));
    });
  },

  setTool(id) {
    if (id === 'auto') { this.auto(); return; }
    if (this.tool === id && id !== 'light') { id = null; }
    if (this.tool !== id) this.presetState = null;
    this.tool = id;
    this.onHistogram = null;
    if (id === 'crop') this.resetZoom();
    $('viewport').classList.toggle('cropping', id === 'crop');
    this.crop.show(id === 'crop');
    this.maskUI.show(id === 'masks');
    $('brushLayer').classList.toggle('hidden', id !== 'remove');
    if (id !== 'remove') this.clearBrush();
    $('hintTag').classList.add('hidden');
    this.markTools();
    this.refreshPanel();
    this.renderNow();
    const btn = document.querySelector(`#tools .tool[data-tool="${id}"]`);
    if (btn) btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  },

  refreshPanel() {
    const panel = $('panel');
    const scroll = panel.scrollTop;
    panel.innerHTML = '';
    const p = this.tool ? buildPanel(this, this.tool) : null;
    if (p) panel.append(p);
    panel.scrollTop = scroll;
    if (this.tool === 'masks') this.maskUI.show(true);
    if (this.tool === 'crop') this.crop.show(true);
    requestAnimationFrame(() => this.relayout());
  },

  auto() {
    const ctx = this.small.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, this.small.width, this.small.height);
    Object.assign(this.s, autoTone(data));
    this.update(); this.commit();
    if (this.tool !== 'light') this.setTool('light'); else this.refreshPanel();
    toast('Otomatik ayarlar uygulandı');
  },

  renderPresetThumbs(list) {
    const src = this.thumbCanvas;
    let i = 0;
    const step = () => {
      if (!this.record || (this.tool !== 'presets' && this.tool !== 'suggest')) return;
      const t0 = performance.now();
      while (i < list.length && performance.now() - t0 < 24) {
        const [cv, p] = list[i++];
        if (!cv.isConnected) continue;
        const st = deepMerge(defaultSettings(), clone(p.s));
        st.geo = clone(this.s.geo); st.masks = clone(this.s.masks); st.removals = this.s.removals;
        this.thumbRenderer.render(st);
        cv.width = src.width; cv.height = src.height;
        cv.getContext('2d').drawImage(src, 0, 0);
      }
      if (i < list.length) requestAnimationFrame(step);
    };
    step();
  },

  /* ---------- üst çubuk ---------- */
  bindTopbar() {
    $('backBtn').onclick = () => this.close();
    $('undoBtn').onclick = () => this.undo();
    $('redoBtn').onclick = () => this.redo();
    $('histBtn').onclick = () => {
      this.showHisto = !this.showHisto;
      localStorage.setItem('lm-histo', this.showHisto ? '1' : '0');
      $('histo').classList.toggle('hidden', !this.showHisto);
      $('histBtn').classList.toggle('on', this.showHisto);
      if (this.showHisto && this.histData) this.drawHistogram();
    };
    const cmp = $('compareBtn');
    const on = (e) => { e.preventDefault(); this.before = true; $('beforeTag').classList.remove('hidden'); this.renderNow(); };
    const off = () => { if (!this.before) return; this.before = false; $('beforeTag').classList.add('hidden'); this.renderNow(); };
    cmp.addEventListener('pointerdown', on);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, off));
    cmp.addEventListener('contextmenu', e => e.preventDefault());
    $('moreBtn').onclick = () => this.moreMenu();
    $('exportBtn').onclick = () => this.exportSheet();
  },

  moreMenu() {
    openSheet((sheet, close) => {
      sheet.append(
        menuItem('copy', 'Ayarları kopyala', () => {
          this.clipboard = adjustmentsOnly(this.s);
          localStorage.setItem('lm-clipboard', JSON.stringify(this.clipboard));
          close(); toast('Ayarlar kopyalandı');
        }),
        menuItem('paste', 'Ayarları yapıştır', () => {
          close();
          if (!this.clipboard) { toast('Kopyalanmış ayar yok'); return; }
          const base = defaultSettings(); base.geo = this.s.geo; base.masks = this.s.masks; base.removals = this.s.removals;
          this.s = deepMerge(base, clone(this.clipboard));
          this.update(); this.commit(); this.refreshPanel(); toast('Ayarlar yapıştırıldı');
        }),
        menuItem('reset', 'Orijinale döndür', async () => {
          close();
          if (!await confirmSheet('Tüm düzenlemeler sıfırlansın mı?', 'Kırpma ve maskeler dahil tüm ayarlar kaldırılacak. Geri alabilirsiniz.', 'Sıfırla', true)) return;
          this.s = defaultSettings(); this.presetState = null;
          this.update(); this.commit(); this.refreshPanel();
        }),
        menuItem('info', 'Fotoğraf bilgisi', () => {
          close();
          const r = this.record;
          const [w, h] = this.renderer.outputSize(this.s).map((v, i) => Math.round(v * (i ? this.bitmap.height / this.preview.height : this.bitmap.width / this.preview.width)));
          openSheet((sh) => sh.append(el('h3', {}, 'Fotoğraf bilgisi'),
            info('Dosya', r.name || '—'), info('Orijinal boyut', `${this.bitmap.width} × ${this.bitmap.height}`),
            info('Kırpılmış boyut', `${w} × ${h}`), info('Dosya boyutu', (r.blob.size / 1048576).toFixed(2) + ' MB'),
            info('Eklenme', new Date(r.created).toLocaleString('tr-TR'))));
        }),
        menuItem('trash', 'Fotoğrafı sil', async () => {
          close();
          if (!await confirmSheet('Fotoğrafı sil', 'Bu fotoğraf ve düzenlemeleri cihazdan silinecek.', 'Sil', true)) return;
          const id = this.record.id;
          this.record = null;
          await db.del(id);
          showView('library');
          if (history.state && history.state.editor) history.back();
          lib.refresh();
        }, 'danger'));
    });
  },

  /* ---------- dışa aktarma ---------- */
  exportSheet() {
    const st = JSON.parse(localStorage.getItem('lm-export') || '{"size":"full","q":92,"fmt":"jpeg"}');
    const persist = () => localStorage.setItem('lm-export', JSON.stringify(st));
    openSheet((sheet, close) => {
      const [fw, fh] = this.fullOutputSize();
      const build = () => {
        sheet.innerHTML = '<div class="grab"></div>';
        sheet.append(el('h3', {}, 'Dışa aktar'),
          el('div', { class: 'field' }, el('label', {}, 'Boyut'),
            segmented([['full', `Tam (${fw}×${fh})`], ['2048', '2048 px'], ['1080', '1080 px']], st.size, (k) => { st.size = k; persist(); build(); })),
          el('div', { class: 'field' }, el('label', {}, 'Biçim'),
            segmented([['jpeg', 'JPEG'], ['png', 'PNG']], st.fmt, (k) => { st.fmt = k; persist(); build(); })));
        if (st.fmt === 'jpeg') sheet.append(slider({ label: 'Kalite', min: 50, max: 100, step: 1, def: 92, get: () => st.q, set: (v) => { st.q = v; }, onCommit: persist }));
        const canShare = !!(navigator.share && navigator.canShare);
        sheet.append(el('div', { class: 'btnrow', style: { marginTop: '16px' } },
          canShare ? el('button', { class: 'btn primary', style: { flex: 1, justifyContent: 'center' }, onclick: () => { close(); this.doExport(st, 'share'); } }, icon('share'), 'Paylaş') : null,
          el('button', { class: 'btn' + (canShare ? '' : ' primary'), style: { flex: 1, justifyContent: 'center' }, onclick: () => { close(); this.doExport(st, 'download'); } }, icon('download'), 'Kaydet')));
      };
      build();
    });
  },

  fullOutputSize() {
    const sx = this.bitmap.width / this.preview.width;
    const [w, h] = this.renderer.outputSize(this.s);
    return [Math.round(w * sx), Math.round(h * sx)];
  },

  async doExport(opt, mode) {
    busy(true);
    await new Promise(r => setTimeout(r, 30));
    const rnd = this.renderer;
    try {
      const [fw, fh] = this.fullOutputSize();
      let scale = 1;
      if (opt.size !== 'full') scale = Math.min(1, Number(opt.size) / Math.max(fw, fh));
      // tarayıcı sınırları: doku boyutu ve tuval alanı (iOS ~16.7 MP)
      const srcLong = Math.max(this.bitmap.width, this.bitmap.height) * scale;
      const texScale = Math.min(1, rnd.maxTex / srcLong);
      scale *= texScale;
      const area = fw * fh * scale * scale;
      if (area > 16.7e6) scale *= Math.sqrt(16.7e6 / area);
      const removals = this.s.removals || [];
      const srcArea = this.bitmap.width * this.bitmap.height * scale * scale;
      if (removals.length && srcArea > 16.7e6) scale *= Math.sqrt(16.7e6 / srcArea);
      const srcW = Math.round(this.bitmap.width * scale), srcH = Math.round(this.bitmap.height * scale);
      let src = scale >= 0.999 ? this.bitmap : downscale(this.bitmap, Math.max(srcW, srcH));
      if (removals.length) {
        if (src === this.bitmap) src = copyCanvas(this.bitmap);
        await applyRemovals(src, removals);
      }
      rnd.setImage(src, this.blur);
      rnd.render(this.s, {});
      const type = opt.fmt === 'png' ? 'image/png' : 'image/jpeg';
      const blob = await canvasToBlob(this.canvas, type, opt.q / 100);
      rnd.setImage(this.preview, this.blur);
      this.renderNow();
      if (!blob) throw new Error('Görüntü oluşturulamadı');
      const base = (this.record.name || 'foto').replace(/\.[^.]+$/, '');
      const name = `${base}-duzenlendi.${opt.fmt === 'png' ? 'png' : 'jpg'}`;
      const file = new File([blob], name, { type });
      busy(false);
      if (mode === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name !== 'AbortError') throw e; }
      } else {
        const a = el('a', { href: URL.createObjectURL(blob), download: name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast(`${name} kaydedildi`);
      }
    } catch (e) {
      console.error(e);
      busy(false);
      rnd.setImage(this.preview, this.blur);
      this.renderNow();
      toast('Dışa aktarma başarısız: ' + e.message);
    }
  },

  /* ---------- yakınlaştırma / kaydırma ---------- */
  zoom: { z: 1, x: 0, y: 0 },
  resetZoom() { this.zoom = { z: 1, x: 0, y: 0 }; this.applyZoom(); },
  applyZoom() {
    const { z, x, y } = this.zoom;
    $('stage').style.transform = z === 1 ? '' : `translate(${x}px, ${y}px) scale(${z})`;
  },
  clampZoom() {
    const vp = $('viewport').getBoundingClientRect();
    const zm = this.zoom;
    zm.z = Math.min(8, Math.max(1, zm.z));
    if (zm.z === 1) { zm.x = 0; zm.y = 0; return; }
    zm.x = Math.min(0, Math.max(vp.width * (1 - zm.z), zm.x));
    zm.y = Math.min(0, Math.max(vp.height * (1 - zm.z), zm.y));
  },

  bindViewport() {
    const vp = $('viewport');
    const pts = new Map();
    let pinch = null, pan = null, lastTap = 0;
    const local = (e) => { const r = vp.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    vp.addEventListener('pointerdown', (e) => {
      if (this.tool === 'crop') return;
      pts.set(e.pointerId, local(e));
      vp.setPointerCapture(e.pointerId);
      if (this.tool === 'remove') {
        if (pts.size === 1) {
          this.brushLayout();
          this.stroke = { pts: [this.strokePoint(e)], r: this.brushUV() };
          this.drawStroke();
          return;
        }
        // ikinci parmak: çizimi iptal et, yakınlaştırmaya geç
        this.clearBrush();
      }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, z: this.zoom.z, x: this.zoom.x, y: this.zoom.y };
        pan = null;
      } else if (pts.size === 1) {
        const [x, y] = local(e);
        const now = Date.now();
        if (now - lastTap < 300) {
          const zm = this.zoom;
          if (zm.z > 1) this.resetZoom();
          else { const nz = 2.5; zm.x = x - (x - zm.x) * nz / zm.z; zm.y = y - (y - zm.y) * nz / zm.z; zm.z = nz; this.clampZoom(); this.applyZoom(); }
          requestAnimationFrame(() => this.relayout());
          lastTap = 0;
        } else lastTap = now;
        pan = { x, y, ox: this.zoom.x, oy: this.zoom.y };
      }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      if (this.stroke && pts.size === 1) {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ev of (evs.length ? evs : [e])) this.stroke.pts.push(this.strokePoint(ev));
        this.drawStroke();
        return;
      }
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
        const nz = Math.min(8, Math.max(1, pinch.z * d / pinch.d));
        this.zoom.z = nz;
        this.zoom.x = cx - (pinch.cx - pinch.x) * nz / pinch.z;
        this.zoom.y = cy - (pinch.cy - pinch.y) * nz / pinch.z;
        this.clampZoom(); this.applyZoom();
      } else if (pan && this.zoom.z > 1) {
        const [x, y] = local(e);
        this.zoom.x = pan.ox + x - pan.x; this.zoom.y = pan.oy + y - pan.y;
        this.clampZoom(); this.applyZoom();
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (this.stroke && pts.size === 0) {
        if (e.type === 'pointercancel') this.clearBrush(); else this.finishStroke();
      }
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) pan = null;
    };
    vp.addEventListener('pointerup', up);
    vp.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', (e) => {
      if (this.tool === 'crop') return;
      e.preventDefault();
      const [x, y] = local(e);
      const zm = this.zoom;
      const nz = Math.min(8, Math.max(1, zm.z * Math.exp(-e.deltaY * 0.002)));
      zm.x = x - (x - zm.x) * nz / zm.z; zm.y = y - (y - zm.y) * nz / zm.z; zm.z = nz;
      this.clampZoom(); this.applyZoom();
    }, { passive: false });
  },
};

function info(k, v) {
  return el('div', { class: 'toggle-row', style: { borderBottom: '1px solid var(--line)' } }, el('span', { style: { color: 'var(--muted)' } }, k), el('span', {}, v));
}

function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id));
}

/* ======================= BAŞLAT ======================= */
function boot() {
  editor.init();
  document.querySelectorAll('.file-input').forEach(inp => inp.addEventListener('change', () => { lib.importFiles(inp.files); inp.value = ''; }));
  $('libSelectBtn').onclick = () => lib.setSelecting(!lib.selecting);
  $('selBar').addEventListener('click', (e) => { const k = e.target.dataset.sel; if (k) lib.selAction(k); });
  window.addEventListener('popstate', () => { if (editor.record) editor.close(true); });
  // Sürükle-bırak (masaüstü)
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) lib.importFiles(e.dataTransfer.files); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) editor.save(false); });
  lib.refresh();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.__app = { editor, lib };
boot();
