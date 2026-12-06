// WebGL görüntü işleme motoru: tüm düzenlemeler tek bir fragment shader'da gerçek zamanlı uygulanır.
import { buildCurveLUT, curvesAreIdentity } from './curve.js';
import { hslToRgb } from './color.js';

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main(){
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_img;
uniform sampler2D u_blur;
uniform sampler2D u_lut;

uniform vec4 u_size;      // srcW, srcH, orientW, orientH
uniform vec4 u_crop;      // x, y, w, h (yönlendirilmiş uzayda, normalize)
uniform vec4 u_geo;       // açı(rad), ölçek, rot90, bypass
uniform vec4 u_flags;     // flipX, flipY, useLut, showMask(-1 yok)
uniform vec4 u_tone1;     // exposure, contrast, highlights, shadows
uniform vec4 u_tone2;     // whites, blacks, temp, tint
uniform vec4 u_col;       // vibrance, saturation, texture, clarity
uniform vec4 u_fx;        // dehaze, sharpen, noise, grain
uniform vec4 u_vig;       // amount, mid, feather, grainSize
uniform vec4 u_misc;      // outAspect, hasHsl, hasGrade, gradeBalance
uniform vec4 u_hsl[8];    // hue, sat, lum
uniform vec4 u_gSh;
uniform vec4 u_gMid;
uniform vec4 u_gHi;
uniform vec4 u_gGlob;
uniform vec4 u_mA[4];
uniform vec4 u_mB[4];     // feather, invert, type(0 yok,1 radyal,2 doğrusal), -
uniform vec4 u_mAdj1[4];  // exposure, contrast, highlights, shadows
uniform vec4 u_mAdj2[4];  // temp, tint, saturation, clarity

float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 toLin(vec3 c){ return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGam(vec3 c){ return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

vec3 rgb2hsl(vec3 c){
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  float l = (mx + mn) * 0.5;
  float h = 0.0; float s = 0.0;
  float d = mx - mn;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, l);
}
float hue2rgb(float p, float q, float t){
  t = fract(t);
  if (t < 1.0/6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0/3.0) return p + (q - p) * (2.0/3.0 - t) * 6.0;
  return p;
}
vec3 hsl2rgb(vec3 hsl){
  if (hsl.y < 1e-5) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(hue2rgb(p, q, hsl.x + 1.0/3.0), hue2rgb(p, q, hsl.x), hue2rgb(p, q, hsl.x - 1.0/3.0));
}

// Renk bantlarının merkezleri (derece): kırmızı, turuncu, sarı, yeşil, camgöbeği, mavi, mor, macenta
float bandC(int i){
  if (i == 0) return 0.0; if (i == 1) return 30.0; if (i == 2) return 60.0; if (i == 3) return 120.0;
  if (i == 4) return 180.0; if (i == 5) return 240.0; if (i == 6) return 280.0; return 320.0;
}
float bandL(int i){
  if (i == 0) return 40.0; if (i == 1) return 30.0; if (i == 2) return 30.0; if (i == 3) return 60.0;
  if (i == 4) return 60.0; if (i == 5) return 60.0; if (i == 6) return 40.0; return 40.0;
}
float bandR(int i){
  if (i == 0) return 30.0; if (i == 1) return 30.0; if (i == 2) return 60.0; if (i == 3) return 60.0;
  if (i == 4) return 60.0; if (i == 5) return 40.0; if (i == 6) return 40.0; return 40.0;
}

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float maskWeight(vec4 A, vec4 B, vec2 P, vec2 os){
  float w = 0.0;
  if (B.z < 1.5) {
    vec2 q = (P - A.xy * os) / max(A.zw * os, vec2(1.0));
    float r = length(q);
    float f = clamp(B.x, 0.01, 1.0);
    w = 1.0 - smoothstep(1.0 - f, 1.0, r);
  } else {
    vec2 a = A.xy * os; vec2 b = A.zw * os; vec2 ab = b - a;
    float t = dot(P - a, ab) / max(dot(ab, ab), 1.0);
    w = 1.0 - smoothstep(0.0, 1.0, t);
  }
  if (B.y > 0.5) w = 1.0 - w;
  return w;
}

vec3 tex(vec2 p){ return texture2D(u_img, p).rgb; }

void main(){
  vec2 os = u_size.zw;
  vec2 orient = u_crop.xy + v_uv * u_crop.zw;
  vec2 d = (orient - 0.5) * os;
  float ca = cos(u_geo.x), sa = sin(u_geo.x);
  d = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) / u_geo.y;
  vec2 o = d / os + 0.5;
  if (u_flags.x > 0.5) o.x = 1.0 - o.x;
  if (u_flags.y > 0.5) o.y = 1.0 - o.y;
  vec2 s = o;
  float rot = u_geo.z;
  if (rot > 0.5 && rot < 1.5) s = vec2(o.y, 1.0 - o.x);
  else if (rot > 1.5 && rot < 2.5) s = 1.0 - o;
  else if (rot > 2.5) s = vec2(1.0 - o.y, o.x);
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec3 c = tex(s);
  if (u_geo.w > 0.5) { gl_FragColor = vec4(c, 1.0); return; }

  vec2 tx = 1.0 / u_size.xy;

  // Gürültü azaltma (kenar korumalı)
  float nr = u_fx.z;
  if (nr > 0.0) {
    vec3 sum = c; float ws = 1.0;
    float sig = 0.0015 + 0.03 * nr * nr;
    for (int i = -1; i <= 1; i++) {
      for (int j = -1; j <= 1; j++) {
        if (i == 0 && j == 0) continue;
        vec3 n = tex(s + vec2(float(i), float(j)) * tx * (1.0 + nr));
        vec3 df = n - c;
        float w = exp(-dot(df, df) / sig);
        sum += n * w; ws += w;
      }
    }
    c = mix(c, sum / ws, min(nr * 1.2, 1.0));
  }

  // Keskinleştirme ve doku
  if (u_fx.y > 0.0 || u_col.z != 0.0) {
    vec3 b1 = (tex(s + vec2(tx.x, 0.0)) + tex(s - vec2(tx.x, 0.0)) + tex(s + vec2(0.0, tx.y)) + tex(s - vec2(0.0, tx.y))) * 0.25;
    vec3 b2 = (tex(s + tx * 3.0) + tex(s - tx * 3.0) + tex(s + vec2(tx.x, -tx.y) * 3.0) + tex(s + vec2(-tx.x, tx.y) * 3.0)) * 0.25;
    c += (c - b1) * u_fx.y * 2.0;
    c += (luma(c) - luma(b2)) * u_col.z * 0.9;
    c = clamp(c, 0.0, 1.0);
  }

  // Yerel maskeler: piksel başına parametre modülasyonu
  vec4 m1 = vec4(0.0); vec4 m2 = vec4(0.0); float showW = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 B = u_mB[i];
    if (B.z > 0.5) {
      float w = maskWeight(u_mA[i], B, orient * os, os);
      m1 += w * u_mAdj1[i];
      m2 += w * u_mAdj2[i];
      if (abs(u_flags.w - float(i)) < 0.5) showW = w;
    }
  }

  float exposure = u_tone1.x + m1.x;
  float contrast = clamp(u_tone1.y + m1.y, -1.0, 1.0);
  float highlights = clamp(u_tone1.z + m1.z, -1.5, 1.5);
  float shadows = clamp(u_tone1.w + m1.w, -1.5, 1.5);
  float temp = clamp(u_tone2.z + m2.x, -1.5, 1.5);
  float tint = clamp(u_tone2.w + m2.y, -1.5, 1.5);
  float saturation = clamp(u_col.y + m2.z, -1.0, 2.0);
  float clarity = u_col.w + m2.w;

  vec3 lin = toLin(c);

  // Beyaz dengesi
  vec3 wb = vec3(1.0 + temp * 0.3, 1.0 - tint * 0.25, 1.0 - temp * 0.3);
  wb.rb *= 1.0 + tint * 0.1;
  wb = max(wb, vec3(0.05));
  wb /= luma(wb);
  lin *= wb;

  // Puslanmayı gider
  float dz = u_fx.x;
  if (dz != 0.0) {
    vec3 bl = texture2D(u_blur, s).rgb;
    float dark = min(min(bl.r, bl.g), bl.b);
    float t = clamp(1.0 - dz * 0.55 * dark, 0.25, 2.0);
    float A = 0.9;
    lin = max((lin - A * (1.0 - t)) / t, 0.0);
  }

  lin *= exp2(exposure);
  vec3 p = toGam(lin);

  // Vurgular / gölgeler / beyazlar / siyahlar (parlaklık üzerinde)
  float L = luma(p);
  float nL = L;
  nL += highlights * 0.35 * smoothstep(0.4, 1.2, nL);
  float Lc = clamp(nL, 0.0, 1.0);
  nL += shadows * (shadows > 0.0 ? 1.6 : 0.9) * Lc * (1.0 - Lc) * (1.0 - Lc);
  nL *= 1.0 + u_tone2.x * 0.3 * smoothstep(0.3, 1.0, nL);
  nL += u_tone2.y * 0.12 * (1.0 - smoothstep(0.0, 0.5, nL));
  if (abs(nL - L) > 1e-5) {
    float r = min(nL / max(L, 1e-4), 4.0);
    p = mix(p + (nL - L), p * r, 0.5);
  }
  p = clamp(p, 0.0, 1.0);

  // Kontrast (S eğrisi)
  if (contrast > 0.0) p = mix(p, p * p * (3.0 - 2.0 * p), contrast);
  else if (contrast < 0.0) p = mix(p, 0.5 - sin(asin(clamp(1.0 - 2.0 * p, -1.0, 1.0)) / 3.0), -contrast);

  // Netlik (yerel kontrast)
  if (clarity != 0.0) {
    vec3 bl = texture2D(u_blur, s).rgb;
    float detail = luma(c) - luma(bl);
    float l2 = luma(p);
    float mid = clamp(1.0 - pow(2.0 * l2 - 1.0, 2.0), 0.0, 1.0);
    p += detail * clarity * 1.3 * mid;
    p = mix(vec3(luma(p)), p, 1.0 + clarity * 0.1);
  }
  if (dz != 0.0) p = mix(vec3(luma(p)), p, 1.0 + dz * 0.25);
  p = clamp(p, 0.0, 1.0);

  // Ton eğrisi
  if (u_flags.z > 0.5) {
    p.r = texture2D(u_lut, vec2(p.r * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).r;
    p.g = texture2D(u_lut, vec2(p.g * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).g;
    p.b = texture2D(u_lut, vec2(p.b * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).b;
  }

  // HSL karıştırıcı
  if (u_misc.y > 0.5) {
    vec3 hsl = rgb2hsl(p);
    float hue = hsl.x * 360.0;
    vec3 adj = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float dd = hue - bandC(i);
      dd = dd - 360.0 * floor((dd + 180.0) / 360.0);
      float w = dd < 0.0 ? 1.0 + dd / bandL(i) : 1.0 - dd / bandR(i);
      w = clamp(w, 0.0, 1.0);
      w = w * w * (3.0 - 2.0 * w);
      adj += w * u_hsl[i].xyz;
    }
    float s0 = hsl.y;
    hsl.x = fract((hue + adj.x * 30.0) / 360.0);
    hsl.y = clamp(hsl.y * (1.0 + adj.y), 0.0, 1.0);
    vec3 np = hsl2rgb(hsl);
    float sw = smoothstep(0.0, 0.3, s0);
    np *= 1.0 + adj.z * 0.45 * sw;
    p = clamp(np, 0.0, 1.0);
  }

  // Renk derecelendirme
  if (u_misc.z > 0.5) {
    float l3 = luma(p);
    float b = u_misc.w;
    float shw = 1.0 - smoothstep(0.0, 0.55 - b * 0.25, l3);
    float hiw = smoothstep(0.45 - b * 0.25, 1.0, l3);
    float mdw = clamp(1.0 - shw - hiw, 0.0, 1.0);
    vec4 g = u_gSh * shw + u_gMid * mdw + u_gHi * hiw + u_gGlob;
    p += g.rgb + g.a;
    p = clamp(p, 0.0, 1.0);
  }

  // Canlılık ve doygunluk
  float l4 = luma(p);
  float sat = max(max(p.r, p.g), p.b) - min(min(p.r, p.g), p.b);
  float vib = u_col.x;
  p = mix(vec3(l4), p, 1.0 + vib * (1.0 - sat) * (vib > 0.0 ? 1.2 : 1.0));
  p = mix(vec3(l4), p, 1.0 + saturation);
  p = clamp(p, 0.0, 1.0);

  // Vinyet
  float va = u_vig.x;
  if (va != 0.0) {
    vec2 vc = (v_uv - 0.5) * 2.0;
    float r = length(vc) / 1.41421;
    float mid = 0.2 + 0.8 * u_vig.y;
    float fw = 0.05 + 0.9 * u_vig.z;
    float vw = smoothstep(mid - fw * 0.5, mid + fw * 0.5, r);
    if (va < 0.0) p *= 1.0 + va * vw;
    else p = mix(p, vec3(1.0), va * vw);
  }

  // Gren
  float gr = u_fx.w;
  if (gr > 0.0) {
    vec2 g = v_uv * vec2(u_misc.x, 1.0) * (700.0 / (0.4 + u_vig.w * 2.2));
    float n = vnoise(g) + vnoise(g * 2.13 + 17.0) * 0.5 - 0.75;
    p += n * gr * 0.3;
  }

  if (u_flags.w > -0.5) p = mix(p, vec3(1.0, 0.15, 0.2), showW * 0.55);

  gl_FragColor = vec4(clamp(p, 0.0, 1.0), 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader derleme hatası: ' + log);
  }
  return sh;
}

// Kaynağı hedef uzun kenara kadar kademeli küçültür (yumuşak örnekleme).
export function downscale(src, maxLong) {
  let w = src.width, h = src.height;
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
  let cur = src;
  while (w / 2 >= tw && h / 2 >= th) {
    w = Math.round(w / 2); h = Math.round(h / 2);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, w, h);
    cur = c;
  }
  const out = document.createElement('canvas');
  out.width = tw; out.height = th;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, tw, th);
  return out;
}

function gaussianBlur(data, w, h, radius) {
  const sigma = radius / 2;
  const k = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let i = -radius; i <= radius; i++) {
      const xx = Math.min(w - 1, Math.max(0, x + i));
      const o = (y * w + xx) * 4, kk = k[i + radius];
      r += data[o] * kk; g += data[o + 1] * kk; b += data[o + 2] * kk;
    }
    const t = (y * w + x) * 3; tmp[t] = r; tmp[t + 1] = g; tmp[t + 2] = b;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let i = -radius; i <= radius; i++) {
      const yy = Math.min(h - 1, Math.max(0, y + i));
      const t = (yy * w + x) * 3, kk = k[i + radius];
      r += tmp[t] * kk; g += tmp[t + 1] * kk; b += tmp[t + 2] * kk;
    }
    const o = (y * w + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  }
}

function gradeVec(g) {
  const s = (g.s || 0) / 100;
  const [r, gg, b] = hslToRgb(((g.h || 0) % 360) / 360, 1, 0.5);
  const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
  return [(r - l) * s * 0.3, (gg - l) * s * 0.3, (b - l) * s * 0.3, (g.l || 0) / 100 * 0.15];
}

export function orientedSize(w, h, rot) { return rot % 2 ? [h, w] : [w, h]; }

export function straightenScale(w, h, angleDeg) {
  const a = Math.abs(angleDeg) * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false, alpha: false };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('Bu cihaz WebGL desteklemiyor.');
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Program bağlama hatası: ' + gl.getProgramInfoLog(prog));
    this.prog = prog;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      const name = info.name.replace(/\[0\]$/, '');
      this.u[name] = gl.getUniformLocation(prog, name);
    }
    this.texImg = this._mkTex();
    this.texBlur = this._mkTex();
    this.texLut = this._mkTex();
    this._lutKey = null;
    this._updateLut({ rgb: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] });
    gl.uniform1i(this.u.u_img, 0);
    gl.uniform1i(this.u.u_blur, 1);
    gl.uniform1i(this.u.u_lut, 2);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }

  _mkTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // source: canvas / ImageBitmap; blurSource isteğe bağlı (aynı bulanık dokuyu yeniden kullanmak için)
  setImage(source, blurCanvas) {
    const gl = this.gl;
    this.srcW = source.width; this.srcH = source.height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texImg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    this.blurCanvas = blurCanvas || Renderer.makeBlur(source);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texBlur);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.blurCanvas);
  }

  static makeBlur(source) {
    const small = downscale(source, 200);
    const ctx = small.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, small.width, small.height);
    gaussianBlur(img.data, small.width, small.height, 4);
    ctx.putImageData(img, 0, 0);
    return small;
  }

  _updateLut(curve) {
    const key = JSON.stringify(curve);
    if (key === this._lutKey) return;
    this._lutKey = key;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texLut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildCurveLUT(curve));
  }

  // Çıktı boyutunu (kaynak dokusu piksellerinde) hesaplar
  outputSize(settings, ignoreCrop = false) {
    const g = settings.geo;
    const [ow, oh] = orientedSize(this.srcW, this.srcH, g.rot);
    const c = ignoreCrop ? { w: 1, h: 1 } : g.crop;
    return [Math.max(1, Math.round(ow * c.w)), Math.max(1, Math.round(oh * c.h))];
  }

  render(st, opts = {}) {
    const gl = this.gl;
    const { ignoreCrop = false, bypass = false, showMask = -1 } = opts;
    let [w, h] = opts.size || this.outputSize(st, ignoreCrop);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.prog);
    const g = st.geo;
    const [ow, oh] = orientedSize(this.srcW, this.srcH, g.rot);
    const crop = ignoreCrop ? { x: 0, y: 0, w: 1, h: 1 } : g.crop;
    const U = this.u;
    gl.uniform4f(U.u_size, this.srcW, this.srcH, ow, oh);
    gl.uniform4f(U.u_crop, crop.x, crop.y, crop.w, crop.h);
    gl.uniform4f(U.u_geo, g.angle * Math.PI / 180, straightenScale(ow, oh, g.angle), g.rot, bypass ? 1 : 0);
    const identity = curvesAreIdentity(st.curve);
    if (!identity) this._updateLut(st.curve);
    gl.uniform4f(U.u_flags, g.flipH ? 1 : 0, g.flipV ? 1 : 0, identity ? 0 : 1, showMask);
    const p = (v) => (v || 0) / 100;
    gl.uniform4f(U.u_tone1, st.exposure, p(st.contrast), p(st.highlights), p(st.shadows));
    gl.uniform4f(U.u_tone2, p(st.whites), p(st.blacks), p(st.temp), p(st.tint));
    gl.uniform4f(U.u_col, p(st.vibrance), p(st.saturation), p(st.texture), p(st.clarity));
    gl.uniform4f(U.u_fx, p(st.dehaze), p(st.sharpen), p(st.noise), p(st.grain));
    gl.uniform4f(U.u_vig, p(st.vignette), p(st.vigMid), p(st.vigFeather), p(st.grainSize));
    const hasHsl = st.hsl.some(b => b.h || b.s || b.l);
    const gr = st.grade;
    const hasGrade = ['shadows', 'midtones', 'highlights', 'global'].some(k => gr[k].s || gr[k].l);
    gl.uniform4f(U.u_misc, w / h, hasHsl ? 1 : 0, hasGrade ? 1 : 0, p(gr.balance));
    const hsl = new Float32Array(32);
    st.hsl.forEach((b, i) => { hsl[i * 4] = p(b.h); hsl[i * 4 + 1] = p(b.s); hsl[i * 4 + 2] = p(b.l); });
    gl.uniform4fv(U.u_hsl, hsl);
    gl.uniform4fv(U.u_gSh, gradeVec(gr.shadows));
    gl.uniform4fv(U.u_gMid, gradeVec(gr.midtones));
    gl.uniform4fv(U.u_gHi, gradeVec(gr.highlights));
    gl.uniform4fv(U.u_gGlob, gradeVec(gr.global));
    const mA = new Float32Array(16), mB = new Float32Array(16), m1 = new Float32Array(16), m2 = new Float32Array(16);
    (st.masks || []).slice(0, 4).forEach((m, i) => {
      if (m.hidden) return;
      mA.set(m.a, i * 4);
      mB.set([p(m.feather), m.invert ? 1 : 0, m.type === 'radial' ? 1 : 2, 0], i * 4);
      m1.set([m.exposure || 0, p(m.contrast), p(m.highlights), p(m.shadows)], i * 4);
      m2.set([p(m.temp), p(m.tint), p(m.saturation), p(m.clarity)], i * 4);
    });
    gl.uniform4fv(U.u_mA, mA);
    gl.uniform4fv(U.u_mB, mB);
    gl.uniform4fv(U.u_mAdj1, m1);
    gl.uniform4fv(U.u_mAdj2, m2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texImg);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBlur);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texLut);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
