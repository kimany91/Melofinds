// Texte « géant » adaptatif (Promo) : mots énormes en vertical (empilés ou un par un), encre blanche
// ou noire + couleur secondaire, et — si « Suit le son » — une réaction sobre aux vrais coups du
// morceau (mesures genFeatures) : pulsation, décalage net sur les plus gros coups. Rien au hasard. Même calcul que Melofinds PC (pc/mf_kinetic.py) : seule la
// mesure de largeur des mots vient du navigateur.

export const KIN_W = 1080;
export const KIN_H = 1920;
export const KIN_FPS = 30;
const KIN_MARGIN = 70;
export const KIN_LAYOUTS = { classique: 'Sous-titres', empile: 'Géant empilé', mot: 'Mot par mot' };
export const KIN_INKS = { blanc: [255, 255, 255], noir: [12, 12, 12] };
export const KIN_ACCENTS = { aucune: null, rouge: [214, 20, 32], jaune: [255, 214, 0], vert: [60, 220, 90], bleu: [40, 120, 255],
  violet: [160, 70, 255], rose: [255, 60, 160], orange: [255, 120, 0] };
export const KIN_CAP = { Anton: 0.86, 'Bebas Neue': 0.7, 'Archivo Black': 0.688, 'Black Ops One': 0.648, 'Permanent Marker': 0.741,
  'Rubik Spray Paint': 0.74, 'Sedgwick Ave Display': 0.813, 'Rubik Wet Paint': 0.7, Silkscreen: 0.625,
  'Press Start 2P': 1.0, VT323: 0.56, Bungee: 0.72, 'Rubik Glitch': 0.7, 'Rubik Dirt': 0.708,
  UnifrakturMaguntia: 0.775, 'Pirata One': 0.771, 'Grenze Gotisch': 0.623, 'Metal Mania': 0.723,
  'New Rocker': 0.74, Creepster: 0.748, Nosifer: 0.671, Orbitron: 0.72, Monoton: 0.809,
  Audiowide: 0.701, 'Bungee Shade': 0.73 };
// bas des lettres sous la ligne (winDescent / taille) : point d'accroche identique à la vidéo du PC
export const KIN_DESC = { Anton: 0.329, 'Bebas Neue': 0.35, 'Archivo Black': 0.312, 'Black Ops One': 0.336, 'Permanent Marker': 0.317, 'Rubik Spray Paint': 0.374, 'Sedgwick Ave Display': 0.551, 'Rubik Wet Paint': 0.374, Silkscreen: 0.25, 'Press Start 2P': 0.374, VT323: 0.24, Bungee: 0.927, 'Rubik Glitch': 0.374, 'Rubik Dirt': 0.374, UnifrakturMaguntia: 0.25, 'Pirata One': 0.279, 'Grenze Gotisch': 0.38, 'Metal Mania': 0.296, 'New Rocker': 0.283, Creepster: 0.218, Nosifer: 0.648, Orbitron: 0.243, Monoton: 0.401, Audiowide: 0.285, 'Bungee Shade': 0.927 };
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
export function kinLayout(widths, words, font, layout = 'empile', pos = 'centre', scale = 1) {
  const cap = KIN_CAP[font] || 0.72;
  const avail = KIN_W - 2 * KIN_MARGIN;
  scale = Math.max(0.6, Math.min(1.6, Number(scale) || 1));
  if (layout === 'mot') {
    return words.map((w, i) => {
      const wd = widths[i];
      const em = Math.min(avail / Math.max(0.05, wd), (560 * scale) / cap);
      const ch = em * cap;
      const y = pos === 'haut' ? 300 + ch : pos === 'bas' ? KIN_H - 380 : KIN_H / 2 + ch / 2;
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
  const top = pos === 'haut' ? 300 : pos === 'bas' ? KIN_H - 380 - tot : (KIN_H - tot) / 2;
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

/** Lignes → morceaux à dessiner [{t0, t1, w, x, y, em, col, alt, dx, split, sc, alpha}]. */
export function kinPlan(lines, font, measure, { layout = 'empile', pos = 'centre', scale = 1, kase = 'upper', ink = 'blanc', accent = 'aucune', adapt = false, feats = null } = {}) {
  const H = adapt && feats && feats.length ? kinHits(feats) : [];
  const out = [];
  lines.forEach((x) => {
    const tk = kinTokens(x.t);
    if (!tk.length) return;
    const raw = tk.map((q) => q[0]);
    const words = raw.map((w) => (kase === 'upper' ? w.toUpperCase() : kase === 'lower' ? w.toLowerCase() : w));
    const every = kinWordTimes(x);
    const times = tk.map((q) => every[q[1]]);
    const acc = KIN_ACCENTS[accent] ? kinAccentWord(raw) : -1;
    const e = Number(x.e);
    const spans = words.map((_, j) => [j, times[j], layout === 'mot' && j + 1 < words.length ? times[j + 1] : e]);
    const widths = words.map(measure);
    const lay = kinLayout(widths, words, font, layout, pos, scale);
    for (const [j, t0, t1] of spans) {
      if (t1 - t0 < 0.02) continue;
      const k0 = Math.floor(t0 * KIN_FPS + 1e-6);
      const k1 = Math.ceil(t1 * KIN_FPS - 1e-6);
      const onHit = H.some((h) => h[2] >= 1 && Math.abs(h[0] - k0) <= 2);  // mot pile sur un coup fort : couleur secondaire
      const [col, alt] = kinColors(ink, accent, j === acc || onHit);
      const wpx = widths[j] * lay[j].em;
      let cur = null;
      for (let k = k0; k < Math.max(k0 + 1, k1); k++) {
        const st = kinReact(k, H);
        const dx = kr(st.dx - ((st.sc - 1) * wpx) / 2);  // grossit depuis son centre : ne sort jamais de l'écran
        const key = [dx, st.split, st.sc].join('|');
        const a = Math.max(t0, k / KIN_FPS);
        const b = Math.min(t1, (k + 1) / KIN_FPS);
        if (cur && cur.key === key) { cur.t1 = b; continue; }
        cur = { key, t0: a, t1: b, w: words[j], x: lay[j].x, y: lay[j].y, em: lay[j].em, col, alt, dx, split: st.split, sc: st.sc, alpha: 1 };
        out.push(cur);
      }
    }
  });
  return out.map((p) => { const { key, ...q } = p; q.t0 = kr(q.t0); q.t1 = kr(q.t1); return q; }).filter((p) => p.t1 - p.t0 >= 0.01);
}
