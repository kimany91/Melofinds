// Mode Train : rimes (assonances à plusieurs syllabes, comme en rap), silhouettes, tempo et
// recherches d'instrus. Le lexique (rimedata.js) donne la prononciation de chaque mot : on
// compare les voyelles en partant de la fin (« manège » a-è / « manette » a-è → rime ×2), puis
// les consonnes finales (« -ège » / « -esse ») et la consonne d'appui.
import { RIME_LEX } from './rimedata.js';
import { RIME_ICONS, RIME_ICON_WORDS } from './rimeicons.js';

const RIME_VOW = 'aeEioOuy29@AIN';
// voyelles proches : é/è, o/ɔ, eu fermé/ouvert/muet → demi-rime
const RIME_NEAR = { e: 'E', E: 'e', o: 'O', O: 'o', 2: '9@', 9: '2@', '@': '29' };
const rimeSim = (x, y) => (x === y ? 1 : (RIME_NEAR[x] || '').includes(y) ? 0.65 : 0);

/** Prononciation (alphabet du lexique) → { rev: voyelles de la fin vers le début, coda, appui } */
export function rimeParse(p) {
  const s = String(p || '');
  const vows = [];
  for (let i = 0; i < s.length; i++) if (RIME_VOW.includes(s[i])) vows.push(i);
  // e muet final (« mère » noté parfois mER@) : on l'ignore
  if (vows.length > 1 && s[vows[vows.length - 1]] === '@' && vows[vows.length - 1] >= s.length - 1) vows.pop();
  if (!vows.length) return { rev: '', coda: '', appui: '', n: 0 };
  const last = vows[vows.length - 1];
  const rev = vows.map((i) => s[i]).reverse().join('');
  return { rev, coda: s.slice(last + 1).replace(/@/g, ''), appui: last > 0 && !RIME_VOW.includes(s[last - 1]) ? s[last - 1] : '', n: vows.length };
}

let rimeLex = null;
/** Le lexique, lu une fois : [{ w, p, kind (n a v d x), fem, tier (0 courant → 9 rare), rev, coda, appui, n }] */
export function rimeLexicon() {
  if (rimeLex) return rimeLex;
  const list = [];
  const byLast = new Map();
  for (const row of RIME_LEX.split(';')) {
    const [w, p, k = 'n5'] = row.split('|');
    if (!w || !p) continue;
    const e = { w, p, kind: k[0], fem: k[1] === 'f', tier: Number(k[k.length - 1]) || 0, ...rimeParse(p) };
    if (!e.n) continue;
    list.push(e);
    const v = e.rev[0];
    if (!byLast.has(v)) byLast.set(v, []);
    byLast.get(v).push(e);
  }
  rimeLex = { list, byLast, byWord: new Map(list.map((e) => [e.w, e])) };
  return rimeLex;
}

const rimeBase = (w) => String(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z' ]/g, '');

/** Score de rime de b sur a (0 = ne rime pas) et nombre de syllabes qui riment (multi). */
export function rimeScore(a, b) {
  if (!a?.rev || !b?.rev) return { score: 0, multi: 0, kind: '' };
  const v0 = rimeSim(a.rev[0], b.rev[0]);
  if (!v0) return { score: 0, multi: 0, kind: '' };
  const cs = rimeCodaSim(a.coda, b.coda);
  // syllabes d'avant qui riment aussi (rime multisyllabique)
  let prev = 0;
  let multi = 1;
  for (let k = 1; k < Math.min(a.rev.length, b.rev.length); k++) {
    const s = rimeSim(a.rev[k], b.rev[k]);
    if (s < 1) break;  // ×2, ×3 : seulement des voyelles identiques
    prev += 1;
    multi++;
  }
  if (v0 === 1 && cs >= 0.75) {
    // vraie rime : même voyelle finale, même son final (« détresse / tendresse »)
    let score = 3 + cs + prev * 1.4;
    if (a.appui && b.appui) score += a.appui === b.appui ? 1.2 : rimeVoice(a.appui) === rimeVoice(b.appui) ? 0.6 : 0;
    return { score, multi, kind: 'rime' };
  }
  if (cs >= 0.5 || (v0 < 1 && cs >= 0.75)) return { score: 1.6 + cs + prev * 0.6, multi, kind: 'proche' };
  return { score: 0.7 + prev * 0.4, multi: 1, kind: 'asso' };
}
// consonnes sourdes/sonores : t/d, s/z, ch/j… se répondent
const RIME_VOICE = { b: 'p', d: 't', g: 'k', v: 'f', z: 's', Z: 'S' };
const rimeVoice = (c) => String(c || '').replace(/[bdgvzZ]/g, (x) => RIME_VOICE[x]);
function rimeCodaSim(x, y) {
  if (x === y) return 1;
  if (!x || !y) return 0;
  if (rimeVoice(x) === rimeVoice(y)) return 0.85;
  if (Math.min(x.length, y.length) >= 2 && (x.endsWith(y) || y.endsWith(x))) return 0.75;  // « texte » (kst) / « reste » (st)
  if (x.slice(-1) === y.slice(-1)) return 0.5;
  return 0;
}

/** Le mot b est-il une variante de a (même mot, « faire »/« refaire », pluriel…) ? */
function rimeTooClose(a, b) {
  const x = rimeBase(a);
  const y = rimeBase(b);
  if (x === y || x.replace(/[sx]$/, '') === y.replace(/[sx]$/, '')) return true;
  const short = x.length < y.length ? x : y;
  const long = x.length < y.length ? y : x;
  if (short.length >= 4 && long.endsWith(short)) return true;
  const xs = x.split(' ');
  const ys = y.split(' ');
  return xs[xs.length - 1] === ys[ys.length - 1];
}

function rimeRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Famille de rimes autour d'un mot : les meilleures rimes, variées (pas dix mots en « -ette »),
 * avec des rimes à plusieurs syllabes et quelques expressions.
 * opts : { n, rnd (0..1), avoid: Set de mots déjà vus, phrases: part d'expressions (0..1) }
 */
export function rimeFamily(word, opts = {}) {
  const L = rimeLexicon();
  const a = typeof word === 'string' ? (L.byWord.get(word) || null) : word;
  if (!a) return [];
  const rnd = typeof opts.rnd === 'function' ? opts.rnd : rimeRandom(opts.seed || 7);
  const n = opts.n || 8;
  const avoid = opts.avoid || new Set();
  const pool = [];
  for (const [v, list] of L.byLast) {
    if (!rimeSim(a.rev[0], v)) continue;
    for (const b of list) {
      if (b === a || avoid.has(b.w) || rimeTooClose(a.w, b.w)) continue;
      const { score, multi } = rimeScore(a, b);
      if (score < 0.7) continue;
      const common = 1 - b.tier * 0.09;
      pool.push({ e: b, score, multi, w: score * common * (b.kind === 'x' ? 0.85 : 1) });
    }
  }
  // rimes riches d'abord ; un mot rare (« arbre ») se contente d'assonances
  const min = [3.7, 3, 1.6].find((m) => pool.filter((c) => c.score >= m).length >= n * 1.5) ?? 0.7;
  for (let i = pool.length - 1; i >= 0; i--) if (pool[i].score < min) pool.splice(i, 1);
  pool.sort((x, y) => y.w - x.w);
  const top = pool.slice(0, Math.max(n * 4, 24));
  const out = [];
  const tails = new Map();
  const maxPhr = Math.round(n * (opts.phrases ?? 0.3));
  let phr = 0;
  const take = (want) => {
    let tries = 0;
    while (out.length < want && top.length && tries++ < 400) {
      // tirage pondéré : les meilleures d'abord, avec du hasard
      let sum = 0;
      for (const c of top) sum += c.w ** 4;
      let r = rnd() * sum;
      let i = 0;
      for (; i < top.length - 1; i++) { r -= top[i].w ** 4; if (r <= 0) break; }
      const c = top.splice(i, 1)[0];
      const tail = rimeBase(c.e.w).slice(-3);
      if ((tails.get(tail) || 0) >= 2) continue;
      if (c.e.kind === 'x' && phr >= maxPhr) continue;
      if (out.some((o) => rimeTooClose(o.w, c.e.w))) continue;
      tails.set(tail, (tails.get(tail) || 0) + 1);
      if (c.e.kind === 'x') phr++;
      out.push({ w: c.e.w, multi: c.multi, score: Math.round(c.score * 100) / 100, phrase: c.e.kind === 'x', icon: rimeIconOf(c.e.w) });
    }
  };
  // d'abord des rimes à plusieurs syllabes (si le mot en a), puis le reste
  const multis = top.filter((c) => c.multi >= 2 && c.score >= 3);
  if (multis.length) {
    const keep = top.splice(0, top.length, ...multis);
    take(Math.ceil(n / 2));
    top.splice(0, top.length, ...keep.filter((c) => !out.some((o) => o.w === c.e.w)));
  }
  take(n);
  return out;
}

/** Partie du mot qui rime (pour la colorer) : début des `syll` dernières syllabes écrites. */
export function rimeTailStart(word, syll = 1) {
  const w = String(word);
  const groups = [];
  const re = /[aeiouyàâäéèêëîïôöùûüÿœæ]+/gi;
  let m;
  while ((m = re.exec(w))) groups.push(m.index);
  // e muet final (« manège », « détresse », « arbres ») : pas une syllabe
  if (groups.length > 1 && /[^aeiouyéèêàâîôû]e[sn]?t?$/i.test(w) && /e$/i.test(w.slice(groups[groups.length - 1]).replace(/(?:s|nt)$/i, ''))) groups.pop();
  if (!groups.length) return 0;
  const i = groups[Math.max(0, groups.length - Math.max(1, syll))];
  // on prend aussi la consonne d'avant (« ma-nège » → « nège »)
  return i > 0 && /[a-zç]/i.test(w[i - 1]) && w[i - 1] !== ' ' ? i - 1 : i;
}

/** Silhouette d'un mot (ou d'un mot de l'expression) : nom d'icône ou null */
export function rimeIconOf(word) {
  const words = String(word || '').toLowerCase().split(/[\s']+/).reverse();
  for (const w of words) {
    if (RIME_ICON_WORDS[w]) return RIME_ICON_WORDS[w];
    const sg = w.replace(/(?:s|x)$/, '');
    if (sg !== w && RIME_ICON_WORDS[sg]) return RIME_ICON_WORDS[sg];
  }
  return null;
}
export const rimeIconSvg = (name) => RIME_ICONS[name] || '';

/**
 * Mot de départ d'une famille : courant, évocateur, avec assez de rimes. Une fois sur trois
 * environ, un mot qui a sa silhouette (l'arbre, l'oiseau, le mec…).
 */
export function rimeAnchor(opts = {}) {
  const L = rimeLexicon();
  const rnd = typeof opts.rnd === 'function' ? opts.rnd : rimeRandom(opts.seed || 3);
  const avoid = opts.avoid || new Set();
  const wantIcon = rnd() < (opts.iconShare ?? 0.4);
  if (!L.anchors) {
    L.anchors = L.list.filter((e) => (e.kind === 'n' || e.kind === 'a') && e.tier <= 3 && e.w.length >= 3 && e.n >= 1);
    L.iconAnchors = L.list.filter((e) => e.kind === 'n' && e.tier <= 6 && rimeIconOf(e.w));
  }
  const from = wantIcon && L.iconAnchors.length ? L.iconAnchors : L.anchors;
  for (let tries = 0; tries < 40; tries++) {
    const e = from[Math.floor(rnd() * from.length)];
    if (!e || avoid.has(e.w)) continue;
    if (tries < 30 && e.n < 2 && rnd() < 0.6) continue;  // plutôt des mots à 2 syllabes ou plus
    const fam = rimeFamily(e, { n: opts.n || 8, rnd, avoid });
    if (fam.length >= Math.min(6, opts.n || 8)) return { w: e.w, icon: rimeIconOf(e.w), family: fam };
  }
  const e = L.byWord.get('manège');
  return { w: e.w, icon: rimeIconOf(e.w), family: rimeFamily(e, { n: opts.n || 8, rnd }) };
}

// ---------------------------------------------------------------------------
// Tempo : le temps de la prod → temps (battue), mesure, famille de rimes

/** Tempo ressenti : au-dessus de ~115 BPM, on rappe en général en demi-temps (trap, drill). */
export const trainPace = (bpm) => {
  const b = Number(bpm) || 0;
  if (!b) return 0;
  return b >= 115 ? b / 2 : b < 55 ? b * 2 : b;
};

/** Où on en est : battue, temps dans la mesure (0-3), mesure, famille (toutes les `bars` mesures). */
export function trainClock(t, { bpm, offset = 0, bars = 4 } = {}) {
  const pace = trainPace(bpm) || 70;
  const beat = Math.max(0, (t - offset) * pace / 60);
  const per = 4 * Math.max(1, bars);
  const fam = Math.floor(beat / per);
  const inFam = beat - fam * per;
  return { beat, beatIn: Math.floor(beat) % 4, frac: beat - Math.floor(beat), bar: Math.floor(beat / 4), fam, inFam, famLen: per, pace };
}

/** Tempo tapé (temps en secondes, au moins 3 tapes) → BPM, ou null si trop irrégulier */
export function trainTapBpm(times) {
  const t = (times || []).slice(-8);
  if (t.length < 3) return null;
  const d = [];
  for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  const avg = d.reduce((a, b) => a + b, 0) / d.length;
  if (!(avg > 0.2 && avg < 2)) return null;
  if (d.some((x) => Math.abs(x - avg) > avg * 0.35)) return null;
  return Math.round(600 / avg) / 10;
}

// ---------------------------------------------------------------------------
// Instrus : thèmes → recherches YouTube variées (jamais deux fois la même liste)

export const TRAIN_THEMES = [
  { id: 'hasard', label: 'Au hasard', q: [], bpm: 140 },
  { id: 'trap', label: 'Trap', q: ['trap type beat', 'dark trap type beat', 'hard trap beat'], bpm: 140 },
  { id: 'drill', label: 'Drill', q: ['drill type beat', 'uk drill type beat', 'french drill type beat'], bpm: 142 },
  { id: 'boombap', label: 'Boom bap', q: ['boom bap type beat', 'old school boom bap instrumental', 'boom bap freestyle beat'], bpm: 90 },
  { id: 'melo', label: 'Mélodique', q: ['melodic type beat', 'emotional melodic trap beat', 'guitar type beat'], bpm: 140 },
  { id: 'sombre', label: 'Sombre', q: ['dark type beat', 'sombre instru rap', 'dark piano type beat'], bpm: 140 },
  { id: 'pluggnb', label: 'Pluggnb', q: ['pluggnb type beat', 'plugg type beat'], bpm: 150 },
  { id: 'rage', label: 'Rage', q: ['rage type beat', 'hyperpop rage beat'], bpm: 160 },
  { id: 'jersey', label: 'Jersey', q: ['jersey club type beat', 'jerk type beat'], bpm: 145 },
  { id: 'afro', label: 'Afro', q: ['afro type beat', 'afrobeat type beat', 'afro drill type beat'], bpm: 105 },
  { id: 'lofi', label: 'Lo-fi', q: ['lofi hip hop beat', 'chill boom bap lofi beat'], bpm: 85 },
  { id: 'freestyle', label: 'Freestyle', q: ['freestyle rap beat', 'instru freestyle rap français'], bpm: 92 },
];
const TRAIN_MOODS = ['', 'hard', 'dark', 'sad', 'bouncy', 'emotional', 'melodic', 'aggressive', 'chill', '2026', 'free', 'piano', 'guitar', 'flute', 'violin', 'choir', 'bell'];

/** Recherches pour un thème (id, ou texte libre : « Ninho », « trap triste »…) */
export function trainQueries(theme, { rnd = Math.random, artists = [], n = 3 } = {}) {
  const t = TRAIN_THEMES.find((x) => x.id === theme);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const out = new Set();
  for (let i = 0; i < n * 4 && out.size < n; i++) {
    let base;
    if (t && t.q.length) base = pick(t.q);
    else if (t) { // au hasard : un style ou un rappeur
      const other = TRAIN_THEMES.filter((x) => x.q.length);
      base = rnd() < 0.45 && artists.length ? `${pick(artists)} type beat` : pick(pick(other).q);
    } else {
      const s = String(theme || '').trim().slice(0, 60);
      base = /beat|instru/i.test(s) ? s : `${s} type beat`;
    }
    const mood = pick(TRAIN_MOODS);
    out.add(`${mood && !base.includes(mood) ? `${mood} ` : ''}${base}`.trim());
  }
  return [...out];
}

/** Tempo de départ quand la prod ne l'écrit pas */
export const trainDefaultBpm = (theme) => TRAIN_THEMES.find((x) => x.id === theme)?.bpm || 140;

/** Une vidéo est-elle une instru jouable pour s'entraîner ? (pas un tuto, un mix d'une heure…) */
export function trainIsBeat(title = '', seconds = 0) {
  const t = String(title).toLowerCase();
  if (!/beat|instru|prod\b|type/.test(t)) return false;
  if (/tuto|tutorial|how to|cook ?up|making|reaction|réaction|remix|slowed|sped up|reverb|1 ?hour|1h\b|heure|compil|playlist|mix\b|live|vlog|podcast|interview|clip officiel|official video|lyrics?\b|paroles/.test(t)) return false;
  if (seconds && (seconds < 70 || seconds > 420)) return false;
  return true;
}
