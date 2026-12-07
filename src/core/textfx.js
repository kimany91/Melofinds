// Animations des paroles pour Promo : même calcul que Melofinds PC (pc/mf_textfx.py), image par image
// (30 / s) : l'aperçu du téléphone = la vidéo du PC. Les « hasards » sont fixes (même ligne → mêmes secousses).

export const FX_FPS = 30;
export const PROMO_FX = { aucune: 'Aucune', pop: 'Pop', rebond: 'Rebond', glitch: 'Glitch', lag: 'Lag', arcade: 'Arcade',
  tremble: 'Tremble', neon: 'Néon', gothique: 'Gothique', zoom: 'Zoom' };
export const FX_NEON = [255, 255, 255];  // lueur blanche douce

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
  // Effets sobres, comme les vidéos de paroles pro : ils jouent à l'apparition de la phrase,
  // en petit, puis le texte reste net et immobile (lisible).
  if (fx === 'pop') {
    if (t < 0.09) s.sx = s.sy = 1.12 - (t / 0.09) * 0.12;
  } else if (fx === 'zoom') {
    if (t < 0.2) { const e = 1 - (1 - t / 0.2) ** 3; s.sx = s.sy = 1.25 - 0.25 * e; s.alpha = e; }
  } else if (fx === 'rebond') {
    if (t < 0.4) {
      const u = t / 0.4 - 1;
      const e = 1 + 2.70158 * u ** 3 + 1.70158 * u ** 2;
      s.dy = 40 * (1 - e);
      s.sx = s.sy = 0.9 + 0.1 * e;
    }
    s.alpha = Math.min(1, t / 0.08);
  } else if (fx === 'glitch') {
    if (k < 6) {
      s.split = 6 * (1 - k / 6);
      if (k < 4) s.dx = (fxRnd(seed, k) - 0.5) * 12;
    }
  } else if (fx === 'lag') {
    if (t < 0.3) {
      const q = Math.floor(t * 10) / 10;
      s.dy = 30 * (1 - q / 0.3);
      s.alpha = q === 0 ? 0.6 : 1;
    }
  } else if (fx === 'arcade') {
    const step = Math.max(0.02, Math.min(0.05, 0.6 / Math.max(1, n)));
    const shown = Math.min(n, Math.floor(t / step) + 1);
    if (shown < n) s.reveal = shown;
  } else if (fx === 'tremble') {
    const j = Math.floor(k / 2);
    s.dx = (fxRnd(seed, j * 3) - 0.5) * 5;
    s.dy = (fxRnd(seed, j * 3 + 1) - 0.5) * 5;
    s.rot = (fxRnd(seed, j * 3 + 2) - 0.5) * 0.8;
  } else if (fx === 'neon') {
    s.alpha = k === 1 || k === 4 ? 0.25 : 1;
    s.glow = s.alpha;
  } else if (fx === 'gothique') {
    if (t < 0.4) { const e = 1 - (1 - t / 0.4) ** 3; s.dy = -40 * (1 - e); s.blur = 6 * (1 - e); }
    s.alpha = Math.min(1, t / 0.25);
  }
  for (const key of Object.keys(s)) if (key !== 'reveal') s[key] = fxR(s[key]);
  return s;
}
