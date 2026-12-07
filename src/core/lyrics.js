// Paroles → sous-titres (même logique que Melofinds PC, mf_promo.py) : utilisé quand la vidéo
// Promo se fait sur le téléphone. Mots datés → lignes logiques (jamais deux phrases dans une
// ligne, durées régulières, jamais un petit mot seul en fin de ligne) ; paroles collées alignées
// sur les mots entendus (chaque mot de ton texte prend le moment où tu le dis).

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

function lyrPhrases(words) {
  const out = [];
  let cur = [];
  for (const w of words) {
    if (cur.length) {
      const prev = cur[cur.length - 1];
      const gap = w.s - (prev.s + lyrSay(prev));
      if (w.g !== prev.g || /[.!?;:…,]$/.test(prev.w) || gap > 0.6) { out.push(cur); cur = []; }
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

function lyrSplit(ph, m) {
  const n = ph.length;
  const ends = ph.map((w, i) => (i + 1 < n ? ph[i + 1].s : w.s + Math.max(lyrSay(w), 0.25)));
  const best = [0, ...Array(n).fill(Infinity)];
  const back = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(0, i - m.words * 2); j < i; j++) {
      const chunk = ph.slice(j, i);
      const k = i - j;
      const text = chunk.map((x) => x.w).join(' ');
      if (k > m.words + 1 || (text.length > m.chars + 6 && k > 1)) continue;
      const dur = ends[i - 1] - chunk[0].s;
      let cost = ((dur - m.target) / m.target) ** 2 + 0.35;
      if (k > m.words || text.length > m.chars) cost += 1.5;
      if (dur < m.min) cost += (3.0 * (m.min - dur)) / m.min + 1.0;
      if (i < n && lyricGlue(chunk[k - 1].w)) cost += 4.0;
      if (k === 1 && chunk[0].w.replace(/[^\p{L}\p{N}_]/gu, '').length <= 3 && n > 1) cost += 1.5;
      if (i < n && LYRIC_STARTERS.has(ph[i].w.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, ''))) cost -= 0.6;
      if (i < n) {
        const gap = ph[i].s - (chunk[k - 1].s + lyrSay(chunk[k - 1]));
        if (gap > 0.2) cost -= Math.min(0.8, gap);
        if (/,$/.test(chunk[k - 1].w)) cost -= 0.5;
      }
      if (best[j] + cost < best[i]) { best[i] = best[j] + cost; back[i] = j; }
    }
  }
  const cuts = [];
  for (let i = n; i > 0; i = back[i]) cuts.push([back[i], i]);
  return cuts.reverse().map(([a, b]) => ph.slice(a, b));
}

const lyrR2 = (x) => Math.round(x * 100) / 100;

/** Mots datés [{w, s, e, g}] → lignes [{t, s, e}] (pas de trou sauf vrai silence > hold s). */
export function linesFromWords(words, mode = 'court', hold = 1.2) {
  const m = LYRIC_MODES[mode] || LYRIC_MODES.court;
  const groups = [];
  for (const ph of lyrPhrases(words.filter((w) => w.w))) groups.push(...lyrSplit(ph, m));
  return groups.map((g, k) => {
    const s = g[0].s;
    const last = g[g.length - 1].s + Math.max(lyrSay(g[g.length - 1]), 0.25);
    const nxt = k + 1 < groups.length ? groups[k + 1][0].s : null;
    const e = nxt != null && nxt - last <= hold ? nxt : last + 0.3;
    const t = g.map((x) => x.w).join(' ').replace(/\s+/g, ' ').trim().replace(/[,;:.…]+$/, '');
    return { t, s: lyrR2(s), e: lyrR2(Math.max(e, s + 0.3)) };
  });
}

// ---------- paroles collées
export const lyricKey = (w) => String(w || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Texte collé → mots (avec leur ponctuation) ; g = numéro de la ligne. « [Refrain] », « (x2) » ignorés. */
export function textWords(text) {
  const out = [];
  String(text || '').replace(/\r/g, '').split('\n').forEach((raw, li) => {
    const line = /^\s*[[(].*?[\])]\s*$/.test(raw) ? '' : raw;
    for (const tok of line.match(/\S+/g) || []) {
      const k = lyricKey(tok);
      if (k) out.push({ w: tok.slice(0, 40), k, g: li });
      else if (out.length && out[out.length - 1].g === li) out[out.length - 1].w = (out[out.length - 1].w + tok).slice(0, 40);
    }
  });
  return out;
}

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

/** Mots entendus (datés) + tes paroles → { words: tes mots datés, q: part des mots entendus retrouvés }. */
export function alignText(heard, text) {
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
      const d = H[i - 1][j - 1] + (sim >= 0.6 ? 2 * sim : -1);
      const u = H[i - 1][j] + GAP_R;
      const l = H[i][j - 1] + GAP_T;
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
  // bords de l'extrait : mots entendus avant le 1er mot retrouvé (ou après le dernier) = tes mots
  // juste avant (ou après) mal compris par Whisper (« Et » pour « elle ») : gardés
  const rFirst = pairs.get(lo);
  const rLast = pairs.get(hi);
  const lo0 = lo;
  const hi0 = hi;
  lo = Math.max(0, lo - Math.min(rFirst, 3));
  hi = Math.min(m - 1, hi + Math.min(n - 1 - rLast, 3));
  for (let t = lo; t < lo0; t++) if (rFirst - (lo0 - t) >= 0) pairs.set(t, rFirst - (lo0 - t));
  for (let t = hi0 + 1; t <= hi; t++) if (rLast + (t - hi0) < n) pairs.set(t, rLast + (t - hi0));
  // début de ligne que Whisper n'a pas entendu du tout (« elle » avant « veut… ») : gardé, placé
  // juste avant, s'il y a la place (sinon l'extrait commence au milieu de la ligne)
  const room = R[pairs.get(lo)].s;
  while (lo > 0 && T[lo - 1].g === T[lo].g && lo0 - lo < 3 && room >= 0.25 * (lo0 - lo + 1)) lo--;
  const out = [];
  let good = 0;
  for (let t = lo; t <= hi; t++) {
    const w = { w: T[t].w, g: T[t].g };
    if (pairs.has(t)) {
      const r = R[pairs.get(t)];
      w.s = lyrR2(r.s); w.e = lyrR2(r.e);
      if (lyricSim(r.k, T[t].k) >= 0.6) { good++; w.ok = true; }
    }
    out.push(w);
  }
  for (let k = 0; k < out.length;) {  // mots ratés : répartis entre leurs voisins (selon leur longueur)
    if (out[k].s != null) { k++; continue; }
    const a = k;
    while (k < out.length && out[k].s == null) k++;
    let t0 = a > 0 ? out[a - 1].e : out[k].s - 0.25 * (k - a);
    let t1 = k < out.length ? out[k].s : t0 + 0.25 * (k - a);
    if (t0 > t1) [t0, t1] = [t1, t0];
    const lens = out.slice(a, k).map((x) => Math.max(1, x.w.length));
    const tot = lens.reduce((x, y) => x + y, 0);
    let acc = 0;
    out.slice(a, k).forEach((x, q) => { x.s = lyrR2(t0 + ((t1 - t0) * acc) / tot); acc += lens[q]; x.e = lyrR2(t0 + ((t1 - t0) * acc) / tot); });
  }
  out.forEach((x) => { x.s = lyrR2(Math.max(0, x.s)); });
  return { words: out, q: good / Math.max(1, out.length, R.length) };
}

const lyrSyl = (w) => Math.max(1, (String(w).toLowerCase().match(/[aeiouyàâéèêëîïôûùü]+/g) || []).length);

/** Tes paroles → tes mots datés, TOUJOURS : alignées si assez de mots sont bien entendus, sinon
 *  réparties (selon les syllabes) sur le temps où ta voix est là. → { words, info: { mode, retrouves, mots } }. */
export function placeText(heard, text, dur) {
  const { words, q } = alignText(heard, text);
  const good = words.filter((w) => w.ok).length;
  words.forEach((w) => { delete w.ok; });
  if (words.length && good >= 3 && good >= 0.25 * words.length) return { words, info: { mode: 'aligne', retrouves: lyrR2(q), mots: words.length } };
  const T = textWords(text);
  if (!T.length) return { words: [], info: { mode: 'vide', retrouves: 0, mots: 0 } };
  const hs = heard.filter((w) => lyricKey(w.w));
  let t0 = Math.max(0, hs.length ? hs[0].s : 0);
  let t1 = Math.min(dur, hs.length ? hs[hs.length - 1].e : dur);
  const sy = T.map((w) => lyrSyl(w.w));
  const tot = sy.reduce((a, b) => a + b, 0);
  if (t1 - t0 < tot / 7) t1 = Math.min(dur, t0 + tot / 4.5);
  if (t1 - t0 < tot / 7) { t0 = 0; t1 = dur; }
  let acc = 0;
  const out = T.map((w, i) => { const s0 = t0 + ((t1 - t0) * acc) / tot; acc += sy[i]; return { w: w.w, g: w.g, s: lyrR2(s0), e: lyrR2(t0 + ((t1 - t0) * acc) / tot) }; });
  return { words: out, info: { mode: 'reparti', retrouves: lyrR2(q), mots: out.length } };
}
