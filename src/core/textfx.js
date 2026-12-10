// Animations des paroles pour Promo : même calcul que Melofinds PC (pc/mf_textfx.py), image par image
// (30 / s) : l'aperçu du téléphone = la vidéo du PC. Les « hasards » sont fixes (même ligne → mêmes secousses).

export const FX_FPS = 30;
export const PROMO_FX = { aucune: 'Aucune', fondu: 'Fondu', montee: 'Montée', glisse: 'Glisse', cascade: 'Mot à mot',
  gothique: 'Mise au point', neon: 'Lueur', arcade: 'Machine', pop: 'Pop', zoom: 'Zoom', choc: 'Choc', rebond: 'Rebond',
  lag: 'Saccade', glitch: 'Glitch', tremble: 'Tremble' };
export const FX_NEON = [255, 255, 255];  // lueur blanche douce
export const FX_SPLIT = [[235, 64, 90], [64, 200, 235]];  // glitch : dédoublement discret (couleurs adoucies)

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

const fxSmooth = (x) => x * x * (3 - 2 * x);
const fxOut3 = (u) => { const v = 1 - u; return 1 - v * v * v; };
const fxOut4 = (u) => { const v = 1 - u; return 1 - v * v * v * v; };
/** Mots de la ligne : [début, longueur] en lettres (séparés par des espaces). */
function fxWords(text) {
  const out = [];
  [...String(text)].forEach((ch, i) => {
    if (ch === ' ') return;
    const last = out[out.length - 1];
    if (last && last[0] + last[1] === i) last[1] += 1; else out.push([i, 1]);
  });
  return out;
}

/** État de l'image k (0 = apparition) d'une ligne de d secondes et n lettres (text : la ligne, pour « mot à mot »).
 *  reveal ≥ 0 : seules les reveal premières lettres sont montrées, puis rr lettres à l'opacité ra (le reste attend). */
export function fxState(fx, k, d, n, seed, text = '') {
  const t = k / FX_FPS;
  const s = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, reveal: -1, rr: 0, ra: 0, split: 0, gx: 0, gy: 0, ga: 0, glow: 0 };
  // Effets sobres, comme les vidéos de paroles pro : courbes douces, l'effet joue à l'apparition de la phrase,
  // puis le texte reste net et immobile (lisible). Fondu / Montée / Glisse s'effacent aussi en douceur à la fin.
  const out = d >= 0.8 ? Math.min(1, (d - t) / 0.12) : 1;
  if (fx === 'fondu') {
    s.alpha = fxSmooth(Math.min(1, t / 0.3)) * out;
  } else if (fx === 'montee') {
    s.dy = 26 * (1 - fxOut4(Math.min(1, t / 0.45)));
    s.alpha = fxSmooth(Math.min(1, t / 0.25)) * out;
  } else if (fx === 'glisse') {
    s.dx = -46 * (1 - fxOut4(Math.min(1, t / 0.4)));
    s.alpha = fxSmooth(Math.min(1, t / 0.22)) * out;
  } else if (fx === 'cascade') {  // les mots arrivent l'un après l'autre en fondu
    const ws = fxWords(text);
    if (ws.length > 1) {
      const iv = Math.min(0.18, Math.max(0.06, (d * 0.45) / ws.length));
      const j = Math.min(ws.length - 1, Math.floor(t / iv + 1e-9));
      const a = Math.min(1, (t - j * iv) / iv);
      if (j < ws.length - 1 || a < 1) { s.reveal = ws[j][0]; s.rr = ws[j][1]; s.ra = fxSmooth(a); }
    } else s.alpha = fxSmooth(Math.min(1, t / 0.15));
  } else if (fx === 'pop') {
    s.sx = s.sy = 1.07 - 0.07 * fxOut3(Math.min(1, t / 0.12));
  } else if (fx === 'zoom') {
    const e = fxOut3(Math.min(1, t / 0.25));
    s.sx = s.sy = 1.15 - 0.15 * e;
    s.alpha = e;
  } else if (fx === 'choc') {  // arrive gros et flou, se pose net en 4 images
    const e = fxOut3(Math.min(1, t / 0.14));
    s.sx = s.sy = 1.2 - 0.2 * e;
    s.blur = 3 * (1 - e);
  } else if (fx === 'rebond') {
    if (t < 0.4) {
      const u = t / 0.4 - 1;
      const e = 1 + 2.2 * u * u * u + 1.2 * u * u;
      s.dy = 30 * (1 - e);
      s.sx = s.sy = 0.94 + 0.06 * e;
    }
    s.alpha = Math.min(1, t / 0.1);
  } else if (fx === 'glitch') {  // 5 images : léger dédoublement qui se résorbe, deux petites secousses
    if (k < 5) {
      s.split = 4 * (1 - k / 5);
      if (k < 3) s.dx = (fxRnd(seed, k) - 0.5) * 10;
    }
  } else if (fx === 'lag') {
    if (t < 0.3) {
      const q = Math.floor(t * 10) / 10;
      s.dy = 30 * (1 - q / 0.3);
      s.alpha = q === 0 ? 0.6 : 1;
    }
  } else if (fx === 'arcade') {  // lettre par lettre, chaque lettre apparaît en fondu
    const step = Math.max(0.02, Math.min(0.05, 0.6 / Math.max(1, n)));
    const shown = Math.floor(t / step + 1e-9);
    if (shown < n) { s.reveal = shown; s.rr = 1; s.ra = t / step - shown; }
  } else if (fx === 'tremble') {
    const j = Math.floor(k / 3);
    s.dx = (fxRnd(seed, j * 3) - 0.5) * 3;
    s.dy = (fxRnd(seed, j * 3 + 1) - 0.5) * 3;
    s.rot = (fxRnd(seed, j * 3 + 2) - 0.5) * 0.4;
  } else if (fx === 'neon') {  // la lueur monte doucement, sans clignoter
    s.alpha = fxSmooth(Math.min(1, t / 0.2));
    s.glow = fxSmooth(Math.min(1, t / 0.5));
  } else if (fx === 'gothique') {  // sort du flou en descendant un peu
    const e = fxOut3(Math.min(1, t / 0.45));
    s.dy = -18 * (1 - e);
    s.blur = 7 * (1 - e);
    s.alpha = fxSmooth(Math.min(1, t / 0.3));
  }
  for (const key of Object.keys(s)) if (key !== 'reveal' && key !== 'rr') s[key] = fxR(s[key]);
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
