// Ton eğrisi: monoton kübik interpolasyon (Fritsch–Carlson) ile 256 girişli LUT üretimi.
export const IDENTITY = () => [[0, 0], [1, 1]];

export function isIdentity(pts) {
  return pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1;
}

export function curvesAreIdentity(c) {
  return isIdentity(c.rgb) && isIdentity(c.r) && isIdentity(c.g) && isIdentity(c.b);
}

export function makeInterpolator(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  if (n < 2) return () => ys[0] ?? 0;
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(xs[i + 1] - xs[i] || 1e-6);
    m.push((ys[i + 1] - ys[i]) / (dx[i]));
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = dx[i], s = (x - xs[i]) / h;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * t[i + 1];
  };
}

export function buildCurveLUT(curve) {
  const fm = makeInterpolator(curve.rgb), fr = makeInterpolator(curve.r), fg = makeInterpolator(curve.g), fb = makeInterpolator(curve.b);
  const out = new Uint8Array(256 * 4);
  const cl = v => Math.max(0, Math.min(1, v));
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    out[i * 4] = Math.round(cl(fr(cl(fm(x)))) * 255);
    out[i * 4 + 1] = Math.round(cl(fg(cl(fm(x)))) * 255);
    out[i * 4 + 2] = Math.round(cl(fb(cl(fm(x)))) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}
