// Maske katmanı (SVG): seçili maskenin tutamaçlarını çizer ve sürüklemeyi yönetir.
const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export function createMaskOverlay(ed) {
  const svg = document.getElementById('maskOverlay');
  const canvas = document.getElementById('glCanvas');
  let visible = false;
  let drag = null;

  const cur = () => ed.s.masks[ed.ui.maskSel ?? 0];
  const crop = () => ed.s.geo.crop;
  // yönlendirilmiş normalize -> katman pikseli
  const toPx = (x, y) => { const c = crop(), W = canvas.offsetWidth, H = canvas.offsetHeight; return [(x - c.x) / c.w * W, (y - c.y) / c.h * H]; };
  const fromClient = (cx, cy) => {
    const r = svg.getBoundingClientRect(), c = crop();
    return [c.x + (cx - r.left) / r.width * c.w, c.y + (cy - r.top) / r.height * c.h];
  };

  function draw() {
    svg.innerHTML = '';
    const m = cur();
    if (!visible || !m) { svg.classList.add('hidden'); return; }
    svg.classList.remove('hidden');
    const L = canvas.offsetLeft, T = canvas.offsetTop, W = canvas.offsetWidth, H = canvas.offsetHeight;
    Object.assign(svg.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const c = crop();
    if (m.type === 'radial') {
      const [cx, cy, rx, ry] = m.a;
      const [px, py] = toPx(cx, cy);
      const rpx = rx / c.w * W, rpy = ry / c.h * H;
      const f = Math.max(0.01, (m.feather ?? 50) / 100);
      svg.append(svgEl('ellipse', { class: 'ml', cx: px, cy: py, rx: rpx, ry: rpy }));
      svg.append(svgEl('ellipse', { class: 'ml dash', cx: px, cy: py, rx: rpx * (1 - f), ry: rpy * (1 - f) }));
      svg.append(svgEl('ellipse', { class: 'hit', cx: px, cy: py, rx: rpx, ry: rpy, 'data-k': 'move' }));
      svg.append(svgEl('circle', { class: 'mh', cx: px + rpx, cy: py, r: 9, 'data-k': 'rx' }));
      svg.append(svgEl('circle', { class: 'mh', cx: px - rpx, cy: py, r: 9, 'data-k': 'rx' }));
      svg.append(svgEl('circle', { class: 'mh', cx: px, cy: py + rpy, r: 9, 'data-k': 'ry' }));
      svg.append(svgEl('circle', { class: 'mh', cx: px, cy: py - rpy, r: 9, 'data-k': 'ry' }));
      svg.append(svgEl('circle', { class: 'mh center', cx: px, cy: py, r: 10, 'data-k': 'move' }));
    } else {
      const [x1, y1, x2, y2] = m.a;
      const [ax, ay] = toPx(x1, y1), [bx, by] = toPx(x2, y2);
      let dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len * (W + H), ny = dx / len * (W + H);
      for (const [px, py, dash] of [[ax, ay, false], [bx, by, true], [(ax + bx) / 2, (ay + by) / 2, true]]) {
        svg.append(svgEl('line', { class: 'ml' + (dash ? ' dash' : ''), x1: px - nx, y1: py - ny, x2: px + nx, y2: py + ny }));
      }
      svg.append(svgEl('line', { class: 'ml dash', x1: ax, y1: ay, x2: bx, y2: by }));
      svg.append(svgEl('circle', { class: 'mh', cx: ax, cy: ay, r: 9, 'data-k': 'p1' }));
      svg.append(svgEl('circle', { class: 'mh', cx: bx, cy: by, r: 9, 'data-k': 'p2' }));
      svg.append(svgEl('circle', { class: 'mh center', cx: (ax + bx) / 2, cy: (ay + by) / 2, r: 10, 'data-k': 'move' }));
    }
  }

  svg.addEventListener('pointerdown', (e) => {
    const k = e.target.getAttribute && e.target.getAttribute('data-k');
    if (!k) return;
    e.stopPropagation();
    svg.setPointerCapture(e.pointerId);
    const [x, y] = fromClient(e.clientX, e.clientY);
    drag = { k, x, y, a: [...cur().a] };
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const m = cur();
    const [x, y] = fromClient(e.clientX, e.clientY);
    const dx = x - drag.x, dy = y - drag.y;
    const a = drag.a;
    if (drag.k === 'move') {
      m.a = m.type === 'radial' ? [a[0] + dx, a[1] + dy, a[2], a[3]] : [a[0] + dx, a[1] + dy, a[2] + dx, a[3] + dy];
    } else if (drag.k === 'rx') m.a[2] = Math.max(0.01, Math.abs(x - a[0]));
    else if (drag.k === 'ry') m.a[3] = Math.max(0.01, Math.abs(y - a[1]));
    else if (drag.k === 'p1') { m.a[0] = x; m.a[1] = y; }
    else if (drag.k === 'p2') { m.a[2] = x; m.a[3] = y; }
    ed.update();
    draw();
  });
  const end = () => { if (drag) { drag = null; ed.commit(); } };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  return {
    show(on) { visible = on; draw(); },
    draw,
  };
}
