// Yapay zeka worker'ına ince sarmalayıcı (ana iş parçacığı).
let worker = null, seq = 0;
const pending = new Map();
const listeners = new Set();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') { listeners.forEach(fn => fn(m)); return; }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      m.ok ? p.res(m.res) : p.rej(new Error(m.error));
    };
    worker.onerror = (e) => {
      const err = new Error(e.message || 'Yapay zeka modülü yüklenemedi (internet bağlantısını kontrol edin)');
      for (const p of pending.values()) p.rej(err);
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

function call(type, args, transfer = []) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    getWorker().postMessage({ id, type, args }, transfer);
  });
}

export const ai = {
  onProgress(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  status: () => call('status'),
  warm: (models) => call('warm', { models }),
  // imageData: en uzun kenarı ≤1024 olan görüntü
  encode: (key, imageData) => call('encode', { key, data: imageData.data, width: imageData.width, height: imageData.height }),
  segment: (key, points) => call('segment', { key, points }),
  inpaint: (imageData, mask) => {
    const data = new Uint8ClampedArray(imageData.data);
    const m = new Uint8Array(mask);
    return call('inpaint', { data, w: imageData.width, h: imageData.height, mask: m }, [data.buffer, m.buffer]);
  },
};
