// Fonds générés pour Promo : de l'art en formules (pas d'IA), qui bouge avec la musique.
// Même calcul que Melofinds PC (pc/mf_gen.py) : l'aperçu du téléphone = la vidéo du PC.
// Mesures par image (30 / s) : basses, médiums, aigus, coups (kick), et une « phase » qui
// avance plus vite quand les basses tapent.

export const GEN_FPS = 30;
export const GEN_SR = 22050;
const GEN_WIN = 2048;
export const GEN_STYLES = { aurore: 'Aurore', anneaux: 'Anneaux', tunnel: 'Tunnel', liquide: 'Liquide' };
export const GEN_PALETTE_NAMES = { feu: 'Feu', ocean: 'Océan', neon: 'Néon', nuit: 'Nuit' };
const GEN_PALETTES = {
  feu: [[0.55, 0.25, 0.10], [0.45, 0.30, 0.12], [1, 1, 1], [0.00, 0.08, 0.16]],
  ocean: [[0.08, 0.28, 0.42], [0.08, 0.24, 0.32], [1, 1, 1], [0.55, 0.50, 0.45]],
  neon: [[0.42, 0.18, 0.50], [0.40, 0.30, 0.45], [1, 1, 1], [0.72, 0.92, 0.18]],
  nuit: [[0.30, 0.30, 0.38], [0.30, 0.30, 0.36], [1, 1, 1], [0.10, 0.10, 0.15]],
};
const GEN_BANDS = [[20, 150], [150, 2000], [2000, 10000]];

function genFft(re, im) {  // FFT radix 2, sur place
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const genPct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); if (!s.length) return 0; const k = (s.length - 1) * p; const f = Math.floor(k); return s[f] + (s[Math.min(s.length - 1, f + 1)] - s[f]) * (k - f); };

/** Échantillons mono (22,05 kHz) → mesures par image [{ b, m, h, beat, phase }]. */
export function genFeatures(samples, sr = GEN_SR, fps = GEN_FPS, frames = null) {
  const hop = sr / fps;
  const n = frames != null ? frames : Math.max(1, Math.floor(samples.length / hop));
  const win = new Float64Array(GEN_WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (GEN_WIN - 1)));
  const binHz = sr / GEN_WIN;
  const ranges = GEN_BANDS.map(([lo, hi]) => [Math.ceil(lo / binHz), Math.ceil(hi / binHz)]);
  const raw = [[], [], []];
  const re = new Float64Array(GEN_WIN);
  const im = new Float64Array(GEN_WIN);
  for (let k = 0; k < n; k++) {
    const a = Math.floor(k * hop) - GEN_WIN / 2;
    for (let i = 0; i < GEN_WIN; i++) { const j = a + i; re[i] = (j >= 0 && j < samples.length ? samples[j] : 0) * win[i]; im[i] = 0; }
    genFft(re, im);
    for (let b = 0; b < 3; b++) {
      let s = 0;
      let c = 0;
      for (let q = ranges[b][0]; q < ranges[b][1] && q <= GEN_WIN / 2; q++) { s += re[q] * re[q] + im[q] * im[q]; c++; }
      raw[b].push(Math.log1p((c ? s / c : 0) * 1000));
    }
  }
  const hi = raw.map((r) => genPct(r, 0.95));
  const lo = raw.map((r) => genPct(r, 0.10));
  const sm = [0, 0, 0];
  let beat = 0;
  let phase = 0;
  let prev = 0;
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const out = [];
  for (let k = 0; k < n; k++) {
    const v = [0, 1, 2].map((b) => Math.min(1, Math.max(0, (raw[b][k] - lo[b]) / Math.max(1e-9, (hi[b] > 1e-9 ? hi[b] : 1) - lo[b]))));
    for (let b = 0; b < 3; b++) sm[b] += (v[b] - sm[b]) * (v[b] > sm[b] ? 0.6 : 0.15);
    const onset = Math.max(0, v[0] - prev - 0.12);
    prev = v[0];
    beat = Math.max(Math.min(1, onset * 3), beat * 0.85);
    phase += (0.5 + 1.5 * sm[0]) / fps;
    out.push({ b: r4(sm[0]), m: r4(sm[1]), h: r4(sm[2]), beat: r4(beat), phase: r4(phase) });
  }
  return out;
}

/** Une image du fond (RGBA, w × h) dans out (Uint8ClampedArray de w*h*4). */
export function genFrame(style, palette, f, w, h, out) {
  const pal = GEN_PALETTES[palette] || GEN_PALETTES.feu;
  const asp = w / h;
  const { phase: p, b, m, h: hi, beat: bt } = f;
  const sp = Math.sin(p * 0.3);
  const ox = 0.3 * Math.sin(p);
  const oy = 0.4 * Math.cos(p * 0.8);
  const light0 = 0.55 + 0.45 * b + 0.3 * bt;
  const TAU = 2 * Math.PI;
  let o = 0;
  for (let j = 0; j < h; j++) {
    const y = ((j + 0.5) / h) * 2 - 1;
    for (let i = 0; i < w; i++) {
      const x = (((i + 0.5) / w) * 2 - 1) * asp;
      const r = Math.sqrt(x * x + y * y);
      let v;
      if (style === 'anneaux') v = 0.5 + 0.5 * Math.sin(r * 14 - p * 4 - bt * 3) * Math.exp(-r * 1.2 * (1 - 0.5 * b));
      else if (style === 'tunnel') {
        const a = Math.atan2(y, x) / Math.PI;
        const z = 1 / (r + 0.15);
        v = 0.5 + 0.25 * Math.sin(z * 4 - p * 4) + 0.25 * Math.sin(a * 6 * Math.PI + p + z);
      } else if (style === 'liquide') {
        const qx = x + 0.4 * Math.sin(y * 3 + p);
        const qy = y + 0.4 * Math.sin(x * 3 - p * 1.1);
        const rx = qx + 0.3 * Math.sin(qy * 4 + p * 0.7 + 2 * b);
        const ry = qy + 0.3 * Math.sin(qx * 4 - p * 0.5);
        v = 0.5 + 0.5 * Math.sin(rx * 3 + ry * 2 + p);
      } else {
        const s = Math.sin(x * 3 + p) + Math.sin(y * 2 * (1 + 0.3 * sp) + p * 1.3) + Math.sin((x + y) * 2.5 + p * 0.7)
          + Math.sin(Math.sqrt((x + ox) ** 2 + (y - oy) ** 2) * 6 - p * 2);
        v = s / 8 + 0.5;
      }
      v += 0.025 * hi * Math.sin(x * 23 + p * 5) * Math.sin(y * 19 - p * 4);
      const t = v + 0.15 * m + 0.02 * p;
      let light = light0;
      if (style === 'tunnel') light *= Math.min(1, Math.max(0, r * 1.5)) + 0.2 * b;
      const xa = x / Math.max(asp, 1e-3);
      const vign = Math.min(1, Math.max(0, 1 - (0.45 * (xa * xa + y * y)) / 2));
      const k = light * vign * 0.85 * 255;
      for (let c = 0; c < 3; c++) {
        const col = pal[0][c] + pal[1][c] * Math.cos(TAU * (pal[2][c] * t + pal[3][c]));
        out[o + c] = Math.min(255, Math.max(0, col * k + 0.5));
      }
      out[o + 3] = 255;
      o += 4;
    }
  }
  return out;
}
