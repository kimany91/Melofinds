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

// ---------------------------------------------------------------------------
// Déformations : le texte lui-même est découpé et déformé (pas un filtre posé dessus). Même calcul que
// Melofinds PC (mf_textfx.warp) : bandes horizontales qui glissent (rows : [u0, u1, dx]) ou colonnes
// étirées en hauteur (cols : [u0, u1, ky], autour du point d'accroche du texte). u = position dans le bloc de texte (0 → 1). Change 15 fois / s.
export const PROMO_WARPS = { aucune: 'Aucune', tranches: 'Tranches', onde: 'Onde', pics: 'Pics', vague: 'Vague' };
export const WARP_STEP = 2;
const warpCuts = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);
const warpQ = (x) => Math.round(x * 50) / 50;

export function fxWarp(kind, k, seed) {
  if (!PROMO_WARPS[kind] || kind === 'aucune') return null;
  const j = Math.floor(k / WARP_STEP);
  const t = (j * WARP_STEP) / FX_FPS;
  if (kind === 'tranches') {  // glitch : le texte se déchire en tranches qui glissent, par salves
    if (j >= 3 && fxRnd(seed, 7000 + Math.floor(j / 2)) >= 0.3) return null;
    const n = 4 + Math.floor(fxRnd(seed, 7100 + j) * 5);
    const cuts = [0, ...Array.from({ length: n - 1 }, (_, i) => fxRnd(seed, 7200 + j * 16 + i)).sort((a, b) => a - b), 1];
    const rows = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      if (cuts[i + 1] - cuts[i] < 0.02) continue;
      const r = fxRnd(seed, 7400 + j * 16 + i);
      const dx = r < 0.4 ? 0 : (r < 0.7 ? 1 : -1) * (18 + 80 * fxRnd(seed, 7600 + j * 16 + i));
      rows.push([fxR(cuts[i]), fxR(cuts[i + 1]), fxR(dx)]);
    }
    if (rows.length) rows[rows.length - 1][1] = 1;
    return { rows };
  }
  if (kind === 'onde') {  // le texte ondule : chaque bande glisse sur une vague qui monte
    const c = warpCuts(20);
    return { rows: c.slice(0, -1).map((a, i) => [fxR(a), fxR(c[i + 1]), fxR(16 * Math.sin(2 * Math.PI * (1.3 * ((a + c[i + 1]) / 2) - 1.4 * t)))]) };
  }
  const n = 48;
  const c = warpCuts(n);
  const mids = c.slice(0, -1).map((a, i) => (a + c[i + 1]) / 2);
  if (kind === 'pics') {  // les lettres s'étirent en pics qui jaillissent et filent le long de la ligne
    const p = (0.1 + 0.8 * fxRnd(seed, 1) + t * 0.75) % 1;
    const spikes = [[p, 1.2, 0.022]];
    const w = Math.floor(j / 3);
    const fade = 1 - ((j % 3) / 3) * 0.6;
    for (let i = 0; i < 3; i++) spikes.push([fxRnd(seed, 900 + w * 8 + i), (0.35 + 0.75 * fxRnd(seed, 1000 + w * 8 + i)) * fade, 0.012 + 0.02 * fxRnd(seed, 1100 + w * 8 + i)]);
    return { cols: mids.map((u, i) => [fxR(c[i]), fxR(c[i + 1]), fxR(warpQ(Math.min(2.6, 1 + spikes.reduce((s, [q, h, wd]) => s + h * Math.exp(-Math.abs(u - q) / wd), 0))))]), pin: 'mid' };
  }
  // vague : les lettres grandissent et rétrécissent en vague, comme une onde sonore
  return { cols: mids.map((u, i) => [fxR(c[i]), fxR(c[i + 1]), fxR(warpQ(1 + 0.3 * Math.sin(2 * Math.PI * (1.2 * u - 1.3 * t))))]), pin: 'mid' };
}
