// Paroles → sous-titres (même logique que Melofinds PC, mf_promo.py) : utilisé quand la vidéo
// Promo se fait sur le téléphone. Mots datés → lignes logiques (jamais deux phrases dans une
// ligne, durées régulières, jamais un petit mot seul en fin de ligne) ; paroles collées alignées
// sur les mots entendus (chaque mot de ton texte prend le moment où tu le dis).

import { trimFitLines } from './trim.js';

export const LYRIC_GLUE = new Set(`le la les l' un une des du de d' au aux à a en dans sur sous pour par avec sans chez vers entre et ou mais donc
ni car que qu' qui quoi dont où je j' tu il elle on nous vous ils elles me m' te t' se s' ne n' mon ma mes ton ta tes son sa ses
notre nos votre vos leur leurs ce c' cet cette ces y si comme quand plus très trop pas the a an to of and or but in on at for
with my your his her our their i you we they is are was it that this tout tous toute toutes chaque même quelques`.split(/\s+/));
export const LYRIC_STARTERS = new Set(`avec mais et quand pour dans sur sous comme parce puisque alors donc ou si sans depuis pendant chez vers
que qui où dont moi toi lui eux but and when because cause if with so then`.split(/\s+/));
export const LYRIC_MODES = {
  deux: { label: '2 mots', words: 2, chars: 16, target: 0.55, min: 0.3 },
  court: { label: 'Phrases courtes', words: 4, chars: 24, target: 1.0, min: 0.5 },
  phrase: { label: 'Phrase entière', words: 8, chars: 38, target: 2.0, min: 0.8 },
};

const lyrBare = (w) => String(w || '').toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, '');

export function lyricGlue(word) {
  const w = lyrBare(word);
  if (!w || w.endsWith("'") || LYRIC_GLUE.has(w)) return true;
  const parts = w.split("'").filter(Boolean);
  return parts.length > 1 && parts.every((p) => LYRIC_GLUE.has(`${p}'`) || LYRIC_GLUE.has(p));
}

// durée probable d'un mot dit (rap) : sert à repérer les respirations
const lyrSay = (w) => 0.06 + 0.055 * String(w.w || '').replace(/[^\p{L}\p{N}_]/gu, '').length;

// Découpage sans « flash » : une ligne doit rester assez longtemps à l'écran pour être lue. Si couper
// à un endroit la ferait passer en coup de vent, on ne coupe pas là (la ligne est un peu plus longue,
// affichée normalement) ; on coupe plutôt sur une respiration, une ponctuation, un back ou un mot appuyé.
export const LYRIC_FLASH_MIN = 0.5;  // s : en dessous, une ligne n'a pas le temps d'être lue
const LYRIC_READ_CPS = 26;  // lettres lues par seconde (tu entends les paroles en même temps)
const lyrWord = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');

// coupe seulement sur un vrai silence (> hold s) : là, la ligne quitte l'écran de toute façon
function lyrBlocks(words, hold = 1.2) {
  const out = [];
  let cur = [];
  for (const w of words) {
    if (cur.length) {
      const prev = cur[cur.length - 1];
      if (w.s - (prev.s + Math.max(lyrSay(prev), 0.25)) > hold) { out.push(cur); cur = []; }
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

// coût de couper entre le mot a et le mot b (négatif : bon endroit pour couper)
function lyrCutScore(a, b) {
  let c = 0;
  if (lyricGlue(a.w)) c += 4.0;
  const gap = b.s - (a.s + lyrSay(a));
  if (gap > 0.15) c -= Math.min(1.2, gap * 1.5);  // respiration
  if (/[.!?…]$/.test(a.w)) c -= 1.2;
  else if (/[,;:]$/.test(a.w)) c -= 0.6;
  if (a.g !== b.g) c -= 1.0;  // nouvelle phrase (de Whisper ou de ton texte)
  if (Boolean(a.b) !== Boolean(b.b) || a.w.endsWith(')') || b.w.startsWith('(')) c -= 0.9;  // un back / ad-lib
  const held = Math.min(b.s, a.e != null ? a.e : b.s) - a.s;
  const stretch = held / lyrSay(a);
  if (stretch >= 1.8 && !lyricGlue(a.w)) c -= Math.min(0.9, 0.3 * (stretch - 1));  // mot appuyé
  if (LYRIC_STARTERS.has(lyrWord(b.w))) c -= 0.5;
  return c;
}

// meilleur découpage d'un passage (programmation dynamique) : jamais de ligne qui flashe si on peut
// l'éviter, coupures sur respirations / ponctuation / backs / mots appuyés, jamais après un petit mot
function lyrSplit(ph, m, lastEnd = null) {
  const n = ph.length;
  if (!n) return [];
  const tail = lastEnd ?? ph[n - 1].s + Math.max(lyrSay(ph[n - 1]), 0.25) + 0.3;
  const ends = ph.map((w, i) => (i + 1 < n ? ph[i + 1].s : tail));
  const cut = [0];
  const gchg = [0];
  const bchg = [0];
  const pchg = [0];
  for (let i = 1; i < n; i++) {
    cut.push(lyrCutScore(ph[i - 1], ph[i]));
    gchg.push(ph[i].g !== ph[i - 1].g ? 1 : 0);
    bchg.push(Boolean(ph[i].b) !== Boolean(ph[i - 1].b) ? 1 : 0);
    pchg.push(/[.!?…]$/.test(ph[i - 1].w) ? 2 : (/[,;:]$/.test(ph[i - 1].w) ? 1 : 0));
  }
  const maxw = m.words * 2 + 2;
  const maxc = m.chars * 2 + 12;
  const best = [0, ...Array(n).fill(Infinity)];
  const back = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    let len = -1;
    let ig = 0;
    let ib = 0;
    let ip = 0;
    for (let j = i - 1; j >= Math.max(0, i - maxw); j--) {
      len += ph[j].w.length + 1;
      if (j + 1 < i) { ig += gchg[j + 1]; ib += bchg[j + 1]; ip += pchg[j + 1]; }
      const k = i - j;
      if (len > maxc && k > 1) break;
      const d = ends[i - 1] - ph[j].s;
      const need = Math.max(m.min, LYRIC_FLASH_MIN, 0.2 + len / LYRIC_READ_CPS);
      let cost = 0.35 + Math.min(3, 0.6 * ((d - m.target) / m.target) ** 2);
      if (d < LYRIC_FLASH_MIN) cost += 8 + 20 * (LYRIC_FLASH_MIN - d);
      else if (d < need) cost += (3 * (need - d)) / need;
      if (len > m.chars) cost += 0.8 + (2 * (len - m.chars)) / m.chars;
      if (k > m.words) cost += 0.7 * (k - m.words);
      cost += 2 * ig + 0.8 * ib + 0.6 * ip;
      if (k === 1 && lyrWord(ph[j].w).length <= 3 && n > 1) cost += 1.5;
      if (i < n) cost += cut[i];
      if (best[j] + cost < best[i]) { best[i] = best[j] + cost; back[i] = j; }
    }
  }
  const cuts = [];
  for (let i = n; i > 0; i = back[i]) cuts.push([back[i], i]);
  return cuts.reverse().map(([x, y]) => ph.slice(x, y));
}

const lyrR2 = (x) => Math.round(x * 100) / 100;

/** Mots datés [{w, s, e, g}] → lignes [{t, s, e}] (pas de trou sauf vrai silence > hold s). */
// end : fin de l'extrait (s) : la dernière ligne s'arrête au cut ; une ligne qui commencerait juste avant
// le cut (elle flasherait) n'est pas affichée, celle d'avant reste jusqu'au bout
export function linesFromWords(words, mode = 'court', hold = 1.2, end = null) {
  const m = LYRIC_MODES[mode] || LYRIC_MODES.court;
  const groups = [];
  for (const ph of lyrBlocks(words.filter((w) => w.w && (end == null || w.s < end)), hold)) groups.push(...lyrSplit(ph, m));
  const out = groups.map((g, k) => {
    const s = g[0].s;
    const last = g[g.length - 1].s + Math.max(lyrSay(g[g.length - 1]), 0.25);
    const nxt = k + 1 < groups.length ? groups[k + 1][0].s : null;
    const e = nxt != null && nxt - last <= hold ? nxt : last + 0.3;
    const t = g.map((x) => x.w).join(' ').replace(/\s+/g, ' ').trim().replace(/[,;:.…]+$/, '');
    return { t, s: lyrR2(s), e: lyrR2(Math.max(e, s + 0.3)), wo: g.map((x) => lyrR2(Math.max(0, x.s - s))) };  // moment de chaque mot (texte géant)
  });
  return end != null ? trimFitLines(out, end) : out;
}

// Whisper écrit parfois « ä » (ou å, ã, ö) au lieu de « a » / « à » : « çä », « lä », « ä » tout seul.
// Ces lettres n'existent pas en français : remises comme il faut. « à » en fin de mot seulement
// pour « à », « là », « déjà », « voilà », « holà », « delà » (et « jusqu'à », « celle-là », « là-bas »).
const LYR_GRAVE = /(?:^|[-'’])(?:|l|déj|dej|voil|hol|del)$/;
export function lyricFrFix(text) {
  return String(text ?? '').replace(/[äÄåÅãÃöÖ]/g, (c, i, all) => {
    if (/[öÖ]/.test(c)) return c === 'ö' ? 'o' : 'O';
    const up = c !== c.toLowerCase();
    const head = all.slice(0, i).split(/[^\p{L}'’-]/u).pop().toLowerCase();
    const end = !/\p{L}/u.test(all[i + 1] || '');
    const grave = end && LYR_GRAVE.test(head);
    return grave ? (up ? 'À' : 'à') : (up ? 'A' : 'a');
  });
}

// ---------- paroles collées
export const lyricKey = (w) => String(w || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function lyrRatio(a, b) {  // ressemblance de deux mots (comme difflib : 2 × communs / total)
  const n = a.length;
  const m = b.length;
  const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = a[i - 1] === b[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
  return (2 * d[n][m]) / (n + m || 1);
}
const LYR_SOUND = [['eaux', 'o'], ['eau', 'o'], ['aux', 'o'], ['au', 'o'], ['ph', 'f'], ['qu', 'k'], ['ck', 'k'], ['ç', 's'],
  ['ai', 'e'], ['ei', 'e'], ['er', 'e'], ['ez', 'e'], ['et', 'e'], ['y', 'i'], ['h', ''], ['x', 's'], ['z', 's'],
  ['c', 's'], ['w', 'v'], ['ou', 'u'], ['an', 'a'], ['en', 'a'], ['am', 'a'], ['em', 'a'], ['on', 'o'], ['om', 'o']];
// clé « au son » (français approximatif) : « ça » / « sa », « j'suis » / « jsui »…
export function lyricSound(k) {
  let x = String(k || '').replace(/(.)\1+/g, '$1');
  for (const [a, b] of LYR_SOUND) x = x.split(a).join(b);
  return x.replace(/[estdpx]+$/, '') || x.slice(0, 1);
}
export function lyricSim(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.8;
  const sa = lyricSound(a);
  const sb = lyricSound(b);
  if (sa === sb && sa.length >= 2) return 0.85;
  return Math.max(lyrRatio(a, b), lyrRatio(sa, sb) * 0.95);
}


// ---------- Où ta voix est-elle là ? (moments chantés) : les mots ne sont placés que là

/** Mots entendus → moments chantés [[début, fin]] (sans voix seule : là où des mots sont entendus). */
export function voicedFromWords(words, dur) {
  const out = [];
  for (const w of [...(words || [])].sort((x, y) => x.s - y.s)) {
    const a = Math.max(0, w.s);
    let b = Math.max(w.e, w.s + 0.15) + 0.05;
    if (dur) b = Math.min(b, dur);
    if (out.length && a - out[out.length - 1][1] < 0.15) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
    else if (b > a) out.push([a, b]);
  }
  return out.map(([a, b]) => [lyrR2(a), lyrR2(b)]);
}

const lyrVclip = (voiced, t0, t1) => (voiced || [])
  .filter(([a, b]) => b > t0 && a < t1 && Math.min(b, t1) - Math.max(a, t0) > 0.005)
  .map(([a, b]) => [Math.max(a, t0), Math.min(b, t1)]);
export const voicedLen = (voiced, t0, t1) => lyrVclip(voiced, t0, t1).reduce((s, [a, b]) => s + b - a, 0);

/** Place des mots entre t0 et t1 selon leurs syllabes, UNIQUEMENT sur les moments chantés
 *  (respirations et silences respectés) ; sans moments chantés fiables : régulièrement. */
export function lyricSpread(ws, t0, t1, voiced) {
  if (!ws.length) return ws;
  [t0, t1] = [Math.min(t0, t1), Math.max(t0, t1)];
  const sy = ws.map((w) => lyrSyl(w.w));
  const tot = sy.reduce((a, b) => a + b, 0);
  let segs = lyrVclip(voiced, t0, t1);
  let V = segs.reduce((s, [a, b]) => s + b - a, 0);
  if (!segs.length || V < Math.max(0.12 * ws.length, 0.25 * (t1 - t0))) { segs = [[t0, t1]]; V = t1 - t0; }
  const at = (v, end) => {
    for (const [a, b] of segs) {
      if (v < b - a || (end && v <= b - a + 1e-9)) return a + v;
      v -= b - a;
    }
    return segs[segs.length - 1][1];
  };
  let acc = 0;
  ws.forEach((w, i) => {
    w.s = lyrR2(at((V * acc) / tot, false));
    acc += sy[i];
    w.e = lyrR2(Math.max(w.s + 0.05, at((V * acc) / tot, true)));
  });
  return ws;
}

// débit mesuré (syllabes par seconde chantée) sur des mots bien placés : 3 à 9
function lyrRate(words, voiced) {
  if (!words.length) return 5;
  const a = words[0].s;
  const b = words[words.length - 1].e;
  const v = voiced ? voicedLen(voiced, a, b) : b - a;
  if (v < 0.5) return 5;
  return Math.max(3, Math.min(9, words.reduce((s, w) => s + lyrSyl(w.w), 0) / v));
}

/** Mot daté pendant un silence (Whisper met souvent le 1er mot d'une phrase trop tôt, pendant
 *  l'intro ou une respiration) : la suite de mots silencieux est décalée jusqu'à l'attaque réelle
 *  de la voix, sans jamais dépasser le mot suivant bien placé. */
export function desilence(words, voiced, dur, most = 3) {
  if (!words?.length || !voiced?.length) return words;
  const out = words.map((w) => ({ ...w }));
  const silent = (w) => voicedLen(voiced, w.s, w.s + 0.1) < 0.02;
  const onset = (t) => { const v = voiced.find(([a]) => a >= t - 1e-9); return v ? v[0] : null; };
  const n = out.length;
  for (let i = 0; i < n;) {
    if (!silent(out[i])) { i++; continue; }
    let j = i;
    while (j < n && silent(out[j])) j++;
    const on = onset(out[i].s);
    const limit = j < n ? out[j].s : (dur || out[j - 1].s + most + 1);
    if (on != null && on - out[i].s <= most && on < limit - 0.05) {
      const d = on - out[i].s;
      for (let k = i; k < j; k++) {
        out[k].s = lyrR2(Math.min(out[k].s + d, limit - 0.05 * (j - k)));
        out[k].e = lyrR2(Math.max(out[k].s + 0.05, Math.min(out[k].e + d, limit)));
      }
    }
    i = j;
  }
  for (let k = 1; k < n; k++) out[k].s = lyrR2(Math.max(out[k].s, out[k - 1].s + 0.03));
  return out;
}

// Lignes qui ne sont pas des paroles : « [Refrain] », « (x2) », « (Couplet 2) »… Une ligne de backs
// entre parenthèses (« (Ouais, j'arrive) ») est chantée : gardée.
const LYR_HEADER = /^\s*\[[^\]]*\]\s*$|^\s*\(\s*(?:x\s*\d+|\d+\s*x|bis|refrain|couplet|intro|outro|pont|bridge|hook|chorus|verse|pr[ée]-?refrain|interlude|break|instru\w*|[\w\s]*feat\.?[^)]*)[^)]*\)\s*$/i;

/** Texte collé → mots (avec leur ponctuation) ; g = numéro de la ligne ; b = back (entre parenthèses).
 *  « [Refrain] », « (x2) », « (Couplet 2) » ignorés. */
export function textWords(text) {
  const out = [];
  String(text || '').replace(/\r/g, '').split('\n').forEach((line, li) => {
    if (LYR_HEADER.test(line)) return;
    let depth = 0;
    for (const tok of line.match(/\S+/g) || []) {
      const k = lyricKey(tok);
      const b = depth > 0 || tok.startsWith('(');  // back / ad-lib écrite entre parenthèses
      depth = Math.max(0, depth + (tok.split('(').length - 1) - (tok.split(')').length - 1));
      if (k) out.push({ w: tok.slice(0, 40), k, g: li, b });
      else if (out.length && out[out.length - 1].g === li) out[out.length - 1].w = (out[out.length - 1].w + tok).slice(0, 40);
    }
  });
  return out;
}

const lyrSyl = (w) => Math.max(1, (String(w).toLowerCase().match(/[aeiouyàâéèêëîïôûùü]+/g) || []).length);
const lyrCopy = (x) => (x.b ? { w: x.w, g: x.g, b: true } : { w: x.w, g: x.g });

/** Mots entendus (datés) + tes paroles → { words: tes mots datés, q: part des mots entendus retrouvés }.
 *  Les backs : écrites et chantées → placées ; pas écrites → les mots entendus sont ignorés ;
 *  écrites mais pas entendues → sautées sans rien décaler. */
export function alignText(heard, text, voiced) {
  const T = textWords(text);
  const R = heard.map((w) => ({ ...w, k: lyricKey(w.w) })).filter((w) => w.k);
  const n = R.length;
  const m = T.length;
  if (!n || !m) return { words: [], q: 0 };
  const GAP_R = -1.0;
  const GAP_T = -0.6;
  const H = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const B = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 1; i <= n; i++) {
    H[i][0] = H[i - 1][0] + GAP_R; B[i][0] = 2;
    for (let j = 1; j <= m; j++) {
      const sim = lyricSim(R[i - 1].k, T[j - 1].k);
      // mots qui ne se ressemblent pas : jamais associés (plus cher que d'ignorer les deux) ;
      // une back que tu n'as pas écrite reste ainsi un mot entendu « en trop », sans rien décaler
      const d = H[i - 1][j - 1] + (sim >= 0.6 ? 2 * sim : sim >= 0.5 ? -1.2 : -2.0);
      const u = H[i - 1][j] + GAP_R;
      const l = H[i][j - 1] + (T[j - 1].b ? GAP_T * 0.3 : GAP_T);  // back pas entendue : normal
      const b = Math.max(d, u, l);
      H[i][j] = b;
      B[i][j] = b === d ? 1 : b === u ? 2 : 3;
    }
  }
  let j = 0;
  for (let x = 1; x <= m; x++) if (H[n][x] > H[n][j]) j = x;  // le texte peut continuer après l'extrait
  const pairs = new Map();
  let i = n;
  while (i > 0 && j > 0) {
    const b = B[i][j];
    if (b === 1) { pairs.set(j - 1, i - 1); i--; j--; } else if (b === 2) i--; else j--;
  }
  if (!pairs.size) return { words: [], q: 0 };
  let lo = Math.min(...pairs.keys());
  let hi = Math.max(...pairs.keys());
  // bords de l'extrait : mots entendus juste avant (ou après) = tes mots mal compris par Whisper
  // (« Et » pour « elle ») … seulement s'ils leur ressemblent un peu (sinon : back pas écrite, ignorée)
  const rFirst = pairs.get(lo);
  const rLast = pairs.get(hi);
  const lo0 = lo;
  const hi0 = hi;
  let k = 0;
  while (k < Math.min(rFirst, 3, lo0) && lyricSim(R[rFirst - k - 1].k, T[lo0 - k - 1].k) >= 0.4) k++;
  lo = lo0 - k;
  for (let t = lo; t < lo0; t++) pairs.set(t, rFirst - (lo0 - t));
  k = 0;
  while (k < Math.min(n - 1 - rLast, 3, m - 1 - hi0) && lyricSim(R[rLast + k + 1].k, T[hi0 + k + 1].k) >= 0.4) k++;
  hi = hi0 + k;
  for (let t = hi0 + 1; t <= hi; t++) pairs.set(t, rLast + (t - hi0));
  // début de ligne que Whisper n'a pas entendu du tout (« elle » avant « veut… ») : gardé, placé
  // juste avant, s'il y a la place (sinon l'extrait commence au milieu de la ligne)
  const room = R[pairs.get(lo)].s;
  while (lo > 0 && T[lo - 1].g === T[lo].g && lo0 - lo < 3 && room >= 0.25 * (lo0 - lo + 1)) lo--;
  let out = [];
  let good = 0;
  for (let t = lo; t <= hi; t++) {
    const w = lyrCopy(T[t]);
    if (pairs.has(t)) {
      const r = R[pairs.get(t)];
      w.s = lyrR2(r.s); w.e = lyrR2(r.e);
      if (lyricSim(r.k, T[t].k) >= 0.6) { good++; w.ok = true; }
    }
    out.push(w);
  }
  // mots ratés par Whisper : placés entre le mot d'avant et celui d'après, selon leurs syllabes,
  // sur les moments où ta voix chante
  for (let q = 0; q < out.length;) {
    if (out[q].s != null) { q++; continue; }
    const a = q;
    while (q < out.length && out[q].s == null) q++;
    const t0 = a > 0 ? out[a - 1].e : out[q].s - 0.25 * (q - a);
    const t1 = q < out.length ? out[q].s : t0 + 0.25 * (q - a);
    const run = out.slice(a, q);
    if (a > 0 && q < out.length && run.every((x) => x.b)) {
      // backs pas entendues (plus faibles que ta voix) : chantées APRÈS la phrase, pas collées à son
      // dernier mot → une petite pause, puis le temps de les dire à ton débit
      const done = out.filter((x) => x.ok && x.s != null);
      const need = run.reduce((n, x) => n + lyrSyl(x.w), 0) / lyrRate(done.length ? done : out.filter((x) => x.s != null), voiced);
      let s0 = t0 + Math.min(0.5, 0.25 * (t1 - t0));
      if (s0 + need > t1 - 0.05) s0 = Math.max(t0, t1 - 0.05 - need);
      lyricSpread(run, s0, Math.max(s0 + 0.05 * run.length, Math.min(t1 - 0.05, s0 + need)), null);
      continue;
    }
    lyricSpread(run, t0, t1, voiced);
  }
  const okWords = () => { const o = out.filter((x) => x.ok); return o.length ? o : out; };
  // fin d'une ligne mal entendue (ta voix continue après le dernier mot retrouvé) : la ligne est
  // finie avec tes mots, sur le temps chanté qui suit
  if (out.length && hi + 1 < m && T[hi + 1].g === T[hi].g) {
    const last = out[out.length - 1].e;
    const nxt = T.slice(hi + 1).filter((x) => x.g === T[hi].g);
    const after = R.filter((r) => r.s >= last - 0.05);
    const vAfter = voiced ? voicedLen(voiced, last, last + 3) : 0;
    if (after.length || vAfter >= 0.2) {
      const rate = lyrRate(okWords(), voiced);
      const need = nxt.reduce((s, x) => s + lyrSyl(x.w), 0) / rate;
      let end = after.length ? after[Math.min(after.length, nxt.length) - 1].e : last + need;
      end = Math.max(end, last + 0.15 * nxt.length);
      const add = nxt.map(lyrCopy);
      lyricSpread(add, last, end, voiced);
      out = out.concat(add);
    }
  }
  // début de l'extrait : lignes de ton texte que Whisper n'a pas entendues du tout (le tout début,
  // des backs…) mais où ta voix chante déjà → gardées, autant que le temps chanté le permet
  if (lo > 0 && voiced?.length && out.length) {
    const first = out[0].s;
    const rate = lyrRate(okWords(), voiced);
    // chant juste avant : on remonte les moments chantés, jamais au-delà d'un vrai silence (> 1,2 s)
    let edge = first;
    let start = first;
    for (const [a, b] of lyrVclip(voiced, 0, first - 0.05).reverse()) {
      if (edge - b > 1.2) break;
      start = a; edge = a;
    }
    let cap = voicedLen(voiced, start, first - 0.05) * rate;
    const early = R.filter((r) => r.s < first - 0.05 && r.s >= start - 0.1);
    let add = [];
    let jj = lo - 1;
    while (jj >= 0 && cap >= 1.5) {
      let g0 = jj;
      while (g0 > 0 && T[g0 - 1].g === T[jj].g) g0--;
      const line = T.slice(g0, jj + 1);
      const ls = line.reduce((s, x) => s + lyrSyl(x.w), 0);
      // Whisper a entendu autre chose ici (une back que tu n'as pas écrite) : ligne pas ajoutée
      if (early.length && !early.some((r) => line.some((x) => lyricSim(r.k, x.k) >= 0.6))) break;
      // ta voix démarre après un silence : c'est le début d'une ligne → la ligne entière
      if (ls <= cap * 1.25 || (start > 0.2 && !add.length && ls <= cap * 2.2)) {
        add = line.concat(add);
        cap -= ls;
        jj = g0 - 1;
        continue;
      }
      const part = [];  // l'extrait commence au milieu de cette ligne : sa fin seulement
      for (const x of [...line].reverse()) {
        const s = lyrSyl(x.w);
        if (s > cap) break;
        part.unshift(x);
        cap -= s;
      }
      add = part.concat(add);
      break;
    }
    if (add.length) {
      const need = add.reduce((s, x) => s + lyrSyl(x.w), 0) / rate;
      let t0 = first - 0.05;
      let v = 0;
      for (const [a, b] of lyrVclip(voiced, start, first - 0.05).reverse()) {
        if (v + (b - a) >= need) { t0 = b - (need - v); break; }
        v += b - a;
        t0 = a;
      }
      const neu = add.map(lyrCopy);
      lyricSpread(neu, Math.max(start, t0), first - 0.03, voiced);
      out = neu.concat(out);
    }
  }
  out.forEach((x) => { x.s = lyrR2(Math.max(0, x.s)); });
  return { words: out, q: good / Math.max(1, out.length, R.length) };  // part des mots entendus retrouvés
}

/** Tes paroles → tes mots datés, TOUJOURS : alignées si assez de mots sont bien entendus, sinon
 *  réparties (selon les syllabes) sur les moments où ta voix chante. → { words, info: { mode, retrouves, mots } }. */
export function placeText(heard, text, dur, voiced) {
  voiced = voiced?.length ? voiced : voicedFromWords(heard, dur);
  const { words, q } = alignText(heard, text, voiced);
  const good = words.filter((w) => w.ok).length;
  words.forEach((w) => { delete w.ok; });
  if (words.length && good >= 3 && good >= 0.25 * words.length) return { words, info: { mode: 'aligne', retrouves: lyrR2(q), mots: words.length } };
  const T = textWords(text);
  if (!T.length) return { words: [], info: { mode: 'vide', retrouves: 0, mots: 0 } };
  const hs = heard.filter((w) => lyricKey(w.w));
  let t0 = hs.length ? hs[0].s : 0;
  let t1 = hs.length ? hs[hs.length - 1].e : dur;
  if (voiced.length) { t0 = Math.min(t0, voiced[0][0]); t1 = Math.max(t1, voiced[voiced.length - 1][1]); }
  const tot = T.reduce((s, w) => s + lyrSyl(w.w), 0);
  t0 = Math.max(0, t0); t1 = Math.min(dur, t1);
  if (t1 - t0 < tot / 7) t1 = Math.min(dur, t0 + tot / 4.5);
  if (t1 - t0 < tot / 7) { t0 = 0; t1 = dur; }
  const out = T.map((w) => ({ w: w.w, g: w.g }));
  lyricSpread(out, t0, t1, voiced);  // sur les moments chantés : respirations respectées
  return { words: out, info: { mode: 'reparti', retrouves: lyrR2(q), mots: out.length } };
}

// ---------- Whisper sur le téléphone : mots entassés
const lyrNeed = (w) => 0.06 + 0.07 * lyrSyl(w.w);  // temps minimum pour dire le mot (rap rapide)

/** Mots datés par Whisper → mêmes mots, sans « paquets » : quand plusieurs mots sont datés au
 *  même instant (souvent avant un mot qui dure trop longtemps), ils reprennent le temps qu'il leur
 *  faut sur ce mot (sinon sur celui d'avant), répartis selon leurs syllabes. Les mots bien datés ne
 *  bougent pas. */
export function paceWords(words, end = null) {
  const W = words.map((w) => ({ ...w }));
  const n = W.length;
  const need = W.map(lyrNeed);
  const next = (k) => (k + 1 < n ? W[k + 1].s : W[k].e);
  let i = 0;
  while (i < n) {
    if (next(i) - W[i].s >= 0.6 * need[i]) { i++; continue; }
    let j = i;
    while (j + 1 < n && next(j + 1) - W[j + 1].s < 0.6 * need[j + 1]) j++;
    const nx = j + 1;
    const want = need.slice(i, j + 1).reduce((a, b) => a + b, 0);
    let S = W[i].s;
    let E;
    if (nx < n) {  // le mot suivant prête le temps qu'il a en trop
      const spare = Math.max(0, next(nx) - W[nx].s - need[nx]);
      E = Math.max(W[nx].s, Math.min(S + want, W[nx].s + spare));
    } else {
      E = Math.max(W[j].e, Math.min(S + want, end == null ? S + want : end));
    }
    if (E - S < want && i > 0) {  // pas assez : le mot d'avant aussi
      const p = i - 1;
      const spare = Math.max(0, W[i].s - W[p].s - need[p]);
      S = Math.max(W[i].s - spare, E - want);
    }
    const tot = need.slice(i, j + 1).reduce((a, b) => a + b, 0) || 1;
    let at = S;
    for (let k = i; k <= j; k++) {
      W[k].s = lyrR2(at);
      at += ((E - S) * need[k]) / tot;
      W[k].e = lyrR2(Math.max(W[k].s + 0.05, nx < n || k < j ? at : Math.max(W[k].e, at)));
    }
    if (i > 0) W[i - 1].e = Math.min(W[i - 1].e, W[i].s);
    if (nx < n) W[nx].s = lyrR2(Math.max(W[nx].s, E));
    if (nx < n && W[nx].e < W[nx].s + 0.05) W[nx].e = lyrR2(W[nx].s + 0.05);
    i = nx;
  }
  return W;
}
