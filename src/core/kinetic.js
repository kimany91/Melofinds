// Texte « géant » adaptatif (Promo) : la ligne est découpée en « plans » selon le temps de chaque mot
// (un mot qui dure assez → seul, en pleine largeur ; une phrase rapide qui tient → sur une ligne ;
// sinon quelques mots empilés), placés différemment d'un plan à l'autre ; encre blanche
// ou noire + couleur secondaire, et — si « Suit le son » — une réaction sobre aux vrais coups du
// morceau (mesures genFeatures) : pulsation, décalage net sur les plus gros coups. Rien au hasard. Même calcul que Melofinds PC (pc/mf_kinetic.py) : seule la
// mesure de largeur des mots vient du navigateur.

import { fxWarp, fxSeed, fxState, PROMO_WARPS, PROMO_FX } from './textfx.js';

export const KIN_W = 1080;
export const KIN_H = 1920;
export const KIN_FPS = 30;
const KIN_MARGIN = 70;
/** Marge sur les côtés (réglage 0..1) → px de chaque côté : 70 px, jusqu'à 320 px. */
export function kinSide(m) { m = Number(m); return KIN_MARGIN + 250 * (Number.isFinite(m) ? Math.max(0, Math.min(1, m)) : 0); }
/** Taille (0.4..1.6), bornée comme partout. */
export const kinScale = (s) => Math.max(0.4, Math.min(1.6, Number(s) || 1));
/** Zoom de tout le texte : taille sous 1 et marge réduisent tout du même facteur (le texte le plus large
 *  laisse alors la marge choisie de chaque côté). Au-dessus de 1, la taille agrandit les mots qui ont la place. */
export const kinZoom = (scale, marge) => (Math.min(1, kinScale(scale)) * (KIN_W - 2 * kinSide(marge))) / (KIN_W - 2 * KIN_MARGIN);
// un plan réduit d'un bloc autour de son centre (milieu de l'écran en largeur) : les mots gardent leurs proportions
function kinZoomAt(at, z, cap) {
  if (Math.abs(z - 1) < 1e-9 || !at.length) return at;
  const top = Math.min(...at.map((o) => o.y - o.em * cap)), bot = Math.max(...at.map((o) => o.y));
  const cy = (top + bot) / 2, cx = KIN_W / 2;
  return at.map((o) => ({ x: kr(cx + (o.x - cx) * z), y: kr(cy + (o.y - cy) * z), em: kr(o.em * z) }));
}
export const KIN_LAYOUTS = { classique: 'Sous-titres', empile: 'Géant (plans variés)', mot: 'Mot par mot' };
export const KIN_INKS = { blanc: [255, 255, 255], noir: [12, 12, 12] };
export const KIN_ACCENTS = { aucune: null, rouge: [214, 20, 32], jaune: [255, 214, 0], vert: [60, 220, 90], bleu: [40, 120, 255],
  violet: [160, 70, 255], rose: [255, 60, 160], orange: [255, 120, 0] };
export const KIN_CAP = { Anton: 0.86, 'Bebas Neue': 0.7, 'Archivo Black': 0.688, 'Black Ops One': 0.648, 'Permanent Marker': 0.741,
  'Rubik Spray Paint': 0.74, 'Sedgwick Ave Display': 0.813, 'Rubik Wet Paint': 0.7, Silkscreen: 0.625,
  'Press Start 2P': 1.0, VT323: 0.56, Bungee: 0.72, 'Rubik Glitch': 0.7, 'Rubik Dirt': 0.708,
  UnifrakturMaguntia: 0.775, 'Pirata One': 0.771, 'Grenze Gotisch': 0.623, 'Metal Mania': 0.723,
  'New Rocker': 0.74, Creepster: 0.748, Nosifer: 0.671, Orbitron: 0.72, Monoton: 0.809,
  Audiowide: 0.701, 'Bungee Shade': 0.73,
  'Staatliches': 0.696, 'League Gothic': 0.735, 'Alfa Slab One': 0.778, 'Passion One': 0.621, 'Russo One': 0.7, 'Titan One': 0.71, 'Bowlby One SC': 0.742, 'Oswald': 0.81, 'Teko': 0.642, 'Rubik Mono One': 0.7, 'Big Shoulders Stencil Display': 0.8, 'Bangers': 0.74, 'Knewave': 0.786, 'Rock Salt': 1.041, 'Rubik Puddles': 0.76, 'Finger Paint': 0.742, 'Sedgwick Ave': 0.858, 'Lacquer': 0.653, 'Pixelify Sans': 0.638, 'Jersey 10': 0.536, 'Tiny5': 0.625, 'Micro 5': 0.455, 'Bungee Inline': 0.72, 'Rubik Glitch Pop': 0.707, 'Rubik Distressed': 0.734, 'Rubik Burned': 0.711, 'Rubik Maze': 0.696, 'Rubik Microbe': 0.696, 'Rubik Vinyl': 0.736, 'Monofett': 0.669, 'Germania One': 0.712, 'MedievalSharp': 0.738, 'Jacquard 24': 0.581, 'Fruktur': 0.747, 'Eater': 0.834, 'Butcherman': 0.737, 'Rye': 0.757, 'Frijole': 0.754, 'Rubik Beastly': 0.79, 'Spicy Rice': 0.723, 'Ranchers': 0.818, 'Zen Dots': 0.715, 'Wallpoet': 0.575, 'Michroma': 0.75, 'Iceland': 0.49, 'Aldrich': 0.7, 'Quantico': 0.7, 'Chakra Petch': 0.7, 'Major Mono Display': 0.696, 'Bungee Outline': 0.73, 'Faster One': 0.625 };
// bas des lettres sous la ligne (winDescent / taille) : point d'accroche identique à la vidéo du PC
export const KIN_DESC = { Anton: 0.329, 'Bebas Neue': 0.35, 'Archivo Black': 0.312, 'Black Ops One': 0.336, 'Permanent Marker': 0.317, 'Rubik Spray Paint': 0.374, 'Sedgwick Ave Display': 0.551, 'Rubik Wet Paint': 0.374, Silkscreen: 0.25, 'Press Start 2P': 0.374, VT323: 0.24, Bungee: 0.927, 'Rubik Glitch': 0.374, 'Rubik Dirt': 0.374, UnifrakturMaguntia: 0.25, 'Pirata One': 0.279, 'Grenze Gotisch': 0.38, 'Metal Mania': 0.296, 'New Rocker': 0.283, Creepster: 0.218, Nosifer: 0.648, Orbitron: 0.243, Monoton: 0.401, Audiowide: 0.285, 'Bungee Shade': 0.927,
  'Staatliches': 0.306, 'League Gothic': 0.25, 'Alfa Slab One': 0.327, 'Passion One': 0.266, 'Russo One': 0.279, 'Titan One': 0.175, 'Bowlby One SC': 0.428, 'Oswald': 0.377, 'Teko': 0.475, 'Rubik Mono One': 0.306, 'Big Shoulders Stencil Display': 0.365, 'Bangers': 0.356, 'Knewave': 0.385, 'Rock Salt': 0.77, 'Rubik Puddles': 0.374, 'Finger Paint': 0.377, 'Sedgwick Ave': 0.551, 'Lacquer': 0.557, 'Pixelify Sans': 0.289, 'Jersey 10': 0.268, 'Tiny5': 0.5, 'Micro 5': 0.279, 'Bungee Inline': 0.927, 'Rubik Glitch Pop': 0.36, 'Rubik Distressed': 0.374, 'Rubik Burned': 0.374, 'Rubik Maze': 0.374, 'Rubik Microbe': 0.374, 'Rubik Vinyl': 0.374, 'Monofett': 0.154, 'Germania One': 0.25, 'MedievalSharp': 0.265, 'Jacquard 24': 0.581, 'Fruktur': 0.272, 'Eater': 0.449, 'Butcherman': 0.666, 'Rye': 0.264, 'Frijole': 0.329, 'Rubik Beastly': 0.374, 'Spicy Rice': 0.358, 'Ranchers': 0.205, 'Zen Dots': 0.3, 'Wallpoet': 0.196, 'Michroma': 0.281, 'Iceland': 0.22, 'Aldrich': 0.286, 'Quantico': 0.367, 'Chakra Petch': 0.566, 'Major Mono Display': 0.223, 'Bungee Outline': 0.927, 'Faster One': 0.372 };
const KIN_GLUE = new Set(`le la les l' un une des du de d' au aux à a en dans sur sous pour par avec sans chez et ou mais donc ni car que
qu' qui je j' tu il elle on nous vous ils elles me m' te t' se s' ne n' mon ma mes ton ta tes son sa ses ce c' y si`.split(/\s+/));

const kr = (x) => Math.floor(x * 100 + 0.5) / 100 + 0;
const kinSyl = (w) => Math.max(1, (String(w).toLowerCase().match(/[aeiouyàâéèêëîïôûùü]+/g) || []).length);

export function kinGlue(w) {  // petit mot (« me », « la », « j'me »…) : plus petit dans le texte géant
  const b = String(w).toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}_']/gu, '');
  if (b.replace(/'/g, '').length > 3) return false;
  return !b || KIN_GLUE.has(b) || b.endsWith("'") || b.split("'").filter(Boolean).every((p) => KIN_GLUE.has(p) || KIN_GLUE.has(`${p}'`));
}

const KIN_ELIDED = /^[\p{L}]{1,3}['’]$/u;
/** Mots de la ligne [[mot, indice du 1er morceau]] : « j' m'arrêterais » recollé, jamais coupé. */
export function kinTokens(text) {
  const out = [];
  let glue = false;
  String(text || '').split(/\s+/).filter(Boolean).forEach((w, i) => {
    if (glue && out.length) out[out.length - 1][0] += w;
    else out.push([w, i]);
    glue = KIN_ELIDED.test(w);
  });
  return out;
}
export const kinJoinElided = (text) => kinTokens(text).map((x) => x[0]).join(' ');

/** Moment où chaque mot de la ligne est dit (« wo » : décalages venus de Whisper, sinon syllabes). */
export function kinWordTimes(line) {
  const words = String(line.t || '').split(/\s+/).filter(Boolean);
  const s = Number(line.s);
  const e = Number(line.e);
  const wo = line.wo;
  if (Array.isArray(wo) && wo.length === words.length) {
    let prev = s;
    return wo.map((o) => { const t = Math.min(e - 0.05, Math.max(prev, s + Number(o))); prev = t; return kr(t); });
  }
  const sy = words.map(kinSyl);
  const tot = sy.reduce((a, b) => a + b, 0) || 1;
  const span = Math.min(e - s, Math.max(0.25 * words.length, tot / 5));
  let acc = 0;
  return sy.map((n) => { const t = kr(s + (span * acc) / tot); acc += n; return t; });
}

export function kinAccentWord(words) {  // le mot en couleur secondaire : le plus long qui n'est pas un petit mot
  let best = -1;
  let bl = 0;
  words.forEach((w, i) => {
    const n = w.replace(/[^\p{L}\p{N}_]/gu, '').length;
    if (!kinGlue(w) && n > bl) { best = i; bl = n; }
  });
  return best;
}

/** Largeurs des mots (en em) → [{x, y (ligne de base), em (taille de police en px)}]. */
export function kinLayout(widths, words, font, layout = 'empile', pos = 'centre', scale = 1, marge = 0) {
  const cap = KIN_CAP[font] || 0.72;
  const z = kinZoom(scale, marge);
  return layout === 'mot' ? kinLayoutAt(widths, words, cap, layout, pos, scale).map((o) => kinZoomAt([o], z, cap)[0])
    : kinZoomAt(kinLayoutAt(widths, words, cap, layout, pos, scale), z, cap);
}
function kinLayoutAt(widths, words, cap, layout, pos, scale) {
  const avail = KIN_W - 2 * KIN_MARGIN;
  scale = Math.max(1, kinScale(scale));
  if (layout === 'mot') {
    return words.map((w, i) => {
      const wd = widths[i];
      const em = Math.min(avail / Math.max(0.05, wd), (560 * scale) / cap);
      const ch = em * cap;
      const y = pos === 'haut' ? 300 + ch : pos === 'bas' ? KIN_H - 380 : Math.max(300 + ch, Math.min(KIN_H - 380, (KIN_CENTRE[pos] || KIN_H / 2) + ch / 2));
      return { x: kr((KIN_W - wd * em) / 2), y: kr(y), em: kr(em) };
    });
  }
  let ems = words.map((w, i) => {
    const lim = (words.length > 1 ? 420 : 520) * scale * (kinGlue(w) && words.length > 1 ? 0.62 : 1);
    return Math.min(avail / Math.max(0.05, widths[i]), lim / cap);
  });
  let caps = ems.map((e) => e * cap);
  let gaps = caps.map((c) => Math.max(14, 0.1 * c));
  let tot = caps.reduce((a, b) => a + b, 0) + gaps.slice(0, -1).reduce((a, b) => a + b, 0);
  const k = tot ? Math.min(1, 1300 / tot) : 1;
  ems = ems.map((e) => e * k); caps = caps.map((c) => c * k); gaps = gaps.map((g) => g * k);
  tot *= k;
  const top = pos === 'haut' ? 300 : pos === 'bas' ? KIN_H - 380 - tot : kinTop(KIN_CENTRE[pos] || KIN_H / 2, tot);
  let y = top;
  return ems.map((e, i) => { y += caps[i]; const o = { x: KIN_MARGIN, y: kr(y), em: kr(e) }; y += gaps[i]; return o; });
}

/** Les vrais coups du morceau (kicks) : [[image, force, niveau]] (niveau 1 : les 40 % plus forts ;
 *  2 : les 12 % plus gros, au plus un toutes les 1,5 s). */
export function kinHits(feats) {
  const out = [];
  let prev = 0;
  let last = -99;
  (feats || []).forEach((f, k) => {
    const b = Number(f.beat || 0);
    if (b - prev >= 0.3 && b >= 0.5 && k - last >= 6) { out.push([k, kr(Math.min(1, b - prev) * (0.6 + 0.4 * Number(f.b || 0))), 0]); last = k; }
    prev = b;
  });
  if (out.length) {
    const ss = out.map((h) => h[1]).sort((a, b) => a - b);
    const strong = ss.length >= 3 ? ss[Math.floor(ss.length * 0.6)] : ss[0];
    const big = ss.length >= 8 ? ss[Math.floor(ss.length * 0.88)] : 9;
    let lastbig = -999;
    for (const h of out) {
      if (h[1] >= strong) h[2] = 1;
      if (h[1] >= big && h[0] - lastbig >= 45) { h[2] = 2; lastbig = h[0]; }
    }
  }
  return out;
}
function kinLastHit(H, k) {
  let lo = 0;
  let hi = H.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (H[mid][0] <= k) lo = mid + 1; else hi = mid; }
  return lo ? H[lo - 1] : null;
}
/** Réaction à l'image k : pulsation qui retombe après chaque coup ; décalage net (3 images) sur les plus gros. */
export function kinReact(k, H) {
  const s = { dx: 0, split: 0, sc: 1 };
  const h = H && H.length ? kinLastHit(H, k) : null;
  if (h) {
    const d = k - h[0];
    if (d < 6) { const e = (1 - d / 6) ** 2; s.sc = kr(1 + (h[2] ? 0.08 : 0.035) * e); }
    if (h[2] === 2 && d < 3) { s.dx = [20, -8, 3][d]; s.split = [16, 7, 0][d]; }
  }
  return s;
}

export function kinColors(ink, accent, isAccent) {  // [couleur du mot, couleur de la copie décalée] : jamais de clignotement
  const a = KIN_ACCENTS[accent] || null;
  const base = KIN_INKS[ink] || KIN_INKS.blanc;
  const other = base === KIN_INKS.blanc ? KIN_INKS.noir : KIN_INKS.blanc;
  const col = a && isAccent ? a : base;
  return [col, col === a ? base : a || other];  // l'écho : l'autre couleur, pour qu'on le voie
}

export const KIN_SOLO = 0.45;  // s : un mot dit au moins aussi longtemps a le temps d'être lu seul
const KIN_FLASH = 0.3;  // s : trop court pour être lu seul → reste avec le mot d'après si ça tient sur une ligne
const KIN_GROUP = 1.6;  // s : au-delà, on change de plan
export const KIN_SHOT_MIN = 0.4;  // s : un plan plus court « flashe » → il rejoint son voisin (les mots arrivent quand même à leur moment)
const KIN_LINE_CAP = 110;  // px : hauteur mini des lettres d'une phrase sur une seule ligne
const KIN_SP = 0.25;  // espace entre deux mots d'une même ligne (em)
// milieu du bloc de texte selon la place choisie : il reste là d'un plan à l'autre (seul l'alignement gauche / milieu / droite varie)
const KIN_CENTRE = { haut: 620, milhaut: 790, centre: 960, milbas: 1130, bas: 1300 };
export const KIN_POS = { haut: 'Haut', milhaut: 'Milieu haut', centre: 'Milieu', milbas: 'Milieu bas', bas: 'Bas' };

/** Groupes de mots : les petits mots (« dans », « ma », « j'me »…) vont avec le mot qui les suit. */
export function kinUnits(words) {
  const out = [];
  let pend = [];
  words.forEach((w, j) => { pend.push(j); if (!kinGlue(w)) { out.push(pend); pend = []; } });
  if (pend.length) out.push(pend);
  return out;
}

/** Plans d'une ligne : [{t0, t1, ix (mots), n (groupes)}]. Un groupe dit assez longtemps → seul ;
 *  les groupes rapides se suivent dans le même plan (3 au plus, 1,6 s au plus) ; un petit mot isolé
 *  en fin de ligne rejoint le plan d'avant ; des mots rapides suivis d'un mot qui dure (« rallume un
 *  pet ») restent ensemble si la phrase tient sur une ligne. */
export function kinShots(words, times, end, fits = () => false) {
  const U = kinUnits(words).map((ix) => ({ ix, t0: times[ix[0]], glue: ix.every((j) => kinGlue(words[j])) }));
  U.forEach((u, i) => { u.t1 = i + 1 < U.length ? U[i + 1].t0 : end; u.long = u.t1 - u.t0 >= KIN_SOLO; });
  const shots = [];
  let cur = null;
  for (const u of U) {
    if (cur && (u.glue || (!cur.long && !u.long && cur.n < 3 && u.t0 - cur.t0 < KIN_GROUP))) { cur.ix.push(...u.ix); cur.n += 1; continue; }
    if (cur && !cur.long && u.long && cur.n < 3 && u.t0 - cur.t0 < KIN_FLASH && fits([...cur.ix, ...u.ix])) { cur.ix.push(...u.ix); cur.n += 1; cur.long = true; cur.line = true; continue; }
    cur = { t0: u.t0, ix: [...u.ix], n: 1, long: u.long, line: false };
    shots.push(cur);
  }
  return kinCalm(shots.map((q, i) => ({ t0: q.t0, t1: i + 1 < shots.length ? shots[i + 1].t0 : end, ix: q.ix, n: q.n, line: q.line })), fits);
}

/** Pas de plan qui flashe : un plan de moins de KIN_SHOT_MIN s rejoint le suivant (sinon le précédent)
 *  s'ils tiennent ensemble à l'écran. */
export function kinCalm(sh, fits) {
  const ok = (a, b) => fits([...a.ix, ...b.ix]) || a.n + b.n <= 4;
  let i = 0;
  while (i < sh.length && sh.length > 1) {
    const q = sh[i];
    if (q.t1 - q.t0 >= KIN_SHOT_MIN - 1e-6) { i++; continue; }
    let at;
    if (i + 1 < sh.length && ok(q, sh[i + 1])) at = i;
    else if (i > 0 && ok(sh[i - 1], q)) at = i - 1;
    else { i++; continue; }
    const a = sh[at];
    const b = sh[at + 1];
    sh.splice(at, 2, { t0: a.t0, t1: b.t1, ix: [...a.ix, ...b.ix], n: a.n + b.n, line: a.line || b.line });
    i = at;
  }
  return sh;
}

const kinRowW = (widths, ix) => ix.reduce((a, j) => a + widths[j], 0) + KIN_SP * (ix.length - 1);
const kinLineEm = (widths, ix, cap, scale) => Math.min((KIN_W - 2 * KIN_MARGIN) / Math.max(0.05, kinRowW(widths, ix)), (300 * scale) / cap);
/** Ces mots tiennent-ils sur une seule ligne, assez grands ? */
export function kinFitsLine(widths, ix, font, scale = 1) {
  const cap = KIN_CAP[font] || 0.72;
  scale = Math.max(1, kinScale(scale));  // même découpage quelle que soit la réduction (le zoom vient après)
  return kinLineEm(widths, ix, cap, scale) * cap >= KIN_LINE_CAP;
}

const KIN_LOW = /[ÇQ,;gjpqyç]/u;  // lettres qui descendent sous la ligne : plus d'espace en dessous
const kinDrop = (w, em) => (KIN_LOW.test(w) ? 0.2 * em : 0);
const kinTop = (yc, h) => Math.max(120, Math.min(Math.max(yc - h / 2, 300), KIN_H - 380 - h));
// haut du bloc : collé en haut (haut), posé en bas (bas), sinon centré sur sa place ; le même pour tous les plans
const kinPlace = (pos, h) => (pos === 'haut' ? Math.max(120, Math.min(300, KIN_H - 380 - h)) : pos === 'bas' ? Math.max(120, KIN_H - 380 - h) : kinTop(KIN_CENTRE[pos] || KIN_CENTRE.centre, h));
const kinAlignX = (al, w) => (al === 'l' ? KIN_MARGIN : al === 'r' ? KIN_W - KIN_MARGIN - w : (KIN_W - w) / 2);

/** Place les mots d'un plan (largeurs en em) → [{x, y, em}] et le genre de plan (solo / ligne / pile). */
export function kinShotLayout(widths, words, font, shot, nth, pos = 'centre', scale = 1, marge = 0) {
  const cap = KIN_CAP[font] || 0.72;
  const r = kinShotLayoutAt(widths, words, cap, shot, nth, pos, scale);
  return { kind: r.kind, at: kinZoomAt(r.at, kinZoom(scale, marge), cap) };
}
function kinShotLayoutAt(widths, words, cap, shot, nth, pos, scale) {
  const avail = KIN_W - 2 * KIN_MARGIN;
  scale = Math.max(1, kinScale(scale));
  const ix = shot.ix;
  const row = (js, em, x0, y) => { let x = x0; return js.map((j) => { const o = { x: kr(x), y: kr(y), em: kr(em) }; x += (widths[j] + KIN_SP) * em; return o; }); };
  const rowW = (js) => kinRowW(widths, js);
  if (shot.n === 1) {  // seul : le mot en pleine largeur (plus grand s'il reste longtemps), ses petits mots au-dessus
    const m = ix[ix.length - 1];
    const kick = ix.slice(0, -1);
    const em = Math.min(avail / Math.max(0.05, widths[m]), ((shot.t1 - shot.t0 >= 0.9 ? 680 : 520) * scale) / cap);
    const mc = em * cap;
    const mw = widths[m] * em;
    const mx = kinAlignX('c', mw);
    let kem = 0;
    let kc = 0;
    if (kick.length) { kem = Math.min(Math.max(70, 0.24 * mc) / cap, avail / Math.max(0.05, rowW(kick))); kc = kem * cap; }
    const kg = kick.length ? Math.max(14, 0.12 * kc) + Math.max(0, ...kick.map((j) => kinDrop(words[j], kem))) : 0;
    const top = kinPlace(pos, kc + kg + mc);
    const kx = Math.max(KIN_MARGIN, Math.min(mx, KIN_W - KIN_MARGIN - rowW(kick) * kem));
    return { kind: 'solo', at: [...row(kick, kem, kx, top + kc), { x: kr(mx), y: kr(top + kc + kg + mc), em: kr(em) }] };
  }
  const al = ['c', 'l', 'r'][nth % 3];
  const lem = kinLineEm(widths, ix, cap, scale);
  if (shot.line || (lem * cap >= KIN_LINE_CAP && (nth % 2 === 0 || ix.length >= 4))) {  // phrase rapide : sur une ligne
    const h = lem * cap;
    return { kind: 'ligne', at: row(ix, lem, kinAlignX(al, rowW(ix) * lem), kinPlace(pos, h) + h) };
  }
  let ems = ix.map((j) => Math.min(avail / Math.max(0.05, widths[j]), (420 * scale * (kinGlue(words[j]) ? 0.62 : 1)) / cap));
  let caps = ems.map((e) => e * cap);
  let gaps = caps.map((c, i) => Math.max(14, 0.1 * c) + kinDrop(words[ix[i]], ems[i]));
  let tot = caps.reduce((a, b) => a + b, 0) + gaps.slice(0, -1).reduce((a, b) => a + b, 0);
  const k = tot ? Math.min(1, 1300 / tot) : 1;
  ems = ems.map((e) => e * k); caps = caps.map((c) => c * k); gaps = gaps.map((g) => g * k);
  tot *= k;
  let y = kinPlace(pos, tot);
  return { kind: 'pile', at: ix.map((j, i) => { y += caps[i]; const o = { x: kr(kinAlignX(al, widths[j] * ems[i])), y: kr(y), em: kr(ems[i]) }; y += gaps[i]; return o; }) };
}

/** Lignes → morceaux à dessiner [{t0, t1, w, x, y, em, col, alt, dx, split, sc, alpha}]. */
export function kinPlan(lines, font, measure, { layout = 'empile', pos = 'centre', scale = 1, marge = 0, kase = 'upper', ink = 'blanc', accent = 'aucune', adapt = false, feats = null } = {}) {
  const H = adapt && feats && feats.length ? kinHits(feats) : [];
  const out = [];
  let nth = 0;
  lines.forEach((x) => {
    const tk = kinTokens(x.t);
    if (!tk.length) return;
    const raw = tk.map((q) => q[0]);
    const words = raw.map((w) => (kase === 'upper' ? w.toUpperCase() : kase === 'lower' ? w.toLowerCase() : w));
    const every = kinWordTimes(x);
    const times = tk.map((q) => every[q[1]]);
    const acc = KIN_ACCENTS[accent] ? kinAccentWord(raw) : -1;
    const e = Number(x.e);
    const widths = words.map(measure);
    const spans = [];
    if (layout === 'mot') {
      const lay = kinLayout(widths, words, font, layout, pos, scale, marge);
      words.forEach((_, j) => spans.push([j, times[j], j + 1 < words.length ? times[j + 1] : e, lay[j]]));
    } else {
      for (const shot of kinShots(words, times, e, (ix) => kinFitsLine(widths, ix, font, scale))) {
        const lay = kinShotLayout(widths, words, font, shot, nth++, pos, scale, marge);
        shot.ix.forEach((j, i) => spans.push([j, Math.max(times[j], shot.t0), shot.t1, lay.at[i]]));
      }
    }
    for (const [j, t0, t1, at] of spans) {
      if (t1 - t0 < 0.02) continue;
      const k0 = Math.floor(t0 * KIN_FPS + 1e-6);
      const k1 = Math.ceil(t1 * KIN_FPS - 1e-6);
      const onHit = H.some((h) => h[2] >= 1 && Math.abs(h[0] - k0) <= 2);  // mot pile sur un coup fort : couleur secondaire
      const [col, alt] = kinColors(ink, accent, j === acc || onHit);
      const wpx = widths[j] * at.em;
      let cur = null;
      for (let k = k0; k < Math.max(k0 + 1, k1); k++) {
        const st = kinReact(k, H);
        const dx = kr(st.dx - ((st.sc - 1) * wpx) / 2);  // grossit depuis son centre : ne sort jamais de l'écran
        const key = [dx, st.split, st.sc].join('|');
        const a = Math.max(t0, k / KIN_FPS);
        const b = Math.min(t1, (k + 1) / KIN_FPS);
        if (cur && cur.key === key) { cur.t1 = b; continue; }
        cur = { key, t0: a, t1: b, w: words[j], x: at.x, y: at.y, em: at.em, col, alt, dx, split: st.split, sc: st.sc, alpha: 1, w0: t0, w1: t1 };
        out.push(cur);
      }
    }
  });
  return out.map((p) => { const { key, ...q } = p; q.t0 = kr(q.t0); q.t1 = kr(q.t1); q.w0 = kr(q.w0); q.w1 = kr(q.w1); return q; }).filter((p) => p.t1 - p.t0 >= 0.01);
}

/** Animation des paroles (textfx) sur un mot du texte géant à l'instant t : elle joue quand le mot arrive
 *  (w0), et la sortie en fondu à la fin de son plan (w1). Même calcul que Melofinds PC (fx_word). */
export const KIN_FX_SPEED = 2;  // les mots du rap passent vite : animations jouées 2 fois plus vite que sur les sous-titres
export function kinFxAt(fx, p, t) {
  if (!PROMO_FX[fx] || fx === 'aucune' || p.w0 === undefined) return null;
  const r = KIN_FPS * KIN_FX_SPEED;
  return fxState(fx, Math.max(0, Math.floor((t - p.w0) * r + 1e-6)), Math.max(0.05, (p.w1 - p.w0) * KIN_FX_SPEED), [...p.w].length, fxSeed(p.w, 0), p.w);
}
/** Les décalages d'une animation sont pensés pour des sous-titres (~150 px) : à l'échelle du mot géant. */
export const kinFxZoom = (em) => Math.max(1, em / 150);

const KIN_X0 = 70, KIN_X1 = 1010; // largeur utile du texte géant (px sur 1080)

// Déformation du texte géant à l'instant t (même calcul que Melofinds PC, warp_at) :
// { w: déformation de la ligne en cours, box: [x0, x1, y0, y1] zone des mots affichés, ay: y du centre } ou null.
export function kinWarpAt(plan, lines, warp, t, font) {
  if (!PROMO_WARPS[warp] || warp === 'aucune') return null;
  const i = lines.findIndex((x) => x.s <= t && t < x.e);
  if (i < 0) return null;
  const ln = lines[i];
  const w = fxWarp(warp, Math.max(0, Math.floor((t - ln.s) * KIN_FPS + 1e-6)), fxSeed(kinJoinElided(ln.t), i));
  if (!w) return null;
  const cap = KIN_CAP[font] ?? 0.72, desc = KIN_DESC[font] ?? 0.3;
  let top = null, bot = null;
  for (const p of plan) {
    if (p.t0 <= t && t < p.t1 && p.alpha > 0) {
      const b = p.y + desc * p.em, a = b - (desc + cap) * p.em * p.sc;
      if (top === null) { top = a; bot = b; } else { top = Math.min(top, a); bot = Math.max(bot, b); }
    }
  }
  if (top === null) return null;
  return { w, box: [KIN_X0 - 12, KIN_X1 + 12, kr(top - 12), kr(bot + 12)], ay: kr((top + bot) / 2) };
}
