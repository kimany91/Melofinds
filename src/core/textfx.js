// Animations des paroles pour Promo : même calcul que Melofinds PC (pc/mf_textfx.py), image par image
// (30 / s) : l'aperçu du téléphone = la vidéo du PC. Les « hasards » sont fixes (même ligne → mêmes secousses).

export const FX_FPS = 30;
export const PROMO_FX = { aucune: 'Aucune', pop: 'Pop', rebond: 'Rebond', glitch: 'Glitch', lag: 'Lag', arcade: 'Arcade',
  tremble: 'Tremble', neon: 'Néon', gothique: 'Gothique', zoom: 'Zoom' };
export const FX_NEON = [255, 43, 214];

export function fxRnd(seed, k) {
  let x = (Math.imul(seed >>> 0, 374761393) + Math.imul(k, 668265263)) >>> 0;
  x = Math.imul((x ^ (x >>> 13)) >>> 0, 1274126177) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}
export function fxSeed(text, i) {
  let s = Number((BigInt(i + 1) * 2654435761n) & 0xFFFFFFFFn);
  for (const ch of [...String(text)].slice(0, 40)) s = (Math.imul(s, 31) + ch.codePointAt(0)) >>> 0;
  return s >>> 0;
}
const fxR = (x) => Math.floor(x * 100 + 0.5) / 100 + 0;

/** État de l'image k (0 = apparition) d'une ligne de d secondes et n lettres. */
export function fxState(fx, k, d, n, seed) {
  const t = k / FX_FPS;
  const s = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, reveal: -1, split: 0, gx: 0, gy: 0, ga: 0, glow: 0 };
  if (fx === 'pop') {
    if (t < 0.09) s.sx = s.sy = 1.12 - (t / 0.09) * 0.12;
  } else if (fx === 'zoom') {
    if (t < 0.25) { const e = 1 - (1 - t / 0.25) ** 3; s.sx = s.sy = 1.6 - 0.6 * e; s.alpha = e; }
  } else if (fx === 'rebond') {
    const a = Math.exp(-6 * t);
    s.dy = t < 0.9 ? -140 * Math.exp(-7 * t) * Math.abs(Math.cos(13 * t)) : 0;
    s.sx = 1 + 0.14 * a * Math.sin(26 * t);
    s.sy = 1 - 0.14 * a * Math.sin(26 * t);
    if (t < 0.06) s.alpha = t / 0.06;
  } else if (fx === 'glitch') {
    if (t < 0.33 || fxRnd(seed, Math.floor(k / 3)) < 0.12) {
      s.dx = (fxRnd(seed, k * 7 + 1) - 0.5) * 60;
      s.dy = (fxRnd(seed, k * 7 + 2) - 0.5) * 16;
      s.split = 8 + fxRnd(seed, k * 7 + 3) * 16;
      s.sx = 1 + (fxRnd(seed, k * 7 + 4) - 0.5) * 0.16;
      if (fxRnd(seed, k * 7 + 5) < 0.12) s.alpha = 0;
    }
  } else if (fx === 'lag') {
    const q = Math.floor(t * 8) / 8;
    if (q < 0.5) s.dx = -220 * (1 - q / 0.5);
    const j = Math.floor(t * 6);
    if (fxRnd(seed, j) < 0.18) {
      s.dx += (fxRnd(seed, j * 3 + 1) - 0.5) * 50;
      s.dy += (fxRnd(seed, j * 3 + 2) - 0.5) * 24;
      s.gx = -s.dx * 0.5 - 30; s.gy = 10; s.ga = 0.45;
    } else if (q < 0.5) { s.gx = 70; s.ga = 0.35; }
  } else if (fx === 'arcade') {
    const step = Math.max(0.02, Math.min(0.05, 0.6 / Math.max(1, n)));
    const shown = Math.min(n, Math.floor(t / step) + 1);
    if (shown < n) s.reveal = shown;
    else {
      const end = n * step;
      if (t >= end && t < end + 0.3 && Math.floor((t - end) / 0.075) % 2 === 0) s.alpha = 0.35;
    }
  } else if (fx === 'tremble') {
    const j = Math.floor(k / 2);
    s.dx = (fxRnd(seed, j * 3) - 0.5) * 14;
    s.dy = (fxRnd(seed, j * 3 + 1) - 0.5) * 14;
    s.rot = (fxRnd(seed, j * 3 + 2) - 0.5) * 3;
  } else if (fx === 'neon') {
    s.glow = 1;
    if (t < 0.5) { s.alpha = fxRnd(seed, k) > 0.45 || k % 5 === 4 ? 1 : 0.15; s.glow = s.alpha; }
    else if (fxRnd(seed, k + 999) < 0.03) { s.alpha = 0.3; s.glow = 0.3; }
  } else if (fx === 'gothique') {
    if (t < 0.3) { s.dy = -220 * (1 - (t / 0.3) ** 2); s.blur = 8 * (1 - t / 0.3); }
    else if (t < 0.5) {
      const w = Math.sin((Math.PI * (t - 0.3)) / 0.2);
      s.dy = -30 * w; s.sy = 1 - 0.08 * w; s.sx = 1 + 0.05 * w;
    } else s.rot = 1.2 * Math.sin((t - 0.5) * 2.5);
    s.alpha = Math.min(1, t / 0.12);
  }
  for (const key of Object.keys(s)) if (key !== 'reveal') s[key] = fxR(s[key]);
  return s;
}
