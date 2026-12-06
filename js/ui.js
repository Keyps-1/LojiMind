// Küçük DOM yardımcıları ve ortak arayüz bileşenleri.
export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

export const ICONS = {
  suggest: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"/>',
  heal: '<path d="M4 20l6-6"/><path d="M14.5 4.5l5 5-8 8-5-5z"/><path d="M3 21h8"/><path d="M18 3l.6 1.6L20 5l-1.4.5L18 7l-.6-1.5L16 5l1.4-.4z"/>',
  presets: '<path d="M4 6h16M4 12h16M4 18h10"/><circle cx="18" cy="18" r="2.5"/>',
  crop: '<path d="M6 2v14a2 2 0 002 2h14"/><path d="M2 6h14a2 2 0 012 2v14"/>',
  masks: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor" stroke="none" opacity=".45"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  curve: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M5 19C10 19 9 5 19 5"/>',
  color: '<path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z"/>',
  effects: '<path d="M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  detail: '<path d="M3 3l7 7M3 3v5M3 3h5"/><circle cx="15" cy="15" r="5"/><path d="M15 12v6M12 15h6"/>',
  auto: '<path d="M5 19l4-12h2l4 12M6.5 15h7"/><path d="M18 3l.8 2.2L21 6l-2.2.8L18 9l-.8-2.2L15 6l2.2-.8z"/>',
  rotate: '<path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.8L3 8"/><path d="M3 3v5h5"/>',
  flipH: '<path d="M12 3v18"/><path d="M8 7L3 12l5 5zM16 7l5 5-5 5z"/>',
  flipV: '<path d="M3 12h18"/><path d="M7 8l5-5 5 5zM7 16l5 5 5-5z"/>',
  reset: '<path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.8L3 8"/><path d="M3 3v5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1"/>',
  paste: '<path d="M9 4h6v3H9z"/><path d="M15 5h2a2 2 0 012 2v12a2 2 0 01-2 2H7a2 2 0 01-2-2V7a2 2 0 012-2h2"/>',
  save: '<path d="M5 3h11l4 4v14H5z"/><path d="M8 3v6h8M8 21v-7h8v7"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  radial: '<ellipse cx="12" cy="12" rx="9" ry="6"/><circle cx="12" cy="12" r="1.5"/>',
  linear: '<path d="M3 7h18M3 12h18M3 17h18" stroke-dasharray="2 2"/><path d="M3 7h18"/>',
};

export function icon(name) {
  return el('span', { style: { display: 'contents' }, html: `<svg viewBox="0 0 24 24">${ICONS[name] || ''}</svg>` });
}

export function fmt(v, step) {
  const dec = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const s = Number(v).toFixed(dec);
  return (v > 0 ? '+' : '') + (Number(s) === 0 ? (0).toFixed(dec) : s);
}

/**
 * Kaydırıcı: çift dokunuşla varsayılana döner.
 * opts: { label, min, max, step, def, get, set, onInput, onCommit, track, format }
 */
export function slider(opts) {
  const { label, min = -100, max = 100, step = 1, def = 0, get, set, onInput, onCommit, track, format } = opts;
  const valEl = el('span', { class: 'val' });
  const input = el('input', { type: 'range', min, max, step });
  const wrap = el('div', { class: 'slider' }, el('div', { class: 'row' }, el('span', { class: 'lbl' }, label), valEl), input);
  if (track) input.style.setProperty('--track', track);
  const show = (v) => {
    valEl.textContent = format ? format(v) : (min < 0 ? fmt(v, step) : String(Math.round(v)));
    wrap.classList.toggle('mod', Math.abs(v - def) > 1e-9);
  };
  const sync = () => { const v = get(); input.value = v; show(v); };
  input.addEventListener('input', () => { const v = parseFloat(input.value); set(v); show(v); onInput && onInput(v); });
  input.addEventListener('change', () => onCommit && onCommit());
  let lastTap = 0;
  const reset = () => { set(def); sync(); onInput && onInput(def); onCommit && onCommit(); };
  wrap.querySelector('.row').addEventListener('click', () => {
    const now = Date.now();
    if (now - lastTap < 350) reset();
    lastTap = now;
  });
  input.addEventListener('dblclick', reset);
  sync();
  wrap.sync = sync;
  return wrap;
}

export function segmented(items, current, onPick) {
  const seg = el('div', { class: 'seg' });
  for (const [key, label] of items) {
    seg.append(el('button', { class: key === current ? 'on' : '', onclick: () => onPick(key) }, label));
  }
  return seg;
}

export function toggle(label, value, onChange) {
  const sw = el('button', { class: 'switch' + (value ? ' on' : ''), 'aria-label': label });
  sw.addEventListener('click', () => { value = !value; sw.classList.toggle('on', value); onChange(value); });
  return el('div', { class: 'toggle-row' }, el('span', {}, label), sw);
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
}

export function openSheet(build) {
  const sheet = document.getElementById('sheet');
  const bd = document.getElementById('sheetBackdrop');
  sheet.innerHTML = '';
  sheet.append(el('div', { class: 'grab' }));
  const close = () => { sheet.classList.add('hidden'); bd.classList.add('hidden'); bd.onclick = null; };
  build(sheet, close);
  sheet.classList.remove('hidden');
  bd.classList.remove('hidden');
  bd.onclick = close;
  return close;
}

export function menuItem(iconName, label, onclick, cls = '') {
  return el('button', { class: 'menu-item ' + cls, onclick }, icon(iconName), el('span', {}, label));
}

export function busy(on) {
  let b = document.getElementById('busy');
  if (on && !b) { b = el('div', { class: 'busy', id: 'busy' }, el('div', { class: 'spinner' })); document.body.append(b); }
  if (!on && b) b.remove();
}

export function prompt(title, placeholder, initial = '') {
  return new Promise((resolve) => {
    let done = false;
    const close = openSheet((sheet, close) => {
      const inp = el('input', { class: 'text-input', placeholder, value: initial });
      sheet.append(el('h3', {}, title), inp,
        el('div', { class: 'btnrow', style: { justifyContent: 'flex-end', marginTop: '14px' } },
          el('button', { class: 'btn', onclick: () => { done = true; close(); resolve(null); } }, 'Vazgeç'),
          el('button', { class: 'btn primary', onclick: () => { done = true; close(); resolve(inp.value.trim() || null); } }, 'Kaydet')));
      setTimeout(() => inp.focus(), 50);
    });
    document.getElementById('sheetBackdrop').addEventListener('click', () => { if (!done) resolve(null); }, { once: true });
    return close;
  });
}

export function confirmSheet(title, msg, okLabel = 'Tamam', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    openSheet((sheet, close) => {
      sheet.append(el('h3', {}, title), el('p', { style: { color: 'var(--muted)', margin: '0 0 14px' } }, msg),
        el('div', { class: 'btnrow', style: { justifyContent: 'flex-end' } },
          el('button', { class: 'btn', onclick: () => { done = true; close(); resolve(false); } }, 'Vazgeç'),
          el('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { done = true; close(); resolve(true); } }, okLabel)));
    });
    document.getElementById('sheetBackdrop').addEventListener('click', () => { if (!done) resolve(false); }, { once: true });
  });
}
