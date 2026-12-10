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
export const PROMO_WARPS = { aucune: 'Aucune', coupure: 'Coupure', signal: 'No signal', encre: 'Encre', epines: 'Épines', biais: 'Biais',
  etire: 'Étiré', tranches: 'Tranches', onde: 'Onde', pics: 'Pics', vague: 'Vague' };
export const WARP_STEP = 2;
// pin « drip » / « spike » : texte intact, seul le bas des lettres coule (sous WARP_DRIP de la zone) ou seul leur haut
// jaillit (au-dessus de WARP_SPIKE) — l'autre ligne ne bouge pas
export const WARP_DRIP = 0.6, WARP_SPIKE = 0.4;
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
  const q = j % 12, w = Math.floor(j / 12);  // après l'apparition : une petite secousse possible toutes les 0,8 s
  const kick = j >= 12 && q < 3 && fxRnd(seed, 3100 + w) < 0.5;
  const sign = fxRnd(seed, 3300 + w) < 0.5 ? 1 : -1;
  if (kind === 'coupure') {  // coupé net en deux : les deux moitiés glissent en sens contraire, puis se recollent
    let cut = 0.42 + 0.16 * fxRnd(seed, 3);
    let off = 44 * (1 - fxOut3(Math.min(1, t / 0.35)));
    if (kick) { cut = 0.3 + 0.4 * fxRnd(seed, 3200 + w); off = [22, -10, 4][q] * sign; }
    if (Math.abs(off) < 0.5) return null;
    return { rows: [[0, fxR(cut), fxR(-off)], [fxR(cut), 1, fxR(off)]] };
  }
  if (kind === 'biais') {  // le texte arrive penché (cisaillé) et se redresse ; petits coups de biais ensuite
    let sh = 60 * (1 - fxOut3(Math.min(1, t / 0.3)));
    if (kick) sh = [26, -12, 5][q] * sign;
    if (Math.abs(sh) < 0.5) return null;
    const c = warpCuts(16);
    return { rows: c.slice(0, -1).map((a, i) => [fxR(a), fxR(c[i + 1]), fxR(sh * (0.5 - (a + c[i + 1]) / 2))]) };
  }
  if (kind === 'etire') {  // le texte arrive étiré en hauteur et se tasse d'un coup ; petits rebonds ensuite
    let ky = 1 + 0.45 * (1 - fxOut3(Math.min(1, t / 0.3)));
    if (kick) ky = [1.25, 1.1, 1.03][q];
    ky = warpQ(ky);
    if (ky === 1) return null;
    return { cols: [[0, 1, fxR(ky)]], pin: 'mid' };
  }
  if (kind === 'signal') {  // « no signal » : lignes de balayage, bandes qui décrochent et lignes qui sautent, par salves
    const n = 24;
    const c = warpCuts(n);
    const dx = Array(n).fill(0);
    const a = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : 0.72));
    if (j < 4) {  // l'image s'accroche à l'apparition
      for (let i = 0; i < n; i++) {
        if (fxRnd(seed, 5000 + j * 32 + i) < 0.55) dx[i] = (fxRnd(seed, 5100 + j * 32 + i) - 0.5) * 90 * (1 - j / 4);
        if (fxRnd(seed, 5200 + j * 32 + i) < 0.15) a[i] = 0.25;
      }
    } else {
      const b = Math.floor(j / 9);
      if (j % 9 < 2 && fxRnd(seed, 5300 + b) < 0.45) {
        const i0 = Math.floor(fxRnd(seed, 5400 + b) * (n - 4));
        const len = 2 + Math.floor(fxRnd(seed, 5500 + b) * 4);
        for (let i = i0; i < i0 + len; i++) dx[i] = (fxRnd(seed, 5600 + b) < 0.5 ? 1 : -1) * (12 + 28 * fxRnd(seed, 5700 + b * 8 + (i % 8)));
        a[Math.floor(fxRnd(seed, 5800 + b) * n)] = 0.15;
      }
    }
    return { rows: c.slice(0, -1).map((u, i) => [fxR(u), fxR(c[i + 1]), fxR(dx[i]), fxR(a[i])]) };
  }
  const n = 48;
  const c = warpCuts(n);
  const mids = c.slice(0, -1).map((a, i) => (a + c[i + 1]) / 2);
  const colsOf = (spikes, cap, pin) => ({ cols: mids.map((u, i) => [fxR(c[i]), fxR(c[i + 1]), fxR(warpQ(Math.min(cap, 1 + spikes.reduce((s, [p, h, wd]) => s + h * Math.exp(-Math.abs(u - p) / wd), 0))))]), pin });
  if (kind === 'encre') {  // l'encre coule : quelques lettres s'allongent vers le bas, lentement, puis restent
    const drips = [];
    for (let i = 0; i < 5 + Math.floor(fxRnd(seed, 40) * 3); i++) {
      const g = fxOut3(Math.max(0, Math.min(1, (t - 0.6 * fxRnd(seed, 60 + i)) / 1.0)));
      drips.push([fxRnd(seed, 50 + i), (0.5 + 0.9 * fxRnd(seed, 70 + i)) * g, 0.006 + 0.006 * fxRnd(seed, 80 + i)]);
    }
    return colsOf(drips, 2.4, 'drip');
  }
  if (kind === 'epines') {  // des épines fines jaillissent du haut des lettres, par salves, et retombent
    const b = Math.floor(j / 6);
    const fall = (1 - (j % 6) / 6) ** 2;
    const spikes = [];
    for (let i = 0; i < 4 + Math.floor(fxRnd(seed, 1200 + b) * 3); i++) spikes.push([fxRnd(seed, 1300 + b * 8 + i), (0.6 + 0.9 * fxRnd(seed, 1400 + b * 8 + i)) * fall * (b === 0 ? 1.3 : 1), 0.006 + 0.006 * fxRnd(seed, 1500 + b * 8 + i)]);
    return colsOf(spikes, 2.6, 'spike');
  }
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
