// Choix de l'extrait (Promo), à la milliseconde, comme dans CapCut : début et fin réglés à la main,
// jamais croisés, durée entre TRIM_MIN et TRIM_MAX. Même calcul que Melofinds PC (pc/mf_trim.py).

export const TRIM_MIN = 1;
export const TRIM_MAX = 180;

export const trimMs = (t) => Math.round((Number(t) || 0) * 1000) / 1000;

// 83.0456 → « 1:23.046 »
export function trimFmt(t) {
  const ms = Math.max(0, Math.round((Number(t) || 0) * 1000));
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

// « 1:23.046 », « 1:23,5 », « 83.046 », « 1:23 » → secondes (null si illisible)
export function trimParse(s) {
  const m = String(s ?? '').trim().replace(',', '.').match(/^(?:(\d+):)?(\d+(?:\.\d*)?)$/);
  if (!m) return null;
  const sec = Number(m[2]);
  if (m[1] != null && sec >= 60) return null;
  return trimMs(Number(m[1] || 0) * 60 + sec);
}

// Règle un bord (« start » ou « end ») ou déplace tout l'extrait (« move ») : le bord réglé s'arrête contre
// l'autre (comme une poignée de CapCut), qui ne bouge que pour garder la durée dans [TRIM_MIN, TRIM_MAX] et rester dans le son (total 0 = inconnu).
export function trimClamp(start, end, total, which = 'start') {
  const T = Number(total) > 0 ? Number(total) : Infinity;
  const min = Math.min(TRIM_MIN, Number.isFinite(T) ? T : TRIM_MIN);
  let s = Math.max(0, Number(start) || 0);
  let e = Math.max(0, Number(end) || 0);
  if (which === 'move') {
    const d = Math.max(min, Math.min(TRIM_MAX, e - s, T));
    s = Math.min(Math.max(0, s), T - d);
    e = s + d;
  } else if (which === 'end') {
    e = Math.min(Math.max(e, s + min), T);
    if (e - s < min) s = Math.max(0, e - min);
    if (e - s > TRIM_MAX) s = e - TRIM_MAX;
  } else {
    e = Math.min(e, T);
    s = Math.max(0, Math.min(s, e - min, T - min));
    if (e - s < min) e = Math.min(T, s + min);
    if (e - s > TRIM_MAX) e = s + TRIM_MAX;
  }
  s = trimMs(s);
  e = trimMs(e);
  return { start: s, end: e, dur: trimMs(e - s) };
}

export const TRIM_FLASH = 0.5;  // s : une ligne affichée moins longtemps passe en coup de vent (illisible)

// Paroles datées depuis le début d'un extrait de `dur` s (elles peuvent déborder avant 0 ou après la fin)
// → ramenées dans l'extrait sans « flash » aux bords : une ligne coupée par le début ou par la fin de
// l'extrait qui resterait moins de `flash` s à l'écran est retirée. À la fin, la ligne d'avant reste
// alors jusqu'au bout (au lieu de laisser passer la suivante en un éclair au moment du cut).
export function trimFitLines(lines, dur, flash = TRIM_FLASH) {
  const rows = (lines || []).filter((x) => x && x.s != null).map((x) => ({ ...x })).sort((x, y) => x.s - y.s);
  const out = [];
  const plain = [];
  for (const l of rows) {
    const s0 = Number(l.s);
    const e0 = l.e != null ? Number(l.e) : s0 + 1;
    if (e0 <= 0.05 || s0 >= dur - 0.05) continue;
    const o = { ...l, s: trimMs(Math.max(0, s0)), e: trimMs(Math.min(dur, e0)) };
    plain.push(o);
    if (o.e - o.s < flash && (s0 < 0 || e0 >= dur - 0.01)) {
      if (s0 >= 0 && out.length && out[out.length - 1].e >= s0 - 0.05) out[out.length - 1].e = trimMs(dur);
      continue;
    }
    out.push(o);
  }
  return out.length || !plain.length ? out : plain;
}

// Les paroles sont datées depuis le début de l'extrait : le début avance de `delta` s → elles reculent
// d'autant ; celles qui sortent de l'extrait (durée `dur`) sont retirées. fit : lignes de sous-titres
// (pas de ligne qui flashe au début ou à la fin, voir trimFitLines).
export function trimShiftLines(lines, delta, dur, fit = false) {
  const out = [];
  for (const l of lines || []) {
    const s = trimMs(l.s - delta);
    const e = trimMs((l.e ?? l.s + 1) - delta);
    if (e <= 0.05 || s >= dur - 0.05) continue;
    const o = { ...l, s: fit ? s : Math.max(0, s), e: fit ? e : Math.min(dur, e) };
    // ligne coupée au début de l'extrait : ses mots (texte géant) gardent leur vrai moment
    if (s < 0 && Array.isArray(l.wo)) o.wo = l.wo.map((x) => trimMs(Math.max(0, x + s)));
    out.push(o);
  }
  return fit ? trimFitLines(out, dur) : out;
}

// Forme d'onde : `bins` hauteurs (0..1, crête de chaque tranche) entre a et b secondes
export function trimPeaks(samples, sr, a, b, bins) {
  const out = new Array(Math.max(0, bins | 0)).fill(0);
  if (!samples || !samples.length || !(b > a) || !out.length) return out;
  const per = ((b - a) * sr) / out.length;
  let top = 0;
  for (let i = 0; i < out.length; i++) {
    const i0 = Math.floor(a * sr + i * per);
    const i1 = Math.max(i0 + 1, Math.floor(a * sr + (i + 1) * per));
    let m = 0;
    for (let j = Math.max(0, i0); j < Math.min(samples.length, i1); j++) { const v = Math.abs(samples[j]); if (v > m) m = v; }
    out[i] = m;
    if (m > top) top = m;
  }
  return top > 0 ? out.map((v) => Math.round((v / top) * 1000) / 1000) : out;
}
