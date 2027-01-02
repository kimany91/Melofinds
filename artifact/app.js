(() => {
'use strict';
// Melofinds, version page Claude. Le moteur (buildPlan, analyzeVideo…) est chargé
// juste avant ce script. Ici : l'interface et la recherche YouTube via Parallel Search.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SVGNS = 'http://www.w3.org/2000/svg';
function icon(name) {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVGNS, 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
};

// Deux versions : la page Claude (recherche via le connecteur Parallel Search,
// pas de lecteur possible) et la version web (API YouTube + lecteur intégré).
const WEB = window.MF_TARGET === 'web';
const WEB_URL = 'https://kimany91.github.io/Melofinds/';

const local = {
  get(k, fallback) { try { const v = localStorage.getItem(`mf.${k}`); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(`mf.${k}`, JSON.stringify(v)); } catch { /* indisponible */ } },
};

let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  $('#toastMsg').textContent = msg;
  const btn = $('#toastAction');
  btn.hidden = !action?.label;
  btn.onclick = null;
  if (action?.label) { btn.textContent = action.label; btn.onclick = () => { t.classList.remove('show'); action.run(); }; }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action?.ms || (action?.label ? 5000 : 2200));
}

// Nouvelle version en ligne (l'appli Android garde la page ouverte des jours) : vue au retour dans
// l'app et toutes les 10 min ; rechargée tout de suite si rien n'est en cours, sinon proposée.
const mfUpdate = { last: 0, told: false };
async function mfCheckUpdate() {
  if (window.MF_TARGET !== 'web' || !window.MF_BUILD || !/^https?:$/.test(location.protocol) || Date.now() - mfUpdate.last < 60000) return;
  mfUpdate.last = Date.now();
  let id = '';
  try { id = (await (await fetch(`build.txt?${Date.now()}`, { cache: 'no-store' })).text()).trim(); } catch { return; }
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(id) || id <= window.MF_BUILD) return;
  const busy = (typeof promo !== 'undefined' && (promo.job || promo.lines.length)) || (typeof isPlaying === 'function' && isPlaying());
  if (!busy) { location.reload(); return; }
  if (!mfUpdate.told) { mfUpdate.told = true; toast('Nouvelle version de Melofinds', { label: 'Mettre à jour', run: () => location.reload(), ms: 15000 }); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') mfCheckUpdate(); });
setInterval(mfCheckUpdate, 600000);

// ---------------------------------------------------------------------------
// Données gardées dans le compte Claude (sinon dans ce navigateur)

const state = { history: local.get('history', []), beats: local.get('beats', []) };
const MAX = { history: 80, beats: 120 };
const DESC_MAX = WEB ? 5000 : 2500;

const persist = {
  mode: 'local', refs: {}, timers: {},
  chain: { history: Promise.resolve(), beats: Promise.resolve() },
  async init() {
    const c = window.claude;
    if (!c?.use) return;
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      if (!db || !user) return;
      const uid = await user.id();
      if (!uid) return;
      for (const key of ['history', 'beats']) {
        const ref = db.doc(`data/users/${uid}/${key}`);
        this.refs[key] = ref;
        let first = true;
        ref.onSnapshot((snap) => {
          if (snap.metadata.hasPendingWrites) return;
          if (snap.exists) {
            const items = snap.data()?.items;
            if (Array.isArray(items)) { state[key] = JSON.parse(JSON.stringify(items)).filter((x) => x && typeof x === 'object' && (key === 'beats' ? x.id : true)); local.set(key, state[key]); refreshFor(key); }
          } else if (first && state[key].length) this.save(key);
          first = false;
        }, () => { this.mode = 'local'; });
      }
      this.mode = 'db';
    } catch { this.mode = 'local'; }
  },
  save(key) {
    state[key] = state[key].slice(0, MAX[key]);
    local.set(key, state[key]);
    if (this.mode !== 'db' || !this.refs[key]) return;
    clearTimeout(this.timers[key]);
    this.timers[key] = setTimeout(() => {
      const body = { items: state[key], updatedAt: new Date().toISOString() };
      this.chain[key] = this.chain[key].then(() => this.refs[key].set(body)).catch((e) => {
        if (e?.code === 'quota_exceeded') toast('Tes favoris sont pleins : retires-en quelques-uns.');
        else if (['invalid_argument', 'revoked', 'not_granted'].includes(e?.code)) this.mode = 'local';
      });
    }, 500);
  },
};
function refreshFor(key) {
  if (key === 'history') { renderHistory(); renderSavedSearches(); }
  else { renderSavedProds(); syncHearts(); }
  updateDots();
}

// ---------------------------------------------------------------------------
// Appareil : mise en page + volume de recherche adaptés

function detectDevice() {
  const ua = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  // largeur réelle de l'écran : un menu trop large ne doit pas faire croire à un ordinateur
  const w = Math.min(window.innerWidth, screen.width || Infinity, window.visualViewport?.width || Infinity);
  return ua || w < 760 ? 'mobile' : 'desktop';
}
let device = detectDevice();
function applyDevice() {
  document.body.classList.toggle('mobile', device === 'mobile');
  document.body.classList.toggle('desktop', device === 'desktop');
}
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { const d = detectDevice(); if (d !== device) { device = d; applyDevice(); } }, 200);
});
// Version web : chaque recherche YouTube coûte 100 unités de quota (10 000 / jour),
// mais elle rapporte 50 vidéos dont on lit toutes les descriptions.
const LIMITS = () => (WEB
  ? (device === 'mobile' ? { firstQueries: 3, moreQueries: 2, read: 120 } : { firstQueries: 4, moreQueries: 3, read: 160 })
  : (device === 'mobile' ? { firstQueries: 3, moreQueries: 3, read: 36 } : { firstQueries: 5, moreQueries: 4, read: 60 }));

// ---------------------------------------------------------------------------
// Navigation

const VIEWS = ['search', 'train', 'saved', 'history', ...(window.MF_TARGET === 'web' ? ['recs', 'pc', 'phone', 'promo', 'flmake', 'devices', 'settings'] : [])];
function showView(name) {
  if (!VIEWS.includes(name) || $(`#view-${name}`).hidden) name = 'search';
  $$('.nav-item').forEach((t) => { const on = t.dataset.view === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  local.set('view', name);
  if (name === 'saved') { renderSavedProds(); renderSavedSearches(); }
  if (name === 'history') renderHistory();
  if (name === 'recs') renderRecs();
  if (name === 'pc') { listenPc(); renderPcView(); askPcLib(); }
  if (name === 'phone') phoneRefresh();
  if (name === 'promo') renderPromo();
  if (APP_VIEWS.includes(name)) { appSt.sig = ''; renderApp(name); appLoad(); }
  if (name === 'train') renderTrain();
  document.body.classList.toggle('pr-on', name === 'promo');
  if (name !== 'promo') document.body.classList.remove('pr-typing');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  window.mfM3?.seen(name);  // mode 3D : la caméra va au bon poste
}
$$('.nav-item').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
// Melofinds PC : le menu du logiciel (Rechercher / Promo) affiche directement la bonne page
// (en 3D, « Rechercher » du logiciel laisse la machine à l'écran : c'est le menu principal)
window.mfShowView = (v) => { if (v === 'search' && m3.on && m3.menu) return; showView(v); };
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v)) showView(v); });
$('#brand').addEventListener('click', () => showView('search'));

// ---------------------------------------------------------------------------
// Outils d'affichage

const CAT_ICON = { ffp: '✓', upto: '⏳', fnp: '♪', paid: '$', unknown: '?' };
const SHORT = { ffp: 'Free for profit', upto: 'Up to', fnp: 'Free', paid: 'Payant', unknown: 'À vérifier' };
const KW_RE = /(free\s*(?:for|4)\s*profit|non[\s-]*profit|spotify|apple\s*music|streaming(?:\s*services)?|youtube\s*only|lease|licen[cs]e|licence|cr[eé]dit|untagged|purchase|buy|[\d.,]+\s*k?\s*(?:\([^)]*\)\s*)?(?:monetized\s*)?(?:streams?|plays?|écoutes))/gi;
const strip = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const ytSearchUrl = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const youtubeId = (url) => (String(url || '').match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/) || [])[1] || null;

function highlight(text, terms = []) {
  const frag = document.createDocumentFragment();
  if (!text) return frag;
  const ranges = [];
  const plain = strip(text).toLowerCase();
  for (const t of terms) {
    if (!t) continue;
    let i = plain.indexOf(t);
    while (i !== -1) { ranges.push([i, i + t.length, 'q']); i = plain.indexOf(t, i + t.length); }
  }
  KW_RE.lastIndex = 0;
  let m;
  while ((m = KW_RE.exec(text))) ranges.push([m.index, m.index + m[0].length, 'kw']);
  ranges.sort((a, b) => a[0] - b[0] || (a[2] === 'q' ? -1 : 1));
  let pos = 0;
  for (const [s, e, kind] of ranges) {
    if (s < pos) continue;
    frag.append(text.slice(pos, s), h('mark', { class: kind === 'kw' ? 'kw' : null }, text.slice(s, e)));
    pos = e;
  }
  frag.append(text.slice(pos));
  return frag;
}

function chipLabel(L) {
  if (L.titleOnly) return 'FFP ? à vérifier';
  if (L.category === 'upto') return `Up to ${formatCount(L.limit)}`;
  if (L.misleading) return 'Payant · titre trompeur';
  return SHORT[L.category];
}
function verdictCopy(L, unread) {
  let t; let s;
  switch (L.category) {
    case 'ffp': t = 'Free for profit'; s = 'Tu peux sortir ton son sur Spotify sans payer.'; break;
    case 'upto': t = `Gratuit jusqu’à ${formatCount(L.limit)} ${L.limitUnit || 'streams'}`; s = 'Au-delà, il faut acheter une licence.'; break;
    case 'fnp': t = L.misleading ? 'Payer pour Spotify' : 'Free (non-profit)'; s = L.misleading ? 'Le titre dit « free for profit », mais la description demande une licence pour sortir le son.' : 'Gratuit pour YouTube / SoundCloud. Licence payante pour Spotify.'; break;
    case 'paid': t = 'Payant'; s = 'Il faut acheter une licence, ou la prod est déjà vendue.'; break;
    default: t = 'À vérifier'; s = 'La description ne dit rien de clair sur les droits.';
  }
  if (L.titleOnly) {
    t = 'Free for profit ? À vérifier';
    s = 'Seul le titre dit « free for profit » : YouTube ne m’a pas laissé lire la description. Souvent elle limite à YouTube / SoundCloud ou demande une licence pour Spotify. '
      + (pcOn() ? 'Ton PC la lit, le verdict va se mettre à jour.' : pc.info ? 'Allume Melofinds PC (mis à jour) : il la lira pour moi.' : 'Avec Melofinds PC allumé ou ta clé YouTube, je la lis en entier.');
    return { t, s };
  }
  if (unread) s = 'Description illisible : verdict d’après le titre seulement. Ouvre la vidéo pour vérifier.';
  return { t, s };
}
function partialNote(item) {
  return item.partial ? h('p', { class: 'partial-note' }, 'Je n’ai lu que le début de la description. Vérifie la fin sur YouTube avant de sortir ton son.') : null;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Lien copié'); } catch { toast('Copie impossible ici : sélectionne le lien à la main.'); }
}

// BPM / clé manquants : Tunebat (appli Android : depuis le téléphone ; Melofinds PC : à la
// réception de la prod). Affichés en bleu, gardés dans ce navigateur.
const tbCache = (() => { const c = local.get('tbCache', {}); return c && typeof c === 'object' ? c : {}; })();
// les anciens résultats « analyse du son » (supprimée) sont oubliés
for (const [k, v] of Object.entries(tbCache)) if (v?.src === 'audio') delete tbCache[k];
function tbFor(id) {
  const t = tbCache[id];
  return t && (t.bpm || t.key) ? t : null;
}
function tbStore(id, t) {
  tbCache[id] = t;
  const ids = Object.keys(tbCache);
  if (ids.length > 800) for (const k of ids.slice(0, ids.length - 800)) delete tbCache[k];
  local.set('tbCache', tbCache);
}
const bpmJob = { id: null };
function tbState(id) {
  if (bpmJob.id === id) return 'busy';
  const c = tbCache[id];
  return c?.bpm || c?.key ? 'ok' : '';
}
const TB_LABEL = { '': 'BPM et clé avec Tunebat Analyzer', busy: 'Tunebat analyse la prod…', ok: 'BPM et clé trouvés (en bleu) : toucher pour les détails' };
function tbButton(item) {
  const st = tbState(item.id);
  return h('button', { type: 'button', class: `tb-btn${st ? ` ${st}` : ''}`, 'data-tb': item.id, 'aria-label': TB_LABEL[st], title: TB_LABEL[st],
    onclick: (e) => { e.stopPropagation(); if ((nativeYt.tba || pcTbaReady()) && !tbState(item.id)) quickBpm(item); else openBpmSheet(item); } }, 'BPM');
}
function syncTbUi() {
  $$('.tb-btn[data-tb]').forEach((b) => {
    const st = tbState(b.dataset.tb);
    b.className = `tb-btn${st ? ` ${st}` : ''}`;
    b.setAttribute('aria-label', TB_LABEL[st]);
    b.title = TB_LABEL[st];
  });
}
function bpmText(t) {
  return [t.bpm ? `${t.bpm} BPM` : null, t.key || null].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// App Android (APK) : la même app web, avec un pont vers le téléphone (MelofindsNative) :
// retour haptique, Tunebat depuis le téléphone, descriptions complètes, QR code du PC.
const isNative = () => Boolean(window.Capacitor?.isNativePlatform?.());
const mfn = () => (isNative() ? window.Capacitor?.Plugins?.MelofindsNative || null : null);
const APK_URL = 'https://github.com/kimany91/Melofinds/releases/download/apk/Melofinds.apk';

let hapticAt = 0;
function haptic(kind = 'tap') {
  const now = performance.now();
  if (kind === 'tap' && now - hapticAt < 70) return;
  hapticAt = now;
  if (kind !== 'tap') sfxPlay(kind === 'warn' ? 'err' : 'send');
  const n = mfn();
  if (n) { n.haptic({ kind }).catch(() => {}); return; }
  try { navigator.vibrate?.(kind === 'success' ? [12, 70, 18] : kind === 'warn' ? [28, 50, 28] : 7); } catch { /* pas de vibreur */ }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('button, a, [role="button"], .chip, .pill, input[type="checkbox"], label, select');
  if (el && !el.disabled) haptic('tap');
  // dans l'APK : les liens externes (YouTube, Tunebat…) s'ouvrent dans le navigateur / l'appli
  const a = e.target.closest?.('a[href^="http"]');
  if (a && mfn() && (a.target === '_blank' || !a.href.startsWith(location.origin))) {
    e.preventDefault();
    mfn().openUrl({ url: a.href }).catch(() => toast('Impossible d’ouvrir ce lien'));
  }
}, true);

// Ce que sait faire l'APK installée (les anciennes versions n'ont pas tout)
const nativeYt = { desc: false, scan: false, tba: false, used: false, playlist: false, phone: false, checked: false };
let nativeReady = Promise.resolve();
if (isNative()) {
  document.documentElement.classList.add('apk');
  nativeReady = (async () => {
    try {
      const inf = await mfn().info();
      const f = inf?.features || [];
      nativeYt.version = String(inf?.version || '');
      nativeYt.desc = f.includes('ytDesc');
      nativeYt.scan = f.includes('scanQr');
      nativeYt.tba = f.includes('tbAnalyzer');
      nativeYt.used = f.includes('usedBy');
      nativeYt.playlist = f.includes('ytPlaylist');
      nativeYt.phone = f.includes('phone');
      nativeYt.wifi = f.includes('wifiPc');
      nativeYt.wifiUp = f.includes('wifiUp');
      nativeYt.saveMedia = f.includes('saveMedia');
      nativeYt.ytAudio = f.includes('ytAudio');
      nativeYt.ytAudioFile = f.includes('ytAudioFile');
      if (nativeYt.phone) phoneSetup();
      if (nativeYt.wifi) wifiStart();
    } catch { /* ancienne version de l'APK */ }
    nativeYt.checked = true;
    // appli trop ancienne pour l'écoute sans pub : on le dit une fois par jour, avec le bouton pour l'installer
    if (!nativeYt.ytAudio && local.get('apkOldTold', '') !== new Date().toDateString()) {
      local.set('apkOldTold', new Date().toDateString());
      setTimeout(() => toast('Nouvelle version de l’appli : les prods sans pub', { label: 'Mettre à jour', run: apkUpdate, ms: 9000 }), 2500);
    }
  })();
}
// Télécharge la dernière APK (le navigateur du téléphone l'installe par-dessus l'ancienne)
function apkUpdate() {
  const n = mfn();
  if (n) n.openUrl({ url: APK_URL }).catch(() => toast('Impossible d’ouvrir le lien de l’appli'));
  else window.open(APK_URL, '_blank', 'noopener');
}

// --- Tunebat Analyzer (APK) : la prod est téléchargée dans le cache de l'appli, donnée à
// l'outil tunebat.com/Analyzer (fenêtre visible : Tunebat analyse dans le navigateur, le
// fichier n'est envoyé nulle part), la clé et le BPM sont lus dans son tableau, puis le
// fichier est effacé. Si Tunebat demande une vérification, c'est l'utilisateur qui la fait.
const TB_ANALYZER = 'https://tunebat.com/Analyzer';
function tbParse(o) {
  const row = String(o?.row || '');
  const key = tbKey(o?.key) || tbKey((row.match(/\b[A-G][#♯b♭]?\s*(?:major|minor|maj|min)\b/i) || [])[0]);
  const num = (v) => { const n = Math.round(Number(String(v || '').replace(',', '.').match(/\d{2,3}(?:\.\d+)?/)?.[0])); return n >= 50 && n <= 220 ? n : null; };
  let bpm = num(o?.bpm);
  if (!bpm) {
    // repli : un nombre de la ligne qui n'est ni une durée (3:05) ni dans le nom du fichier
    const rest = row.replace(/Melofinds-[\w-]{11}(\.wav)?/gi, ' ').replace(/\b\d{1,2}:\d{2}\b/g, ' ');
    bpm = (rest.match(/\b\d{2,3}(?:\.\d+)?\b/g) || []).map(num).find(Boolean) || null;
  }
  return key || bpm ? { key, bpm, camelot: String(o?.camelot || '').slice(0, 8) } : null;
}
// Sans l'appli Android (site web sur PC…) : c'est Melofinds PC qui télécharge la prod et la donne
// à Tunebat Analyzer (petite fenêtre Edge / Chrome sur le PC), puis renvoie la clé et le BPM.
const PC_TBA_MIN = '1.20.6';
const pcTbaReady = () => WEB && !!pc.info && pcOn() && !!pc.info.version && !versionLt(pc.info.version, PC_TBA_MIN);
const tbaWait = new Map();  // id vidéo → demande en cours au PC
function pcTunebatAnalyze(id, onState) {
  return new Promise((resolve) => {
    const old = tbaWait.get(id);
    if (old) old.done({ status: 'cancel' });
    const w = { at: Date.now(), onState, timer: 0 };
    w.done = (r) => { clearTimeout(w.timer); if (tbaWait.get(id) === w) tbaWait.delete(id); resolve(r); };
    // le PC répond en ~15 s ; une fois lancé, téléchargement + analyse (+ vérification Tunebat éventuelle)
    w.wait = (ms) => { clearTimeout(w.timer); w.timer = setTimeout(() => w.done({ status: 'fail', err: 'ton PC ne répond pas : vérifie qu’il est en ligne et à jour' }), ms); };
    w.wait(60e3);
    tbaWait.set(id, w);
    ntfyPublish({ cmd: 'tba', v: id }).catch((e) => w.done({ status: 'fail', err: e?.limit ? 'limite de ntfy.sh, réessaie dans une minute' : 'pas de réseau' }));
  });
}
// Réponse du PC : { v, s: loading | analyze } puis { v, key, bpm, camelot } ou { v, err }
function onPcTba(d, m) {
  const t = m.tba;
  const id = String(t?.v || '');
  const w = tbaWait.get(id);
  if (!w || (d.time || 0) * 1000 < w.at - 5000) return;
  if (t.err) { w.done({ status: 'fail', err: String(t.err).slice(0, 120) }); return; }
  if (t.key || t.bpm) {
    const hit = tbParse({ key: t.key, bpm: t.bpm, camelot: t.camelot });
    if (hit) hit.src = t.src === 'essentia' ? 'essentia' : 'tunebat';
    w.done(hit ? { status: 'ok', hit } : { status: 'none' });
    return;
  }
  if (t.s === 'loading' || t.s === 'analyze' || t.s === 'verify') { w.wait(t.s === 'verify' ? 12 * 60e3 : 7 * 60e3); w.onState?.(t.s); }
}
async function tunebatAnalyze(item, onState) {
  const n = mfn();
  const id = ytIdOf(item);
  if (id && !(n && nativeYt.tba) && pcTbaReady()) return pcTunebatAnalyze(id, onState);
  if (!n || !nativeYt.tba || !id) return { status: 'off' };
  try {
    const hit = tbParse(await n.tunebatAnalyze({ id }));
    return hit ? { status: 'ok', hit } : { status: 'none' };
  } catch (e) {
    return { status: e?.code === 'cancel' ? 'cancel' : 'fail', err: e?.message || '' };
  }
}
function keepTunebat(item, hit) {
  const t = { bpm: hit.bpm, key: hit.key, camelot: hit.camelot || '', src: 'tunebat', how: hit.src === 'essentia' ? 'pc' : 'analyzer', at: Date.now() };
  tbStore(item.id, t);
  syncTbUi();
  refreshItem(item);
  haptic('success');
  pcSyncTags(ytIdOf(item) || item.id);
  return t;
}
// Bouton BPM dans l'APK : tout se fait d'un coup
async function quickBpm(item) {
  if (bpmJob.id) return;
  haptic();
  bpmJob.id = item.id;
  syncTbUi();
  const viaPc = !nativeYt.tba;
  if (viaPc) toast('Ton PC télécharge la prod pour l’analyser…');
  let r;
  try {
    r = await tunebatAnalyze(item, (st) => {
      if (st === 'analyze') toast('Ton PC analyse la prod (clé et BPM)…');
      if (st === 'verify') toast('Tunebat demande « je ne suis pas un robot » : coche-le dans la fenêtre Tunebat sur ton PC, puis ferme-la', { ms: 12000 });
    });
  } finally { bpmJob.id = null; syncTbUi(); }
  if (r.status === 'ok') { toast(`${r.hit.src === 'essentia' ? 'Analysé sur ton PC' : `Tunebat${viaPc ? ' (PC)' : ''}`} : ${bpmText(keepTunebat(item, r.hit))}`); return; }
  if (r.status === 'cancel') return;
  haptic('warn');
  openBpmSheet(item, r.status === 'none' ? 'Tunebat n’a pas donné de résultat lisible.' : `Tunebat Analyzer : ${r.err || 'ça n’a pas marché'}`);
}
function openBpmSheet(item, note = '') {
  const out = h('div', { class: 'bpm-out', 'aria-live': 'polite' });
  const status = h('p', { class: 'bpm-status' }, note);
  const say = (t) => { status.textContent = t; };
  const tbBtn = h('button', { type: 'button', class: 'primary' }, 'Analyser avec Tunebat');
  tbBtn.addEventListener('click', async () => {
    if (bpmJob.id) return;
    haptic();
    tbBtn.disabled = true;
    say(nativeYt.tba ? 'Tunebat Analyzer s’ouvre : je lui donne la prod…' : 'Ton PC télécharge la prod pour Tunebat Analyzer…');
    bpmJob.id = item.id;
    syncTbUi();
    let r;
    try {
      r = await tunebatAnalyze(item, (st) => {
        if (st === 'analyze') say('Tunebat Analyzer écoute la prod sur ton PC (petite fenêtre Tunebat)…');
        if (st === 'verify') say('Tunebat demande « je ne suis pas un robot » : coche-le dans la fenêtre Tunebat sur ton PC, puis ferme-la' + ' : l’analyse reprend toute seule ensuite.');
      });
    } finally { bpmJob.id = null; syncTbUi(); tbBtn.disabled = false; }
    if (r.status === 'ok') { keepTunebat(item, r.hit); say(''); show(); return; }
    if (r.status === 'cancel') { say(''); return; }
    haptic('warn');
    say(r.status === 'none' ? 'Tunebat n’a pas donné de résultat lisible.' : `Tunebat Analyzer : ${r.err || 'ça n’a pas marché'}`);
  });
  // Correction à la main (clé et / ou BPM) : gardée et prioritaire
  const fixForm = (cur) => {
    const box = h('div', { class: 'bpm-fix', hidden: !!cur });
    const open = h('button', { type: 'button', class: 'link' }, cur?.src === 'user' ? 'Modifier' : cur ? 'Pas le bon BPM ou la bonne clé ? Corriger' : 'Je connais le BPM / la clé');
    const keys = [];
    for (const m of ['min', 'maj']) for (const n of ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']) keys.push(`${n} ${m}`);
    const sel = h('select', { 'aria-label': 'Clé' }, h('option', { value: '' }, cur?.key ? 'Clé : ne pas changer' : 'Clé'), ...keys.map((k) => h('option', { value: k, selected: k === cur?.key }, k)));
    const bpmIn = h('input', { type: 'number', inputmode: 'numeric', min: '40', max: '250', value: cur?.bpm || '', 'aria-label': 'BPM', placeholder: 'BPM' });
    const save = h('button', { type: 'button', class: 'primary' }, 'Enregistrer');
    save.addEventListener('click', () => {
      const bpm = Math.round(Number(bpmIn.value));
      const t = { bpm: bpm >= 40 && bpm <= 250 ? bpm : cur?.bpm || null, key: sel.value || cur?.key || null, src: 'user', at: Date.now(), was: cur?.src === 'user' ? cur.was : cur ? { bpm: cur.bpm, key: cur.key } : null };
      if (!t.bpm && !t.key) { say('Mets au moins le BPM ou la clé'); return; }
      tbStore(item.id, t);
      syncTbUi();
      refreshItem(item);
      haptic('success');
      pcSyncTags(ytIdOf(item) || item.id);
      say('Enregistré : c’est gardé pour cette prod.');
      show();
    });
    open.addEventListener('click', () => { box.hidden = !box.hidden; });
    box.append(h('div', { class: 'bpm-fix-row' }, sel, bpmIn), save);
    return h('div', {}, cur ? open : null, box);
  };
  const show = () => {
    const cur = tbFor(item.id);
    const mine = cur?.src === 'user';
    out.replaceChildren(...[
      cur ? h('div', { class: 'bpm-res' }, h('b', { class: mine ? null : 'tb' }, bpmText(cur))) : null,
      cur ? h('p', { class: 'hint' }, mine ? 'Donné par toi : c’est ce qui s’affiche sur la prod.'
        : `${cur.how === 'pc' ? 'Analysé sur ton PC (moteur Essentia, la technologie de Tunebat)' : `Trouvé par Tunebat${cur.how === 'analyzer' ? ' Analyzer (la prod analysée)' : cur.name ? ` : « ${cur.name} »` : ''}`}${cur.camelot ? ` · Camelot ${cur.camelot}` : ''}, en bleu sur la prod. Si la description du beatmaker donne le BPM ou la clé, c’est elle qui compte.`) : null,
      fixForm(cur),
    ].filter(Boolean));
  };
  openDrawer('BPM et clé', [
    h('h3', { class: 'd-title' }, displayTitle(item.title)),
    !nativeYt.tba && pcTbaReady() ? h('div', { class: 'bpm-step' },
      h('b', {}, 'Tunebat Analyzer sur ton PC'),
      h('span', {}, 'Melofinds PC télécharge la prod et l’analyse lui-même (moteur Essentia, la technologie de Tunebat) : quelques secondes, sans vérification « je ne suis pas un robot ». Le fichier est effacé ensuite.'),
      h('div', { class: 'd-actions' }, (tbBtn.textContent = 'Analyser sur mon PC', tbBtn)))
    : nativeYt.tba ? h('div', { class: 'bpm-step' },
      h('b', {}, 'Tunebat Analyzer'),
      h('span', {}, 'Je télécharge la prod, je la donne à l’outil Analyzer de Tunebat (il l’analyse sur ton téléphone), je récupère la clé et le BPM, puis j’efface le fichier. Si Tunebat demande une vérification, fais-la.'),
      h('div', { class: 'd-actions' }, tbBtn))
      : h('div', { class: 'bpm-step' },
        h('b', {}, 'Tunebat Analyzer'),
        h('span', {}, isNative()
          ? 'Mets l’appli à jour : elle télécharge la prod et la donne à Tunebat Analyzer toute seule.'
          : pc.info && pc.info.version && versionLt(pc.info.version, PC_TBA_MIN)
            ? `Mets Melofinds PC à jour (tu as la ${pc.info.version}) : il donnera la prod à Tunebat Analyzer tout seul. Sinon, ouvre Tunebat Analyzer avec un fichier de la prod, puis note le BPM et la clé ci-dessous.`
            : pc.info ? 'Allume ton PC (Melofinds PC en ligne) : il donnera la prod à Tunebat Analyzer tout seul. Sinon, ouvre Tunebat Analyzer avec un fichier de la prod, puis note le BPM et la clé ci-dessous.'
              : 'Un site ne peut pas télécharger la prod : l’appli Android ou Melofinds PC le font tout seuls. Ici, ouvre Tunebat Analyzer avec un fichier de la prod, puis note le BPM et la clé ci-dessous.'),
        h('div', { class: 'd-actions' }, h('a', { class: 'primary', href: TB_ANALYZER, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir Tunebat Analyzer', icon('ext')),
          isNative() && nativeYt.checked && !nativeYt.tba ? h('a', { class: 'ghost', href: APK_URL, rel: 'noopener' }, 'Mettre à jour l’appli') : null)),
    status,
    out,
  ]);
  show();
}
// --- Déjà posé dessus (APK) : le téléphone cherche sur YouTube et SoundCloud les sons qui
// citent la prod (src/core/usedby.js choisit quoi chercher et quoi garder), puis compare le
// son de chacun à celui de la prod (empreinte, comme Shazam). Les sons ne vont que dans le
// cache de l'appli et sont effacés aussitôt. Sur le site : liens de recherche.
const usedCache = (() => { const c = local.get('usedBy', {}); return c && typeof c === 'object' ? c : {}; })();
const usedJobs = {};
function usedStore(id, v) {
  usedCache[id] = v;
  const ids = Object.keys(usedCache);
  if (ids.length > 150) for (const k of ids.slice(0, ids.length - 150)) delete usedCache[k];
  local.set('usedBy', usedCache);
}
const usedUrl = (hit) => (hit.service === 'yt' ? `https://www.youtube.com/watch?v=${hit.id}` : /^https:\/\/(?:m\.)?soundcloud\.com\//.test(hit.url || '') ? hit.url : '');
const keepHit = (hit) => {
  const { service, id, url, title, uploader, duration, views, level } = hit;
  return { service, id, url, title: String(title || '').slice(0, 200), uploader: String(uploader || '').slice(0, 100), duration, views, level };
};

async function findUsedBy(item) {
  const n = mfn();
  const prod = ytIdOf(item);
  if (!n || !nativeYt.used || !prod || usedJobs[item.id]) return;
  haptic();
  const job = { phase: 'search', rows: [], done: 0, total: 0 };
  usedJobs[item.id] = job;
  syncUsed(item);
  try {
    const queries = usedByQueries(item);
    if (!queries.length) throw new Error('Je ne trouve ni le nom de la prod ni le beatmaker à chercher.');
    const res = await n.usedBySearch({ queries, sc: true });
    const items = Array.isArray(res?.items) ? res.items : [];
    const errs = Object.values(res?.errors || {}).filter(Boolean);
    if (!items.length && errs.length) throw new Error(`Recherche impossible : ${errs[0]}`);
    job.rows = pickHits(items, item).map((hit) => ({ hit, sound: null, verdict: null }));
    job.total = job.rows.length;
    job.phase = 'check';
    syncUsed(item);
    await pool(job.rows, 2, async (row) => {
      const q = row.hit.service === 'yt' ? { prod, service: 'yt', id: row.hit.id } : { prod, service: 'sc', url: row.hit.url };
      try { row.sound = await n.soundMatch(q); } catch (e) { row.sound = { status: 'fail', err: e?.message || '' }; }
      row.verdict = usedVerdict(row.hit.level, row.sound);
      job.done++;
      syncUsed(item);
    });
    const ORDER = { same: 0, text: 1, differs: 2 };
    const shown = job.rows.filter((r) => r.verdict).sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict]);
    const fails = job.rows.filter((r) => r.sound?.status === 'fail');
    usedStore(item.id, {
      at: Date.now(),
      checked: job.total,
      soundErr: job.total && fails.length === job.total ? String(fails[0].sound.err || '').slice(0, 160) : '',
      rows: shown.map((r) => ({ hit: keepHit(r.hit), verdict: r.verdict, offset: Number(r.sound?.offset) || 0 })),
    });
    if (shown.some((r) => r.verdict === 'same')) haptic('success');
  } catch (e) {
    usedStore(item.id, { at: Date.now(), err: String(e?.message || 'ça n’a pas marché').slice(0, 200), rows: [] });
    haptic('warn');
  } finally {
    delete usedJobs[item.id];
    syncUsed(item);
  }
}

const USED_BADGE = {
  same: ['✓ Même prod', 'Vérifié au son'],
  text: ['Cite la prod', 'Son pas vérifié : écoute pour être sûr'],
  differs: ['Cite la prod', 'Le son ne colle pas : prod accélérée ou pitchée ?'],
};
function usedRow(row) {
  const { hit, verdict } = row;
  const url = usedUrl(hit);
  const [badge, sub] = USED_BADGE[verdict] || USED_BADGE.text;
  const meta = [hit.uploader, hit.service === 'yt' ? 'YouTube' : 'SoundCloud', Number(hit.views) > 0 ? `${fmtViews(Number(hit.views))} vues` : null].filter(Boolean).join(' · ');
  return h(url ? 'a' : 'div', { class: `used-row ${verdict}`, href: url || null, target: url ? '_blank' : null, rel: url ? 'noopener' : null },
    WEB && hit.service === 'yt' ? h('img', { src: `https://i.ytimg.com/vi/${hit.id}/mqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => e.currentTarget.remove() }) : null,
    h('span', { class: 'used-t' }, h('b', {}, hit.title), h('small', {}, meta), h('small', { class: 'used-sub' }, sub)),
    h('span', { class: 'used-badge' }, badge));
}
function usedBody(item) {
  const job = usedJobs[item.id];
  const done = usedCache[item.id];
  const links = usedByLinks(item);
  const linkRow = links.length ? h('div', { class: 'd-actions' }, ...links.map((l) => h('a', { class: 'ghost', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label, icon('ext')))) : null;
  if (!isNative() || !nativeYt.used) {
    return [
      h('p', { class: 'hint' }, isNative() && nativeYt.checked
        ? 'Mets l’appli à jour : elle cherche les sons posés sur la prod et vérifie le son toute seule.'
        : 'L’appli Android cherche les sons posés sur cette prod et compare leur son à la prod. Ici, cherche toi-même :'),
      isNative() && nativeYt.checked ? h('div', { class: 'd-actions' }, h('a', { class: 'ghost', href: APK_URL, rel: 'noopener' }, 'Mettre à jour l’appli')) : linkRow,
    ];
  }
  if (job) {
    const rows = job.rows.filter((r) => r.verdict);
    return [
      h('p', { class: 'bpm-status' }, job.phase === 'search' ? 'Je cherche sur YouTube et SoundCloud…' : `Je compare le son : ${job.done} / ${job.total}…`),
      ...rows.map(usedRow),
    ];
  }
  const btn = h('button', { type: 'button', class: done ? 'ghost' : 'primary', onclick: () => findUsedBy(item) }, done ? 'Chercher à nouveau' : 'Chercher qui a posé dessus');
  if (!done) {
    return [
      h('p', { class: 'hint' }, 'Je cherche sur YouTube et SoundCloud les sons qui citent cette prod, puis je compare leur son à celui de la prod (comme Shazam). Les sons ne sont pas gardés.'),
      h('div', { class: 'd-actions' }, btn),
    ];
  }
  const rows = done.rows || [];
  const same = rows.filter((r) => r.verdict === 'same').length;
  let msg;
  if (done.err) msg = done.err;
  else if (!rows.length) msg = done.checked ? `${done.checked} son${done.checked > 1 ? 's' : ''} trouvé${done.checked > 1 ? 's' : ''}, aucun sur cette prod.` : 'Aucun son trouvé qui cite cette prod.';
  else msg = `${rows.length} son${rows.length > 1 ? 's' : ''} sur cette prod${same ? ` (${same} vérifié${same > 1 ? 's' : ''} au son)` : ''}.`;
  return [
    h('p', { class: 'bpm-status' }, msg),
    done.soundErr ? h('p', { class: 'hint' }, `Son pas vérifié : ${done.soundErr}`) : null,
    ...rows.map(usedRow),
    h('p', { class: 'hint' }, 'Je ne trouve que les sons qui citent la prod ou le beatmaker dans leur titre : il peut y en avoir d’autres.'),
    h('div', { class: 'd-actions' }, btn, ...(links.length ? links.map((l) => h('a', { class: 'ghost', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label, icon('ext'))) : [])),
  ].filter(Boolean);
}
function usedSection(item) {
  if (!ytIdOf(item)) return null;
  return h('div', { class: 'd-sec used', 'data-used': item.id }, h('h4', {}, 'Déjà posé dessus'), ...usedBody(item));
}
function syncUsed(item) {
  const box = $(`[data-used="${CSS.escape(item.id)}"]`);
  if (box) box.replaceChildren(h('h4', {}, 'Déjà posé dessus'), ...usedBody(item));
}

// ---------------------------------------------------------------------------
// Onglet Téléphone (appli Android seulement) : le bouton téléphone télécharge la prod dans le
// dossier « Musique / Melofinds Instru » (choisi une fois dans le sélecteur d'Android : l'appli
// n'a accès qu'à ce dossier). Lecture hors connexion par le lecteur d'Android, qui continue
// écran verrouillé. Le dossier reste si l'appli est désinstallée : il suffit de le rechoisir.
// Nom du fichier : comme sur le PC (src/core/prodname.js), jamais « free » dedans.
const phone = { linked: null, name: '', files: [], jobs: {}, state: null, q: '', setup: false, filter: 'all', thumbs: new Map(), colors: local.get('phColors', {}) || {} };
const PH_LABEL = { '': 'Télécharger sur mon téléphone', busy: 'Téléchargement sur ton téléphone…', ok: 'Sur ton téléphone ✓' };
const phoneHas = (id) => phone.files.some((f) => f.meta?.id === id);
const phoneSt = (id) => (phone.jobs[id] ? 'busy' : phoneHas(id) ? 'ok' : '');
function phoneButton(item) {
  const id = ytIdOf(item);
  const st = phoneSt(id);
  return h('button', { type: 'button', class: `ph-btn${st ? ` ${st}` : ''}`, 'data-ph': id, 'aria-label': PH_LABEL[st], title: PH_LABEL[st],
    onclick: (e) => { e.stopPropagation(); if (st === 'ok') showView('phone'); else phoneDownload(item); } }, icon(st === 'ok' ? 'check' : 'phone'));
}
function syncPhoneBtns() {
  $$('.ph-btn[data-ph]').forEach((b) => {
    const st = phoneSt(b.dataset.ph);
    b.className = `ph-btn${st ? ` ${st}` : ''}`;
    b.setAttribute('aria-label', PH_LABEL[st]);
    b.title = PH_LABEL[st];
    b.replaceChildren(icon(st === 'ok' ? 'check' : 'phone'));
  });
}
async function phoneSetup() {
  if (phone.setup) return;
  phone.setup = true;
  $('#navPhone').hidden = false;
  try {
    await mfn().addListener('phonePlayer', (st) => {
      const hold = phone.seekHold;
      if (hold && Date.now() < hold.until && st.name === phone.state?.name && Math.abs((st.position || 0) - hold.ms) > 2000) {
        st = { ...st, position: hold.ms + (st.playing ? Date.now() - hold.at : 0) };  // le lecteur n'a pas encore avancé
      } else phone.seekHold = null;
      if (st.error && st.error !== phone.lastError) toast(`Lecture impossible : ${String(st.error).slice(0, 90)}`);
      phone.lastError = st.error || '';
      phone.state = { ...st, at: Date.now() };
      renderPhonePlayer();
    });
  } catch { /* ancienne appli */ }
  try { await mfn().addListener('phoneChanged', () => phoneRefresh(true)); } catch { /* ancienne appli */ }
  try {
    const r = await mfn().phoneInfo();
    phone.linked = !!r?.linked;
    phone.name = String(r?.name || '');
    phone.exists = !!r?.exists;
    if (r?.player) phone.state = { ...r.player, at: Date.now() };
    if (phone.linked) await phoneRefresh(true);
  } catch { /* plus tard */ }
  if (local.get('view', '') === 'phone') showView('phone');
}
async function phoneRefresh(quiet = false) {
  if (!nativeYt.phone) { renderPhoneView(); return; }
  try {
    const r = await mfn().phoneList();
    phone.files = Array.isArray(r?.files) ? r.files : [];
    phone.linked = true;
  } catch (e) {
    if (e?.code === 'nofolder') { phone.linked = false; phone.files = []; } else if (!quiet) toast(`Dossier illisible : ${e?.message || ''}`);
  }
  renderPhoneView();
  syncPhoneBtns();
  phoneLoadThumbs();
}
async function phonePick() {
  haptic();
  try {
    const r = await mfn().phonePickFolder();
    phone.linked = true;
    phone.name = String(r?.name || '');
    phone.files = Array.isArray(r?.files) ? r.files : [];
    haptic('success');
    toast(phone.files.length ? `Dossier relié : ${phone.files.length} prod${phone.files.length > 1 ? 's' : ''} retrouvée${phone.files.length > 1 ? 's' : ''}` : 'Dossier « Melofinds Instru » prêt');
  } catch (e) {
    if (e?.code !== 'cancel') { haptic('warn'); toast(e?.message || 'Dossier non relié'); }
  }
  renderPhoneView();
  syncPhoneBtns();
}
// Télécharge une prod sur le téléphone. Jamais deux fois : si elle y est déjà (même vidéo),
// rien n'est retéléchargé, sauf si elle a été supprimée du téléphone.
async function phoneSaveItem(item) {
  const id = ytIdOf(item);
  const r = analyzed(item, session?.plan || null);
  const L = r.license;
  const name = prodFileName({ title: item.title, key: r.key || null, bpm: r.bpm || null, lic: L.titleOnly ? null : L.category, limit: L.limit, tbKey: !!r.keyTb, tbBpm: !!r.bpmTb });
  const tags = prodTags({ title: item.title, description: item.description || '', bpm: r.bpm });
  phone.jobs[id] = true;
  syncPhoneBtns();
  try {
    return await mfn().phoneDownload({ id, name, meta: { title: String(item.title || '').slice(0, 200), key: r.key || null, bpm: r.bpm || null, lic: L.category, channel: String(item.channel || '').slice(0, 80), tags } });
  } finally {
    delete phone.jobs[id];
    syncPhoneBtns();
  }
}
async function phoneEnsureFolder() {
  if (phone.linked) return true;
  toast('Choisis d’abord le dossier : Musique, puis « Utiliser ce dossier »');
  await phonePick();
  return !!phone.linked;
}
async function phoneDownload(item) {
  const id = ytIdOf(item);
  if (!nativeYt.phone || !id || phone.jobs[id]) return;
  if (phoneHas(id)) { toast('Déjà sur ton téléphone', { label: 'Écouter', run: () => { showView('phone'); phonePlayName(phone.files.find((f) => f.meta?.id === id)?.name); } }); return; }
  if (!(await phoneEnsureFolder())) return;
  haptic();
  toast('Téléchargement sur ton téléphone…');
  try {
    const res = await phoneSaveItem(item);
    haptic('success');
    toast(`Sur ton téléphone : ${res?.name || ''}`, { label: 'Écouter', run: () => { showView('phone'); phonePlayName(res?.name); } });
  } catch (e) {
    haptic('warn');
    if (e?.code === 'nofolder') { phone.linked = false; toast('Rechoisis le dossier « Melofinds Instru »', { label: 'Choisir', run: phonePick }); } else toast(`Téléchargement impossible : ${String(e?.message || '').slice(0, 120)}`);
  } finally {
    await phoneRefresh(true);
  }
}
// Playlist : toutes ses prods sur le téléphone (celles déjà là sont sautées), 2 à la fois
const phoneBatch = { on: false, done: 0, total: 0, fails: 0 };
async function phoneSaveAll(items) {
  if (!nativeYt.phone || phoneBatch.on) return;
  if (!(await phoneEnsureFolder())) return;
  await phoneRefresh(true);
  const todo = items.filter((it) => { const id = ytIdOf(it); return id && !phoneHas(id) && !phone.jobs[id]; });
  if (!todo.length) { toast('Toutes les prods de la playlist sont déjà sur ton téléphone'); return; }
  Object.assign(phoneBatch, { on: true, done: 0, total: todo.length, fails: 0 });
  haptic();
  renderChannelBar();
  await pool(todo, 2, async (it) => {
    if (!phoneBatch.on) return;
    try { await phoneSaveItem(it); } catch (e) { phoneBatch.fails++; if (e?.code === 'nofolder') phoneBatch.on = false; }
    phoneBatch.done++;
    renderChannelBar();
  });
  const ok = phoneBatch.done - phoneBatch.fails;
  phoneBatch.on = false;
  await phoneRefresh(true);
  renderChannelBar();
  haptic(phoneBatch.fails ? 'warn' : 'success');
  toast(`${ok} prod${ok > 1 ? 's' : ''} ajoutée${ok > 1 ? 's' : ''} sur ton téléphone${phoneBatch.fails ? ` · ${phoneBatch.fails} impossible${phoneBatch.fails > 1 ? 's' : ''}` : ''}`, { label: 'Écouter', run: () => showView('phone') });
}
const phoneShown = () => {
  const q = strip(phone.q).toLowerCase().trim();
  return [...phone.files].sort((a, b) => (b.at || 0) - (a.at || 0))
    .filter((f) => phone.filter !== 'fav' || f.meta?.fav)
    .filter((f) => {
      if (!q) return true;
      // « boombap » trouve aussi « Boom bap » (espaces ignorés)
      const t = strip(`${f.name} ${phoneTags(f).join(' ')} ${f.meta?.channel || ''}`).toLowerCase();
      const flat = t.replace(/[\s\-_]+/g, '');
      return q.split(/\s+/).every((w) => t.includes(w) || flat.includes(w)) || flat.includes(q.replace(/[\s\-_]+/g, ''));
    });
};
// Étiquettes : gardées dans le dossier au téléchargement ; les anciennes prods les reçoivent une fois
function phoneTags(f) {
  const m = f?.meta || {};
  if (Array.isArray(m.tags) && m.tags.length) return m.tags.map(String);
  return prodTags({ title: m.title || phoneParts(f?.name).title, bpm: m.bpm });
}
const phoneInfoSent = new Set();
function phoneSaveInfo(f) {
  const m = f?.meta || {};
  if (!f || phoneInfoSent.has(f.name) || !mfn()?.phoneInfoSet) return;
  const needTags = !(Array.isArray(m.tags) && m.tags.length);
  const col = !m.color && phone.colors[m.id];
  if (!needTags && !col) return;
  phoneInfoSent.add(f.name);
  const tags = phoneTags(f);
  mfn().phoneInfoSet({ name: f.name, tags, ...(col ? { color: col } : {}) }).then(() => {
    f.meta = { ...m, tags, ...(col ? { color: col } : {}) };
  }).catch(() => {});
}
// Ouvrir la prod dans la recherche principale (licence, BPM, détails…)
function phoneOpenInSearch(f) {
  const m = f?.meta || {};
  if (!/^[\w-]{11}$/.test(m.id || '')) { toast('Lien YouTube inconnu pour cette prod'); return; }
  if (searching) { toast('Attends la fin de la recherche en cours'); return; }
  haptic();
  const title = m.title || phoneParts(f.name).title;
  const known = session?.items?.get(m.id) || state.beats.find((b) => b.id === m.id);
  const item = known || { id: m.id, url: `https://www.youtube.com/watch?v=${m.id}`, title, channel: m.channel || '', description: pcDescCache.get(m.id) || '', status: pcDescCache.has(m.id) ? 'done' : 'unread', partial: !pcDescCache.has(m.id), foundBy: ['telephone'] };
  if (!known) {
    session = { prompt: title, plan: buildPlan(title, { licenses: searchPrefs.licenses, device, depth: 'rapide' }), done: [], items: new Map([[m.id, item]]), at: new Date().toISOString() };
    beforeChannel = null;
    rendered = new Set();
    $('#grid').replaceChildren();
    promptEl.value = title;
    renderChannelBar();
    $('#hero').classList.add('compact');
    $('#results').hidden = false;
    renderResults();
    setStatus('Ta prod du téléphone : je lis sa description…', 1, true);
  }
  showView('search');
  openBeat(item, session?.plan || null);
  if (needsDesc(item)) pcAskDesc([item]).then(() => { if (!needsDesc(item)) setStatus('Description lue : licence vérifiée', 1, true); });
}
// « Titre [C# min, 140 BPM] [FFP].m4a » → titre + pastilles (clé, BPM, licence, trouvé par Tunebat)
function phoneParts(name) {
  let t = String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  const tags = [];
  let m;
  while ((m = t.match(/\s*\[([^\]]*)\]\s*$/))) { tags.unshift(m[1]); t = t.slice(0, m.index); }
  const chips = [];
  for (const g of tags) {
    if (/^(FFP|F|FFP, UPTO.*)$/i.test(g)) { chips.push({ t: g === 'F' ? 'Free' : g.replace('FFP, UPTO', 'Up to').replace(/^FFP$/, 'FFP'), c: g === 'F' ? 'fnp' : /UPTO/.test(g) ? 'upto' : 'ffp' }); continue; }
    const found = /\(Finded\)/i.test(g);
    for (const x of g.replace(/\(Finded\)\s*/i, '').replace(/^Key\s+/i, '').split(/\s*,\s*/)) if (x) chips.push({ t: x.replace(/ minor$/, ' min').replace(/ major$/, ' maj'), c: found ? 'tb' : '' });
  }
  return { title: t.trim() || String(name || ''), chips };
}
// Couleur dominante (et vive) de la miniature, pour teinter la prod
function thumbColor(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 32; c.height = 18;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 32, 18);
        const d = g.getImageData(0, 0, 32, 18).data;
        let x = 0; let y = 0; let w = 0; let ls = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i] / 255; const gg = d[i + 1] / 255; const b = d[i + 2] / 255;
          const mx = Math.max(r, gg, b); const mn = Math.min(r, gg, b);
          const sat = mx ? (mx - mn) / mx : 0;
          if (mx - mn < 0.04) continue;
          let hh = mx === r ? (gg - b) / (mx - mn) : mx === gg ? 2 + (b - r) / (mx - mn) : 4 + (r - gg) / (mx - mn);
          hh = (hh * 60 + 360) % 360;
          const wt = sat * sat * (0.3 + mx);
          x += Math.cos(hh * Math.PI / 180) * wt; y += Math.sin(hh * Math.PI / 180) * wt; w += wt; ls += sat * wt;
        }
        if (w < 0.5) { resolve(null); return; }
        const hue = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);
        const satAvg = ls / w;
        resolve({ h: hue, s: Math.round(Math.max(45, Math.min(85, satAvg * 100 + 15))) });
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
const phoneTint = (f) => {
  const c = f?.meta?.color || phone.colors[f?.meta?.id];
  return c ? `--ph:${Number(c.h) || 0} ${Number(c.s) || 60}%` : '--ph:230 12%';
};
const phoneThumb = (id) => phone.thumbs.get(id) || (navigator.onLine && /^[\w-]{11}$/.test(id || '') ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : '');
async function phoneLoadThumbs() {
  const ids = [...new Set(phone.files.map((f) => f.meta?.id).filter((id) => /^[\w-]{11}$/.test(id || '') && !phone.thumbs.has(id)))];
  if (!ids.length || !mfn()?.phoneThumbs) return;
  let t = {};
  try { t = (await mfn().phoneThumbs({ ids }))?.t || {}; } catch { return; }
  let colored = false;
  for (const [id, src] of Object.entries(t)) {
    if (typeof src !== 'string' || !src.startsWith('data:image/')) continue;
    phone.thumbs.set(id, src);
    const owner = phone.files.find((f) => f.meta?.id === id);
    if (!owner?.meta?.color && !phone.colors[id]) { const c = await thumbColor(src); if (c) { phone.colors[id] = c; colored = true; } }
  }
  if (colored) { const keep = Object.fromEntries(Object.entries(phone.colors).slice(-400)); phone.colors = keep; local.set('phColors', keep); }
  phone.files.forEach(phoneSaveInfo);
  renderPhoneView();
}
// La file de lecture = la liste affichée (filtre, recherche) : « suivante » et « aléatoire »
// restent dedans.
async function phonePlayName(name, shuffle = false) {
  const list = phoneShown();
  if (!list.length) return;
  let i = Math.max(0, list.findIndex((f) => f.name === name));
  if (shuffle) {
    i = Math.floor(Math.random() * list.length);
    if ((phone.state?.mode || 'suite') !== 'aleatoire') { try { const st = await mfn().phoneMode({ mode: 'aleatoire' }); phone.state = { ...(phone.state || {}), ...st }; } catch { /* ancien */ } }
  }
  phoneScrollTop();
  try { await mfn().phonePlay({ names: list.map((f) => f.name), index: i }); haptic(); } catch (e) { toast(`Lecture impossible : ${e?.message || ''}`); return; }
  phoneScrollTop();
}
// Retour en haut, sur l'écran de lecture : tout de suite (pas d'animation, qu'Android annule
// quand le lecteur apparaît et pousse la page), puis encore une fois le lecteur affiché.
function phoneScrollTop() {
  const go = () => {
    const el = document.scrollingElement || document.documentElement;
    el.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo(0, 0);
  };
  go();
  requestAnimationFrame(go);
  setTimeout(go, 350);
  setTimeout(go, 900);
}
// Bouton PC : ton PC télécharge la prod (dossier temporaire, effacée ensuite) et la joue.
// Le téléphone se met en pause ; la petite barre « Sur ton PC » sert à mettre en pause ou arrêter.
const phonePc = { v: '', t: '', s: '', at: 0, err: '' };
const PHPC_TEXT = { sent: 'Envoyée à ton PC…', loading: 'Ton PC télécharge la prod…', playing: 'En lecture sur ton PC', paused: 'En pause sur ton PC' };
async function phonePcListen(f) {
  const v = f?.meta?.id;
  if (!v) return;
  haptic();
  if (!pc.info) { toast('Relie d’abord ton PC (onglet PC)'); return; }
  if (!pcOn()) { toast('Ton PC est éteint ou hors ligne'); return; }
  if (pc.info.version && versionLt(pc.info.version, PC_LISTEN_MIN)) {
    toast(`Ton PC a la version ${pc.info.version} : mets-le à jour pour écouter dessus`, { label: 'Mettre à jour', run: phonePcUpdate, ms: 7000 });
    return;
  }
  if (phonePc.v === v && (phonePc.s === 'playing' || phonePc.s === 'paused')) { phonePcCtl('toggle'); return; }
  const parts = phoneParts(f.name);
  const t = parts.title;
  if (phone.state?.playing) phoneCtl('pause');
  const at = Date.now();
  Object.assign(phonePc, { v, t, s: 'sent', at, err: '' });
  renderPhonePcBar();
  // pour la barre d'écoute du PC : pastilles clé / BPM / licence, chaîne, couleur de la prod
  const col = f.meta?.color && typeof f.meta.color.h === 'number' ? { h: f.meta.color.h, s: Number(f.meta.color.s) || 60 } : undefined;
  try { await ntfyPublish({ cmd: 'listen', v, t: t.slice(0, 160), tags: parts.chips.map((c) => String(c.t).slice(0, 24)).slice(0, 4), ch: String(f.meta?.channel || '').slice(0, 60), color: col }); } catch (e) { phonePc.s = ''; renderPhonePcBar(); toast(netMsg(e)); return; }
  // pas de réponse : PC hors ligne en vrai, ou version trop ancienne
  setTimeout(() => {
    if (phonePc.at !== at || phonePc.s !== 'sent') return;
    phonePc.s = '';
    renderPhonePcBar();
    toast('Ton PC ne répond pas : vérifie qu’il est en ligne et à jour', { label: 'Mettre à jour', run: phonePcUpdate, ms: 7000 });
  }, 45e3);
}
const PC_LISTEN_MIN = '1.20.4';
function phonePcUpdate() {
  ntfyPublish({ update: 1 }).then(() => toast('Le PC se met à jour… réessaie dans une minute')).catch((e) => toast(netMsg(e)));
}
function phonePcCtl(a) {
  haptic();
  if (a === 'stop') { phonePc.s = ''; renderPhonePcBar(); }
  ntfyPublish({ cmd: 'listen', a }).catch((e) => toast(netMsg(e)));
}
// Réponse du PC : { v, s: loading | playing | paused | stopped | ended | error, t, err }
function onPcListen(d, m) {
  const l = m.listen;
  const at = (d.time || 0) * 1000;
  if (!l || typeof l !== 'object' || at < phonePc.at - 5000 || Date.now() - at > 10 * 60e3) return;
  const v = String(l.v || '');
  if (v && v !== phonePc.v) return;  // réponse pour une prod d'avant
  const s = String(l.s || '');
  if (s === 'error') toast(`Lecture sur le PC impossible : ${String(l.err || '').slice(0, 90)}`);
  phonePc.s = ['loading', 'playing', 'paused'].includes(s) ? s : '';
  phonePc.at = Math.max(phonePc.at, at);
  renderPhonePcBar();
}
function renderPhonePcBar() {
  const bar = $('#phonePcBar');
  if (!bar) return;
  // demande restée sans réponse (PC lent ou éteint entre-temps)
  if (phonePc.s === 'sent' && Date.now() - phonePc.at > 60e3) phonePc.s = '';
  const on = !!phonePc.s;
  bar.hidden = !on;
  $$('.ph-pc').forEach((b) => b.classList.toggle('on', on && b.dataset.v === phonePc.v));
  if (!on) { bar.replaceChildren(); return; }
  const busy = phonePc.s === 'sent' || phonePc.s === 'loading';
  bar.replaceChildren(...[
    h('span', { class: `phpc-ico${busy ? ' busy' : ''}` }, icon('pc')),
    h('span', { class: 'phpc-t' }, h('small', {}, PHPC_TEXT[phonePc.s] || ''), h('b', {}, phonePc.t)),
    busy ? null : h('button', { type: 'button', class: 'phpc-btn', 'aria-label': phonePc.s === 'playing' ? 'Pause sur le PC' : 'Reprendre sur le PC', onclick: () => phonePcCtl('toggle') }, icon(phonePc.s === 'playing' ? 'pause' : 'play')),
    h('button', { type: 'button', class: 'phpc-btn', 'aria-label': 'Arrêter sur le PC', onclick: () => phonePcCtl('stop') }, icon('stop'))].filter(Boolean));
}
const phoneCtl = (cmd, ms = 0) => mfn()?.phoneControl({ cmd, ms: Math.round(ms) }).catch(() => {});
const fmtMs = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const PH_MODES = { suite: ['À la suite', 'order'], aleatoire: ['Aléatoire', 'shuffle'], boucle: ['En boucle', 'repeat1'] };
async function phoneNextMode() {
  const order = ['suite', 'aleatoire', 'boucle'];
  const cur = phone.state?.mode || 'suite';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  haptic();
  try { const st = await mfn().phoneMode({ mode: next }); phone.state = { ...(phone.state || {}), ...st, at: Date.now() }; } catch { phone.state = { ...(phone.state || {}), mode: next }; }
  toast(`Lecture : ${PH_MODES[next][0].toLowerCase()}`);
  renderPhonePlayer();
}
async function phoneToggleFav(name) {
  const f = phone.files.find((x) => x.name === name);
  if (!f) return;
  const fav = !f.meta?.fav;
  haptic(fav ? 'success' : 'tap');
  f.meta = { ...(f.meta || {}), fav };
  renderPhoneView();
  try { await mfn().phoneFav({ name, fav }); } catch (e) { f.meta.fav = !fav; renderPhoneView(); toast(`Favori impossible : ${e?.message || ''}`); }
}
const phoneHeart = (f, cls = '') => h('button', { type: 'button', class: `ph-heart${f?.meta?.fav ? ' on' : ''}${cls ? ` ${cls}` : ''}`, 'aria-pressed': String(!!f?.meta?.fav), 'aria-label': f?.meta?.fav ? 'Retirer des favoris' : 'Ajouter aux favoris',
  onclick: (e) => { e.stopPropagation(); if (f) phoneToggleFav(f.name); } }, icon('heart'));
const phoneChips = (chips) => (chips.length ? h('span', { class: 'ph-chips' }, ...chips.map((c) => h('i', { class: c.c }, c.t))) : null);
// Étiquettes cliquables : un appui cherche les prods du téléphone qui l'ont
function phoneTagRow(f, max = 12, clickable = true) {
  const tags = phoneTags(f).slice(0, max);
  if (!tags.length) return null;
  if (!clickable) return h('span', { class: 'ph-tags' }, ...tags.map((t) => h('i', { class: 'ph-tag' }, t)));
  return h('span', { class: 'ph-tags' }, ...tags.map((t) => h('button', { type: 'button', class: 'ph-tag', onclick: (e) => {
    e.stopPropagation();
    haptic();
    phone.q = t;
    phone.filter = 'all';
    const inp = $('#phoneSearch');
    if (inp) inp.value = t;
    renderPhoneView();
    $('#phoneSearchBar')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } }, t)));
}
let phoneSeeking = false;
let phoneTick = 0;
// position qui avance toute seule entre deux nouvelles du lecteur
function phonePos() {
  const st = phone.state;
  if (!st) return 0;
  const extra = st.playing && st.at ? Date.now() - st.at : 0;
  return Math.min(st.duration || 0, (st.position || 0) + extra);
}
function renderPhonePlayer() {
  const box = $('#phonePlayer');
  if (!box) return;
  const st = phone.state;
  box.hidden = !st?.active || !st?.name;
  clearInterval(phoneTick);
  if (box.hidden) { $$('.ph-row').forEach((r) => r.classList.remove('on', 'playing')); return; }
  const f = phone.files.find((x) => x.name === st.name);
  const id = st.id || f?.meta?.id || '';
  const parts = phoneParts(st.name);
  const sig = `${st.name}|${phoneThumb(id).slice(0, 80)}${phoneThumb(id).length}|${phoneTint(f)}|${!!f?.meta?.fav}|${phoneTags(f).join(',')}|${!!pc.info}`;
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.dataset.name = st.name;
    box.setAttribute('style', phoneTint(f));
    const thumb = phoneThumb(id);
    const range = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Position dans la prod' });
    // pendant qu'on fait glisser : l'affichage suit le doigt ; au lâcher : la lecture va là
    range.addEventListener('pointerdown', () => { phoneSeeking = true; });
    range.addEventListener('input', () => { phoneSeeking = true; box.querySelector('.pp-pos').textContent = fmtMs((Number(range.value) / 1000) * (phone.state?.duration || 0)); });
    range.addEventListener('change', () => {
      const dur = phone.state?.duration || 0;
      const ms = (Number(range.value) / 1000) * dur;
      phoneSeeking = false;
      if (dur > 0) {
        // affiché tout de suite ; les nouvelles du lecteur d'avant l'avance sont ignorées
        phone.seekHold = { ms, at: Date.now(), until: Date.now() + 2500 };
        phone.state = { ...phone.state, position: ms, at: Date.now() };
        phoneCtl('seek', ms);
      }
      renderPhonePlayer();
    });
    box.replaceChildren(
      thumb ? h('div', { class: 'pp-bg', style: `background-image:url("${thumb}")` }) : null,
      h('div', { class: 'pp-in' },
        h('div', { class: 'pp-top' },
          thumb ? h('img', { class: 'pp-art', src: thumb, alt: '' }) : h('div', { class: 'pp-art none' }, icon('phone')),
          h('div', { class: 'pp-meta' }, h('small', {}, 'En lecture'), h('b', {}, parts.title), phoneChips(parts.chips), phoneTagRow(f), f?.meta?.channel ? h('span', { class: 'pp-ch' }, f.meta.channel) : null),
          h('div', { class: 'pp-side' }, phoneHeart(f, 'pp-fav'),
            f?.meta?.id && pc.info ? h('button', { type: 'button', class: `ph-pc${phonePc.s && phonePc.v === f.meta.id ? ' on' : ''}`, 'data-v': f.meta.id, 'aria-label': 'Écouter sur mon PC', title: 'Écouter sur mon PC', onclick: () => phonePcListen(f) }, icon('pc')) : null,
            f?.meta?.id ? h('button', { type: 'button', class: 'ph-find', 'aria-label': 'Ouvrir dans la recherche', title: 'Ouvrir dans la recherche', onclick: () => phoneOpenInSearch(f) }, icon('search')) : null)),
        h('div', { class: 'seek' }, h('span', { class: 'pp-pos' }), range, h('span', { class: 'pp-dur' })),
        h('div', { class: 'ctl' },
          h('button', { type: 'button', class: 'pp-mode', 'aria-label': 'Mode de lecture', onclick: phoneNextMode }, icon('order'), h('span', {}, '')),
          h('button', { type: 'button', 'aria-label': 'Précédente', onclick: () => phoneCtl('prev') }, icon('prev')),
          h('button', { type: 'button', class: 'main pp-toggle', 'aria-label': 'Lecture / pause', onclick: () => phoneCtl('toggle') }, icon('play')),
          h('button', { type: 'button', 'aria-label': 'Suivante', onclick: () => phoneCtl('next') }, icon('next')),
          h('button', { type: 'button', 'aria-label': 'Arrêter', onclick: () => phoneCtl('stop') }, icon('stop')))));
  }
  const [label, ic] = PH_MODES[st.mode] || PH_MODES.suite;
  const mode = box.querySelector('.pp-mode');
  mode.replaceChildren(icon(ic), h('span', {}, label));
  mode.classList.toggle('on', (st.mode || 'suite') !== 'suite');
  box.querySelector('.pp-toggle').replaceChildren(icon(st.playing ? 'pause' : 'play'));
  const paint = () => {
    const pos = phonePos();
    const dur = phone.state?.duration || 0;
    box.querySelector('.pp-dur').textContent = fmtMs(dur);
    if (phoneSeeking) return;
    box.querySelector('.pp-pos').textContent = fmtMs(pos);
    const range = box.querySelector('input[type="range"]');
    range.value = dur ? String(Math.round((pos / dur) * 1000)) : '0';
    range.style.setProperty('--p', `${dur ? (pos / dur) * 100 : 0}%`);
  };
  paint();
  if (st.playing) phoneTick = setInterval(paint, 250);
  $$('.ph-row').forEach((r) => { const on = r.dataset.name === st.name; r.classList.toggle('on', on); r.classList.toggle('playing', on && !!st.playing); });
}
function renderPhoneView() {
  const list = $('#phoneList');
  if (!list) return;
  $('#phoneFolderBtn').textContent = phone.linked ? 'Changer de dossier' : 'Choisir le dossier';
  const favN = phone.files.filter((f) => f.meta?.fav).length;
  const seg = $('#phoneSeg');
  if (seg) {
    seg.hidden = !phone.linked || !phone.files.length;
    seg.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.f === phone.filter);
      b.textContent = b.dataset.f === 'fav' ? `Favoris${favN ? ` · ${favN}` : ''}` : `Tout · ${phone.files.length}`;
    });
  }
  const bar = $('#phoneSearchBar');
  if (bar) bar.hidden = !phone.linked || !phone.files.length;
  const clr = $('#phoneSearchClear');
  if (clr) clr.hidden = !phone.q;
  const play = $('#phonePlayBar');
  if (play) {
    const n = phoneShown().length;
    play.hidden = !phone.linked || !n;
    const what = phone.q ? `« ${phone.q} »` : phone.filter === 'fav' ? 'les favoris' : 'tout';
    play.querySelector('.ph-playall span').textContent = `Lire ${what} · ${n}`;
  }
  if (!nativeYt.phone) {
    list.replaceChildren(h('div', { class: 'phone-empty' }, h('p', { class: 'muted' }, 'Mets l’appli à jour pour télécharger les prods sur ton téléphone.'), h('a', { class: 'primary', href: APK_URL, rel: 'noopener' }, 'Mettre à jour l’appli')));
    return;
  }
  if (!phone.linked && phone.exists) {
    list.replaceChildren(h('div', { class: 'phone-empty' },
      h('div', { class: 'pe-ico' }, icon('phone')),
      h('b', {}, 'Tes prods sont toujours là'),
      h('p', { class: 'muted' }, 'Le dossier « Melofinds Instru » est sur ton téléphone avec tes prods, leurs miniatures, étiquettes et favoris. Après une réinstallation, Android demande juste de le redonner : touche « Reconnecter », puis « Utiliser ce dossier » et « Autoriser ».'),
      h('button', { type: 'button', class: 'primary', onclick: phonePick }, 'Reconnecter le dossier')));
    renderPhonePlayer();
    return;
  }
  if (!phone.linked) {
    list.replaceChildren(h('div', { class: 'phone-empty' },
      h('div', { class: 'pe-ico' }, icon('phone')),
      h('b', {}, 'Choisis le dossier une fois'),
      h('p', { class: 'muted' }, 'Le sélecteur d’Android s’ouvre sur Musique : touche « Utiliser ce dossier » puis « Autoriser ». Je crée « Melofinds Instru » dedans, ou je retrouve celui qui existe déjà avec tes prods si tu as réinstallé l’appli. Melofinds n’a accès qu’à ce dossier.'),
      h('button', { type: 'button', class: 'primary', onclick: phonePick }, 'Choisir le dossier')));
    renderPhonePlayer();
    return;
  }
  const shown = phoneShown();
  if (!phone.files.length) {
    list.replaceChildren(h('div', { class: 'phone-empty' },
      h('div', { class: 'pe-ico' }, icon('phone')),
      h('b', {}, 'Aucune prod pour l’instant'),
      h('p', { class: 'muted' }, 'Touche le bouton téléphone sur une prod (ou « Sur mon tel » dans ses détails) : elle arrive ici, dans Musique / Melofinds Instru, à écouter même sans connexion et écran verrouillé.')));
  } else {
    list.replaceChildren(...shown.map((f) => {
      const m = f.meta || {};
      const parts = phoneParts(f.name);
      const thumb = phoneThumb(m.id);
      const cur = phone.state?.name === f.name && !!phone.state?.active;
      return h('div', { class: `ph-row${cur ? ' on' : ''}${cur && phone.state?.playing ? ' playing' : ''}${m.id && pc.info ? ' has-pc' : ''}`, 'data-name': f.name, style: phoneTint(f), role: 'button', tabindex: '0',
        onclick: () => {
          const live = phone.state?.active && phone.state?.name === f.name;
          if (live) { phoneCtl('toggle'); phoneScrollTop(); } else phonePlayName(f.name);
        } },
        h('span', { class: 'ph-art' }, thumb ? h('img', { src: thumb, alt: '', loading: 'lazy', onerror: (e) => e.currentTarget.remove() }) : null,
          h('span', { class: 'ph-ov' }, icon('play'), h('span', { class: 'eq' }, h('i'), h('i'), h('i')))),
        h('span', { class: 'ph-t' }, h('b', {}, parts.title), phoneChips(parts.chips), phoneTagRow(f, 4, false), h('small', {}, [m.channel || null, f.size ? `${(f.size / 1048576).toFixed(1)} Mo` : null, f.at ? fmtAgo(f.at) : null].filter(Boolean).join(' · '))),
        h('span', { class: 'ph-acts' },
          phoneHeart(f),
          m.id && pc.info ? h('button', { type: 'button', class: `ph-pc${phonePc.s && phonePc.v === m.id ? ' on' : ''}`, 'data-v': m.id, 'aria-label': `Écouter ${parts.title} sur mon PC`, title: 'Écouter sur mon PC', onclick: (e) => { e.stopPropagation(); phonePcListen(f); } }, icon('pc')) : null,
          m.id ? h('button', { type: 'button', class: 'ph-find', 'aria-label': `Ouvrir ${parts.title} dans la recherche`, title: 'Ouvrir dans la recherche', onclick: (e) => { e.stopPropagation(); phoneOpenInSearch(f); } }, icon('search')) : null,
          h('button', { type: 'button', class: 'ph-del', 'aria-label': `Supprimer ${parts.title}`, title: 'Supprimer du téléphone', onclick: async (e) => {
            e.stopPropagation();
            if (!confirm(`Supprimer « ${parts.title} » de ton téléphone ?`)) return;
            try { await mfn().phoneDelete({ name: f.name }); toast('Supprimée du téléphone'); } catch (err) { toast(`Suppression impossible : ${err?.message || ''}`); }
            phoneRefresh(true);
          } }, icon('trash'))));
    }));
    if (!shown.length) list.append(h('p', { class: 'muted ph-none' }, phone.filter === 'fav' ? 'Aucun favori : touche le cœur d’une prod.' : 'Aucune prod ne correspond.'));
  }
  renderPhonePlayer();
  renderPhonePcBar();
}
$('#phoneSearch')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
$('#phoneSearchClear')?.addEventListener('click', () => { phone.q = ''; const i = $('#phoneSearch'); if (i) { i.value = ''; i.focus(); } haptic(); renderPhoneView(); });
$('#phonePlayBar')?.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const first = phoneShown()[0];
  if (first) phonePlayName(first.name, b.classList.contains('ph-shuffle'));
});
$('#phoneSeg')?.addEventListener('click', (e) => { const b = e.target.closest('.seg-btn'); if (!b) return; phone.filter = b.dataset.f; haptic(); renderPhoneView(); });
$('#phoneFolderBtn')?.addEventListener('click', () => phonePick());
$('#phoneSearch')?.addEventListener('input', (e) => { phone.q = e.target.value; renderPhoneView(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && nativeYt.phone) {
    mfn()?.phoneState?.().then((st) => { phone.state = { ...st, at: Date.now() }; renderPhonePlayer(); }).catch(() => {});
    if (phone.linked) phoneRefresh(true);
  }
});

function refreshItem(item) {
  if (session?.items?.has(item.id)) renderResults();
  if ($('#view-saved')?.classList.contains('active') && isSaved(item.id)) renderSavedProds();
  if ($('#drawer').classList.contains('open') && $('#drawer').dataset.item === item.id) openBeat(item, session?.plan || null);
}

function analyzed(item, plan) {
  const tb = tbFor(item.id);
  const key = `${(item.description || '').length}|${item.title}|${plan ? 1 : 0}|${tb ? `${tb.bpm}/${tb.key}` : ''}|${item.partial ? 1 : 0}|${item.status}`;
  if (item._r && item._key === key) return item._r;
  const r = analyzeVideo({ id: item.id, title: item.title, description: item.description || '', foundBy: item.foundBy }, plan || null);
  // Description pas lue en entier (YouTube bloque, quota, mode sans clé) : règle commune
  // dans src/core/license.js (licenseWhenPartial), testée sur de vraies prods.
  const descMissing = item.partial || item.status === 'unread' || !String(item.description || '').trim();
  if (descMissing) r.license = licenseWhenPartial(item.title || '', String(item.description || ''), r.license);
  if (tb?.src === 'user') {
    // corrigé à la main : passe avant tout, affiché comme une info sûre
    if (tb.bpm) r.bpm = tb.bpm;
    if (tb.key) r.key = tb.key;
  } else if (tb) {
    r.tbSrc = 'Tunebat';
    if (!r.bpm && tb.bpm) { r.bpm = tb.bpm; r.bpmTb = true; }
    if (!r.key && tb.key) { r.key = tb.key; r.keyTb = true; }
  }
  Object.defineProperty(item, '_r', { value: r, writable: true, enumerable: false, configurable: true });
  Object.defineProperty(item, '_key', { value: key, writable: true, enumerable: false, configurable: true });
  return r;
}
function safeRow(item, plan) {
  try { return { ...analyzed(item, plan), _item: item }; } catch (e) { console.error('Melofinds : prod ignorée', item?.id, e); return null; }
}
function cardLine(item, r) {
  if (item.status === 'unread') return { text: 'Description illisible : verdict d’après le titre.', warn: false };
  if (r.license.misleading) return { text: '⚠ Titre trompeur : licence payante pour Spotify.', warn: true };
  const lic = (r.keyLines || []).find((l) => l.type === 'licence');
  if (lic) return { text: lic.text, warn: false };
  return { text: r.license.reasons[0]?.text || '', warn: false };
}

// ---------------------------------------------------------------------------
// Carte prod (grille) + panneau de détails

function isSaved(id) { return state.beats.some((b) => b.id === id); }
function toggleSaved(item) {
  if (isSaved(item.id)) {
    state.beats = state.beats.filter((b) => b.id !== item.id);
    toast('Retirée des favoris');
  } else {
    const { id, url, title, description, views, viewCount, likeCount, age, status, partial } = item;
    state.beats = [{ id, url, title, description, views, viewCount, likeCount, age, status, partial, savedAt: new Date().toISOString() }, ...state.beats];
    toast('Ajoutée aux favoris', { label: 'Voir', run: () => { showView('saved'); setSeg('prods'); } });
  }
  persist.save('beats');
  syncHearts();
  updateDots();
  return isSaved(item.id);
}
function syncHearts() {
  $$('.heart[data-id]').forEach((b) => { const on = isSaved(b.dataset.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
}

function renderCard(item, r, { isNew = false, index = 0, plan = null } = {}) {
  const L = r.license;
  const cat = L.category;
  const vid = ytIdOf(item);
  if (vid) cardItems.set(vid, item);
  const card = h('article', { class: `card cat-${cat}${isNew ? ' new' : ''}${item.status === 'unread' ? ' unread' : ''}${vid && vid === player.vid ? ' playing' : ''}`, style: `--i:${index}`, 'data-vid': vid });
  const style = r.styles?.[0]?.label || 'Type beat';
  const coverAttrs = WEB
    ? { type: 'button', class: `cover${vid ? ' has-thumb' : ''}`, 'aria-label': `Écouter « ${item.title} »`, onclick: () => playItem(item), onpointerenter: () => warmPlayer(item), onpointerdown: () => warmPlayer(item), onfocus: () => warmPlayer(item) }
    : { class: 'cover', href: ytWatchUrl(item), target: '_blank', rel: 'noopener', 'aria-label': `Écouter « ${item.title} » sur YouTube` };
  card.append(h(WEB ? 'button' : 'a', coverAttrs,
    WEB && vid ? h('img', { class: 'thumb', src: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => { e.currentTarget.closest('.cover')?.classList.remove('has-thumb'); e.currentTarget.remove(); } }) : null,
    h('span', { class: 'lic-chip' }, chipLabel(L)),
    item.status === 'unread' ? h('span', { class: 'unread-chip' }, 'non vérifiée') : null,
    h('span', { class: 'play' }, icon('play'), icon('pause'), h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))),
    h('span', { class: 'cover-meta' }, style, r.key ? h('small', { class: r.keyTb ? 'tb' : null, title: r.keyTb ? `Trouvé : ${r.tbSrc}` : null }, r.key) : null),
    r.bpm ? h('span', { class: `cover-bpm${r.bpmTb ? ' tb' : ''}`, title: r.bpmTb ? `Trouvé : ${r.tbSrc}` : null }, r.bpm, h('small', {}, r.bpmTb ? 'BPM · TB' : 'BPM')) : h('span', { class: 'cover-bpm none' }, 'BPM ?')));
  const heart = h('button', { type: 'button', class: `heart${isSaved(item.id) ? ' on' : ''}`, 'data-id': item.id, 'aria-label': 'Ajouter aux favoris', 'aria-pressed': String(isSaved(item.id)) }, icon('heart'));
  heart.addEventListener('click', (e) => { e.stopPropagation(); toggleSaved(item); });
  card.append(heart);
  const line = cardLine(item, r);
  const ratio = ratioOf(item);
  const tier = ratio == null ? '' : ratio >= 5 ? ' hi' : ratio >= 2.5 ? ' mid' : ' lo';
  const meta = [item.duration > 0 ? fmtTime(item.duration) : null, item.views ? `${item.views} vues` : null, item.age].filter(Boolean).join(' · ');
  const chanTag = item.channel || item.channelId
    ? h('button', { type: 'button', class: 'chan-tag', title: `Toutes les prods de ${item.channel || 'cette chaîne'}`, 'aria-label': `Voir toutes les prods de ${item.channel || 'cette chaîne'}`,
      onclick: (e) => { e.stopPropagation(); openChannel(item); } }, chanAvatar(item.channelAvatar || chanAv[item.channelId], item.channel), h('span', {}, item.channel || 'Chaîne'))
    : null;
  const main = h('div', { class: 'card-main', role: 'button', tabindex: '0', 'aria-label': `Détails de ${item.title}` },
    h('h3', { class: 'title', title: item.title }, displayTitle(item.title)),
    chanTag,
    line.text ? h('p', { class: `line${line.warn ? ' warn' : ''}` }, line.text) : null,
    h('div', { class: 'meta' },
      h('span', { class: 'meta-txt' }, meta || ' '),
      ratio != null ? h('span', { class: `ratio${tier}`, title: `${item.likeCount.toLocaleString('fr-FR')} likes pour ${(item.viewCount ?? parseCount(item.views)).toLocaleString('fr-FR')} vues` }, icon('heart'), `${fmtPct(ratio)} likes`) : null,
      h('span', { class: 'more' }, 'Détails →')));
  card.append(h('div', { class: 'card-links' },
    WEB && vid ? tbButton(item) : null,
    WEB && vid ? pcButton(item) : null,
    WEB && vid && nativeYt.phone ? phoneButton(item) : null,
    h('a', { class: 'yt-link', href: ytWatchUrl(item), target: '_blank', rel: 'noopener', 'aria-label': `Ouvrir « ${item.title} » sur YouTube` }, 'YouTube', icon('ext'))));
  const open = () => openBeat(item, plan);
  main.addEventListener('click', open);
  main.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  card.append(main);
  return card;
}

// ---------------------------------------------------------------------------
// Lecteur intégré (version web) : un lecteur YouTube invisible, piloté par la
// mini-barre. Il reste chargé : passer d'une prod à l'autre est instantané.
// Il se prépare dès que la souris passe sur une prod (ou au toucher).
// La page Claude interdit tout lecteur externe : là-bas, on ouvre YouTube.

function ytIdOf(item) {
  const m = (item?.url || '').match(/[?&]v=([\w-]{11})/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(item?.id || '') ? item.id : null;
}
const ytWatchUrl = (item) => item?.url || (ytIdOf(item) ? `https://www.youtube.com/watch?v=${ytIdOf(item)}` : ytSearchUrl(item?.title || ''));
const YT_ERRORS = {
  2: 'Vidéo introuvable.',
  5: 'Ce navigateur ne peut pas lire cette vidéo.',
  100: 'Vidéo supprimée ou privée.',
  101: 'Le beatmaker a interdit la lecture en dehors de YouTube.',
  150: 'Le beatmaker a interdit la lecture en dehors de YouTube.',
  153: 'YouTube refuse la lecture intégrée sur cette page.',
};
const player = { item: null, vid: null, frame: null, ready: false, loadedVid: null, state: -1, time: 0, timeAt: 0, dur: 0, status: 'idle', message: '', timers: [], listen: null };
// Position actuelle de la prod (YouTube n'envoie la position que ~4 fois par seconde)
const playerNow = () => player.time + (isPlaying() && player.timeAt ? (performance.now() - player.timeAt) / 1000 : 0);
const fmtTime = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const isPlaying = () => player.state === 1 || player.state === 3;

function ytSend(func, args = []) {
  try { player.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), '*'); } catch { /* cadre parti */ }
}
function later(fn, ms) { player.timers.push(setTimeout(fn, ms)); }
function clearLater() { player.timers.forEach(clearTimeout); player.timers = []; }
function destroyFrame() {
  clearInterval(player.listen);
  player.listen = null;
  player.frame?.remove();
  Object.assign(player, { frame: null, ready: false, loadedVid: null, state: -1 });
}

// ---------------------------------------------------------------------------
// Lecteur SANS PUB : le son de la prod est lu directement (flux audio via Piped, logiciel
// libre déjà utilisé pour la recherche), dans un <audio> qui parle comme le lecteur YouTube
// (mêmes commandes, mêmes états) : tout le reste du site marche pareil. Si Piped ne répond
// pas ou que le son ne se lit pas, on repasse tout seul sur le lecteur YouTube intégré.
const adFreeOn = () => local.get('adFree', true) !== false;
const adFreeCache = new Map(); // vid → { url, at, direct }
const adFreeDirectBad = new Set();  // vid dont le lien direct ne s'est pas lu : Piped pour celui-là
// Sources sans pub les plus sûres : l'APK (NewPipe, sur le téléphone) et le logiciel PC (yt-dlp).
// Piped (serveurs publics, souvent en panne) ne vient qu'après.
const adFreeDirectOk = () => (isNative() && nativeYt.ytAudio) || Boolean(pcBridge());
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('trop lent')), ms))]);
async function adFreeDirect(vid) {
  if (adFreeDirectBad.has(vid)) return null;
  if (isNative() && !nativeYt.checked) await withTimeout(nativeReady, 8000).catch(() => {});
  try {
    if (isNative() && nativeYt.ytAudio) return (await withTimeout(mfn().ytAudio({ id: vid }), 15000))?.url || null;
    if (pcBridge()) return (await withTimeout(pcBridge().call('ytaudio', { id: vid }), 45000))?.url || null;
  } catch { /* source suivante */ }
  return null;
}
// Liens directs gardés d'une visite à l'autre jusqu'à leur expiration (« expire= » dans le lien) :
// une prod déjà écoutée repart tout de suite
const adFreeKept = () => { const k = local.get('adFreeUrls', null); return k && typeof k === 'object' ? k : {}; };
function adFreeKeep(vid, url) {
  const m = String(url).match(/[?&]expire=(\d{9,11})/);
  if (!m) return;
  const k = adFreeKept();
  k[vid] = { url, exp: Number(m[1]) * 1000 };
  const ids = Object.keys(k).filter((id) => k[id].exp > Date.now() + 10 * 60e3).sort((x, y) => k[y].exp - k[x].exp).slice(0, 40);
  local.set('adFreeUrls', Object.fromEntries(ids.map((id) => [id, k[id]])));
}
const adFreeInflight = new Map();  // vid → recherche du lien en cours (jamais deux fois en même temps)
function adFreeSrc(vid) {
  if (!adFreeInflight.has(vid)) adFreeInflight.set(vid, adFreeSrcRun(vid).finally(() => adFreeInflight.delete(vid)));
  return adFreeInflight.get(vid);
}
// Préparer le son d'une prod avant le clic (survol, appui, prod suivante) : elle démarre sans attendre
function adFreePrefetch(vid) {
  if (!vid || !adFreeOn() || adFreeDirectBad.has(vid) || (!adFreeDirectOk() && !(isNative() && !nativeYt.checked))) return;
  const c = adFreeCache.get(vid);
  if (c && Date.now() - c.at < 3600e3) return;
  adFreeSrc(vid).catch(() => {});
}
async function adFreeSrcRun(vid) {
  const c = adFreeCache.get(vid);
  if (c && Date.now() - c.at < (c.direct ? 3600e3 : 2 * 3600e3)) return c.url;
  const kept = !adFreeDirectBad.has(vid) && adFreeDirectOk() ? adFreeKept()[vid] : null;
  if (kept && kept.exp > Date.now() + 10 * 60e3 && /^https:\/\//.test(kept.url)) { adFreeCache.set(vid, { url: kept.url, at: Date.now(), direct: true }); return kept.url; }
  const direct = await adFreeDirect(vid);
  if (direct && /^https:\/\//.test(direct)) { adFreeCache.set(vid, { url: direct, at: Date.now(), direct: true }); adFreeKeep(vid, direct); return direct; }
  const bad = local.get('adFreeDown', 0) || 0;
  if (Date.now() - bad < 20 * 60e3) throw new Error('piped indisponible');
  const t0 = Date.now();
  const { body } = await Promise.race([pipedGet(`/streams/${vid}`, { stick: false, only: local.get('pipedGood', null) || undefined }).catch(() => pipedGet(`/streams/${vid}`, { stick: false })),
    new Promise((_, no) => setTimeout(() => no(new Error('trop lent')), 5000))]);
  const list = (Array.isArray(body?.audioStreams) ? body.audioStreams : []).filter((a) => a && /^https:\/\//.test(String(a.url || '')));
  const probe = document.createElement('audio');
  const can = (a) => !a.mimeType || probe.canPlayType(String(a.mimeType).split(';')[0]) !== '';
  // m4a d'abord (lu partout, iPhone compris), le meilleur débit ensuite
  const best = list.filter(can).sort((a, b) => (/mp4/.test(b.mimeType) - /mp4/.test(a.mimeType)) || ((b.bitrate || 0) - (a.bitrate || 0)))[0];
  if (!best) throw new Error('pas de son');
  adFreeCache.set(vid, { url: best.url, at: Date.now() });
  if (Date.now() - t0 > 6000) local.set('adFreeSlow', Date.now());
  return best.url;
}
// Le son ENTIER (téléchargé par morceaux par l'APK ou le logiciel, comme YouTube l'accepte) : si le
// lien direct coupe en route, la lecture reprend dessus au même endroit, sans coupure.
const adFreeWhole = new Map();  // vid → Promise<url> (les derniers seulement)
const adFreeWholeOk = () => (isNative() && nativeYt.ytAudioFile) || Boolean(pcBridge());
function adFreeWholeOf(vid) {
  if (!adFreeWholeOk()) return Promise.resolve(null);
  if (!adFreeWhole.has(vid)) {
    const p = (async () => {
      if (isNative() && nativeYt.ytAudioFile) {
        const r = await withTimeout(mfn().ytAudioFile({ id: vid }), 90000);
        const bin = atob(r?.b64 || '');
        if (!bin.length) return null;
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return URL.createObjectURL(new Blob([u8], { type: r.format === 'webm' ? 'audio/webm' : 'audio/mp4' }));
      }
      const r = await withTimeout(pcBridge().call('ytaudio.file', { id: vid }), 180000);
      return r?.token ? prUrl(r.token) : null;
    })();
    p.catch(() => adFreeWhole.delete(vid));
    adFreeWhole.set(vid, p);
    while (adFreeWhole.size > 6) {  // on ne garde que les derniers en mémoire
      const [old, op] = adFreeWhole.entries().next().value;
      adFreeWhole.delete(old);
      op.then((u) => { if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); }).catch(() => {});
    }
  }
  return adFreeWhole.get(vid);
}
// Sans pub : jamais de lecteur YouTube en douce. Si le son ne se trouve pas, on le dit, et c'est toi
// qui choisis d'écouter cette prod avec le lecteur YouTube (et ses pubs).
const adFreeAllow = new Set();
function adFreeRefused(id) {
  if (isNative() && !adFreeDirectOk()) {  // APK d'avant l'écoute sans pub : c'est elle qu'il faut changer, pas la prod
    playerBlocked(`Ton appli${nativeYt.version ? ` (${nativeYt.version})` : ''} est trop ancienne pour lire sans pub : installe la nouvelle version.`, true);
    toast('Ton appli doit être mise à jour pour lire sans pub', { label: 'Mettre à jour', run: apkUpdate, ms: 9000 });
    return;
  }
  playerBlocked(adFreeDirectOk() ? 'Son introuvable sans pub pour cette prod (réessaie dans un moment).'
    : 'Écoute sans pub indisponible dans le navigateur pour l’instant : l’appli et le logiciel PC, eux, lisent sans pub.', true);
  toast('Pas de son sans pub pour cette prod', { label: 'Écouter avec pubs', run: () => {
    adFreeAllow.add(id);
    if (player.vid !== id) return;
    player.status = 'loading';
    player.ready = false;
    createYtFrame(id, true);
    renderMini();
  } });
}
function adFreeFrame(vid) {
  const a = new Audio();
  a.preload = 'metadata';
  a.setAttribute('playsinline', '');
  let ended = false;
  let gone = false;
  let dog = 0;
  // busy : le son d'une autre prod se cherche ; l'ancienne se tait tout de suite. want : la lancer dès qu'il est là
  let want = false;
  const fake = { adFree: true, busy: false, vid, audio: a, contentWindow: null, remove() { gone = true; clearInterval(dog); try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* rien */ } } };
  const live = () => player.frame === fake && !gone;
  const stateNow = () => (fake.busy ? -1 : ended ? 0 : a.paused ? (a.currentTime > 0 ? 2 : 5) : a.readyState < 3 ? 3 : 1);
  const info = () => { if (live()) ytEvent({ event: 'infoDelivery', info: { playerState: stateNow(), currentTime: fake.busy ? 0 : a.currentTime || 0, duration: !fake.busy && Number.isFinite(a.duration) ? a.duration : 0 } }); };
  ['playing', 'pause', 'waiting', 'timeupdate', 'loadedmetadata', 'seeked'].forEach((ev) => a.addEventListener(ev, () => { if (ev === 'playing') ended = false; info(); }));
  const isDirect = () => Boolean(adFreeCache.get(fake.vid)?.direct) && !a.src.startsWith('blob:') && a.src === adFreeCache.get(fake.vid)?.url;
  // Le lien direct a coupé (YouTube ferme la connexion d'un lecteur web) : on reprend au même
  // endroit sur le son entier téléchargé à côté
  let rescuing = false;
  const rescue = async () => {
    if (rescuing || fake.busy || !live() || !isDirect()) return false;
    rescuing = true;
    const id = fake.vid;
    const pos = a.currentTime || 0;
    const go = Boolean(player.item) && !player.userPaused;
    try {
      const url = await withTimeout(adFreeWholeOf(id), 60000);
      if (!url || !live() || fake.vid !== id) return false;
      adFreeCache.set(id, { url, at: Date.now(), whole: true });
      ended = false;
      a.src = url;
      await new Promise((ok, no) => { a.addEventListener('loadedmetadata', ok, { once: true }); a.addEventListener('error', no, { once: true }); });
      try { a.currentTime = pos; } catch { /* début */ }
      if (go) a.play().catch(() => info());
      return true;
    } catch { return false; } finally { rescuing = false; }
  };
  a.addEventListener('ended', () => {
    if (fake.busy) return;  // la fin de l'ancienne prod
    // fin trop tôt (le lien a coupé en plein milieu) : on reprend, ce n'est pas la fin de la prod
    // (la vraie durée est dans le lien de YouTube : « dur= »)
    const full = Number((a.src.match(/[?&]dur=(\d+(?:\.\d+)?)/) || [])[1]) || (Number.isFinite(a.duration) ? a.duration : 0);
    if (isDirect() && full && a.currentTime < full - 1.5) { rescue().then((ok) => { if (!ok) { ended = true; info(); } }); return; }
    ended = true; info();
  });
  // bloqué (plus de son qui arrive) depuis 3 s alors qu'on écoute : même reprise
  let lastT = -1;
  let stuck = 0;
  dog = setInterval(() => {
    if (!live() || fake.busy) return;
    const playing = !a.paused && !ended && a.getAttribute('src');
    stuck = playing && (a.readyState < 3 || a.currentTime === lastT) ? stuck + 1 : 0;
    lastT = a.currentTime;
    if (stuck >= 3) { stuck = 0; rescue(); }
  }, 1000);
  // son illisible (lien expiré, serveur Piped en panne) : lecteur YouTube à la place
  a.addEventListener('error', async () => {
    if (!live() || !a.getAttribute('src') || rescuing || fake.busy) return;
    const c = adFreeCache.get(fake.vid);
    if (c?.direct) {  // lien direct illisible : le son entier, sinon Piped, avant le lecteur YouTube
      const pos = a.currentTime || 0;
      if (await rescue()) return;
      adFreeDirectBad.add(fake.vid);
      adFreeCache.delete(fake.vid);
      load(fake.vid, Boolean(player.item) && !player.userPaused, pos);
      return;
    }
    fallBack(fake.vid);
  });
  const load = async (id, play, at = 0) => {
    fake.vid = id;
    ended = false;
    fake.busy = true;
    want = play;
    // écran éteint : muet au lieu d'arrêté, sinon le téléphone endort la page avant la prod suivante
    if (document.hidden && !a.paused) a.muted = true; else a.pause();
    if (player.ready) info();
    try {
      const url = await adFreeSrc(id);
      if (gone || fake.vid !== id) return;
      fake.busy = false;
      a.src = url;
      a.muted = false;
      if (at > 0) a.addEventListener('loadedmetadata', () => { try { a.currentTime = at; } catch { /* début */ } }, { once: true });
      if (want) a.play().catch(() => info());
      // le son entier se prépare à côté : une coupure du lien direct ne s'entend presque pas
      if (adFreeCache.get(id)?.direct) setTimeout(() => { if (live() && fake.vid === id) adFreeWholeOf(id).catch(() => {}); }, 1500);
      if (live() && !player.ready) ytEvent({ event: 'onReady' });
      info();
    } catch {
      if (!gone && fake.vid === id && player.frame === fake) fallBack(id);
    }
  };
  const fallBack = (id) => {
    if (!adFreeCache.has(id) && !adFreeDirectOk()) local.set('adFreeDown', Date.now());
    adFreeCache.delete(id);
    const go = Boolean(player.item) && !player.userPaused;
    player.ready = false;
    // prod seulement préparée d'avance : pas de message, personne n'a appuyé sur lecture
    if (adFreeOn() && !adFreeAllow.has(id)) { if (player.item) adFreeRefused(id); else destroyFrame(); return; }
    createYtFrame(id, go);
  };
  fake.contentWindow = {
    postMessage(msg) {
      let d;
      try { d = typeof msg === 'string' ? JSON.parse(msg) : msg; } catch { return; }
      const args = d?.args || [];
      if (fake.busy) {  // l'ancien son est encore là : on n'y touche plus
        if (d?.func === 'playVideo') want = true;
        else if (d?.func === 'pauseVideo' || d?.func === 'stopVideo') { want = false; a.pause(); }
        else if (d?.func === 'loadVideoById') load(String(args[0] || ''), true);
        else if (d?.func === 'setVolume') a.volume = Math.max(0, Math.min(1, (Number(args[0]) || 0) / 100));
        return;
      }
      switch (d?.func) {
        case 'playVideo': if (a.getAttribute('src')) { if (ended) { a.currentTime = 0; ended = false; } a.play().catch(() => info()); } break;
        case 'pauseVideo': a.pause(); break;
        case 'stopVideo': a.pause(); try { a.currentTime = 0; } catch { /* pas chargé */ } break;
        case 'seekTo': try { a.currentTime = Math.max(0, Number(args[0]) || 0); ended = false; } catch { /* pas chargé */ } info(); break;
        case 'setVolume': a.volume = Math.max(0, Math.min(1, (Number(args[0]) || 0) / 100)); break;
        case 'loadVideoById': load(String(args[0] || ''), true); break;
        default: break;
      }
    },
  };
  fake.load = load;
  return fake;
}

function createFrame(vid, autoplay) {
  if (adFreeOn() && !adFreeAllow.has(vid)) {
    destroyFrame();
    const f = adFreeFrame(vid);
    player.frame = f;
    player.loadedVid = vid;
    f.load(vid, false);  // prêt dès que le son est trouvé ; startVideo lance la lecture
    return;
  }
  createYtFrame(vid, autoplay);
}

function createYtFrame(vid, autoplay) {
  destroyFrame();
  const params = new URLSearchParams({ autoplay: autoplay ? '1' : '0', enablejsapi: '1', controls: '0', playsinline: '1', rel: '0', iv_load_policy: '3', fs: '0', disablekb: '1' });
  if (location.origin && location.origin !== 'null') params.set('origin', location.origin);
  const f = document.createElement('iframe');
  f.src = `https://www.youtube-nocookie.com/embed/${vid}?${params}`;
  f.allow = 'autoplay; encrypted-media';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.title = 'Lecteur audio';
  f.tabIndex = -1;
  // Comme l'API officielle : on se signale jusqu'à ce que le lecteur réponde.
  const hello = () => { try { f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch { /* pas prêt */ } };
  f.addEventListener('load', hello);
  player.listen = setInterval(hello, 250);
  $('#ytHost').replaceChildren(f);
  player.frame = f;
  player.loadedVid = vid;
}

// Préparer le lecteur avant le clic (survol, toucher, focus)
function warmPlayer(item) {
  if (!WEB) return;
  const vid = ytIdOf(item);
  if (player.frame) { adFreePrefetch(vid); return; }
  if (vid) createFrame(vid, false);
}
// Dès que des prods s'affichent, on charge le lecteur en avance (sans son)
function prewarmPlayer() {
  if (!WEB || player.frame) return;
  setTimeout(() => {
    const first = $('#grid .card[data-vid]') || $('#savedGrid .card[data-vid]');
    if (first && !player.frame) createFrame(first.dataset.vid, false);
    const second = $$('#grid .card[data-vid], #savedGrid .card[data-vid]')[1];
    if (second) adFreePrefetch(second.dataset.vid);
  }, 1200);
}

function playItem(item) {
  pcStop(true);
  const vid = ytIdOf(item);
  if (!vid) { toast('Pas de vidéo YouTube pour cette prod'); return; }
  player.userPaused = false;
  bgStart(item);
  if (player.item && player.vid === vid && player.frame && player.status !== 'blocked') { togglePlay(); return; }
  clearLater();
  Object.assign(player, { item, vid, status: 'loading', message: '', time: 0, dur: 0 });
  if (player.frame && !player.frame.adFree && adFreeOn() && !adFreeAllow.has(vid)) { destroyFrame(); player.ready = false; }
  if (!player.frame) createFrame(vid, true);
  else if (player.ready) startVideo();
  else if (player.frame.adFree && player.loadedVid !== vid) { player.loadedVid = vid; player.frame.load(vid, false); }  // il préparait une autre prod
  // sinon : le lecteur finit de charger, onPlayerReady lancera la vidéo
  later(() => { if (!player.ready) playerBlocked('Le lecteur YouTube ne répond pas. Vérifie ta connexion.', true); }, 9000);
  renderMini();
}

function startVideo() {
  if (player.loadedVid !== player.vid) {
    player.state = -1;
    ytSend('loadVideoById', [player.vid, 0]);
    player.loadedVid = player.vid;
  } else {
    ytSend('playVideo');
  }
  // Lecture auto refusée (souvent sur iPhone) : on relance, puis on demande un toucher.
  later(() => { if (player.item && !isPlaying() && player.state !== 0 && player.state !== 2) ytSend('playVideo'); }, 2200);
  const ask = () => {
    if (player.frame?.busy) { later(ask, 1500); return; }  // le son se cherche encore : « Chargement… »
    if (player.item && !isPlaying() && player.state !== 0 && player.state !== 2) { player.status = 'tap'; renderMini(); }
  };
  later(ask, 4500);
}

function onPlayerReady() {
  if (player.ready) return;
  player.ready = true;
  clearInterval(player.listen);
  if (player.item && player.status !== 'blocked') startVideo();
  renderMini();
}

// Lecture en boucle (prods YouTube et sons du PC), gardée d'une visite à l'autre. Elle
// continue téléphone verrouillé : le son du PC boucle tout seul (audio.loop), la prod
// YouTube repart au début dès qu'elle se termine.
let loopOn = Boolean(local.get('loop', false));
function syncLoopUi() {
  $$('.loop-btn').forEach((b) => {
    b.classList.toggle('on', loopOn);
    b.setAttribute('aria-pressed', loopOn ? 'true' : 'false');
    b.title = loopOn ? 'Boucle activée' : 'Lire en boucle';
  });
  if (pcPlayer.audio) pcPlayer.audio.loop = loopOn;
}
function toggleLoop() {
  loopOn = !loopOn;
  local.set('loop', loopOn);
  syncLoopUi();
  toast(loopOn ? 'Lecture en boucle : le son recommence tout seul, même téléphone verrouillé' : 'Boucle désactivée');
}

function togglePlay() {
  if (!player.item) return;
  if (!player.frame || player.status === 'blocked') { const it = player.item; player.item = null; playItem(it); return; }
  if (isPlaying()) { player.userPaused = true; bgPause(); ytSend('pauseVideo'); player.state = 2; renderMini(); return; }
  player.userPaused = false;
  bgStart(player.item);
  if (player.state === 0) ytSend('seekTo', [0, true]);
  ytSend('playVideo');
  if (player.status === 'tap') {
    later(() => { if (player.item && !isPlaying()) playerBlocked('Ton navigateur bloque le son ici. Ouvre la prod sur YouTube.'); }, 2500);
  }
}

function playerBlocked(msg, killFrame = false) {
  clearLater();
  if (killFrame) destroyFrame(); else ytSend('stopVideo');
  player.status = 'blocked';
  player.message = msg;
  renderMini();
}

function stopPlayer() {
  clearLater();
  player.userPaused = true;
  bgStop();
  ytSend('stopVideo');
  Object.assign(player, { item: null, vid: null, status: 'idle', time: 0, dur: 0 });
  renderMini();
}

// ---------------------------------------------------------------------------
// Téléphone verrouillé / appli en arrière-plan (au mieux de ce que permet un
// lecteur YouTube caché) : commandes sur l'écran verrouillé quand le téléphone les
// propose, tentative de relance si le système coupe la prod, reprise au retour
// sur l'appli, et prod suivante de la liste à la fin.

const cardItems = new Map(); // vid → prod affichée (pour suivante / précédente)
const bg = { resumes: 0, lastResume: 0 };
// Pas de « son silencieux » pour garder la page active : il sifflait (note aiguë) et ne
// suffit pas à empêcher le téléphone de couper le lecteur YouTube.
function bgStart(item) {
  if (WEB) mediaSessionFor(item);
}
function bgPause() { msState(); }
function bgStop() {
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch { /* rien */ } }
}
let msHandlersSet = false;
function mediaSessionFor(item) {
  if (!('mediaSession' in navigator) || !item) return;
  const vid = ytIdOf(item);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: displayTitle(item.title || 'Prod'), artist: 'Melofinds', album: 'Type beats',
      artwork: vid ? [{ src: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }] : [],
    });
  } catch { /* navigateur ancien */ }
  msHandlers();
}
function msHandlers() {
  if (msHandlersSet || !('mediaSession' in navigator)) return;
  msHandlersSet = true;
  const on = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* action non gérée */ } };
  // Commandes de l'écran verrouillé : le son du PC s'il joue, sinon la prod YouTube
  const pa = () => pcPlayer.audio;
  on('play', () => { if (pa()) { pa().play().catch(() => {}); return; } if (player.item && !isPlaying()) togglePlay(); });
  on('pause', () => { if (pa()) { pa().pause(); return; } if (player.item && isPlaying()) togglePlay(); });
  on('stop', () => { if (pa()) { pcStop(); return; } stopPlayer(); });
  on('nexttrack', () => { if (!pa()) playNeighbour(1); });
  on('previoustrack', () => { if (pa()) { pa().currentTime = 0; return; } if (playerNow() > 5) seekBeat(0); else playNeighbour(-1); });
  on('seekto', (e) => { if (e?.seekTime == null) return; if (pa()) { pa().currentTime = e.seekTime; return; } if (player.frame) seekBeat(e.seekTime); });
  on('seekforward', () => { if (pa()) { pa().currentTime = Math.min(pa().duration || 0, pa().currentTime + 10); return; } seekBeat(playerNow() + 10); });
  on('seekbackward', () => { if (pa()) { pa().currentTime = Math.max(0, pa().currentTime - 10); return; } seekBeat(Math.max(0, playerNow() - 10)); });
}
function msState() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = player.item ? (isPlaying() ? 'playing' : 'paused') : 'none';
    if (player.dur > 0) navigator.mediaSession.setPositionState({ duration: player.dur, position: Math.min(player.dur, Math.max(0, playerNow())), playbackRate: 1 });
  } catch { /* position non gérée */ }
}
function playNeighbour(dir) {
  if (trn.on && trn.cur) { if (dir > 0) trainNext(); else seekBeat(0); return true; }
  const view = $('.view.active') || document;
  const vids = $$('.card[data-vid]', view).map((c) => c.dataset.vid);
  const i = vids.indexOf(player.vid);
  const next = i >= 0 ? cardItems.get(vids[i + dir]) : null;
  if (!next) return false;
  playItem(next);
  return true;
}
function onStateChanged(was, st) {
  msState();
  if (st === 1 && was !== 1) {  // la prod joue : la suivante de la liste se prépare (elle démarrera sans attendre)
    const vids = $$('.card[data-vid]', $('.view.active') || document).map((c) => c.dataset.vid);
    const i = vids.indexOf(player.vid);
    if (i >= 0 && vids[i + 1]) setTimeout(() => adFreePrefetch(vids[i + 1]), 2500);
  }
  if (!player.item || player.status === 'blocked' || rec.state !== 'idle' || take.id) return;
  if (st === 0) { // fin de la prod : en boucle on la relance, sinon la suivante de la liste
    if (trn.on && trn.cur && player.vid === trn.cur.id) { trainNext(); return; }  // Train : instru suivante
    if (loopOn) { ytSend('seekTo', [0, true]); ytSend('playVideo'); return; }
    if (!playNeighbour(1)) { bgPause(); }
    return;
  }
  // Mise en pause par le téléphone (écran verrouillé), pas par toi : on relance.
  if ((st === 2 || st === -1 || st === 5) && document.hidden && !player.userPaused) {
    const now = Date.now();
    if (bg.resumes < 30 && now - bg.lastResume > 1500) {
      bg.resumes++;
      bg.lastResume = now;
      ytSend('playVideo');
    }
  }
}
document.addEventListener('visibilitychange', () => {
  bg.resumes = 0;
  if (!document.hidden && player.item && !player.userPaused && !isPlaying() && player.status !== 'blocked' && rec.state === 'idle' && !take.id) {
    ytSend('playVideo'); // de retour sur l'appli : on reprend si le téléphone avait coupé
  }
});

window.addEventListener('message', (e) => {
  if (!player.frame || player.frame.adFree || e.source !== player.frame.contentWindow) return;
  if (!/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/.test(e.origin)) return;
  let d = e.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
  if (!d || typeof d !== 'object') return;
  ytEvent(d);
});
function ytEvent(d) {
  if (d.event === 'onReady' || d.event === 'initialDelivery') onPlayerReady();
  if ((d.event === 'infoDelivery' || d.event === 'initialDelivery') && d.info && typeof d.info === 'object') {
    const i = d.info;
    if (typeof i.playerState === 'number') player.state = i.playerState;
    if (typeof i.currentTime === 'number') { player.time = i.currentTime; player.timeAt = performance.now(); }
    if (typeof i.duration === 'number' && i.duration > 0) player.dur = i.duration;
    if (!player.ready) onPlayerReady();
  }
  if (d.event === 'onStateChange' && typeof d.info === 'number') player.state = d.info;
  if (d.event === 'onError') { if (player.item) playerBlocked(YT_ERRORS[d.info] || 'Lecture impossible ici. Ouvre la prod sur YouTube.'); return; }
  if (player.state !== player.prevState) { const was = player.prevState; player.prevState = player.state; onStateChanged(was, player.state); }
  if (isPlaying() && player.status !== 'blocked') player.status = 'ready';
  if (player.item) renderMini();
}

let miniHideTimer = null;
let msTick = 0;
function renderMini() {
  if (Date.now() - msTick > 1000) { msTick = Date.now(); msState(); }
  const mini = $('#mini');
  const on = Boolean(player.item);
  document.body.classList.toggle('has-mini', on);
  clearTimeout(miniHideTimer);
  if (!on) {
    mini.classList.remove('show');
    miniHideTimer = setTimeout(() => { if (!player.item) mini.hidden = true; }, 320);
  } else if (mini.hidden) {
    mini.hidden = false;
    requestAnimationFrame(() => mini.classList.add('show'));
  } else mini.classList.add('show');
  document.body.classList.toggle('mf-playing', on && isPlaying());  // le logo bouge pendant la lecture
  if (on) {
    const playing = isPlaying();
    mini.classList.toggle('playing', playing);
    mini.classList.toggle('blocked', player.status === 'blocked');
    mini.classList.toggle('loading', player.status === 'loading' && !playing);
    $('#miniTitle').textContent = displayTitle(player.item.title || 'Prod');
    const sub = player.status === 'blocked' ? player.message
      : player.status === 'loading' && !playing ? 'Chargement…'
      : player.status === 'tap' && !playing ? 'Touche ▶ pour lancer le son'
      : player.state === 0 ? 'Terminé'
      : `${fmtTime(player.time)} / ${fmtTime(player.dur)}`;
    $('#miniSub').textContent = sub;
    const pct = player.dur ? Math.min(100, (player.time / player.dur) * 100) : 0;
    $('#miniFill').style.width = `${pct}%`;
    $('#miniBar').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('#miniExt').href = ytWatchUrl(player.item);
    const tg = $('#miniToggle');
    tg.hidden = player.status === 'blocked';
    $('#miniRec').hidden = !WEB || player.status === 'blocked';
    $('#miniRec').classList.toggle('live', rec.state === 'rec');
    tg.setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
  }
  $$('.card[data-vid]').forEach((c) => {
    const me = on && c.dataset.vid === player.vid && player.status !== 'blocked';
    c.classList.toggle('playing', me);
    c.classList.toggle('paused', me && !isPlaying());
  });
}

$('#miniToggle').addEventListener('click', togglePlay);
$('#miniLoop').addEventListener('click', toggleLoop);
$('#miniRec').addEventListener('click', () => { if (player.item) openStudio(player.item); });
$('#miniClose').addEventListener('click', stopPlayer);
function seekFromBar(k) {
  if (!player.dur || !player.frame) return;
  const t = k * player.dur;
  player.time = t;
  ytSend('seekTo', [t, true]);
  renderMini();
}
for (const [k, f] of Object.entries(seekable(seekFromBar))) $('#miniBar').addEventListener(k.slice(2), f);
$('#miniBar').addEventListener('keydown', (e) => {
  if (!player.dur || !player.frame) return;
  const step = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
  if (!step) return;
  e.preventDefault();
  player.time = Math.max(0, Math.min(player.dur, player.time + step));
  ytSend('seekTo', [player.time, true]);
  renderMini();
});
// sur Rechercher, taper sans avoir cliqué dans la barre écrit dedans
document.addEventListener('keydown', (e) => {
  if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  if (!$('#view-search').classList.contains('active') || $('#drawer').classList.contains('open') || m3.menu || m3.going || document.body.classList.contains('tr-on')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  promptEl.focus({ preventScroll: scrollY < 200 });
});
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || !player.item || player.status === 'blocked') return;
  if (e.target.closest('input, textarea, select, button, a, [contenteditable], [role="button"], [role="slider"]')) return;
  e.preventDefault();
  togglePlay();
});

let lastFocus = null;
// ---------------------------------------------------------------------------
// Rec (version web) : tu rappes sur la prod comme sur un dictaphone.
// La prod joue dans le lecteur invisible, le micro enregistre ta voix. Chaque
// prise retient où elle commence dans la prod : à la réécoute, la voix repart
// calée sur la prod (réglage fin du calage si besoin). Les prises restent dans
// ce navigateur (IndexedDB) et se téléchargent.

const rec = { state: 'idle', stream: null, ctx: null, analyser: null, cap: null, recorder: null, chunks: [], mime: '', offset: 0, startAt: 0, beat: null, raf: 0, tick: 0, autoStop: 0 };
const take = { id: null, audio: null, url: '', offset: 0, sync: 0, beatId: null, duration: 0 };
const takePos = new Map(); // position de lecture de chaque prise (pause / reprise, barre)

// --- Volume de la voix. Échelle affichée : 150 % = gain ×3,1 ; jusqu'à 300 % (×6,2).
// Après le gain, un limiteur ne touche que les crêtes qui dépasseraient -1 dB : pas de
// compression, pas de souffle remonté. Le son est calculé sur le fichier (le même à
// l'écoute et dans le .wav téléchargé).
const GAIN_PER_PCT = 3.1 / 150;
const MAX_PCT = 300;
const MAX_GAIN = MAX_PCT * GAIN_PER_PCT;
const AUTO_MAX_GAIN = 4;
const CEIL = 0.891; // -1 dBFS
const gainToPct = (g) => Math.round((g || 0) / GAIN_PER_PCT);
let audioCtxRef = null;
const audioCtx = () => (audioCtxRef ||= new (window.AudioContext || window.webkitAudioContext)());

// Limiteur « brickwall » avec anticipation de 5 ms et relâchement de 120 ms.
// En dessous de -1 dB le son n'est pas modifié (à part le gain choisi).
function limitInPlace(chans, rate, gain) {
  const n = chans[0].length;
  if (!n) return chans;
  const look = Math.max(1, Math.round(rate * 0.005));
  const rel = Math.exp(-1 / (rate * 0.12));
  const req = new Float32Array(n); // gain maximal permis à chaque échantillon
  for (let i = 0; i < n; i++) {
    let pk = 0;
    for (const c of chans) { const v = Math.abs(c[i] * gain); if (v > pk) pk = v; }
    req[i] = pk > CEIL ? CEIL / pk : 1;
  }
  // minimum glissant sur [i, i + look] (file monotone)
  const env = new Float32Array(n);
  const dq = new Int32Array(n);
  let qh = 0; let qt = 0; let j = 0;
  for (let i = 0; i < n; i++) {
    const last = Math.min(n - 1, i + look);
    while (j <= last) { while (qt > qh && req[dq[qt - 1]] >= req[j]) qt--; dq[qt++] = j++; }
    while (dq[qh] < i) qh++;
    env[i] = req[dq[qh]];
  }
  let g = 1;
  for (let i = 0; i < n; i++) { g = Math.min(env[i], 1 - (1 - g) * rel); env[i] = g; }
  // lissage sur la fenêtre d'anticipation : reste sous le besoin de chaque crête
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += env[i];
    if (i > look) sum -= env[i - look - 1];
    const k = (sum / Math.min(i + 1, look + 1)) * gain;
    for (const c of chans) c[i] = Math.max(-CEIL, Math.min(CEIL, c[i] * k));
  }
  return chans;
}

// WAV PCM 24 bits (sans perte)
function encodeWav(chans, rate) {
  const ch = chans.length;
  const len = chans[0].length;
  const bytes = new Uint8Array(44 + len * ch * 3);
  const dv = new DataView(bytes.buffer);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) bytes[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + len * ch * 3, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * 3, true);
  dv.setUint16(32, ch * 3, true); dv.setUint16(34, 24, true); str(36, 'data'); dv.setUint32(40, len * ch * 3, true);
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      const x = Math.round(v < 0 ? v * 0x800000 : v * 0x7fffff);
      bytes[o] = x & 255; bytes[o + 1] = (x >> 8) & 255; bytes[o + 2] = (x >> 16) & 255;
      o += 3;
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

// Lecture directe d'un WAV (sans rééchantillonnage du navigateur)
function parseWav(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < 44 || dv.getUint32(0) !== 0x52494646 || dv.getUint32(8) !== 0x57415645) return null;
  let p = 12;
  let fmt = null;
  while (p + 8 <= dv.byteLength) {
    const id = dv.getUint32(p);
    const size = dv.getUint32(p + 4, true);
    const body = p + 8;
    if (id === 0x666d7420) {
      fmt = { tag: dv.getUint16(body, true), ch: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 0x64617461 && fmt) {
      const bps = fmt.bits / 8;
      const float = fmt.bits === 32 && fmt.tag === 3;
      if (![2, 3, 4].includes(bps) || !fmt.ch) return null;
      const n = Math.floor(Math.min(size, dv.byteLength - body) / (bps * fmt.ch));
      const chans = Array.from({ length: fmt.ch }, () => new Float32Array(n));
      let o = body;
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < fmt.ch; c++) {
          let v;
          if (bps === 2) v = dv.getInt16(o, true) / 0x8000;
          else if (bps === 3) v = (((dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getUint8(o + 2) << 16)) << 8) >> 8) / 0x800000;
          else v = float ? dv.getFloat32(o, true) : dv.getInt32(o, true) / 0x80000000;
          chans[c][i] = v;
          o += bps;
        }
      }
      return { chans, rate: fmt.rate };
    }
    p = body + size + (size & 1);
  }
  return null;
}

// Prise décodée { chans, rate } (gardée en mémoire pour les réglages de volume)
const decoded = new Map();
async function decodeTake(r) {
  if (decoded.has(r.id)) return decoded.get(r.id);
  const buf = await r.blob.arrayBuffer();
  let d = /wav/.test(r.mime || r.blob.type || '') ? parseWav(buf) : null;
  if (!d) {
    const ab = await new Promise((resolve, reject) => {
      const pr = audioCtx().decodeAudioData(buf, resolve, reject);
      if (pr?.then) pr.then(resolve, reject);
    });
    d = { chans: Array.from({ length: ab.numberOfChannels }, (_, c) => ab.getChannelData(c).slice()), rate: ab.sampleRate };
  }
  decoded.set(r.id, d);
  while (decoded.size > 3) decoded.delete(decoded.keys().next().value);
  return d;
}
function peakOf(chans) {
  let peak = 0;
  for (const d of chans) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
  return peak;
}
const autoGainFor = (peak) => (peak > 0.002 ? Math.min(AUTO_MAX_GAIN, Math.max(1, CEIL / peak)) : 1); // ≈ -1 dB
async function measureTake(r) {
  try { const peak = peakOf((await decodeTake(r)).chans); return { peak, autoGain: autoGainFor(peak) }; } catch { return { peak: null, autoGain: 1 }; }
}
const beatVol = () => Math.max(0, Math.min(100, Number(local.get('recBeatVol', 100)) || 0));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await wait(50); }
  return cond();
}
const recLatency = () => Number(local.get('recLatency', 0)) || 0;
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// --- Stockage des prises (IndexedDB, sinon en mémoire le temps de la visite)
const recStore = {
  db: null, mem: [],
  open() {
    if (this.db !== null) return this.db;
    this.db = new Promise((resolve) => {
      try {
        const req = indexedDB.open('melofinds-recs', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('takes', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return this.db;
  },
  async tx(mode, fn) {
    const db = await this.open();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction('takes', mode);
      const out = fn(t.objectStore('takes'));
      t.oncomplete = () => resolve(out?.result ?? out);
      t.onerror = () => reject(t.error);
    });
  },
  async all() {
    try {
      const rows = await this.tx('readonly', (st) => (st ? st.getAll() : null));
      return (Array.isArray(rows) ? rows : this.mem).slice().sort((a, b) => b.at - a.at);
    } catch { return this.mem.slice().sort((a, b) => b.at - a.at); }
  },
  async put(r) {
    try { await this.tx('readwrite', (st) => { if (st) st.put(r); else this.mem.push(r); }); } catch { this.mem.push(r); toast('Prise gardée seulement jusqu’à la fermeture de la page'); }
  },
  async del(id) {
    this.mem = this.mem.filter((r) => r.id !== id);
    try { await this.tx('readwrite', (st) => st?.delete(id)); } catch { /* déjà absente */ }
  },
};

// --- Capture du micro sans perte : les échantillons bruts (PCM) sont copiés tels
// quels, sans encodage. AudioWorklet si possible, sinon ScriptProcessor ;
// MediaRecorder (compressé) seulement si le navigateur n'a pas Web Audio.
const CAPTURE_WORKLET = `class MfCapture extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.buf = null; this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === 'start') this.on = true;
      else if (e.data === 'stop') { this.flush(); this.on = false; this.port.postMessage({ end: true }); }
    };
  }
  flush() {
    if (this.buf && this.n) { const ch = this.buf.map((b) => b.slice(0, this.n)); this.port.postMessage({ ch }, ch.map((b) => b.buffer)); }
    this.buf = null; this.n = 0;
  }
  process(inputs) {
    if (!this.on) return true;
    let inp = inputs[0];
    if (!inp || !inp.length) inp = [new Float32Array(128)];
    const len = inp[0].length;
    if (this.buf && (this.buf.length !== inp.length || this.n + len > 16384)) this.flush();
    if (!this.buf) this.buf = inp.map(() => new Float32Array(16384));
    for (let c = 0; c < inp.length; c++) this.buf[c].set(inp[c], this.n);
    this.n += len;
    return true;
  }
}
registerProcessor('mf-capture', MfCapture);`;

async function setupCapture(ctx, stream) {
  if (!ctx) return null;
  try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* bloqué */ }
  if (ctx.state !== 'running') return null;
  const src = ctx.createMediaStreamSource(stream);
  const sink = ctx.createGain();
  sink.gain.value = 0; // rien n'est renvoyé dans le casque
  sink.connect(ctx.destination);
  const cap = { rate: ctx.sampleRate, chunks: [], frames: 0, on: false, node: null, ended: null };
  const push = (chs) => { if (cap.on && chs?.[0]?.length) { cap.chunks.push(chs); cap.frames += chs[0].length; } };
  try {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') throw new Error('pas de worklet');
    const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'application/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const node = new AudioWorkletNode(ctx, 'mf-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = (e) => { if (e.data?.ch) push(e.data.ch); if (e.data?.end) cap.ended?.(); };
    src.connect(node).connect(sink);
    cap.node = node;
    cap.start = () => { cap.on = true; node.port.postMessage('start'); };
    cap.stop = () => new Promise((res) => {
      const done = () => { cap.on = false; res(); };
      cap.ended = done;
      node.port.postMessage('stop');
      setTimeout(done, 1500);
    });
  } catch {
    if (!ctx.createScriptProcessor) return null;
    const node = ctx.createScriptProcessor(4096, 2, 1);
    node.onaudioprocess = (e) => { const b = e.inputBuffer; push(Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice())); };
    src.connect(node).connect(sink);
    cap.node = node;
    cap.start = () => { cap.on = true; };
    cap.stop = async () => { cap.on = false; };
  }
  return cap;
}

// Une seule piste (la voix) : micro stéréo → moyenne, ou le seul côté qui capte
// (carte son avec le micro branché sur une entrée).
function captureToMono(cap) {
  const n = cap.frames;
  const chCount = Math.max(1, ...cap.chunks.map((c) => c.length));
  const energy = new Array(chCount).fill(0);
  for (const ck of cap.chunks) for (let c = 0; c < chCount; c++) { const d = ck[c] || ck[0]; for (let i = 0; i < d.length; i++) energy[c] += d[i] * d[i]; }
  const loud = energy.indexOf(Math.max(...energy));
  const solo = chCount === 1 || energy.some((e, c) => c !== loud && e < energy[loud] * 0.05);
  const out = new Float32Array(n);
  let o = 0;
  for (const ck of cap.chunks) {
    const len = ck[0].length;
    if (solo) out.set(ck[loud] || ck[0], o);
    else for (let i = 0; i < len; i++) { let v = 0; for (let c = 0; c < chCount; c++) v += (ck[c] || ck[0])[i]; out[o + i] = v / chCount; }
    o += len;
  }
  return out;
}

// Micro brut : pas d'anti-écho, pas de réduction de bruit, pas de gain auto.
// L'anti-écho (option, sans écouteurs) passe le micro en mode « appel » et abîme la voix.
const micConstraints = (echo) => ({
  echoCancellation: !!echo, noiseSuppression: false, autoGainControl: false, voiceIsolation: false,
  sampleRate: { ideal: 48000 }, sampleSize: { ideal: 24 },
});

function recExt(mime) { return /mp4|aac|m4a/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm'; }
function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* navigateur ancien */ }
  }
  return '';
}

// Charge la prod dans le lecteur (sans forcément la lancer) et attend qu'il soit prêt.
async function loadBeat(item) {
  const vid = ytIdOf(item);
  if (player.vid !== vid || !player.frame || player.status === 'blocked') {
    if (player.item && player.vid === vid && player.status === 'blocked') player.item = null;
    playItem(item);
  }
  const ok = await waitFor(() => player.ready && player.loadedVid === vid && player.status !== 'blocked' && (player.state === 1 || player.state === 2 || player.state === 5 || player.state === 3), 12000);
  return ok && player.status !== 'blocked';
}
function seekBeat(t) {
  ytSend('seekTo', [Math.max(0, t), true]);
  player.time = Math.max(0, t);
  player.timeAt = performance.now();
}

// --- Enregistrement
async function startRec(item, { fromStart, countdown, echo }, ui) {
  if (rec.state !== 'idle') return;
  stopTake();
  const AC = window.AudioContext || window.webkitAudioContext;
  const mime = pickMime();
  if (!navigator.mediaDevices?.getUserMedia || (!AC && mime === null)) { toast('Ce navigateur ne sait pas enregistrer le micro'); return; }
  rec.state = 'arming';
  ui.update();
  // Contexte audio créé au toucher (sur iPhone il ne démarre que comme ça)
  try { rec.ctx = AC ? new AC({ latencyHint: 'interactive' }) : null; rec.ctx?.resume().catch(() => {}); } catch { rec.ctx = null; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(echo) });
    if (rec.state !== 'arming') { stream.getTracks().forEach((t) => t.stop()); return; } // panneau fermé entre-temps
    rec.stream = stream;
  } catch (e) {
    releaseMic();
    rec.state = 'idle';
    ui.update();
    toast(e?.name === 'NotAllowedError' ? 'Micro refusé : autorise-le dans les réglages du navigateur (icône à gauche de l’adresse)' : 'Micro introuvable');
    return;
  }
  // Niveau du micro
  try {
    rec.cap = await setupCapture(rec.ctx, rec.stream);
  } catch { rec.cap = null; }
  if (rec.state !== 'arming') return;
  if (!rec.cap && mime === null) { cancelRec(); ui.update(); toast('Ce navigateur ne sait pas enregistrer le micro'); return; }
  try {
    if (!rec.ctx) throw new Error('pas de Web Audio');
    await rec.ctx.resume();
    rec.analyser = rec.ctx.createAnalyser();
    rec.analyser.fftSize = 1024;
    rec.ctx.createMediaStreamSource(rec.stream).connect(rec.analyser);
    const buf = new Float32Array(rec.analyser.fftSize);
    const loop = () => {
      rec.analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      ui.level(peak);
      rec.raf = requestAnimationFrame(loop);
    };
    loop();
  } catch { /* pas de vumètre, l'enregistrement marche quand même */ }

  ui.say('Chargement de la prod…');
  const loaded = await loadBeat(item);
  if (rec.state !== 'arming') return;
  if (!loaded) { cancelRec(); ui.update(); toast('La prod ne se lance pas ici : impossible d’enregistrer dessus'); return; }
  ytSend('pauseVideo');
  const start = fromStart ? 0 : Math.max(0, playerNow() - 2);
  seekBeat(start);
  if (countdown) {
    rec.state = 'count';
    for (const n of [3, 2, 1]) { ui.count(n); await wait(1000); if (rec.state !== 'count') return; }
    ui.count(0);
  }
  if (rec.state !== 'arming' && rec.state !== 'count') return;
  ytSend('setVolume', [beatVol()]);
  ytSend('playVideo');
  const started = await waitFor(() => isPlaying(), 8000);
  if (rec.state !== 'arming' && rec.state !== 'count') return;
  if (!started) { cancelRec(); ui.update(); toast('La prod ne démarre pas : réessaie'); return; }
  rec.chunks = [];
  rec.mime = mime;
  rec.beat = { id: ytIdOf(item), title: item.title || '', url: ytWatchUrl(item) };
  if (rec.cap) {
    rec.cap.start(); // PCM brut, sans perte
  } else {
    rec.recorder = mime ? new MediaRecorder(rec.stream, { mimeType: mime, audioBitsPerSecond: 320000 }) : new MediaRecorder(rec.stream);
    rec.recorder.ondataavailable = (e) => { if (e.data?.size) rec.chunks.push(e.data); };
    rec.recorder.start(250);
  }
  rec.offset = playerNow();
  rec.startAt = performance.now();
  rec.state = 'rec';
  rec.tick = setInterval(() => ui.time((performance.now() - rec.startAt) / 1000), 200);
  rec.autoStop = setTimeout(() => stopRec(ui), 10 * 60e3);
  ui.update();
  renderMini();
}

function releaseMic() {
  cancelAnimationFrame(rec.raf);
  clearInterval(rec.tick);
  clearTimeout(rec.autoStop);
  rec.stream?.getTracks().forEach((t) => t.stop());
  try { rec.cap?.node?.disconnect(); } catch { /* déjà débranché */ }
  try { rec.ctx?.close(); } catch { /* déjà fermé */ }
  Object.assign(rec, { stream: null, ctx: null, analyser: null, cap: null, raf: 0, tick: 0, autoStop: 0 });
}
function cancelRec() {
  if (rec.cap) rec.cap.on = false;
  try { if (rec.recorder?.state === 'recording') rec.recorder.stop(); } catch { /* déjà arrêté */ }
  releaseMic();
  rec.recorder = null;
  rec.state = 'idle';
  renderMini();
}

async function stopRec(ui) {
  if (rec.state === 'count' || rec.state === 'arming') { cancelRec(); ui?.update(); return null; }
  if (rec.state !== 'rec') return null;
  rec.state = 'saving';
  let duration = (performance.now() - rec.startAt) / 1000;
  let blob;
  if (rec.cap) {
    const cap = rec.cap;
    await cap.stop();
    ytSend('pauseVideo');
    ytSend('setVolume', [100]);
    player.state = 2;
    releaseMic();
    const mono = captureToMono(cap);
    duration = mono.length / cap.rate;
    blob = mono.length ? encodeWav([mono], cap.rate) : new Blob([]);
  } else {
    const done = new Promise((r) => { rec.recorder.onstop = r; });
    try { rec.recorder.stop(); } catch { /* déjà arrêté */ }
    await Promise.race([done, wait(3000)]);
    ytSend('pauseVideo');
    ytSend('setVolume', [100]);
    player.state = 2;
    releaseMic();
    blob = new Blob(rec.chunks, { type: rec.recorder?.mimeType || rec.mime || 'audio/webm' });
  }
  rec.recorder = null;
  rec.state = 'idle';
  renderMini();
  if (duration < 1 || !blob.size) { ui?.update(); toast('Prise trop courte'); return null; }
  const all = await recStore.all();
  const n = all.filter((r) => r.beatId === rec.beat.id).length + 1;
  const r = { id: `rec-${Date.now().toString(36)}`, at: Date.now(), beatId: rec.beat.id, beatTitle: rec.beat.title, beatUrl: rec.beat.url, offset: rec.offset, duration, mime: blob.type, blob, name: `Prise ${n}` };
  const m = await measureTake(r);
  r.peak = m.peak;
  r.autoGain = m.autoGain;
  r.gain = m.autoGain; // voix montée automatiquement, sans saturer
  await recStore.put(r);
  toast(`${r.name} enregistrée`);
  ui?.update();
  ui?.refresh();
  return r;
}

// --- Réécoute calée sur la prod
function stopTake() {
  if (!take.audio) return;
  clearInterval(take.sync);
  take.audio.pause();
  URL.revokeObjectURL(take.url);
  Object.assign(take, { id: null, audio: null, url: '', sync: 0, beatId: null, duration: 0 });
  if (isPlaying()) { ytSend('pauseVideo'); player.state = 2; }
  ytSend('setVolume', [100]);
  renderMini();
  $$('.take-play').forEach((b) => { b.classList.remove('on'); b.replaceChildren(icon('play')); b.setAttribute('aria-label', 'Réécouter sur la prod'); });
}
function updateTakeUi(id) {
  const r0 = $(`.take-row[data-take="${id}"]`);
  if (!r0) return;
  const dur = Number(r0.dataset.dur) || 0;
  const t = Math.min(dur, takePos.get(id) || 0);
  $$(`.take-row[data-take="${id}"]`).forEach((row) => {
    const pctPos = dur ? (t / dur) * 100 : 0;
    row.querySelector('.take-fill').style.width = `${pctPos}%`;
    row.querySelector('.take-knob').style.left = `${pctPos}%`;
    row.querySelector('.take-time').textContent = `${fmtDur(t)} / ${fmtDur(dur)}`;
    row.querySelector('.take-bar').setAttribute('aria-valuenow', String(Math.round(t)));
  });
}
// Aller à un moment de la prise (et de la prod, au même endroit)
function seekTake(r, t, btn) {
  const dur = r.duration || 0;
  t = Math.max(0, Math.min(Math.max(0, dur - 0.05), t));
  takePos.set(r.id, t);
  updateTakeUi(r.id);
  if (take.id === r.id && take.audio) {
    seekBeat(r.offset + t - recLatency());
    take.audio.currentTime = t;
  } else if (btn) {
    playTake(r, btn, t);
  }
}
async function playTake(r, btn, startAt = null) {
  if (take.id === r.id && startAt == null) { stopTake(); return; } // pause : la position est gardée
  stopTake();
  if (rec.state !== 'idle') return;
  let from = startAt ?? takePos.get(r.id) ?? 0;
  if (from >= (r.duration || 0) - 0.3) from = 0;
  const beat = { id: r.beatId, url: r.beatUrl, title: r.beatTitle };
  $$(`.take-row[data-take="${r.id}"] .take-play`).forEach((b) => { b.classList.add('on'); b.replaceChildren(icon('pause')); b.setAttribute('aria-label', 'Pause'); });
  take.id = r.id;
  take.duration = r.duration || 0;
  if (!(await loadBeat(beat))) { stopTake(); toast('La prod ne se lance pas : réécoute impossible'); return; }
  if (take.id !== r.id) return;
  ytSend('pauseVideo');
  seekBeat(r.offset + from - recLatency());
  // La prise avec son volume, calculée comme le .wav téléchargé (sans perte)
  let blob = r.blob;
  try { blob = await renderTake(r); } catch { /* fichier d'origine, volume normal */ }
  if (take.id !== r.id) return;
  take.url = URL.createObjectURL(blob);
  take.audio = new Audio(take.url);
  ytSend('setVolume', [beatVol()]);
  take.offset = r.offset;
  take.beatId = r.beatId;
  take.audio.addEventListener('ended', () => { if (take.id === r.id) { takePos.set(r.id, 0); stopTake(); updateTakeUi(r.id); } });
  ytSend('playVideo');
  await waitFor(() => isPlaying(), 8000);
  if (take.id !== r.id || !take.audio) return;
  take.audio.currentTime = Math.max(0, playerNow() - r.offset + recLatency());
  try { await take.audio.play(); } catch { stopTake(); toast('Lecture impossible'); return; }
  // Garde la voix calée sur la prod (pause, reprise, petits décalages).
  take.sync = setInterval(() => {
    const a = take.audio;
    if (!a) return;
    if (player.vid !== take.beatId) { stopTake(); return; }
    if (!isPlaying()) { if (!a.paused) a.pause(); return; }
    const target = playerNow() - take.offset + recLatency();
    if (target < 0) return;
    if (a.paused && !a.ended) a.play().catch(() => {});
    if (Math.abs(a.currentTime - target) > 0.12) a.currentTime = target;
    takePos.set(take.id, a.currentTime);
    updateTakeUi(take.id);
    if (take.duration && a.currentTime >= take.duration - 0.05) { takePos.set(take.id, 0); const id = take.id; stopTake(); updateTakeUi(id); }
  }, 250);
}

// La prise avec son volume (gain + limiteur de crêtes), en .wav 24 bits
async function renderTake(r) {
  const d = await decodeTake(r);
  const chans = d.chans.map((c) => c.slice());
  return encodeWav(limitInPlace(chans, d.rate, r.gain ?? 1), d.rate);
}
// Volume changé pendant la réécoute : la prise est recalculée et reprend au même endroit
let regainT = 0;
function regainTake(r) {
  clearTimeout(regainT);
  regainT = setTimeout(async () => {
    if (take.id !== r.id || !take.audio) return;
    let blob;
    try { blob = await renderTake(r); } catch { return; }
    if (take.id !== r.id || !take.audio) return;
    const a = take.audio;
    const t = a.currentTime;
    const was = !a.paused;
    const old = take.url;
    take.url = URL.createObjectURL(blob);
    a.src = take.url;
    URL.revokeObjectURL(old);
    a.addEventListener('loadedmetadata', () => { a.currentTime = t; if (was) a.play().catch(() => {}); }, { once: true });
  }, 180);
}
async function downloadTake(r) {
  let blob = r.blob;
  let ext = recExt(r.mime);
  try { blob = await renderTake(r); ext = 'wav'; } catch { toast('Export WAV impossible ici : fichier d’origine téléchargé'); }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `${displayTitle(r.beatTitle || 'Prod').slice(0, 60)} - ${r.name}.${ext}` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30e3);
}

function takeRow(r, refresh, { showBeat = false } = {}) {
  const playing = take.id === r.id;
  const play = h('button', { type: 'button', class: `icon-btn take-play${playing ? ' on' : ''}`, 'aria-label': playing ? 'Pause' : 'Réécouter sur la prod' }, icon(playing ? 'pause' : 'play'));
  play.addEventListener('click', () => playTake(r, play));
  // Barre de progression (cliquable / glissable) + début / fin
  const dur = r.duration || 0;
  const bar = h('div', { class: 'take-bar', role: 'slider', tabindex: '0', 'aria-label': `Position dans ${r.name}`, 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(dur)), 'aria-valuenow': '0' },
    h('i', { class: 'take-fill' }), h('b', { class: 'take-knob' }));
  const posAt = (x) => { const b = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - b.left) / b.width)) * dur; };
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    bar.setPointerCapture?.(e.pointerId);
    takePos.set(r.id, posAt(e.clientX));
    updateTakeUi(r.id);
    const move = (ev) => { takePos.set(r.id, posAt(ev.clientX)); updateTakeUi(r.id); };
    const up = (ev) => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); seekTake(r, posAt(ev.clientX), play); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    if (!step) return;
    e.preventDefault();
    seekTake(r, (takePos.get(r.id) || 0) + step, take.id === r.id ? play : null);
  });
  const toStart = h('button', { type: 'button', class: 'icon-btn take-jump', 'aria-label': 'Aller au début', title: 'Début', onclick: () => seekTake(r, 0, take.id === r.id ? play : null) }, '⏮');
  const toEnd = h('button', { type: 'button', class: 'icon-btn take-jump', 'aria-label': 'Aller à la fin (dernières secondes)', title: 'Fin', onclick: () => seekTake(r, Math.max(0, dur - Math.min(5, dur * 0.2)), play) }, '⏭');
  let armed = null;
  const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Supprimer la prise' }, icon('trash'));
  del.addEventListener('click', async () => {
    if (!armed) { del.classList.add('armed'); del.title = 'Clique encore pour supprimer'; armed = setTimeout(() => { del.classList.remove('armed'); armed = null; }, 3000); return; }
    clearTimeout(armed);
    if (take.id === r.id) stopTake();
    await recStore.del(r.id);
    toast(`${r.name} supprimée`);
    refresh();
  });
  // Volume de la voix (échelle 0–300 %, 150 % = gain ×3,1)
  const pct = (g) => `${gainToPct(g)} %`;
  const vol = h('input', { type: 'range', min: '0', max: String(MAX_PCT), step: '5', 'aria-label': `Volume de la voix (${r.name})` });
  vol.value = String(gainToPct(r.gain ?? 1));
  const volTxt = h('span', { class: 'take-vol-val mono' }, pct(r.gain ?? 1));
  let saveT = null;
  const setGain = (g) => {
    r.gain = Math.max(0, Math.min(MAX_GAIN, g));
    vol.value = String(gainToPct(r.gain));
    volTxt.textContent = pct(r.gain);
    if (take.id === r.id) regainTake(r);
    clearTimeout(saveT);
    saveT = setTimeout(() => recStore.put(r), 400);
  };
  vol.addEventListener('input', () => setGain(Number(vol.value) * GAIN_PER_PCT));
  const auto = h('button', { type: 'button', class: 'ghost take-auto', title: 'Voix le plus fort possible sans saturer' }, 'Auto');
  auto.addEventListener('click', async () => {
    if (r.autoGain == null) { const m = await measureTake(r); r.peak = m.peak; r.autoGain = m.autoGain; }
    setGain(r.autoGain);
    toast(`Voix réglée à ${pct(r.autoGain)}`);
  });
  const row = h('div', { class: 'take-row', 'data-take': r.id, 'data-dur': String(dur) },
    h('div', { class: 'take-top' }, play,
      h('div', { class: 'take-main' },
        h('b', {}, r.name, showBeat ? h('span', { class: 'take-beat' }, ` · ${displayTitle(r.beatTitle || '')}`) : null),
        h('span', {}, `${fmtDur(r.duration)} · ${new Date(r.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Télécharger la prise (.wav, avec le volume réglé)', title: 'Télécharger en .wav (avec le volume réglé)', onclick: () => downloadTake(r) }, icon('down')),
      del),
    h('div', { class: 'take-seek' }, toStart, bar, h('span', { class: 'take-time mono' }, ''), toEnd),
    h('div', { class: 'take-vol' }, h('span', {}, icon('mic'), 'Voix'), vol, volTxt, auto));
  requestAnimationFrame(() => updateTakeUi(r.id));
  return row;
}

// --- Panneau Rec
function openStudio(item) {
  if (!WEB) return;
  const vid = ytIdOf(item);
  if (!vid) { toast('Pas de vidéo YouTube pour cette prod'); return; }
  let r0 = null;
  try { r0 = analyzed(item, session?.plan || null); } catch { /* sans analyse */ }
  const opts = local.get('recOpts', { fromStart: true, countdown: true, echo: false });
  const fromStart = h('input', { type: 'checkbox', id: 'recFromStart' });
  fromStart.checked = opts.fromStart !== false;
  const countdown = h('input', { type: 'checkbox', id: 'recCountdown' });
  countdown.checked = opts.countdown !== false;
  const echo = h('input', { type: 'checkbox', id: 'recEcho' });
  echo.checked = opts.echo === true;
  const saveOpts = () => local.set('recOpts', { fromStart: fromStart.checked, countdown: countdown.checked, echo: echo.checked });
  fromStart.addEventListener('change', saveOpts);
  countdown.addEventListener('change', saveOpts);
  echo.addEventListener('change', saveOpts);

  const big = h('button', { type: 'button', class: 'rec-big', 'aria-label': 'Enregistrer' }, h('span', { class: 'rec-dot' }));
  const timer = h('div', { class: 'rec-time' }, '0:00');
  const status = h('p', { class: 'rec-status' }, 'Touche le bouton rouge pour rapper sur la prod.');
  const meter = h('div', { class: 'rec-meter' }, h('i'));
  const counter = h('div', { class: 'rec-count', hidden: true });
  const list = h('div', { class: 'take-list' });
  const lat = h('input', { type: 'range', id: 'recLatency', min: '-0.5', max: '0.5', step: '0.01' });
  lat.value = String(recLatency());
  const latVal = h('span', { class: 'mono' }, `${Math.round(recLatency() * 1000)} ms`);
  lat.addEventListener('input', () => { local.set('recLatency', Number(lat.value)); latVal.textContent = `${Math.round(Number(lat.value) * 1000)} ms`; });

  const ui = {
    update() {
      const st = rec.state;
      big.classList.toggle('live', st === 'rec');
      big.classList.toggle('busy', st === 'arming' || st === 'count' || st === 'saving');
      big.setAttribute('aria-label', st === 'rec' ? 'Arrêter et garder la prise' : 'Enregistrer');
      big.replaceChildren(st === 'rec' ? icon('stop') : h('span', { class: 'rec-dot' }));
      if (st === 'idle') { status.textContent = 'Touche le bouton rouge pour rapper sur la prod.'; timer.textContent = '0:00'; meter.firstChild.style.width = '0%'; counter.hidden = true; }
      if (st === 'rec') status.textContent = 'Ça enregistre… Touche ■ pour arrêter et garder la prise.';
      if (st === 'saving') status.textContent = 'J’enregistre la prise…';
      fromStart.disabled = countdown.disabled = echo.disabled = st !== 'idle';
    },
    say(t) { status.textContent = t; },
    level(p) { meter.firstChild.style.width = `${Math.min(100, Math.round(p * 140))}%`; meter.classList.toggle('hot', p > 0.95); },
    count(n) { counter.hidden = !n; counter.textContent = n ? String(n) : ''; if (n) status.textContent = 'Prépare-toi…'; },
    time(s) { timer.textContent = fmtDur(s); },
    async refresh() {
      const rows = (await recStore.all()).filter((r) => r.beatId === vid);
      list.replaceChildren(...(rows.length ? rows.map((r) => takeRow(r, ui.refresh)) : [h('p', { class: 'muted' }, 'Pas encore de prise sur cette prod.')]));
    },
  };
  big.addEventListener('click', () => {
    if (rec.state === 'idle') startRec(item, { fromStart: fromStart.checked, countdown: countdown.checked, echo: echo.checked }, ui);
    else stopRec(ui);
  });

  openDrawer('Rec sur la prod', [
    h('div', { class: 'rec-beat' }, h('b', {}, displayTitle(item.title || '')), h('span', {}, [r0?.bpm ? `${r0.bpm} BPM` : null, r0?.key].filter(Boolean).join(' · ') || 'Prod YouTube')),
    h('div', { class: 'rec-stage' }, counter, big, timer, meter, status),
    (() => {
      const bv = h('input', { type: 'range', id: 'recBeatVol', min: '0', max: '100', step: '1', 'aria-label': 'Volume de la prod' });
      bv.value = String(beatVol());
      const bvTxt = h('span', { class: 'mono' }, `${beatVol()} %`);
      bv.addEventListener('input', () => { local.set('recBeatVol', Number(bv.value)); bvTxt.textContent = `${bv.value} %`; if (take.id || rec.state === 'rec') ytSend('setVolume', [Number(bv.value)]); });
      return h('div', { class: 'take-vol beat-vol' }, h('span', {}, icon('play'), 'Prod'), bv, bvTxt);
    })(),
    h('div', { class: 'rec-opts' },
      h('label', { for: 'recFromStart' }, fromStart, 'Repartir du début de la prod'),
      h('label', { for: 'recCountdown' }, countdown, 'Décompte 3 s'),
      h('label', { for: 'recEcho', title: 'Seulement sans écouteurs : retire la prod du micro, mais abîme la voix' }, echo, 'Anti-écho (sans écouteurs)')),
    h('p', { class: 'hint' }, 'Mets des écouteurs : la voix est enregistrée brute, sans perte (WAV 24 bits), sans réduction de bruit. Sans écouteurs, le micro capte aussi la prod (l’option anti-écho l’enlève, mais abîme la voix). À la réécoute, ta voix repart calée sur la prod.'),
    h('div', { class: 'd-sec' }, h('h4', {}, 'Tes prises sur cette prod'), list),
    h('details', { class: 'rec-adv' }, h('summary', {}, 'Voix en avance ou en retard sur la prod ?'),
      h('div', { class: 'rec-lat' }, h('span', {}, 'Calage'), lat, latVal),
      h('p', { class: 'hint' }, 'Si ta voix tombe à côté du temps, décale-la ici (s’applique à la réécoute de toutes tes prises).')),
    h('button', { type: 'button', class: 'link', onclick: () => { closeDrawer(); showView('recs'); } }, 'Toutes mes recs →'),
  ]);
  drawerOnClose = () => { if (rec.state === 'rec') stopRec(null).then(() => renderRecs()); else if (rec.state !== 'idle') cancelRec(); };
  ui.update();
  ui.refresh();
}

async function renderRecs() {
  const box = $('#recsList');
  if (!box) return;
  const rows = await recStore.all();
  if (!rows.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon('mic')), h('h3', {}, 'Aucune rec pour l’instant'),
      h('p', {}, 'Lance une prod, touche « Rec » dans la barre du bas, et rappe dessus.'),
      h('button', { type: 'button', class: 'primary', onclick: () => showView('search') }, 'Trouver une prod')));
    return;
  }
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.beatId)) groups.set(r.beatId, []); groups.get(r.beatId).push(r); }
  box.replaceChildren(...[...groups.values()].map((g) => h('div', { class: 'rec-group' },
    h('div', { class: 'rec-group-head' }, h('b', {}, displayTitle(g[0].beatTitle || 'Prod')),
      h('button', { type: 'button', class: 'ghost', onclick: () => openStudio({ id: g[0].beatId, url: g[0].beatUrl, title: g[0].beatTitle }) }, icon('mic'), 'Nouvelle prise')),
    ...g.map((r) => takeRow(r, renderRecs)))));
}

let drawerOnClose = null; // nettoyage du panneau ouvert (ex. arrêter un enregistrement)
function runDrawerCleanup() { const f = drawerOnClose; drawerOnClose = null; try { f?.(); } catch (e) { console.error(e); } }
function openDrawer(title, nodes) {
  if (!$('#drawer').classList.contains('open')) sfxPlay('open', { big: true });
  runDrawerCleanup();
  delete $('#drawer').dataset.item;
  lastFocus = document.activeElement;
  $('#drawerTitle').textContent = title;
  $('#drawerBody').replaceChildren(...nodes.filter(Boolean));
  $('#drawerBody').scrollTop = 0;
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#scrim').classList.add('open');
  setTimeout(() => $('#drawerClose').focus(), 60);
}
function closeDrawer() {
  if ($('#drawer').classList.contains('open')) sfxPlay('close', { big: true });
  runDrawerCleanup();
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#scrim').classList.remove('open');
  lastFocus?.focus?.();
}
$('#drawerClose').addEventListener('click', closeDrawer);
$('#scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#drawer').classList.contains('open')) closeDrawer(); });

function verdictBox(L, unread) {
  const v = verdictCopy(L, unread);
  // Description cachée par YouTube : la voie officielle (clé YouTube gratuite) en un geste
  const fix = WEB && L.titleOnly && !ytKey()
    ? h('button', { type: 'button', class: 'ghost sm verdict-fix', onclick: () => { closeDrawer(); openKeySettings(); } }, 'Lire la description avec ma clé YouTube (gratuit)')
    : null;
  return h('div', { class: `verdict cat-${L.category}` }, h('span', { class: 'verdict-ico', 'aria-hidden': 'true' }, L.titleOnly ? '?' : CAT_ICON[L.category]), h('div', {}, h('b', {}, v.t), h('span', {}, v.s), fix));
}
function beatDetails(item, r, terms = []) {
  const L = r.license;
  const facts = [
    r.bpm ? h('span', { class: `fact mono${r.bpmTb ? ' tb' : ''}`, title: r.bpmTb ? `Trouvé : ${r.tbSrc}` : null }, `${r.bpm} BPM`, r.bpmTb ? h('small', {}, ` · ${r.tbSrc}`) : null) : null,
    r.key ? h('span', { class: `fact mono${r.keyTb ? ' tb' : ''}`, title: r.keyTb ? `Trouvé : ${r.tbSrc}` : null }, r.key, r.keyTb ? h('small', {}, ` · ${r.tbSrc}`) : null) : null,
    item.duration > 0 ? h('span', { class: 'fact mono' }, fmtTime(item.duration)) : null,
    L.creditRequired ? h('span', { class: 'fact' }, 'Crédit obligatoire') : null,
    ...(r.styles || []).map((s) => h('span', { class: 'fact' }, s.label)),
  ].filter(Boolean);
  return [
    facts.length ? h('div', { class: 'd-sec' }, h('h4', {}, 'La prod'), h('div', { class: 'facts' }, facts)) : null,
    h('div', { class: `d-sec cat-${L.category}` }, h('h4', {}, 'Pourquoi ce verdict'),
      h('ul', { class: 'reasons' }, L.reasons.map((x) => h('li', {}, x.text, x.quote ? h('q', {}, highlight(x.quote, terms)) : null)))),
    item.description ? h('div', { class: `d-sec cat-${L.category}` }, h('h4', {}, 'Description de la vidéo'), h('pre', { class: 'desc' }, highlight(item.description, terms))) : null,
  ];
}
function openBeat(item, plan) {
  const r = analyzed(item, plan);
  if (needsDesc(item)) pcAskDesc([item]);

  const saveBtn = h('button', { type: 'button', class: `ghost${isSaved(item.id) ? ' on' : ''}` }, icon('heart'), isSaved(item.id) ? 'Dans tes favoris' : 'Ajouter aux favoris');
  saveBtn.addEventListener('click', () => {
    const on = toggleSaved(item);
    saveBtn.classList.toggle('on', on);
    saveBtn.replaceChildren(icon('heart'), on ? 'Dans tes favoris' : 'Ajouter aux favoris');
  });
  const claude = sampleFn && item.description ? h('div', { class: 'claude-ask' }, 'Une tournure bizarre ? ', h('button', { type: 'button', class: 'link', onclick: (e) => askClaude(item, e.currentTarget.parentElement) }, 'Demander l’avis de Claude')) : null;
  openDrawer('Détails de la prod', [
    verdictBox(r.license, item.status === 'unread'),
    partialNote(item),
    h('div', {}, h('h3', { class: 'd-title' }, item.title), h('p', { class: 'd-meta' }, [item.views ? `${item.views} vues` : null, item.likeCount != null ? `${fmtViews(item.likeCount)} likes` : null, ratioOf(item) != null ? `ratio ${fmtPct(ratioOf(item))}` : null, item.age].filter(Boolean).join(' · ') || 'YouTube')),
    h('div', { class: 'd-actions' },
      WEB && ytIdOf(item) ? h('button', { type: 'button', class: 'primary', onclick: () => playItem(item) }, icon('play'), 'Écouter') : null,
      !WEB ? h('a', { class: 'primary', href: ytWatchUrl(item), target: '_blank', rel: 'noopener' }, icon('play'), 'Écouter sur YouTube') : null,
      saveBtn,
      WEB && ytIdOf(item) ? h('button', { type: 'button', class: 'ghost', onclick: () => openStudio(item) }, icon('mic'), 'Rec dessus') : null,
      WEB && ytIdOf(item) ? h('button', { type: 'button', class: 'ghost', onclick: () => sendToPc(item) }, icon('down'), 'Sur mon PC') : null,
      WEB && ytIdOf(item) && nativeYt.phone ? h('button', { type: 'button', class: 'ghost', onclick: () => phoneDownload(item) }, icon('phone'), phoneHas(ytIdOf(item)) ? 'Sur mon tel ✓' : 'Sur mon tel') : null,
      WEB && ytIdOf(item) ? h('button', { type: 'button', class: 'ghost tb-ghost', onclick: () => openBpmSheet(item) }, 'Trouver BPM et clé') : null,
      item.url ? h('button', { type: 'button', class: 'ghost', onclick: () => copyText(item.url) }, 'Copier le lien') : null),
    WEB ? h('a', { class: 'link d-yt', href: ytWatchUrl(item), target: '_blank', rel: 'noopener' }, 'Ouvrir sur YouTube', icon('ext')) : null,
    WEB ? h('a', { class: 'link d-yt', href: `https://tunebat.com/Search?q=${encodeURIComponent(`${beatName(item.title)} ${item.channel || ''}`.trim())}`, target: '_blank', rel: 'noopener' }, 'Vérifier sur Tunebat', icon('ext')) : null,
    WEB && tbFor(item.id)?.src === 'audio' ? h('p', { class: 'hint' }, `En bleu, trouvé à partir du son : ${bpmText(tbFor(item.id))}.`) : null,
    usedSection(item),
    ...beatDetails(item, r, findTerms()),
    claude,
  ]);
  $('#drawer').dataset.item = item.id; // pour l'actualiser quand un BPM / une clé arrive
}

// ---------------------------------------------------------------------------
// Parallel Search (connecteur) : page de résultats YouTube + pages vidéo

const SERVER = 'Parallel Search';
const SID = local.get('sid', null) || (() => { const s = `melofinds-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`; local.set('sid', s); return s; })();
let mcpPromise = null;
const getMcp = () => (mcpPromise ||= (window.claude?.use ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null)));

async function pcall(tool, input) {
  const mcp = await getMcp();
  if (!mcp) throw { code: 'not_granted' };
  const res = await mcp.callTool(SERVER, tool, { ...input, session_id: SID }, { cache: { staleTime: 6 * 3600e3, gcTime: 24 * 3600e3 } });
  const p = res?.payload;
  if (p && typeof p === 'object') return p;
  try { return JSON.parse((res?.content || []).find((b) => b.type === 'text')?.text || '{}'); } catch { return {}; }
}
const resultText = (r) => [...(r.excerpts || []), r.full_content || ''].join('\n');
const cleanTitle = cleanYtTitle;

// Page de résultats YouTube → vidéos (parseResultsPage : moteur)
// Page d'une playlist YouTube (version Claude) → vidéos, dans l'ordre
async function listPlaylistPage(listId) {
  let list = [];
  for (const host of ['www.youtube.com', 'm.youtube.com']) {
    const p = await pcall('web_fetch', { urls: [`https://${host}/playlist?list=${listId}`], objective: 'Lister toutes les vidéos de cette playlist, dans l’ordre : titre exact et lien de chacune.' });
    list = parsePlaylistPage((p.results || []).map(resultText).join('\n'));
    if (list.length) break;
  }
  return list;
}
async function listVideos(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%253D%253D`;
  const p = await pcall('web_fetch', { urls: [url], objective: 'Lister toutes les vidéos de la page de résultats : titre exact et lien de chacune.' });
  return parseResultsPage((p.results || []).map(resultText).join('\n'));
}
// Recherche web : vidéos YouTube avec un extrait de description
async function searchSnippets(queries, objective) {
  const p = await pcall('web_search', { objective, search_queries: queries.slice(0, 5) });
  return (p.results || []).map((r) => ({ id: youtubeId(r.url), title: cleanTitle(r.title), text: (r.excerpts || []).join('\n') })).filter((x) => x.id);
}

// Pages vidéo → description (cleanDescription / usefulDescription : moteur)
const useful = usefulDescription;

async function readPages(ids, host) {
  const urls = ids.map((id) => `https://${host}/watch?v=${id}`);
  const p = await pcall('web_fetch', { urls, objective: 'Texte complet de la description de la vidéo écrit par le producteur : licence, free for profit, limite de streams, Spotify, achat, crédit, BPM, tonalité.' });
  const out = new Map();
  for (const r of p.results || []) {
    const id = youtubeId(r.url);
    if (id) { const text = resultText(r); out.set(id, { title: cleanTitle(r.title), text, stats: parseWatchStats(text) }); }
  }
  return out;
}

async function pool(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  });
  await Promise.all(workers);
}
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

function errorKind(e) {
  switch (e?.code) {
    case 'server_not_connected': case 'server_not_found': case 'selection_required': return 'connect';
    case 'not_in_manifest': case 'approval_required': case 'consent_required': case 'blocked_by_policy': return 'denied';
    case 'needs_reauth': return 'reauth';
    case 'yt_nokey': return 'ytkey';
    case 'piped_down': return 'piped';
    case 'yt_key': return 'ytkey-bad';
    case 'yt_quota': return 'quota';
    case 'yt_disabled': return 'ytdisabled';
    case 'yt_referer': return 'ytreferer';
    case 'not_granted': case 'capability_disabled': case 'capability_removed': return 'unavailable';
    default: return null;
  }
}

// ---------------------------------------------------------------------------
// Version web : YouTube Data API v3 (clé gratuite de l'utilisateur, gardée dans
// ce navigateur). search.list → 50 vidéos par recherche, videos.list → la
// description COMPLÈTE de chaque vidéo (rien d'illisible).

const ytKey = () => String(local.get('ytKey', '') || '');
async function ytApi(path, params) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: ytKey() })) url.searchParams.set(k, v);
  let res;
  try { res = await fetch(url); } catch { throw { code: 'yt_network', message: 'Pas de connexion à YouTube.' }; }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body;
  const err = body?.error || {};
  const reason = `${err.errors?.[0]?.reason || ''} ${err.status || ''} ${(err.details || []).map((d) => d.reason || '').join(' ')}`;
  const msg = String(err.message || res.statusText || '');
  let code = 'yt_error';
  if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/i.test(reason)) code = 'yt_quota';
  else if (/REFERER|referer/i.test(`${reason} ${msg}`)) code = 'yt_referer';
  else if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(`${reason} ${msg}`)) code = 'yt_disabled';
  else if (/keyInvalid|API_KEY_INVALID|API key not valid|badRequest/i.test(`${reason} ${msg}`)) code = 'yt_key';
  throw { code, message: msg };
}
function decodeHtml(s) { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; }
function fmtViews(n) {
  n = Number(n);
  if (!Number.isFinite(n)) return null;
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '').replace('.', ',')} k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(/\.0$/, '').replace('.', ',')} M`;
}
function applyStats(item, st) {
  if (!st) return;
  if (st.likes != null && st.likes >= 0) item.likeCount = st.likes;
  if (st.views != null && st.views > 0) { item.viewCount = st.views; item.views = fmtViews(st.views); }
}
const ratioOf = (item) => likeRatio(item?.likeCount, item?.viewCount ?? parseCount(item?.views));
const fmtPct = (x) => `${x >= 10 ? Math.round(x) : x.toFixed(1).replace('.', ',')} %`;
function ageFrom(iso) {
  const t = Date.parse(iso || '');
  if (!t) return null;
  const d = Math.max(0, Math.floor((Date.now() - t) / 864e5));
  if (d < 1) return 'aujourd’hui';
  if (d < 7) return `il y a ${d} j`;
  if (d < 31) return `il y a ${Math.floor(d / 7)} sem.`;
  if (d < 365) return `il y a ${Math.floor(d / 30.4)} mois`;
  const y = Math.floor(d / 365);
  return `il y a ${y} an${y > 1 ? 's' : ''}`;
}

// « PT2M20S » → 140 (secondes)
function isoDuration(s) {
  const m = String(s || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}
// « 2:20 », « 2m20 », « 140 » (secondes si > 10, sinon minutes) → secondes
function parseMinDur(text) {
  const t = String(text || '').trim().toLowerCase().replace(',', '.');
  let m = t.match(/^(\d{1,2})\s*[:mh']\s*(\d{1,2})?\s*s?$/);
  if (m) return Math.min(3600, +m[1] * 60 + (+m[2] || 0));
  m = t.match(/^(\d+(?:\.\d+)?)$/);
  if (m) { const v = +m[1]; return Math.round(v > 10 ? v : v * 60); }
  return null;
}

async function webSearch(queries, add, before) {
  // Sans clé : Piped. Avec une clé YouTube : l'API officielle (description complète + likes).
  if (!ytKey()) return pipedSearch(queries, add, before);
  let doneQ = 0;
  let failures = 0;
  let firstErr = null;
  await pool(queries, 4, async (q) => {
    try {
      const b = await ytApi('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '50', q });
      for (const it of b.items || []) {
        if (!it.id?.videoId) continue;
        add({ id: it.id.videoId, title: decodeHtml(it.snippet?.title || '') }, q);
        const cur = session.items.get(it.id.videoId);
        if (cur && /^UC[\w-]{22}$/.test(it.snippet?.channelId || '')) { cur.channelId = it.snippet.channelId; cur.channel ||= String(it.snippet.channelTitle || '').slice(0, 80); }
      }
    } catch (e) { if (errorKind(e)) throw e; failures++; firstErr ||= e; }
    doneQ++;
    setStatus(`Je cherche sur YouTube… ${session.items.size - before} vidéos trouvées`, 0.08 + 0.3 * (doneQ / queries.length));
  });
  const pending = [...session.items.values()].filter((i) => i.status === 'pending').slice(0, LIMITS().read);
  if (!pending.length) {
    if (failures === queries.length && firstErr) throw firstErr;
    setStatus('Aucune nouvelle vidéo pour ces recherches. Essaie d’autres mots.', 1, true);
    return false;
  }
  await apiReadPending(pending);
  return true;
}

// Descriptions complètes, vues, likes, durée et chaîne (API YouTube, 1 unité pour 50 vidéos)
// ---------------------------------------------------------------------------
// Descriptions que YouTube cache à l'app (mode sans clé, chaîne d'un beatmaker, quota…) :
// Melofinds PC (3.18+) les lit depuis ta connexion et les renvoie. Le verdict se met à jour.
const needsDesc = (item) => !!item && (item.partial || item.status === 'unread' || !String(item.description || '').trim());
const pcDescAsked = new Map();
const pcDescCache = new Map();  // descriptions déjà lues par le PC (réutilisées en mode chaîne, favoris…)
function applyPcDesc(it, id) {
  const desc = pcDescCache.get(id);
  if (!it || desc == null || !needsDesc(it)) return false;
  it.description = desc;
  it.partial = false;
  it.status = 'done';
  it.byPc = true;
  return true;
}
async function pcAskDesc(items) {
  // 1. clé du site (web et APK)  2. le téléphone lui-même (APK)  3. le PC
  if (SITE_YT_KEY) await siteAskDesc(items);
  if (nativeYt.desc) await nativeAskDesc(items);
  if (!WEB || !pc.info || !pcCode()) return 0;
  const now = Date.now();
  if (items.some((i) => applyPcDesc(i, ytIdOf(i) || i.id))) { renderResults(); saveSession(); }
  const ids = [...new Set(items.filter(needsDesc).map((i) => ytIdOf(i) || i.id))]
    .filter((id) => /^[\w-]{11}$/.test(id) && !(now - (pcDescAsked.get(id) || 0) < 10 * 60e3)).slice(0, 60);
  if (!ids.length) return 0;
  ids.forEach((id) => pcDescAsked.set(id, now));
  try { await ntfyPublish({ cmd: 'desc', v: ids }); } catch { ids.forEach((id) => pcDescAsked.delete(id)); return 0; }
  listenPc();
  return ids.length;
}
async function pcFillDescriptions(items) {
  const n = await pcAskDesc(items);
  if (n && pcOn()) setStatus(`${n} description${n > 1 ? 's' : ''} cachée${n > 1 ? 's' : ''} par YouTube : ton PC les lit…`, 1, true);
}
async function onPcDesc(d) {
  const url = pcAttachment(d);
  if (!url) return;
  let body;
  try { const res = await pcGet(url); if (!res.ok) return; body = await res.json(); } catch { return; }
  const found = body && typeof body.d === 'object' ? body.d : {};
  const n = applyDescFound(found);
  if (n) setStatus(`Ton PC a lu ${n} description${n > 1 ? 's' : ''} : licences vérifiées`, 1, true);
}
// Descriptions complètes reçues (PC ou appli Android) → verdicts, BPM et clé mis à jour
function applyDescFound(found) {
  let n = 0;
  for (const [id, raw] of Object.entries(found || {})) {
    if (!/^[\w-]{11}$/.test(id) || typeof raw !== 'string') continue;
    pcDescCache.set(id, raw.slice(0, DESC_MAX));
    for (const it of [session?.items?.get(id), state.beats.find((b) => b.id === id), pc.queue[id]?.it]) if (applyPcDesc(it, id)) n++;
  }
  if (!n) return 0;
  persist.save('beats');
  savePc();
  saveSession();
  renderResults();
  if ($('#view-saved')?.classList.contains('active')) renderSavedProds();
  const open = $('#drawer').classList.contains('open') && $('#drawer').dataset.item;
  if (open && found[open]) {
    const it = session?.items?.get(open) || state.beats.find((b) => b.id === open) || (pc.queue[open]?.it ? pc.queue[open].it : null);
    if (it) openBeat(it, session?.plan || null);
  }
  return n;
}
// Appli Android : le téléphone lit lui-même les descriptions complètes sur YouTube (comme le
// PC), sans attendre le PC. Ce qui reste illisible part ensuite au PC s'il est là.
// Clé YouTube DU SITE (API officielle, gratuite) : créée une fois par le propriétaire,
// réservée à l'adresse du site (kimany91.github.io) dans Google Cloud, donc inutilisable
// ailleurs. Seulement pour lire les descriptions : 1 unité pour 50 vidéos (10 000 / jour
// gratuites). Personne n'a de clé à taper. Vide tant qu'elle n'est pas créée.
const SITE_YT_KEY = '';
const siteDescAsked = new Map();
async function siteAskDesc(items) {
  if (!WEB || !SITE_YT_KEY) return 0;
  const now = Date.now();
  const ids = [...new Set(items.filter(needsDesc).map((i) => ytIdOf(i) || i.id))]
    .filter((id) => /^[\w-]{11}$/.test(id) && !(now - (siteDescAsked.get(id) || 0) < 10 * 60e3)).slice(0, 200);
  if (!ids.length) return 0;
  ids.forEach((id) => siteDescAsked.set(id, now));
  const found = {};
  await pool(chunk(ids, 50), 2, async (batch) => {
    try {
      const u = `https://www.googleapis.com/youtube/v3/videos?part=snippet&fields=items(id,snippet/description)&id=${batch.join(',')}&key=${SITE_YT_KEY}`;
      const res = await fetch(u);
      if (!res.ok) return;
      for (const it of (await res.json())?.items || []) {
        if (/^[\w-]{11}$/.test(it?.id) && typeof it?.snippet?.description === 'string') found[it.id] = it.snippet.description.slice(0, DESC_MAX);
      }
    } catch { /* réseau : le téléphone ou le PC prennent le relais */ }
  });
  const n = applyDescFound(found);
  if (n) setStatus(`${n} description${n > 1 ? 's' : ''} lue${n > 1 ? 's' : ''} en entier : licences, BPM et clés vérifiés`, 1, true);
  return n;
}
const nativeDescAsked = new Map();
async function nativeAskDesc(items) {
  if (!nativeYt.desc) return 0;
  const now = Date.now();
  const ids = [...new Set(items.filter(needsDesc).map((i) => ytIdOf(i) || i.id))]
    .filter((id) => /^[\w-]{11}$/.test(id) && !(now - (nativeDescAsked.get(id) || 0) < 10 * 60e3)).slice(0, 60);
  if (!ids.length) return 0;
  ids.forEach((id) => nativeDescAsked.set(id, now));
  let found = {};
  try { found = (await mfn().ytDescriptions({ ids }))?.d || {}; } catch { return 0; }
  const n = applyDescFound(found);
  if (n) setStatus(`${n} description${n > 1 ? 's' : ''} lue${n > 1 ? 's' : ''} en entier : licences, BPM et clés vérifiés`, 1, true);
  return n;
}

async function apiReadPending(pending) {
  let read = 0;
  const total = pending.length;
  const progress = () => setStatus(`${total} vidéos trouvées · je lis les descriptions (${read}/${total})`, 0.4 + 0.6 * (read / total));
  progress();
  await pool(chunk(pending, 50), 4, async (batch) => {
    let found = new Map();
    try {
      const b = await ytApi('videos', { part: 'snippet,statistics,contentDetails', id: batch.map((i) => i.id).join(','), maxResults: '50' });
      found = new Map((b.items || []).map((v) => [v.id, v]));
    } catch (e) { if (errorKind(e)) throw e; }
    for (const item of batch) {
      const v = found.get(item.id);
      if (v) {
        item.title = v.snippet?.title || item.title;
        item.description = String(v.snippet?.description || '').slice(0, DESC_MAX);
        applyStats(item, { views: parseCount(v.statistics?.viewCount), likes: parseCount(v.statistics?.likeCount) });
        item.age = ageFrom(v.snippet?.publishedAt);
        const ts = Date.parse(v.snippet?.publishedAt || '');
        if (ts > 0) item.ts = ts;
        const dur = isoDuration(v.contentDetails?.duration);
        if (dur > 0) item.duration = dur;
        if (v.snippet?.channelTitle) item.channel = String(v.snippet.channelTitle).slice(0, 80);
        if (/^UC[\w-]{22}$/.test(v.snippet?.channelId || '')) item.channelId = v.snippet.channelId;
        item.status = 'done';
      } else item.status = 'unread';
      read++;
    }
    progress();
    renderResults();
  });
  await apiAvatars(pending);
  pcFillDescriptions(pending);
}

// Logos des chaînes (API : channels, 1 unité pour 50 chaînes), gardés dans ce navigateur
const chanAv = local.get('chanAv', {}) || {};
async function apiAvatars(items) {
  const ids = [...new Set(items.map((i) => i.channelId).filter((x) => x && !chanAv[x]))].slice(0, 100);
  for (const batch of chunk(ids, 50)) {
    try {
      const b = await ytApi('channels', { part: 'snippet', id: batch.join(','), maxResults: '50' });
      for (const c of b.items || []) {
        const u = c.snippet?.thumbnails?.default?.url || c.snippet?.thumbnails?.medium?.url;
        if (u) chanAv[c.id] = u;
      }
    } catch { /* sans logo : l'initiale */ }
  }
  const keys = Object.keys(chanAv);
  if (keys.length > 600) keys.slice(0, keys.length - 600).forEach((k) => delete chanAv[k]);
  local.set('chanAv', chanAv);
  for (const i of items) if (i.channelId && chanAv[i.channelId] && !i.channelAvatar) i.channelAvatar = chanAv[i.channelId];
  renderResults();
}

// ---------------------------------------------------------------------------
// Sans clé : Piped (https://docs.piped.video), un miroir libre de YouTube qui
// autorise les sites web à l'interroger. Plusieurs serveurs publics : on garde
// le dernier qui a marché, et on passe au suivant si l'un tombe.
// En octobre 2026, la recherche marche (titre, vues, date, début de description) ;
// la description complète (/streams) est souvent bloquée par YouTube : on la
// tente quand même et on s'arrête vite si elle ne passe pas.

const PIPED_DEFAULT = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.nosebs.ru',
  'https://api.piped.yt',
  'https://pipedapi.drgns.space',
  'https://pipedapi.owo.si',
  'https://piped-api.codespace.cz',
  'https://pipedapi.darkness.services',
  'https://pipedapi.orangenet.cc',
  'https://piped-api.privacy.com.de',
  'https://pipedapi-libre.kavin.rocks',
];
const PIPED_LIST_URL = 'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md';

async function fetchJson(url, ms = 7000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw { code: 'http', status: res.status };
    const body = await res.json();
    if (body && typeof body === 'object' && body.error) throw { code: 'piped_error', message: String(body.message || body.error) };
    return body;
  } finally { clearTimeout(timer); }
}

// Liste des serveurs : la liste officielle (mise à jour 1 fois par jour) + nos valeurs par défaut.
let pipedListPromise = null;
async function pipedInstances() {
  const list = await (pipedListPromise ||= (async () => {
    const cached = local.get('pipedList', null);
    let list = PIPED_DEFAULT.slice();
    if (cached?.at && Date.now() - cached.at < 864e5 && Array.isArray(cached.list)) list = [...cached.list, ...list];
    else {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const md = await fetch(PIPED_LIST_URL, { signal: ctrl.signal }).then((r) => (r.ok ? r.text() : ''));
        clearTimeout(timer);
        const found = [...md.matchAll(/\|\s*(https:\/\/[a-z0-9.-]+)\s*\|/gi)].map((m) => m[1].replace(/\/$/, ''));
        if (found.length) { local.set('pipedList', { at: Date.now(), list: found }); list = [...found, ...list]; }
      } catch { /* liste par défaut */ }
    }
    return [...new Set(list)];
  })());
  // Ordre recalculé à chaque appel : le dernier serveur qui a marché d'abord,
  // ceux tombés en panne il y a moins de 30 min en dernier.
  const good = local.get('pipedGood', null);
  const bad = local.get('pipedBad', {}) || {};
  const down = (a) => ((bad[a] || 0) > Date.now() - 18e5 ? 1 : 0);
  return [...new Set([good, ...list].filter(Boolean))].sort((a, b) => (a === good ? -1 : b === good ? 1 : 0) || down(a) - down(b));
}
function markPiped(api, ok) {
  if (ok) { local.set('pipedGood', api); return; }
  const bad = local.get('pipedBad', {});
  bad[api] = Date.now();
  local.set('pipedBad', bad);
  if (local.get('pipedGood', null) === api) local.set('pipedGood', null);
}

// Appelle le premier serveur qui répond (en commençant par celui qui a marché). Un serveur
// muet n'est pas attendu : le suivant part au bout de 2,5 s, et la première bonne réponse gagne.
// `good` dit si la réponse est utilisable : certains serveurs bloqués par YouTube répondent
// « 0 résultat » au lieu d'une erreur, on passe alors au suivant.
async function pipedGet(path, { stick = true, only = null, good = null } = {}) {
  const list = (only ? [only] : await pipedInstances()).slice(0, 10);
  return new Promise((resolve, reject) => {
    let next = 0, left = list.length, over = false, timer = 0, empty = null, empties = 0, lastErr = null;
    const bad = [];
    const end = (fn, v) => { over = true; clearTimeout(timer); fn(v); };
    const launch = () => {
      clearTimeout(timer);
      if (over || next >= list.length) return;
      const api = list[next++];
      if (next < list.length) timer = setTimeout(launch, 2500);
      fetchJson(`${api}${path}`).then((body) => {
        if (over) return;
        if (good && !good(body)) { empty ||= { body, api }; empties++; throw { message: 'réponse vide' }; }
        // en panne seulement si un autre a répondu : sans réseau, aucun serveur n'est en faute
        if (stick) { bad.forEach((x) => markPiped(x, false)); markPiped(api, true); }
        end(resolve, { body, api });
      }).catch((e) => {
        if (over) return;
        lastErr = e; bad.push(api); left--;
        if (!left || empties >= 4) {
          // plusieurs serveurs d'accord : il n'y a vraiment rien
          if (empties >= 2) end(resolve, empty);
          else end(reject, { code: 'piped_down', message: String(lastErr?.message || lastErr?.status || 'aucun serveur ne répond') });
        } else launch();
      });
    };
    launch();
  });
}
const pipedHasVideos = (body) => (body?.items || []).some((it) => pipedId(it));

function enAgeToFr(s) {
  const m = String(s || '').match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return null;
  const n = Number(m[1]);
  const u = { second: 's', minute: 'min', hour: 'h', day: 'j', week: 'sem.', month: 'mois', year: n > 1 ? 'ans' : 'an' }[m[2].toLowerCase()];
  return `il y a ${n} ${u}`;
}
const pipedId = (it) => (String(it?.url || '').match(/[?&]v=([\w-]{11})/) || [])[1] || null;
const htmlToText = (html) => {
  const d = document.createElement('div');
  d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n');
  return d.textContent || '';
};

// Chaîne d'une vidéo Piped (nom, identifiant, logo) et date de mise en ligne
function pipedChannelInfo(cur, it) {
  if (it.uploaderName) cur.channel = String(it.uploaderName).slice(0, 80);
  const cid = (String(it.uploaderUrl || '').match(/\/channel\/(UC[\w-]{22})/) || [])[1];
  if (cid) cur.channelId = cid;
  if (/^https:\/\//.test(it.uploaderAvatar || '')) cur.channelAvatar = String(it.uploaderAvatar);
  if (it.uploaded > 0) cur.ts = it.uploaded;
}

// L'appli Android cherche aussi elle-même sur YouTube (sans serveur entre les deux)
const nativeSearchOk = () => isNative() && nativeYt.used;
async function nativeSearch(q) {
  const res = await withTimeout(mfn().usedBySearch({ queries: [q], sc: false }), 20000);
  return (res?.items || []).filter((v) => v.service === 'yt' && /^[\w-]{11}$/.test(v.id || ''));
}
function nativeAdd(list, q, add) {
  for (const v of list) {
    if (v.duration > 0 && v.duration < 61) continue;  // shorts
    add({ id: v.id, title: v.title || '', views: v.views > 0 ? v.views : null }, q);
    const cur = session.items.get(v.id);
    if (!cur) continue;
    if (v.duration > 0) cur.duration ||= v.duration;
    if (v.uploader) cur.channel ||= String(v.uploader).slice(0, 80);
    cur.channelId ||= (String(v.uploaderUrl || '').match(/\/channel\/(UC[\w-]{22})/) || [])[1];
  }
}
async function pipedSearch(queries, add, before) {
  let doneQ = 0;
  let firstErr = null;
  const pages = device === 'mobile' ? 1 : 2;
  const mine = session;
  if (isNative() && !nativeYt.checked) await withTimeout(nativeReady, 4000).catch(() => {});
  const viaPiped = async (q) => {
    let { body, api } = await pipedGet(`/search?q=${encodeURIComponent(q)}&filter=videos`, { good: pipedHasVideos });
    let n = 0;
    for (let p = 0; p < pages && body && session === mine; p++) {
      for (const it of body.items || []) {
        const id = pipedId(it);
        if (!id || it.type !== 'stream' || it.isShort) continue;
        n++;
        add({ id, title: it.title || '', views: it.views }, q, it.shortDescription || '');
        const cur = session.items.get(id);
        if (cur && it.duration > 0) cur.duration = it.duration;
        if (cur) pipedChannelInfo(cur, it);
        if (cur && cur.status === 'pending') {
          if (it.views >= 0) { cur.viewCount = it.views; cur.views = fmtViews(it.views); }
          if (it.uploaded > 0) cur.age = ageFrom(new Date(it.uploaded).toISOString());
          else if (it.uploadedDate) cur.age = enAgeToFr(it.uploadedDate);
        }
      }
      if (p + 1 < pages && body.nextpage) {
        try { body = (await fetchJson(`${api}/nextpage/search?nextpage=${encodeURIComponent(body.nextpage)}&q=${encodeURIComponent(q)}&filter=videos`)); } catch { body = null; }
      } else body = null;
    }
    return n;
  };
  // une recherche : les serveurs et (dans l'appli) le téléphone en même temps ; un seul suffit
  const one = async (q) => {
    const srv = viaPiped(q);
    if (!nativeSearchOk()) return srv;
    srv.catch(() => {});
    let n = 0, err = null;
    try { const got = await nativeSearch(q); nativeAdd(got, q, add); n = got.length; } catch (e) { err = e; }
    // le téléphone a trouvé : les serveurs n'ont plus que 4 s pour compléter (dates, descriptions)
    try { n += n >= 5 ? await withTimeout(srv, 4000) : await srv; } catch (e) { if (!n) throw err && !e?.code ? err : e; }
    return n;
  };
  const answered = new Set();
  const t0 = Date.now();
  const round = (list, count) => pool(list, 3, async (q) => {
    try { await one(q); answered.add(q); } catch (e) { firstErr ||= e; }
    if (count) doneQ++;
    setStatus(`Je cherche sur YouTube… ${session.items.size - before} vidéos trouvées`, 0.08 + 0.3 * (doneQ / queries.length));
  });
  await round(queries, true);
  // celles qui n'ont pas eu de réponse repartent une fois (le bon serveur est connu maintenant) :
  // sinon il ne resterait que les sons voisins, pas l'artiste demandé
  const lost = () => queries.filter((q) => !answered.has(q));
  if (lost().length && (answered.size || Date.now() - t0 < 15000)) { setStatus('Un serveur n’a pas répondu, je réessaie…', 0.38); await round(lost(), false); }
  const failures = lost().length;
  // jamais comptées comme faites : « Plus de résultats » et « Réessayer » les relancent
  session.done = session.done.filter((q) => answered.has(q) || !queries.includes(q));
  session.lost = failures;
  const pending = [...session.items.values()].filter((i) => i.status === 'pending').slice(0, LIMITS().read);
  if (!pending.length) {
    if (failures === queries.length && firstErr) throw firstErr;
    if (!session.items.size) { session.lost = 0; setStatus(null); showNotice('empty'); return false; }
    setStatus('Aucune nouvelle vidéo pour ces recherches. Essaie d’autres mots.', 1, true);
    return false;
  }

  await pipedReadPending(pending);
  return true;
}

// Description complète + likes : on essaie, et on abandonne vite si YouTube bloque.
async function pipedReadPending(pending) {
  let read = 0;
  const total = pending.length;
  const progress = () => setStatus(`${total} vidéos trouvées · je lis les descriptions (${read}/${total})`, 0.4 + 0.6 * (read / total));
  progress();
  const useShort = (item) => {
    const short = String(item.snippet || '').replace(/\s*\.\.\.\s*$/, '');
    item.description = short;
    item.partial = true;
    item.status = 'done';
  };
  const streamsOk = local.get('pipedStreamsOk', null);
  let streamsWork = streamsOk && Date.now() - streamsOk.at < 36e5 ? streamsOk.ok : null;
  let fails = 0;
  await pool(pending, 4, async (item) => {
    if (streamsWork !== false) {
      try {
        const { body } = await pipedGet(`/streams/${item.id}`, { stick: false, only: local.get('pipedGood', null) || undefined });
        streamsWork = true;
        item.description = htmlToText(body.description).slice(0, DESC_MAX);
        item.partial = false;
        item.status = 'done';
        if (body.title) item.title = body.title;
        applyStats(item, { views: body.views, likes: body.likes >= 0 ? body.likes : null });
      } catch {
        fails++;
        if (fails >= 3 && streamsWork !== true) streamsWork = false;
        useShort(item);
      }
    } else useShort(item);
    read++;
    if (read % 6 === 0 || read === total) { progress(); renderResults(); }
  });
  if (streamsWork != null) local.set('pipedStreamsOk', { at: Date.now(), ok: streamsWork });
  session.partialMode = streamsWork === false;
  pcFillDescriptions(pending);
}


// ---------------------------------------------------------------------------
// Mode chaîne : un appui sur le logo du beatmaker affiche toutes ses vidéos (licences
// vérifiées, mêmes filtres et tris). API YouTube : liste des mises en ligne (1 unité par
// 50 vidéos). Sans clé : la page de la chaîne sur Piped. « Plus de résultats » = la suite.

async function channelFetch(add, before) {
  const ch = session.channel;
  if (ch.kind === 'playlist') return playlistFetch(add);
  if (ch.kind === 'video') return videoFetch(add);
  setStatus(`Je récupère les vidéos de ${ch.name || 'la chaîne'}…`, 0.08);
  if (!ch.id) await resolveChannelId(ch);
  if (!ch.id) throw { code: 'channel', message: 'chaîne introuvable' };
  const found = [];
  if (ytKey()) {
    if (!ch.uploads) {
      const b = await ytApi('channels', { part: 'snippet,contentDetails', id: ch.id });
      const c = b.items?.[0];
      ch.uploads = c?.contentDetails?.relatedPlaylists?.uploads || `UU${ch.id.slice(2)}`;
      ch.name ||= String(c?.snippet?.title || '').slice(0, 80);
      ch.avatar ||= c?.snippet?.thumbnails?.default?.url || '';
    }
    for (let p = 0; p < 2 && !ch.end; p++) {
      const b = await ytApi('playlistItems', { part: 'snippet', playlistId: ch.uploads, maxResults: '50', ...(ch.next ? { pageToken: ch.next } : {}) });
      ch.next = b.nextPageToken || null;
      ch.end = !ch.next;
      for (const it of b.items || []) {
        const id = it.snippet?.resourceId?.videoId;
        if (/^[\w-]{11}$/.test(id || '')) found.push({ id, title: decodeHtml(it.snippet?.title || '') });
      }
    }
  } else {
    for (let p = 0; p < 2 && !ch.end; p++) {
      const path = ch.next ? `/nextpage/channel/${ch.id}?nextpage=${encodeURIComponent(ch.next)}` : `/channel/${ch.id}`;
      const { body } = await pipedGet(path);
      ch.next = body.nextpage || null;
      ch.end = !ch.next;
      ch.name ||= String(body.name || '').slice(0, 80);
      if (/^https:\/\//.test(body.avatarUrl || '')) ch.avatar ||= body.avatarUrl;
      for (const it of body.relatedStreams || []) {
        const id = pipedId(it);
        if (!id || it.isShort || (it.type && it.type !== 'stream')) continue;
        found.push({ id, title: it.title || '', views: it.views, raw: it });
      }
    }
  }
  for (const v of found) {
    add({ id: v.id, title: v.title, views: v.views }, `chaine:${ch.id}`, v.raw?.shortDescription || '');
    const cur = session.items.get(v.id);
    if (!cur) continue;
    if (v.raw) {
      pipedChannelInfo(cur, v.raw);
      if (v.raw.duration > 0) cur.duration = v.raw.duration;
      if (cur.status === 'pending' && v.raw.uploaded > 0) cur.age = ageFrom(new Date(v.raw.uploaded).toISOString());
    }
    cur.channel ||= ch.name;
    cur.channelId ||= ch.id;
    if (ch.avatar) cur.channelAvatar ||= ch.avatar;
  }
  renderChannelBar();
  const pending = [...session.items.values()].filter((i) => i.status === 'pending');
  if (!pending.length) {
    setStatus(ch.end ? 'Toutes les vidéos de la chaîne sont là.' : 'Aucune nouvelle vidéo.', 1, true);
    return false;
  }
  if (ytKey()) await apiReadPending(pending); else await pipedReadPending(pending);
  return true;
}

// Prod sans identifiant de chaîne (ancienne recherche) : on la retrouve par son nom
async function resolveChannelId(ch) {
  try {
    if (ytKey()) {
      const b = await ytApi('search', { part: 'snippet', type: 'channel', maxResults: '1', q: ch.name });
      ch.id = b.items?.[0]?.snippet?.channelId || b.items?.[0]?.id?.channelId || '';
    } else {
      const { body } = await pipedGet(`/search?q=${encodeURIComponent(ch.name)}&filter=channels`);
      const c = (body.items || []).find((x) => x.type === 'channel');
      ch.id = (String(c?.url || '').match(/\/channel\/(UC[\w-]{22})/) || [])[1] || '';
      if (/^https:\/\//.test(c?.thumbnail || '')) ch.avatar ||= c.thumbnail;
    }
  } catch { ch.id = ''; }
}

let beforeChannel = null; // la recherche d'avant, pour « Quitter la chaîne »
function openChannel(item) {
  const ch = { id: item.channelId || '', name: item.channel || '', avatar: item.channelAvatar || '' };
  if (!ch.id && !ch.name) { toast('Chaîne inconnue pour cette prod'); return; }
  if (!WEB) { window.open(ch.id ? `https://www.youtube.com/channel/${ch.id}/videos` : ytSearchUrl(ch.name), '_blank', 'noopener'); return; }
  if (searching) { toast('Attends la fin de la recherche en cours'); return; }
  if (!session?.channel) beforeChannel = session ? { session, sort: $('#sort').value } : null;
  session = { prompt: ch.name, plan: buildPlan(`${ch.name} type beat`, { licenses: searchPrefs.licenses, device, depth: 'rapide' }),
    done: [], items: new Map(), at: new Date().toISOString(), channel: ch };
  rendered = new Set();
  $('#grid').replaceChildren();
  $('#sort').value = 'recent';
  $('#findInput').value = '';
  showView('search');
  closeDrawer();
  renderChannelBar();
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  runSearch(true);
}
// Playlist collée dans la recherche (même non répertoriée) : toutes ses vidéos, vérifiées
// comme une recherche. Avec ta clé YouTube : l'API (playlistItems) ; dans l'appli Android :
// le téléphone la lit (NewPipe) ; sinon Piped ; version Claude : la page de la playlist.
// Lien d'une prod collé dans la recherche : la prod seule, vérifiée comme les autres, et sa
// fiche s'ouvre toute seule.
function openVideoLink(id) {
  if (searching) { toast('Attends la fin de la recherche en cours'); return; }
  if (!session?.channel) beforeChannel = session ? { session, sort: $('#sort').value } : null;
  session = { prompt: `prod ${id}`, plan: buildPlan('type beat', { licenses: searchPrefs.licenses, device, depth: 'rapide' }),
    done: [], items: new Map(), at: new Date().toISOString(), channel: { kind: 'video', id, name: '', owner: '' } };
  rendered = new Set();
  $('#grid').replaceChildren();
  showView('search');
  closeDrawer();
  renderChannelBar();
  runSearch(true);
}
async function videoFetch(add) {
  const ch = session.channel;
  if (ch.end) return false;
  ch.end = true;
  setStatus('Je récupère la prod…', 0.1);
  const watch = `https://www.youtube.com/watch?v=${ch.id}`;
  let meta = null;
  for (const u of [`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, `https://noembed.com/embed?url=${encodeURIComponent(watch)}`]) {
    try {
      const r = await fetch(u);
      if (r.ok) { const j = await r.json(); if (j && typeof j.title === 'string' && j.title) { meta = j; break; } }
    } catch { /* l'autre source, ou la lecture de la description */ }
  }
  add({ id: ch.id, title: String(meta?.title || '').slice(0, 200) }, `video:${ch.id}`, '');
  const cur = session.items.get(ch.id);
  if (cur && meta?.author_name) cur.channel ||= String(meta.author_name).slice(0, 80);
  const pending = [...session.items.values()].filter((i) => i.status === 'pending');
  if (pending.length) {
    if (ytKey()) await apiReadPending(pending);
    else if (nativeYt.desc) await nativeReadPending(pending);
    else await pipedReadPending(pending);
  }
  ch.name = cur?.title || 'Prod';
  ch.owner = cur?.channel || '';
  renderChannelBar();
  if (cur) setTimeout(() => openBeat(cur, session.plan), 0);
  return true;
}
function openPlaylist(listId) {
  if (searching) { toast('Attends la fin de la recherche en cours'); return; }
  if (!session?.channel) beforeChannel = session ? { session, sort: $('#sort').value } : null;
  const ch = { kind: 'playlist', id: listId, name: '', owner: '', avatar: '' };
  $('#sort').value = 'ajout';
  session = { prompt: `playlist ${listId}`, plan: buildPlan('type beat', { licenses: searchPrefs.licenses, device, depth: 'rapide' }),
    done: [], items: new Map(), at: new Date().toISOString(), channel: ch };
  rendered = new Set();
  $('#grid').replaceChildren();
  showView('search');
  closeDrawer();
  renderChannelBar();
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  runSearch(true);
}
async function playlistFetch(add) {
  const ch = session.channel;
  setStatus('Je récupère les vidéos de la playlist…', 0.08);
  const found = [];
  let err = null;
  if (ytKey()) {
    try {
      if (!ch.name) {
        const b = await ytApi('playlists', { part: 'snippet', id: ch.id });
        const sn = b.items?.[0]?.snippet;
        ch.name = String(sn?.title || '').slice(0, 120);
        ch.owner = String(sn?.channelTitle || '').slice(0, 80);
      }
      for (let p = 0; p < 10 && !ch.end; p++) {
        const b = await ytApi('playlistItems', { part: 'snippet', playlistId: ch.id, maxResults: '50', ...(ch.next ? { pageToken: ch.next } : {}) });
        ch.next = b.nextPageToken || null;
        ch.end = !ch.next;
        for (const it of b.items || []) {
          const id = it.snippet?.resourceId?.videoId;
          const title = decodeHtml(it.snippet?.title || '');
          const added = Date.parse(it.snippet?.publishedAt || '') || 0;  // date d'ajout à la playlist
          if (/^[\w-]{11}$/.test(id || '') && !/^(?:private|deleted) video$/i.test(title)) found.push({ id, title, added, channel: it.snippet?.videoOwnerChannelTitle, channelId: it.snippet?.videoOwnerChannelId });
        }
        setStatus(`Je récupère les vidéos de la playlist… ${found.length}`, 0.08 + 0.02 * p);
      }
    } catch (e) { err = e; }
  }
  if (!found.length && nativeYt.playlist) {
    try {
      const r = await mfn().ytPlaylist({ id: ch.id });
      ch.name ||= String(r?.name || '').slice(0, 120);
      ch.owner ||= String(r?.uploader || '').slice(0, 80);
      ch.end = true;
      for (const it of r?.items || []) {
        if (!/^[\w-]{11}$/.test(it?.id || '')) continue;
        const cid = (String(it.uploaderUrl || '').match(/\/channel\/(UC[\w-]{22})/) || [])[1];
        found.push({ id: it.id, title: String(it.title || ''), views: Number(it.views) >= 0 ? Number(it.views) : null, duration: Number(it.duration) > 0 ? Number(it.duration) : 0, channel: it.uploader, channelId: cid });
      }
    } catch (e) { err = e; }
  }
  if (!found.length) {
    ch.next = null;
    ch.end = false;
    try {
      for (let p = 0; p < 10 && !ch.end; p++) {
        const path = ch.next ? `/nextpage/playlists/${ch.id}?nextpage=${encodeURIComponent(ch.next)}` : `/playlists/${ch.id}`;
        const { body } = await pipedGet(path);
        ch.next = body.nextpage || null;
        ch.end = !ch.next;
        ch.name ||= String(body.name || '').slice(0, 120);
        ch.owner ||= String(body.uploader || '').slice(0, 80);
        for (const it of body.relatedStreams || []) {
          const id = pipedId(it);
          if (id) found.push({ id, title: it.title || '', views: it.views, raw: it });
        }
      }
    } catch (e) { err = e; }
  }
  ch.pos ||= 0;
  for (const v of found) {
    add({ id: v.id, title: v.title, views: v.views }, `playlist:${ch.id}`, v.raw?.shortDescription || '');
    const cur = session.items.get(v.id);
    if (!cur) continue;
    // ordre de la playlist (et date d'ajout quand l'API la donne) : tri « Dernières ajoutées »
    if (cur.plPos == null) cur.plPos = ++ch.pos;
    if (v.added) cur.plAdded = v.added;
    if (v.raw) pipedChannelInfo(cur, v.raw);
    if (v.duration > 0 || v.raw?.duration > 0) cur.duration = v.duration || v.raw.duration;
    if (v.channel) cur.channel ||= String(v.channel).slice(0, 80);
    if (/^UC[\w-]{22}$/.test(v.channelId || '')) cur.channelId ||= v.channelId;
  }
  renderChannelBar();
  const pending = [...session.items.values()].filter((i) => i.status === 'pending');
  if (!pending.length) {
    if (!session.items.size) {
      if (errorKind(err) && errorKind(err) !== 'piped') throw err;  // clé YouTube : quota, clé refusée…
      setStatus(null);
      showNotice('error', `Je n’arrive pas à lire cette playlist${err ? ` (${String(err?.message || err?.code || '').slice(0, 120)})` : ''}. Vérifie le lien : une playlist privée ne se lit pas (non répertoriée, oui).${!ytKey() && isNative() && !nativeYt.playlist ? ' Mets l’appli à jour : elle lit les playlists toute seule.' : !ytKey() && !isNative() ? ' Sans clé YouTube, le site passe par Piped, pas toujours disponible : l’appli Android (ou ta clé YouTube) lit les playlists à coup sûr.' : ''}`);
    } else setStatus(ch.end ? 'Toutes les vidéos de la playlist sont là.' : 'Aucune nouvelle vidéo.', 1, true);
    return false;
  }
  if (ytKey()) await apiReadPending(pending);
  else if (nativeYt.desc) await nativeReadPending(pending);
  else await pipedReadPending(pending);
  return true;
}
// Appli Android sans clé : le téléphone lit toutes les descriptions (60 par 60)
async function nativeReadPending(pending) {
  const total = pending.length;
  let read = 0;
  for (const item of pending) { item.description = item.snippet || ''; item.partial = true; item.status = 'done'; }
  renderResults();
  for (const batch of chunk(pending, 60)) {
    setStatus(`${total} vidéos trouvées · je lis les descriptions (${read}/${total})`, 0.4 + 0.6 * (read / total));
    await nativeAskDesc(batch);
    read += batch.length;
    renderResults();
  }
  await pcFillDescriptions(pending.filter(needsDesc));
}
function phonePlaylistBtn() {
  const items = [...(session?.items?.values() || [])].filter((i) => i.status !== 'pending' && ytIdOf(i));
  const left = items.filter((i) => !phoneHas(ytIdOf(i))).length;
  if (phoneBatch.on) return h('button', { type: 'button', class: 'ghost sm ph-all busy', disabled: true }, icon('phone'), `${phoneBatch.done} / ${phoneBatch.total}`);
  return h('button', { type: 'button', class: `ghost sm ph-all${left ? '' : ' ok'}`, title: left ? `Mettre les ${left} prods sur mon téléphone` : 'Toutes déjà sur ton téléphone',
    onclick: () => phoneSaveAll(items) }, icon(left ? 'phone' : 'check'), left ? `Sur mon tel · ${left}` : 'Sur ton tel ✓');
}
function leaveChannel() {
  if (searching) { toast('Attends la fin du chargement'); return; }
  const back = beforeChannel;
  beforeChannel = null;
  session = back?.session || null;
  $('#sort').value = back?.sort || searchPrefs.sort || 'licence';
  rendered = new Set();
  $('#grid').replaceChildren();
  renderChannelBar();
  if (session) { renderResults(); setStatus(`${session.items.size} prods`, 1, true); } else { $('#results').hidden = true; $('#hero').classList.remove('compact'); setStatus(null); }
  saveSession();
}
function renderChannelBar() {
  const bar = $('#chanBar');
  if (!bar) return;
  const ch = session?.channel;
  const opt = $('#sort option[value="ajout"]');
  if (opt) opt.hidden = ch?.kind !== 'playlist';
  if (ch?.kind !== 'playlist' && $('#sort').value === 'ajout') $('#sort').value = searchPrefs.sort || 'licence';
  bar.hidden = !ch;
  if (!ch) { bar.replaceChildren(); return; }
  const n = [...session.items.values()].filter((i) => i.status !== 'pending').length;
  bar.replaceChildren(...[
    chanAvatar(ch.avatar, ch.kind === 'video' ? ch.owner || ch.name : ch.name, 'big'),
    h('div', { class: 'chan-txt' }, h('span', {}, ch.kind === 'playlist' ? `Playlist${ch.owner ? ` · ${ch.owner}` : ''}` : ch.kind === 'video' ? `Lien collé${ch.owner ? ` · ${ch.owner}` : ''}` : 'Chaîne'), h('b', {}, ch.name || (ch.kind === 'playlist' ? 'Playlist' : ch.kind === 'video' ? 'Prod' : 'Beatmaker')),
      h('small', {}, ch.kind === 'video' ? 'Prod vérifiée : licence, BPM, clé' : `${n} vidéo${n > 1 ? 's' : ''}${ch.end ? ' · toutes chargées' : ' · « Plus de résultats » pour la suite'}`)),
    ch.kind === 'playlist' && nativeYt.phone ? phonePlaylistBtn() : null,
    h('a', { class: 'ghost sm', href: ch.kind === 'playlist' ? `https://www.youtube.com/playlist?list=${ch.id}` : ch.kind === 'video' ? `https://www.youtube.com/watch?v=${ch.id}` : ch.id ? `https://www.youtube.com/channel/${ch.id}/videos` : ytSearchUrl(ch.name), target: '_blank', rel: 'noopener' }, 'YouTube', icon('ext')),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': ch.kind === 'playlist' ? 'Quitter la playlist' : ch.kind === 'video' ? 'Fermer la prod' : 'Quitter la chaîne', title: 'Revenir à ta recherche', onclick: leaveChannel }, icon('x'))].filter(Boolean));
}
// Logo rond de la chaîne (sinon son initiale sur une couleur tirée du nom)
function chanAvatar(url, name, size = '') {
  const letter = (String(name || '?').trim()[0] || '?').toUpperCase();
  let hue = 0;
  for (const c of String(name || '')) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  const fallback = h('span', { class: `chan-av ${size}`, style: `--h:${hue}`, 'aria-hidden': 'true' }, letter);
  if (!url) return fallback;
  return h('img', { class: `chan-av ${size}`, src: url, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer',
    onerror: (e) => e.currentTarget.replaceWith(fallback) });
}

function keyNotice(title, text) {
  const input = h('input', { id: 'ytKeyInput', type: 'text', placeholder: 'AIza…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Clé YouTube' });
  input.value = ytKey();
  const save = () => {
    const v = input.value.trim();
    if (!v && ytKey()) { local.set('ytKey', ''); showNotice(null); toast('Clé retirée : mode sans clé'); $('#keyBtn').textContent = 'Descriptions complètes (clé YouTube, facultatif)'; return; }
    if (!/^AIza[\w-]{20,}$/.test(v)) { toast('Une clé YouTube commence par « AIza »'); input.focus(); return; }
    local.set('ytKey', v);
    showNotice(null);
    if ($('#keyBtn')) $('#keyBtn').textContent = 'Clé YouTube';
    toast('Clé enregistrée');
    // descriptions que YouTube cachait : relues tout de suite, sans quitter la recherche ni la chaîne
    const missing = session?.items ? [...session.items.values()].filter((i) => i.status !== 'pending' && needsDesc(i)) : [];
    if (missing.length) {
      setStatus(`Je relis ${missing.length} description${missing.length > 1 ? 's' : ''} avec ta clé…`, 0.5);
      apiReadPending(missing).then(() => { renderResults(); saveSession(); setStatus('Descriptions relues avec ta clé : licences vérifiées', 1, true); })
        .catch(() => toast('Relecture impossible : vérifie ta clé'));
    } else if (promptEl.value.trim()) startSearch(); else promptEl.focus();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  return h('div', { class: 'notice' },
    h('h3', {}, title),
    h('p', {}, text),
    h('ol', {},
      h('li', {}, 'Ouvre Google Cloud (bouton ci-dessous) et connecte-toi avec ton compte Google. Crée un projet si on te le demande : c’est gratuit, sans carte bancaire.'),
      h('li', {}, 'Sur la page « YouTube Data API v3 », clique sur Activer.'),
      h('li', {}, 'Va dans Identifiants → Créer des identifiants → Clé API, puis copie la clé et colle-la ici.')),
    h('div', { class: 'key-row' }, input, h('button', { type: 'button', class: 'primary', onclick: save }, 'Enregistrer')),
    h('p', { class: 'hint' }, 'La clé reste dans ce navigateur. Pour la protéger : dans Google Cloud, ouvre la clé → Restrictions d’application → Sites web → ajoute kimany91.github.io/*'),
    h('div', { class: 'actions' }, h('a', { class: 'ghost', href: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', target: '_blank', rel: 'noopener' }, 'Ouvrir Google Cloud', icon('ext'))));
}
function openKeySettings() {
  showView('search');
  const n = keyNotice(ytKey() ? 'Ta clé YouTube' : 'Facultatif : descriptions complètes et likes',
    ytKey() ? 'Colle une nouvelle clé pour la remplacer, ou vide le champ et enregistre pour repasser en mode sans clé.' : 'Sans clé, Melofinds lit seulement le début des descriptions (YouTube bloque le reste). Avec une clé gratuite, il lit tout et affiche les likes.');
  $('#notice').replaceChildren(n);
  $('#notice').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------------------------------------------------------------------------
// Recherche

const SUGGESTIONS = ['rapide', 'énergique', 'mélodique', 'sombre', 'triste', 'chill', 'drill', 'rage', 'pluggnb', 'jerk', 'piano', 'Luther', 'Damso', 'La Fève', 'Ninho', 'Lil Uzi', 'Travis Scott'];
const promptEl = $('#prompt');
for (const w of SUGGESTIONS) $('#suggestions').append(h('button', { type: 'button', class: 'chip', 'data-word': w, onclick: () => toggleWord(w) }, w));
function toggleWord(w) {
  const parts = promptEl.value.split(',').map((p) => p.trim()).filter(Boolean);
  const i = parts.findIndex((p) => p.toLowerCase() === w.toLowerCase());
  if (i >= 0) parts.splice(i, 1); else parts.push(w);
  promptEl.value = parts.join(', ');
  syncChips();
}
function syncChips() {
  const txt = ` ${strip(promptEl.value.toLowerCase())} `;
  $$('#suggestions .chip').forEach((c) => {
    const w = strip(c.dataset.word.toLowerCase()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    c.classList.toggle('on', new RegExp(`[^a-z]${w}[^a-z]`).test(txt));
  });
}
const promptClear = $('#promptClear');
const syncClear = () => { promptClear.hidden = !promptEl.value; };
promptEl.addEventListener('input', () => { syncChips(); onPromptInput(); syncClear(); });
promptClear.addEventListener('mousedown', (e) => e.preventDefault());
promptClear.addEventListener('click', () => { promptEl.value = ''; syncChips(); renderRecognized(); hideAc(); syncClear(); promptEl.focus(); });
// Effacer même quand le clavier (navigateur intégré au logiciel PC) n'envoie pas la touche ⌫ au champ
promptEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Backspace' && e.key !== 'Delete') return;
  const v = promptEl.value, a = promptEl.selectionStart ?? v.length, b = promptEl.selectionEnd ?? a;
  const before = v;
  setTimeout(() => {
    if (promptEl.value !== before || !before) return; // le navigateur a fait son travail
    let s = a, t = b;
    if (s === t) { if (e.key === 'Backspace') s = Math.max(0, s - 1); else t = Math.min(v.length, t + 1); }
    promptEl.value = v.slice(0, s) + v.slice(t);
    promptEl.setSelectionRange(s, s);
    promptEl.dispatchEvent(new Event('input'));
  }, 0);
});
setInterval(syncClear, 800);

// ---------------------------------------------------------------------------
// Rappeurs reconnus (en direct) + autocomplétion

const artistStyles = (m) => (m.type === 'fr' ? m.entry.fr.styles : [m.entry.genre]).map((id) => GENRE_BY_ID[id]?.label).filter(Boolean);
function renderRecognized() {
  const found = findArtists(promptEl.value);
  const box = $('#recognized');
  box.hidden = !found.length;
  box.replaceChildren(...found.map((m) => h('span', { class: 'rec', title: m.type === 'fr' ? m.entry.fr.note : '' },
    icon('mic'),
    h('b', {}, m.name),
    h('em', { class: `flag${m.type === 'us' ? ' us' : ''}` }, m.type === 'fr' ? 'FR' : 'US'),
    h('span', {}, artistStyles(m).slice(0, 2).join(' · ')),
    m.type === 'fr' ? h('span', { class: 'rec-us' }, `→ ${m.entry.fr.us.slice(0, 3).join(', ')}`) : null)));
}
let acItems = [];
let acIndex = -1;
function fragmentAtCaret() {
  const v = promptEl.value;
  const caret = promptEl.selectionStart ?? v.length;
  const before = v.slice(0, caret);
  const seg = before.split(/[,;]/).pop();
  const words = seg.trim().split(/\s+/).filter(Boolean);
  for (const n of [3, 2, 1]) {
    if (words.length < n) continue;
    const frag = words.slice(-n).join(' ');
    const list = suggestArtists(frag, 6);
    if (list.length && frag.length >= 2) return { frag, start: before.length - (before.length - before.lastIndexOf(words[words.length - n])), list };
  }
  return null;
}
function hideAc() { $('#ac').hidden = true; acItems = []; acIndex = -1; promptEl.setAttribute('aria-expanded', 'false'); }
function onPromptInput() {
  clearTimeout(onPromptInput._t);
  onPromptInput._t = setTimeout(() => {
    renderRecognized();
    const f = fragmentAtCaret();
    const exactAlready = f && findArtists(f.frag).some((m) => m.exact && f.list[0] && m.name === f.list[0].name && artistKey(f.frag) === artistKey(m.name));
    if (!f || exactAlready) { hideAc(); return; }
    acItems = f.list;
    acIndex = -1;
    const ac = $('#ac');
    ac.replaceChildren(...f.list.map((it, i) => {
      const styles = (it.type === 'fr' ? it.entry.fr.styles : [it.entry.genre]).map((id) => GENRE_BY_ID[id]?.label).filter(Boolean).slice(0, 2).join(' · ');
      const b = h('button', { type: 'button', class: 'ac-item', role: 'option', 'data-i': i },
        h('em', { class: `flag${it.type === 'us' ? ' us' : ''}` }, it.type === 'fr' ? 'FR' : 'US'), h('b', {}, it.name), h('span', {}, styles));
      b.addEventListener('mousedown', (e) => { e.preventDefault(); pickAc(i, f); });
      return b;
    }));
    ac.hidden = false;
    promptEl.setAttribute('aria-expanded', 'true');
  }, 90);
}
function pickAc(i, f = fragmentAtCaret()) {
  const it = acItems[i];
  if (!it || !f) return;
  const v = promptEl.value;
  const caret = promptEl.selectionStart ?? v.length;
  const start = f.start;
  promptEl.value = `${v.slice(0, start)}${it.name}${v.slice(caret)}`;
  const pos = start + it.name.length;
  promptEl.setSelectionRange(pos, pos);
  hideAc();
  syncChips();
  renderRecognized();
  promptEl.focus();
}
promptEl.addEventListener('keydown', (e) => {
  if ($('#ac').hidden || !acItems.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    acIndex = (acIndex + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
    $$('.ac-item').forEach((b, i) => b.classList.toggle('on', i === acIndex));
  } else if ((e.key === 'Enter' || e.key === 'Tab') && acIndex >= 0) {
    e.preventDefault();
    pickAc(acIndex);
  } else if (e.key === 'Escape') hideAc();
});
promptEl.addEventListener('blur', () => setTimeout(hideAc, 120));

// Liste complète des rappeurs et courants reconnus
$('#browseBtn').addEventListener('click', openBrowse);
function openBrowse() {
  const filter = h('input', { class: 'a-filter', id: 'aFilter', type: 'search', placeholder: 'Cherche un rappeur ou un courant…', 'aria-label': 'Filtrer la liste' });
  const count = h('p', { class: 'a-count' });
  const list = h('div', { class: 'alist' });
  const frSorted = [...FR_ARTISTS].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const run = (q) => { closeDrawer(); promptEl.value = q; syncChips(); renderRecognized(); showView('search'); startSearch(); };
  const draw = () => {
    const k = artistKey(filter.value);
    const frRows = frSorted.filter((a) => !k || artistKey(a.name).includes(k) || a.aliases.some((al) => artistKey(al).includes(k)) || a.styles.some((id) => artistKey(GENRE_BY_ID[id]?.label || '').includes(k)) || a.us.some((u) => artistKey(u).includes(k)));
    const gRows = GENRES.filter((g) => !k || artistKey(g.label).includes(k) || g.artists.some((u) => artistKey(u).includes(k)));
    count.textContent = `${frRows.length} rappeurs FR · ${gRows.length} courants${k ? ' (filtrés)' : ''}`;
    list.replaceChildren(
      ...frRows.map((a) => h('div', { class: 'arow' },
        h('b', {}, a.name, ' ', h('em', { class: 'flag' }, 'FR')),
        h('div', { class: 'a-styles' }, a.styles.map((id) => GENRE_BY_ID[id]?.label).join(' · '), a.note ? ` — ${a.note}` : ''),
        h('div', { class: 'a-us' }, 'Même son que : ', h('strong', {}, a.us.join(', '))),
        h('button', { type: 'button', class: 'ghost', onclick: () => run(`une prod à la ${a.name}`) }, 'Chercher'))),
      ...gRows.map((g) => h('div', { class: 'arow' },
        h('b', {}, g.label, ' ', h('em', { class: 'flag us' }, 'COURANT')),
        h('div', { class: 'a-styles' }, `${g.bpm[0]}–${g.bpm[1]} BPM`),
        h('div', { class: 'a-us' }, 'Type beats : ', h('strong', {}, g.artists.join(', '))),
        h('button', { type: 'button', class: 'ghost', onclick: () => run(g.aliases[0]) }, 'Chercher'))),
    );
  };
  filter.addEventListener('input', () => { clearTimeout(draw._t); draw._t = setTimeout(draw, 80); });
  draw();
  openDrawer('Rappeurs & courants reconnus', [
    h('p', { class: 'muted', style: 'margin:0' }, 'Écris un de ces noms dans la recherche (même mal orthographié) : je cherche ses type beats et ceux des artistes US au même son.'),
    filter, count, list,
  ]);
  setTimeout(() => filter.focus(), 100);
}

// Filtres de licence (servent aussi à choisir « free for profit » dans les recherches)
const searchPrefs = Object.assign({ licenses: ['ffp', 'upto'], sort: 'licence', bpm: null }, local.get('searchPrefs', null) || {});
if (!Array.isArray(searchPrefs.licenses)) searchPrefs.licenses = ['ffp', 'upto'];
let session = null; // { prompt, plan, done: [], items: Map, at }
let searching = false;
let rendered = new Set();

function setStatus(text, progress, done = false) {
  const box = $('#status');
  if (text == null) { box.hidden = true; return; }
  box.hidden = false;
  box.classList.toggle('done', done);
  $('#statusText').textContent = text;
  $('#statusFill').style.width = `${Math.round(Math.max(0.04, progress) * 100)}%`;
}
function techDetail(e) {
  const where = String(e?.stack || '').split('\n').slice(0, 3).join(' | ');
  return `${String(e?.message || e?.code || e).slice(0, 160)}${where ? ` — ${where.slice(0, 260)}` : ''}`;
}
function showNotice(kind, extra, detail) {
  const box = $('#notice');
  if (!kind) { box.replaceChildren(); return; }
  const retry = h('button', { type: 'button', class: 'primary', onclick: () => { showNotice(null); startSearch(); } }, 'Réessayer');
  let n;
  if (kind === 'empty') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Aucune prod trouvée'),
      h('p', {}, 'YouTube n’a rien renvoyé pour cette recherche. Ça peut être passager : réessaie, ou vérifie l’orthographe du nom.'), h('div', { class: 'actions' }, retry));
  } else if (kind === 'piped') {
    n = h('div', { class: 'notice error' }, h('h3', {}, 'Les serveurs de recherche ne répondent pas'),
      h('p', {}, 'Melofinds cherche sans clé via des serveurs gratuits (Piped). Ils sont tous injoignables en ce moment. Réessaie dans quelques minutes, ou ajoute une clé YouTube gratuite pour ne plus dépendre d’eux.'),
      h('div', { class: 'actions' }, retry, h('button', { type: 'button', class: 'ghost', onclick: openKeySettings }, 'Ajouter une clé YouTube')));
  } else if (kind === 'ytkey') {
    n = keyNotice('Dernière étape : ta clé YouTube gratuite', 'Melofinds cherche directement dans YouTube et lit la description complète de chaque prod. YouTube demande une clé gratuite (5 minutes, une seule fois).');
  } else if (kind === 'ytkey-bad') {
    n = keyNotice('Cette clé YouTube ne marche pas', 'YouTube refuse la clé. Vérifie que tu l’as copiée en entier, ou crée-en une nouvelle.');
  } else if (kind === 'ytdisabled') {
    n = keyNotice('Active « YouTube Data API v3 »', 'La clé existe, mais l’API YouTube n’est pas activée dans ton projet Google Cloud. Ouvre Google Cloud, clique sur Activer, attends une minute et réessaie.');
    n.querySelector('.actions').prepend(retry);
  } else if (kind === 'ytreferer') {
    n = keyNotice('La clé est bloquée pour ce site', 'Dans Google Cloud, ouvre ta clé → Restrictions d’application → Sites web, et ajoute kimany91.github.io/* (ou retire la restriction).');
    n.querySelector('.actions').prepend(retry);
  } else if (kind === 'quota') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Quota YouTube du jour épuisé'),
      h('p', {}, 'YouTube donne 10 000 unités par jour et par clé, soit environ 25 recherches. Le compteur repart à zéro à 9 h (heure de Paris). Tes favoris et l’historique restent dispo.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'ghost', onclick: openKeySettings }, 'Utiliser une autre clé')));
  } else if (kind === 'connect') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Branche Parallel Search pour lancer la recherche'),
      h('p', {}, 'C’est le connecteur gratuit qui permet à Melofinds de lire YouTube. Sans compte ni clé, à faire une seule fois :'),
      h('ol', {}, h('li', {}, 'claude.ai → Paramètres → Connecteurs'), h('li', {}, 'Parcourir les connecteurs → Parallel Search → Connecter'), h('li', {}, 'Reviens ici et clique sur Réessayer')),
      h('div', { class: 'actions' }, retry, h('a', { class: 'ghost', href: 'https://claude.ai/settings/connectors', target: '_blank', rel: 'noopener' }, 'Ouvrir les connecteurs', icon('ext'))));
  } else if (kind === 'denied') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Autorise Parallel Search pour cette page'),
      h('p', {}, 'L’accès a été refusé. Autorise-le dans le menu Permissions de la page, puis réessaie.'),
      h('div', { class: 'actions' }, retry, h('button', { type: 'button', class: 'ghost', onclick: async () => { try { const p = await window.claude?.use?.('permissions'); await p?.manage?.(); } catch { toast('Ouvre le menu Permissions de la page.'); } } }, 'Permissions')));
  } else if (kind === 'reauth') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Reconnecte Parallel Search'), h('p', {}, 'claude.ai → Paramètres → Connecteurs → Parallel Search → Reconnecter, puis réessaie.'), h('div', { class: 'actions' }, retry));
  } else if (kind === 'unavailable') {
    n = h('div', { class: 'notice' }, h('h3', {}, 'Recherche indisponible dans cette vue'), h('p', {}, 'Ouvre Melofinds sur claude.ai pour lancer la recherche automatique.'));
  } else {
    n = h('div', { class: 'notice error' }, h('h3', {}, 'La recherche a coupé'), h('p', {}, extra || 'Parallel Search n’a pas répondu.'),
      detail ? h('details', { class: 'tech' }, h('summary', {}, 'Détail technique (à me copier si ça revient)'), h('code', {}, detail)) : null,
      h('div', { class: 'actions' }, retry));
  }
  box.replaceChildren(n);
}

function nextQueries(first) {
  if (session.channel) return first || !session.channel.end ? [`chaine:${session.channel.id || session.channel.name}:${session.done.length}`] : [];
  const lim = LIMITS();
  const done = new Set(session.done);
  if (first) return session.plan.queries.map((q) => q.q).slice(0, lim.firstQueries);
  const missed = session.plan.queries.map((q) => q.q).slice(0, lim.firstQueries).filter((q) => !done.has(q));
  const deep = buildPlan(session.prompt, { licenses: searchPrefs.licenses, device, depth: 'approfondie' }).queries.map((q) => q.q);
  const sfx = licenseSuffix(searchPrefs.licenses) ? ` ${licenseSuffix(searchPrefs.licenses)}` : '';
  const variants = [];
  for (const a of session.plan.artists) variants.push(`${a.name} type beat ${recentYear()}${sfx}`, `${a.name} type beat hard${sfx}`, `${a.name} type beat melodic${sfx}`);
  for (const g of session.plan.genres) variants.push(`${GENRE_BY_ID[g.id]?.query || g.label.toLowerCase()} type beat ${recentYear()}${sfx}`);
  return [...new Set([...missed, ...deep, ...variants])].filter((q) => !done.has(q)).slice(0, lim.moreQueries);
}

$('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); startSearch(); });
function startSearch() {
  hideAc();
  const prompt = promptEl.value.trim();
  if (!prompt) { promptEl.focus(); toast('Décris la prod que tu cherches'); return; }
  if (searching) return;
  promptEl.blur();
  // lien d'une prod (vidéo YouTube) : sa fiche (licence, BPM, clé, déjà posé dessus…)
  const vidId = videoIdOf(prompt);
  if (vidId) { openVideoLink(vidId); return; }
  const listId = playlistIdOf(prompt);
  if (listId) { openPlaylist(listId); return; }
  const plan = buildPlan(prompt, { licenses: searchPrefs.licenses, device, depth: device === 'mobile' ? 'rapide' : 'normal' });
  session = { prompt, plan, done: [], items: new Map(), at: new Date().toISOString() };
  beforeChannel = null;
  if (($('#sort').value === 'recent' && searchPrefs.sort !== 'recent') || $('#sort').value === 'ajout') $('#sort').value = searchPrefs.sort || 'licence';
  $('#findInput').value = '';  // le mot filtré dans la recherche d'avant cacherait celle-ci
  renderChannelBar();
  rendered = new Set();
  $('#grid').replaceChildren();
  runSearch(true);
}
$('#moreBtn').addEventListener('click', () => { if (session) runSearch(false); });

async function runSearch(first) {
  if (searching || !session) return;
  const queries = nextQueries(first);
  if (!queries.length) { toast(session.channel ? `Toutes les vidéos de la ${session.channel.kind === 'playlist' ? 'playlist' : 'chaîne'} sont déjà là` : 'J’ai fait le tour de cette recherche. Essaie d’autres mots.'); return; }
  searching = true;
  noteGame.open();
  showNotice(null);
  $('#hero').classList.add('compact');
  $('#results').hidden = false;
  $('#goBtn').disabled = true;
  $('#moreBtn').disabled = true;
  session.done.push(...queries);
  if (first && !session.channel) saveHistory();
  const before = session.items.size;
  let searchTask = null;
  try {
    // 1) Trouver les vidéos : page de résultats YouTube de chaque recherche (+ recherche web)
    setStatus(session.channel ? `Je récupère les vidéos de ${session.channel.name || (session.channel.kind === 'playlist' ? 'la playlist' : 'la chaîne')}…` : `Je cherche sur YouTube (${queries.length} recherche${queries.length > 1 ? 's' : ''})…`, 0.08);
    if (first) showSkeletons(device === 'mobile' ? 4 : 8);
    let failures = 0;
    let firstErr = null;
    const add = (v, q, snippet = '') => {
      const cur = session.items.get(v.id);
      if (cur) {
        if (!Array.isArray(cur.foundBy)) cur.foundBy = [];
        if (!cur.foundBy.includes(q)) cur.foundBy.push(q);
        if (!cur.snippet && snippet) cur.snippet = snippet;
        return;
      }
      const viewCount = parseCount(v.views);
      session.items.set(v.id, { id: v.id, url: `https://www.youtube.com/watch?v=${v.id}`, title: v.title || 'Vidéo YouTube', views: viewCount != null ? fmtViews(viewCount) : null, viewCount, likeCount: null, age: v.age || null, foundBy: [q], status: 'pending', description: '', snippet });
    };
    if (WEB && session.channel) {
      if (!(await channelFetch(add, before))) return;
    } else if (WEB) {
      if (!(await webSearch(queries, add, before))) return;
    } else {
    const objective = `Vidéos YouTube de type beats (instrumentales rap) pour : ${session.prompt}. Avec les conditions de licence écrites dans la description.`;
    searchTask = searchSnippets(queries, objective)
      .then((list) => { list.forEach((v) => add(v, queries[0], v.text)); return null; })
      .catch((e) => (errorKind(e) ? e : null));
    let doneQ = 0;
    if (session.channel?.kind === 'playlist') {
      // playlist collée : sa page YouTube, pas une recherche
      const ch = session.channel;
      try {
        const got = await listPlaylistPage(ch.id);
        got.forEach((v) => add(v, `playlist:${ch.id}`));
        ch.end = true;
        if (!got.length) throw { code: 'playlist', message: 'playlist vide, privée ou illisible' };
      } catch (e) { if (errorKind(e)) throw e; failures = queries.length; firstErr = e; }
      queries.length = 0;
    }
    await pool(queries, 3, async (q) => {
      try { (await listVideos(q)).forEach((v) => add(v, q)); } catch (e) { if (errorKind(e)) throw e; failures++; firstErr ||= e; }
      doneQ++;
      setStatus(`Je cherche sur YouTube… ${session.items.size - before} vidéos trouvées`, 0.08 + 0.22 * (doneQ / queries.length));
    });
    const searchErr = await searchTask;
    if (searchErr) throw searchErr;
    const pending = [...session.items.values()].filter((i) => i.status === 'pending').slice(0, LIMITS().read);
    if (!pending.length) {
      if (session.channel?.kind === 'playlist' && firstErr) { showNotice('error', `Je n’arrive pas à lire cette playlist : ${String(firstErr?.message || firstErr?.code || '').slice(0, 160)}. Vérifie le lien (une playlist privée ne se lit pas ; non répertoriée, oui).`); setStatus(null); return; }
      if (failures === queries.length) { showNotice('error', `Parallel Search a renvoyé une erreur : ${String(firstErr?.message || firstErr?.code || '').slice(0, 160)}`); setStatus(null); }
      else setStatus('Aucune nouvelle vidéo pour ces recherches. Essaie d’autres mots.', 1, true);
      return;
    }

    // 2) Lire la description de chaque vidéo (page normale, puis version mobile, puis extrait de recherche)
    let read = 0;
    const total = pending.length;
    const progress = () => setStatus(`${total} vidéos trouvées · je lis les descriptions (${read}/${total})`, 0.3 + 0.7 * (read / total));
    progress();
    const retry = [];
    await pool(chunk(pending, 10), 3, async (batch) => {
      let pages = new Map();
      try { pages = await readPages(batch.map((i) => i.id), 'www.youtube.com'); } catch (e) { if (errorKind(e)) throw e; }
      for (const item of batch) {
        const page = pages.get(item.id);
        if (page?.title && item.title === 'Vidéo YouTube') item.title = page.title;
        applyStats(item, page?.stats);
        const desc = cleanDescription(page?.text, item.title, DESC_MAX);
        if (useful(desc)) { item.description = desc; item.status = 'done'; read++; } else retry.push(item);
      }
      progress();
      renderResults();
    });
    await pool(chunk(retry, 10), 3, async (batch) => {
      let pages = new Map();
      try { pages = await readPages(batch.map((i) => i.id), 'm.youtube.com'); } catch (e) { if (errorKind(e)) throw e; }
      for (const item of batch) {
        applyStats(item, pages.get(item.id)?.stats);
        const desc = cleanDescription(pages.get(item.id)?.text, item.title);
        const snip = cleanDescription(item.snippet, item.title);
        if (useful(desc)) { item.description = desc; item.status = 'done'; }
        else if (useful(snip)) { item.description = snip; item.status = 'done'; item.partial = true; }
        else item.status = 'unread';
        read++;
      }
      progress();
      renderResults();
    });
    }
    const all = [...session.items.values()].filter((i) => i.status !== 'pending');
    const unread = all.filter((i) => i.status === 'unread').length;
    const partialN = all.filter((i) => i.partial).length;
    setStatus(partialN
      ? `${all.length} prods · ${partialN} avec seulement le début de la description (YouTube bloque la suite)`
      : `${all.length} prods · ${all.length - unread} descriptions lues et vérifiées${unread ? ` · ${unread} illisibles` : ''}`, 1, true);
    if (session.lost) toast(`${session.lost} recherche${session.lost > 1 ? 's' : ''} sans réponse de YouTube : il manque des prods`, { label: 'Réessayer', run: () => runSearch(false), ms: 9000 });
    session.lost = 0;
    saveSession();
    if (!session.channel) updateHistory();
    renderChannelBar();
  } catch (e) {
    await searchTask?.catch?.(() => {});
    const kind = errorKind(e);
    console.error('Melofinds : recherche interrompue', e);
    const got = [...session.items.values()].filter((i) => i.status !== 'pending');
    [...session.items.values()].forEach((i) => { if (i.status === 'pending') i.status = 'unread'; });
    if (kind) { setStatus(null); showNotice(kind); }
    else if (got.length) {
      setStatus(`${got.length} prods trouvées · la recherche s’est arrêtée en route`, 1, true);
      toast('Recherche interrompue : je garde ce que j’ai trouvé', { label: 'Réessayer', run: () => runSearch(false) });
      saveSession();
    } else {
      setStatus(null);
      showNotice('error', 'Un problème est survenu pendant la recherche. Relance-la.', techDetail(e));
    }
  } finally {
    searching = false;
    noteGame.done();
    $('#goBtn').disabled = false;
    $('#moreBtn').disabled = false;
    clearSkeletons();
    renderResults();
    prewarmPlayer();
  }
}

// ---------------------------------------------------------------------------
// Mini-jeu pendant la recherche (façon dinosaure de Chrome) : tu es une note 🎵 qui saute
// par-dessus des barres d'égaliseur ; plus loin, des bémols volent (reste au sol dessous).
// Toucher / espace / flèche du haut = sauter. Record gardé dans ce navigateur.
// Le jeu se ferme dès que la recherche est finie.
const noteGame = (() => {
  const box = () => $('#noteGame');
  let canvas = null; let ctx = null; let raf = 0; let last = 0;
  let W = 360; let H = 240; let dpr = 1;
  let st = 'idle'; // idle | run | over
  let me; let obs; let speed; let dist; let spawnIn; let flash; let deco; let shownBest;
  const GROUND = () => H - 26;
  const best = () => Number(local.get('noteBest', 0)) || 0;
  const colors = () => {
    const cs = getComputedStyle(document.body);
    return { text: cs.getPropertyValue('--text').trim() || '#e8e6f0', muted: cs.getPropertyValue('--muted').trim() || '#8b879b', line: cs.getPropertyValue('--line-2').trim() || '#33303d' };
  };
  const reset = () => {
    me = { y: 0, vy: 0, h: 32, w: 24 };
    obs = []; speed = 260; dist = 0; spawnIn = 0.8; flash = 0;
    deco = Array.from({ length: 8 }, (_, i) => ({ x: (i + 0.5) * W / 8, y: 26 + ((i * 37) % 110), s: 0.25 + ((i * 13) % 5) / 10 }));
  };
  const size = () => {
    const b = box();
    if (!b || !canvas) return;
    W = Math.max(260, Math.min(720, b.clientWidth || 360));
    H = 240;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const jump = () => {
    if (st === 'over') { if (performance.now() - flash > 450) { reset(); st = 'run'; haptic('tap'); } return; }
    if (st === 'idle') { reset(); st = 'run'; }
    if (me.y === 0) { me.vy = 640; haptic('tap'); }
  };
  const spawn = () => {
    const s = Math.floor(dist / 10);
    if (s > 350 && Math.random() < 0.28) {
      obs.push({ kind: 'fly', x: W + 20, w: 26, h: 26, y: 42 + Math.random() * 10 }); // au-dessus d'une note au sol
    } else {
      const n = s > 200 && Math.random() < 0.35 ? 2 : 1;
      for (let i = 0; i < n; i++) obs.push({ kind: 'bar', x: W + 20 + i * 21, w: 14 + Math.random() * 7, h: 26 + Math.random() * (s > 150 ? 34 : 20), y: 0 });
    }
    spawnIn = (0.75 + Math.random() * 0.9) * (300 / speed) + 0.25;
  };
  const hit = (o) => {
    const px = 46; const py = me.y; // note : x 46-70, de py à py + 32 au-dessus du sol
    const ox = o.x; const oy = o.y;
    return px + me.w - 4 > ox && px + 4 < ox + o.w && py + 3 < oy + o.h && py + me.h - 4 > oy;
  };
  const draw = () => {
    const c = colors();
    ctx.clearRect(0, 0, W, H);
    const g = GROUND();
    // décor : petites notes qui défilent lentement
    ctx.globalAlpha = 0.18; ctx.fillStyle = c.muted; ctx.font = '16px system-ui, sans-serif';
    for (const d of deco) ctx.fillText('♪', d.x, d.y + 10);
    ctx.globalAlpha = 1;
    // sol (portée)
    ctx.strokeStyle = c.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, g + 0.5); ctx.lineTo(W, g + 0.5); ctx.stroke();
    ctx.setLineDash([6, 10]); ctx.lineDashOffset = (dist * 0.6) % 16;
    ctx.beginPath(); ctx.moveTo(0, g + 8.5); ctx.lineTo(W, g + 8.5); ctx.stroke();
    ctx.setLineDash([]);
    // obstacles
    for (const o of obs) {
      if (o.kind === 'bar') {
        const gr = ctx.createLinearGradient(0, g - o.h, 0, g);
        gr.addColorStop(0, '#ec4899'); gr.addColorStop(1, '#8b5cf6');
        ctx.fillStyle = gr;
        const r = Math.min(5, o.w / 2);
        ctx.beginPath();
        ctx.moveTo(o.x, g); ctx.lineTo(o.x, g - o.h + r); ctx.quadraticCurveTo(o.x, g - o.h, o.x + r, g - o.h);
        ctx.lineTo(o.x + o.w - r, g - o.h); ctx.quadraticCurveTo(o.x + o.w, g - o.h, o.x + o.w, g - o.h + r); ctx.lineTo(o.x + o.w, g);
        ctx.fill();
      } else {
        ctx.fillStyle = '#f59e0b'; ctx.font = 'bold 30px system-ui, sans-serif';
        ctx.fillText('♭', o.x + 3, g - o.y - 2);
      }
    }
    // la note
    ctx.font = '34px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textBaseline = 'alphabetic';
    const wob = st === 'idle' ? Math.sin(performance.now() / 220) * 3 : 0;
    ctx.fillText('🎵', 42, g - me.y - 2 + wob);
    // score
    ctx.fillStyle = c.muted; ctx.font = '600 13px ui-monospace, Menlo, monospace'; ctx.textAlign = 'right';
    const sc = Math.floor(dist / 10);
    ctx.fillText(`${best() ? `REC ${String(Math.max(best(), sc)).padStart(5, '0')}   ` : ''}${String(sc).padStart(5, '0')}`, W - 10, 20);
    ctx.textAlign = 'left';
    // messages
    ctx.fillStyle = c.text; ctx.textAlign = 'center'; ctx.font = '600 14px system-ui, sans-serif';
    if (st === 'idle') ctx.fillText('Touche pour jouer pendant la recherche 🎶', W / 2, 70);
    if (st === 'over') ctx.fillText('Perdu ! Touche pour rejouer', W / 2, 70);
    ctx.textAlign = 'left';
  };
  const step = (t) => {
    raf = requestAnimationFrame(step);
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    if (st === 'run') {
      speed = Math.min(640, speed + 7 * dt);
      dist += speed * dt;
      // saut
      if (me.y > 0 || me.vy > 0) { me.vy -= 1900 * dt; me.y = Math.max(0, me.y + me.vy * dt); if (me.y === 0) me.vy = 0; }
      for (const o of obs) o.x -= speed * dt;
      obs = obs.filter((o) => o.x + o.w > -10);
      spawnIn -= dt;
      if (spawnIn <= 0) spawn();
      for (const d of deco) { d.x -= speed * d.s * 0.15 * dt; if (d.x < -10) d.x = W + 10; }
      if (obs.some(hit)) {
        st = 'over'; flash = performance.now(); haptic('warn');
        const sc = Math.floor(dist / 10);
        if (sc > best()) local.set('noteBest', sc);
      }
    }
    draw();
  };
  const onKey = (e) => {
    if (box()?.hidden || e.target?.closest?.('input, textarea, select')) return;
    if (e.code === 'Space' || e.key === 'ArrowUp') { e.preventDefault(); jump(); }
  };
  function open() {
    const b = box();
    if (!b) return;
    if (!canvas) {
      canvas = h('canvas', { role: 'img', 'aria-label': 'Mini-jeu pendant la recherche : touche pour faire sauter la note' });
      ctx = canvas.getContext('2d');
      canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
      b.append(canvas, h('button', { type: 'button', class: 'note-game-x', 'aria-label': 'Fermer le jeu', onclick: () => close() }, '✕'));
      window.addEventListener('resize', size);
      document.addEventListener('keydown', onKey);
    }
    b.hidden = false;
    size();
    if (st !== 'run') { reset(); st = 'idle'; }
    cancelAnimationFrame(raf); last = 0; raf = requestAnimationFrame(step);
  }
  function close() {
    cancelAnimationFrame(raf); raf = 0;
    const b = box();
    if (b) b.hidden = true;
    st = 'idle';
  }
  // fin de la recherche : le jeu se ferme toujours (record gardé si la partie était belle)
  function done() {
    if (st === 'run') { const sc = Math.floor(dist / 10); if (sc > best()) local.set('noteBest', sc); }
    close();
  }
  return { open, done, close, state: () => ({ st, score: Math.floor((dist || 0) / 10), best: best() }) };
})();

function showSkeletons(n) {
  clearSkeletons();
  const grid = $('#grid');
  for (let i = 0; i < n; i++) grid.append(h('div', { class: 'skel', 'aria-hidden': 'true' }));
}
function clearSkeletons() { $$('#grid .skel').forEach((s) => s.remove()); }

// Filtres de la grille
const LIC_ORDER = ['ffp', 'upto', 'fnp', 'paid', 'unknown'];
function renderPills(box, counts, active, onToggle) {
  const prev = Object.fromEntries($$('.pill', box).map((p) => [p.dataset.cat, p.querySelector('b')?.textContent]));
  box.replaceChildren(...LIC_ORDER.map((c) => {
    const b = h('b', {}, counts[c] || 0);
    if (prev[c] != null && prev[c] !== String(counts[c] || 0)) b.classList.add('bump');
    return h('button', { type: 'button', class: `pill cat-${c}${active.includes(c) ? ' on' : ''}`, 'data-cat': c, 'aria-pressed': String(active.includes(c)), onclick: () => onToggle(c) }, SHORT[c], b);
  }));
}
function findTerms() { const t = $('#findInput').value.trim(); return t ? parseTextQuery(t).include : []; }
function sortRows(rows, how) {
  const rank = { ffp: 0, upto: 1, fnp: 2, paid: 3, unknown: 4 };
  const unreadPenalty = (r) => (r._item.status === 'unread' ? 1 : 0);
  const licRank = (r) => (r.license.titleOnly ? 1.5 : rank[r.license.category]);
  if (how === 'ratio') {
    // Les vidéos à moins de 300 vues passent après : leur ratio ne veut pas dire grand-chose.
    const key = (r) => { const x = ratioOf(r._item); const v = r._item.viewCount ?? parseCount(r._item.views) ?? 0; return x == null ? -2 : v < 300 ? -1 + x / 1000 : x; };
    return [...rows].sort((a, b) => key(b) - key(a) || b.score - a.score);
  }
  if (how === 'duree-desc' || how === 'duree-asc') {
    const d = (r) => (r._item.duration > 0 ? r._item.duration : null);
    return [...rows].sort((a, b) => (d(a) == null) - (d(b) == null) || (how === 'duree-desc' ? d(b) - d(a) : d(a) - d(b)) || b.score - a.score);
  }
  if (how === 'ajout') {
    // date d'ajout à la playlist si connue, sinon sa place (YouTube ajoute à la fin)
    const t = (r) => r._item.plAdded || 0;
    const p = (r) => r._item.plPos || 0;
    return [...rows].sort((a, b) => t(b) - t(a) || p(b) - p(a));
  }
  if (how === 'recent') {
    const t = (r) => r._item.ts || 0;
    return [...rows].sort((a, b) => t(b) - t(a) || b.score - a.score);
  }
  if (how === 'vues') {
    const v = (r) => r._item.viewCount ?? parseCount(r._item.views) ?? -1;
    return [...rows].sort((a, b) => v(b) - v(a) || b.score - a.score);
  }
  if (how === 'licence') {
    return [...rows].sort((a, b) => (a.onTopic === false) - (b.onTopic === false) || unreadPenalty(a) - unreadPenalty(b) || licRank(a) - licRank(b)
      || (a.license.category === 'upto' ? (b.license.limit || 0) - (a.license.limit || 0) : 0) || b.score - a.score);
  }
  return sortResults(rows, how);
}

function renderResults() {
  if (!session) return;
  const plan = session.plan;
  const items = [...session.items.values()].filter((i) => i.status === 'done' || i.status === 'unread');
  // Mode chaîne : tous les sons du beatmaker, sans les filtres de ta recherche (type beat,
  // licences cochées, BPM, durée) ; seules ses licences à lui (toutes cochées au départ).
  const ch = session.channel;
  $('#results').classList.toggle('in-channel', !!ch);
  const rows = items.map((item) => safeRow(item, plan)).filter((r) => r && (ch || r.isBeat || r._item.status === 'unread'));
  $('#results').hidden = !rows.length && !searching;
  const counts = Object.fromEntries(LIC_ORDER.map((c) => [c, 0]));
  rows.forEach((r) => counts[r.license.category]++);
  if (ch && !Array.isArray(ch.lics)) ch.lics = LIC_ORDER.slice();
  const lics = ch ? ch.lics : searchPrefs.licenses;
  renderPills($('#licPills'), counts, lics, (c) => {
    const set = new Set(lics);
    if (set.has(c)) set.delete(c); else set.add(c);
    if (ch) ch.lics = LIC_ORDER.filter((x) => set.has(x));
    else { searchPrefs.licenses = LIC_ORDER.filter((x) => set.has(x)); local.set('searchPrefs', searchPrefs); }
    renderResults();
  });
  const text = $('#findInput').value.trim();
  const bpm = ch ? null : searchPrefs.bpm;
  // « FFP ? à vérifier » (le titre le dit, YouTube cache la fin de la description) : montrée avec
  // les free for profit, après les sûres ; sinon une recherche entière peut disparaître
  const wanted = lics.length ? lics : LIC_ORDER;
  const maybe = (r) => r.license.titleOnly && wanted.includes('ffp') && !(searchPrefs.verifiedOnly && !ch);
  const filtered = filterResults(rows.filter((r) => wanted.includes(r.license.category) || maybe(r)).map((r) => ({ ...r, isBeat: true })), {
    licenses: LIC_ORDER,
    text,
    bpm: bpm ? { enabled: true, min: bpm.min, max: bpm.max, requireBpm: false } : undefined,
  });
  const minDur = ch ? 0 : Number(searchPrefs.minDur) || 0;
  const byDur = minDur ? filtered.filter((r) => !(r._item.duration > 0) || r._item.duration >= minDur) : filtered;
  const shown = searchPrefs.verifiedOnly && !ch ? byDur.filter((r) => r._item.status !== 'unread') : byDur;
  const sorted = sortRows(shown, $('#sort').value);
  const pendingN = [...session.items.values()].filter((i) => i.status === 'pending').length;
  const hiddenN = rows.length - sorted.length;
  $('#count').textContent = rows.length
    ? `${sorted.length} prod${sorted.length > 1 ? 's' : ''} affichée${sorted.length > 1 ? 's' : ''}${hiddenN ? ` · ${hiddenN} masquée${hiddenN > 1 ? 's' : ''} par les filtres` : ''}${searching && pendingN ? ` · ${pendingN} en cours de lecture` : ''}`
    : '';
  const grid = $('#grid');
  const skels = $$('.skel', grid);
  let newIndex = 0;
  const cards = sorted.map((r) => {
    const isNew = !rendered.has(r._item.id);
    const card = renderCard(r._item, r, { isNew, index: isNew ? Math.min(newIndex++, 12) : 0, plan });
    rendered.add(r._item.id);
    return card;
  });
  if (!cards.length && !skels.length && rows.length) {
    const on = [text ? `le mot « ${text} »` : null, bpm ? `le BPM (${bpm.min || '…'}–${bpm.max || '…'})` : null, minDur ? `la durée (${fmtTime(minDur)}+)` : null,
      searchPrefs.verifiedOnly && !ch ? '« vérifiées »' : null, rows.some((r) => !wanted.includes(r.license.category) && !maybe(r)) ? 'les licences' : null].filter(Boolean);
    grid.replaceChildren(h('div', { class: 'empty', style: 'grid-column: 1 / -1' }, h('h3', {}, `${rows.length} prod${rows.length > 1 ? 's' : ''} trouvée${rows.length > 1 ? 's' : ''}, mais cachée${rows.length > 1 ? 's' : ''} par tes filtres`),
      on.length ? h('p', {}, `Filtres en cause : ${on.join(', ')}.`) : null,
      h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { type: 'button', class: 'primary', onclick: clearFilters }, 'Tout afficher'))));
    return;
  }
  grid.replaceChildren(...cards, ...skels);
}

// Enlève les filtres (texte, BPM, durée, vérifiées), puis les licences si ça ne suffit pas
function clearFilters() {
  $('#findInput').value = '';
  Object.assign(searchPrefs, { bpm: null, minDur: null, verifiedOnly: false });
  if ($('#sort').value.startsWith('bpm')) { $('#sort').value = 'licence'; searchPrefs.sort = 'licence'; }
  $('#bpmPop').hidden = true; $('#durPop').hidden = true;
  syncBpmPill(); syncDurPill(); syncVerifiedPill();
  renderResults();
  if (!$('#grid').querySelector(':scope > :not(.empty)')) {
    if (session?.channel) session.channel.lics = LIC_ORDER.slice(); else searchPrefs.licenses = LIC_ORDER.slice();
    renderResults();
  }
  local.set('searchPrefs', searchPrefs);
}
function syncVerifiedPill() {
  $('#verifiedPill').classList.toggle('on', !!searchPrefs.verifiedOnly);
  $('#verifiedPill').setAttribute('aria-pressed', String(!!searchPrefs.verifiedOnly));
}
$('#verifiedPill').addEventListener('click', () => {
  searchPrefs.verifiedOnly = !searchPrefs.verifiedOnly;
  local.set('searchPrefs', searchPrefs); syncVerifiedPill(); renderResults();
});
$('#findInput').addEventListener('input', () => { clearTimeout(renderResults._t); renderResults._t = setTimeout(renderResults, 120); });
$('#sort').value = searchPrefs.sort || 'licence';
$('#sort').addEventListener('change', () => { if ($('#sort').value !== 'ajout') { searchPrefs.sort = $('#sort').value; local.set('searchPrefs', searchPrefs); } renderResults(); });
function syncBpmPill() {
  const on = !!searchPrefs.bpm;
  $('#bpmPill').classList.toggle('on', on);
  $('#bpmPill').textContent = on ? `${searchPrefs.bpm.min || '…'}–${searchPrefs.bpm.max || '…'} BPM` : 'BPM';
}
$('#bpmPill').addEventListener('click', () => {
  const pop = $('#bpmPop');
  pop.hidden = !pop.hidden;
  $('#bpmPill').setAttribute('aria-expanded', String(!pop.hidden));
  if (!pop.hidden) {
    const range = searchPrefs.bpm || session?.plan?.bpmRange || { min: 130, max: 160 };
    $('#bpmMin').value = range.min || '';
    $('#bpmMax').value = range.max || '';
    searchPrefs.bpm = { min: Number($('#bpmMin').value) || null, max: Number($('#bpmMax').value) || null };
    if (['licence', 'pertinence'].includes($('#sort').value)) $('#sort').value = 'bpm-asc';
    if ($('#sort').value !== 'ajout') searchPrefs.sort = $('#sort').value;
    local.set('searchPrefs', searchPrefs); syncBpmPill(); renderResults();
    $('#bpmMin').focus();
  }
});
['#bpmMin', '#bpmMax'].forEach((s) => $(s).addEventListener('input', () => {
  searchPrefs.bpm = { min: Number($('#bpmMin').value) || null, max: Number($('#bpmMax').value) || null };
  local.set('searchPrefs', searchPrefs); syncBpmPill(); renderResults();
}));
// Durée minimum : 1:00+, 2:00+, 3:00+ ou une durée libre (« 2:20 »)
function syncDurPill() {
  const v = Number(searchPrefs.minDur) || 0;
  $('#durPill').classList.toggle('on', !!v);
  $('#durPill').textContent = v ? `${fmtTime(v)}+` : 'Durée';
  $$('#durPop [data-dur]').forEach((b) => b.classList.toggle('on', Number(b.dataset.dur) === v));
}
function setMinDur(v) {
  searchPrefs.minDur = v > 0 ? v : null;
  local.set('searchPrefs', searchPrefs);
  syncDurPill();
  renderResults();
}
$('#durPill').addEventListener('click', () => {
  const pop = $('#durPop');
  pop.hidden = !pop.hidden;
  $('#durPill').setAttribute('aria-expanded', String(!pop.hidden));
  if (!pop.hidden) $('#durMin').value = searchPrefs.minDur ? fmtTime(searchPrefs.minDur) : '';
});
$$('#durPop [data-dur]').forEach((b) => b.addEventListener('click', () => { $('#durMin').value = fmtTime(Number(b.dataset.dur)); setMinDur(Number(b.dataset.dur)); }));
$('#durMin').addEventListener('input', () => {
  const v = parseMinDur($('#durMin').value);
  $('#durMin').classList.toggle('bad', !!$('#durMin').value.trim() && v == null);
  if (v != null || !$('#durMin').value.trim()) setMinDur(v || 0);
});
$('#durClear').addEventListener('click', () => {
  $('#durPop').hidden = true;
  $('#durPill').setAttribute('aria-expanded', 'false');
  setMinDur(0);
});
syncDurPill();

$('#bpmClear').addEventListener('click', () => {
  searchPrefs.bpm = null;
  $('#bpmPop').hidden = true;
  $('#bpmPill').setAttribute('aria-expanded', 'false');
  if ($('#sort').value.startsWith('bpm')) $('#sort').value = 'licence';
  if ($('#sort').value !== 'ajout') searchPrefs.sort = $('#sort').value;
  local.set('searchPrefs', searchPrefs); syncBpmPill(); renderResults();
});

// « Comment j'ai cherché »
$('#howBtn').addEventListener('click', () => {
  if (!session) return;
  const p = session.plan;
  const counts = (q) => [...session.items.values()].filter((i) => (i.foundBy || []).includes(q)).length;
  openDrawer('Comment j’ai cherché', [
    h('p', { class: 'muted', style: 'margin:0' }, `Pour « ${session.prompt} », voici ce que l’algo a compris et les recherches lancées sur YouTube.`),
    p.recognized?.length ? h('div', { class: 'd-sec' }, h('h4', {}, 'Rappeurs reconnus'), h('div', { class: 'alist' }, p.recognized.map((r) => h('div', { class: 'arow' },
      h('b', {}, r.name, ' ', h('em', { class: `flag${r.type === 'us' ? ' us' : ''}` }, r.type === 'fr' ? 'FR' : 'US')),
      h('div', { class: 'a-styles' }, r.styles.join(' · '), r.note ? ` — ${r.note}` : ''),
      r.us.length ? h('div', { class: 'a-us' }, 'Même son que : ', h('strong', {}, r.us.join(', '))) : null)))) : null,
    h('div', { class: 'plan-grid' },
      h('div', { class: 'plan-card' }, h('h4', {}, 'Ambiances'), h('div', { class: 'tags' }, p.moods.length ? p.moods.map((m) => h('span', { class: 'tag' }, m.label)) : h('span', { class: 'muted' }, 'aucune reconnue'))),
      h('div', { class: 'plan-card' }, h('h4', {}, 'Courants de rap'), h('div', { class: 'tags' }, p.genres.map((g) => h('span', { class: 'tag' }, g.label)))),
      h('div', { class: 'plan-card' }, h('h4', {}, 'Artistes US'), h('div', { class: 'tags' }, p.artists.map((a) => h('span', { class: 'tag' }, a.name)))),
      h('div', { class: 'plan-card' }, h('h4', {}, 'BPM conseillé'), h('div', { class: 'bpm-big' }, `${p.bpmRange.min}–${p.bpmRange.max}`, h('small', {}, 'BPM')))),
    h('div', { class: 'd-sec' }, h('h4', {}, `Recherches YouTube (${session.done.length})`),
      h('ul', { class: 'qlist' }, session.done.map((q) => h('li', {}, h('span', {}, q), h('em', {}, `${counts(q)} vidéos`),
        h('a', { href: ytSearchUrl(q), target: '_blank', rel: 'noopener', 'aria-label': 'Ouvrir sur YouTube' }, icon('ext')))))),
  ]);
});

function saveSession() {
  if (!session) return;
  const items = [...session.items.values()].filter((i) => i.status !== 'pending')
    .map(({ id, url, title, views, viewCount, likeCount, age, foundBy, status, description, partial, duration, channel, channelId, channelAvatar, ts }) => ({ id, url, title, views, viewCount, likeCount, age, foundBy, status, description, partial, duration, channel, channelId, channelAvatar, ts }));
  local.set('session', { prompt: session.prompt, done: session.done, at: session.at, items, channel: session.channel || null });
}
function restoreSession() {
  const s = local.get('session', null);
  if (!s || typeof s.prompt !== 'string' || !Array.isArray(s.items)) return;
  s.items = s.items.filter((i) => i && typeof i.id === 'string')
    .map((i) => ({ ...i, title: String(i.title || 'Vidéo YouTube'), foundBy: Array.isArray(i.foundBy) ? i.foundBy : [], status: i.status === 'pending' ? 'unread' : (i.status || 'done') }));
  if (!s.items.length) return;
  if (!Array.isArray(s.done)) s.done = [];
  promptEl.value = s.prompt;
  syncChips();
  renderRecognized();
  const ch = s.channel && typeof s.channel === 'object' ? { id: String(s.channel.id || ''), name: String(s.channel.name || '').slice(0, 80), avatar: String(s.channel.avatar || ''), next: s.channel.next || null, end: !!s.channel.end, uploads: s.channel.uploads || '' } : null;
  session = { prompt: s.prompt, plan: buildPlan(ch ? `${ch.name} type beat` : s.prompt, { licenses: searchPrefs.licenses, device, depth: device === 'mobile' ? 'rapide' : 'normal' }), done: s.done || [], items: new Map(s.items.map((i) => [i.id, i])), at: s.at, ...(ch ? { channel: ch } : {}) };
  if (ch) { promptEl.value = ''; $('#sort').value = 'recent'; renderChannelBar(); }
  rendered = new Set(s.items.map((i) => i.id));
  $('#hero').classList.add('compact');
  $('#results').hidden = false;
  const unread = s.items.filter((i) => i.status === 'unread').length;
  setStatus(`${s.items.length} prods · ${s.items.length - unread} descriptions lues et vérifiées`, 1, true);
  renderResults();
  prewarmPlayer();
}

// ---------------------------------------------------------------------------
// Historique & recherches favorites

function saveHistory() {
  const key = session.prompt.toLowerCase();
  const old = state.history.find((e) => e.prompt?.toLowerCase() === key);
  const entry = {
    id: old?.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    prompt: session.prompt, date: session.at, device,
    queries: session.done.slice(), favorite: old?.favorite || false, name: old?.name,
    genres: session.plan.genres.map((g) => g.label), artists: session.plan.artists.map((a) => a.name),
    counts: old?.counts || null, runs: (old?.runs || 0) + 1,
  };
  state.history = [entry, ...state.history.filter((e) => e.id !== entry.id)];
  persist.save('history');
  renderHistory();
}
function updateHistory() {
  const e = state.history.find((x) => x.prompt?.toLowerCase() === session.prompt.toLowerCase());
  if (!e) return;
  const counts = Object.fromEntries(LIC_ORDER.map((c) => [c, 0]));
  for (const item of session.items.values()) if (item.status !== 'pending') counts[analyzed(item, session.plan).license.category]++;
  updateEntry(e.id, { counts, queries: session.done.slice() });
}
function updateEntry(id, patch) {
  state.history = state.history.map((e) => (e.id === id ? { ...e, ...patch } : e));
  persist.save('history');
  renderHistory(); renderSavedSearches(); updateDots();
}
function relaunch(e) { promptEl.value = e.prompt; syncChips(); renderRecognized(); showView('search'); startSearch(); }

function historyRow(e, i) {
  if (!e.prompt) return null;
  const total = e.counts ? Object.values(e.counts).reduce((a, b) => a + b, 0) : null;
  const star = h('button', { type: 'button', class: `icon-btn star${e.favorite ? ' on' : ''}`, 'aria-label': e.favorite ? 'Retirer des favoris' : 'Mettre en favori', 'aria-pressed': String(!!e.favorite),
    onclick: () => { updateEntry(e.id, { favorite: !e.favorite }); toast(e.favorite ? 'Retirée des favoris' : 'Recherche ajoutée aux favoris'); } }, icon('star'));
  const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Supprimer', onclick: () => {
    const before = state.history;
    state.history = state.history.filter((x) => x.id !== e.id);
    persist.save('history'); renderHistory(); renderSavedSearches(); updateDots();
    toast('Recherche supprimée', { label: 'Annuler', run: () => { state.history = before; persist.save('history'); renderHistory(); renderSavedSearches(); updateDots(); } });
  } }, icon('trash'));
  return h('div', { class: 'row-item', style: `--i:${Math.min(i, 12)}` },
    h('div', { class: 'ri-main' },
      h('div', { class: 'ri-title' }, e.name || e.prompt),
      h('div', { class: 'ri-sub' },
        h('span', {}, new Date(e.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })),
        total != null ? h('span', {}, `${total} prods`) : null,
        ...(e.counts ? ['ffp', 'upto'].filter((c) => e.counts[c]).map((c) => h('span', { class: `n cat-${c}` }, `${e.counts[c]} ${SHORT[c]}`)) : [])),
      h('div', { class: 'ri-q', title: (e.queries || []).join(' · ') }, `Recherches : ${(e.queries || []).join(' · ')}`)),
    h('div', { class: 'ri-actions' }, star, h('button', { type: 'button', class: 'primary', onclick: () => relaunch(e) }, 'Relancer'), del));
}
function renderHistory() {
  const list = state.history.filter((e) => e.prompt);
  $('#clearHistory').hidden = !list.length;
  $('#historyList').replaceChildren(...(list.length ? list.map(historyRow)
    : [h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon('clock')), h('h3', {}, 'Aucune recherche pour l’instant'), h('p', {}, 'Tes recherches apparaîtront ici, avec les requêtes utilisées sur YouTube.'), h('button', { type: 'button', class: 'primary', onclick: () => showView('search') }, 'Lancer une recherche'))]));
}
let clearArmed = null;
$('#clearHistory').addEventListener('click', () => {
  const btn = $('#clearHistory');
  if (!clearArmed) { btn.textContent = 'Confirmer (favoris gardés)'; clearArmed = setTimeout(() => { btn.textContent = 'Tout effacer'; clearArmed = null; }, 4000); return; }
  clearTimeout(clearArmed); clearArmed = null; btn.textContent = 'Tout effacer';
  state.history = state.history.filter((e) => e.favorite);
  persist.save('history'); renderHistory(); renderSavedSearches(); updateDots();
  toast('Historique effacé');
});

// ---------------------------------------------------------------------------
// Favoris : prods + recherches

function setSeg(s) {
  $$('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.seg === s));
  $('#savedProds').hidden = s !== 'prods';
  $('#savedSearches').hidden = s !== 'searches';
}
$$('.seg-btn').forEach((b) => b.addEventListener('click', () => setSeg(b.dataset.seg)));
const savedPrefs = Object.assign({ licenses: LIC_ORDER.slice() }, local.get('savedPrefs', null) || {});
if (!Array.isArray(savedPrefs.licenses)) savedPrefs.licenses = LIC_ORDER.slice();
function renderSavedProds() {
  const rows = state.beats.map((b) => safeRow(b, null)).filter(Boolean);
  const counts = Object.fromEntries(LIC_ORDER.map((c) => [c, 0]));
  rows.forEach((r) => counts[r.license.category]++);
  $('#savedPills').hidden = !rows.length;
  renderPills($('#savedPills'), counts, savedPrefs.licenses, (c) => {
    const set = new Set(savedPrefs.licenses);
    if (set.has(c)) set.delete(c); else set.add(c);
    savedPrefs.licenses = LIC_ORDER.filter((x) => set.has(x));
    local.set('savedPrefs', savedPrefs);
    renderSavedProds();
  });
  const shown = rows.filter((r) => savedPrefs.licenses.includes(r.license.category));
  $('#savedGrid').replaceChildren(...(rows.length
    ? shown.map((r, i) => renderCard(r._item, r, { isNew: true, index: Math.min(i, 10) }))
    : [h('div', { class: 'empty', style: 'grid-column: 1 / -1' }, h('div', { class: 'empty-ico' }, icon('heart')), h('h3', {}, 'Aucune prod en favori'), h('p', {}, 'Clique sur le cœur d’une prod pour la retrouver ici.'), h('button', { type: 'button', class: 'primary', onclick: () => showView('search') }, 'Chercher des prods'))]));
}
function renderSavedSearches() {
  const favs = state.history.filter((e) => e.favorite && e.prompt);
  $('#savedSearches').replaceChildren(...(favs.length ? favs.map(historyRow)
    : [h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, icon('star')), h('h3', {}, 'Aucune recherche favorite'), h('p', {}, 'Dans l’historique, clique sur l’étoile d’une recherche pour la relancer en un clic.'))]));
}
function updateDots() {
  const favSearches = state.history.filter((e) => e.favorite && e.prompt).length;
  const n = state.beats.length + favSearches;
  $('#savedDot').hidden = !n;
  $('#savedDot').textContent = n;
  $('#nProds').textContent = state.beats.length;
  $('#nSearches').textContent = favSearches;
}

// ---------------------------------------------------------------------------
// Vérifier une prod (lien YouTube, ou titre + description collés)

const EXAMPLES = [['Titre trompeur', 'demo-baby1'], ['Up to 5K', 'demo-uzi2'], ['Vraiment free', 'demo-uzi3']];
$('#openVerify').addEventListener('click', openVerify);
// Paramètres : une ligne = un interrupteur (comme dans le programme PC), retenu d'une fois sur l'autre
function setRow(title, sub, on, change) {
  const b = h('button', { type: 'button', class: 'set-row', role: 'switch', 'aria-checked': String(on), 'aria-label': title }, h('span', { class: 'set-txt' }, h('b', {}, title), h('small', {}, sub)), h('span', { class: 'set-sw', 'aria-hidden': 'true' }, h('i', {})));
  b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); change(v); });
  return b;
}
const sfxRow = () => setRow('Bruitages', 'Un petit son au survol et au clic, selon l’objet. Jamais pendant qu’une musique joue.', local.get('sfx', true) !== false, (v) => { if (!v) sfxPlay('off', { big: true }); local.set('sfx', v); if (v) sfxLoad(); });
function openSettings() {
  if (pcApp() && m3.on) { showView('settings'); return; }  // Melofinds PC : une page de la machine
  openDrawer('Paramètres', [
    setRow('Activer le mode 3D', 'Melofinds devient un studio en 3D : une machine géante sert de menu. Demande un appareil assez puissant.', m3.on, (v) => {
      if (v) closeDrawer();
      m3Set(v);
      toast(v ? 'Mode 3D activé' : 'Mode 3D désactivé');
    }),
    m3.on ? sfxRow() : null,
    h('p', { class: 'hint' }, 'Ton choix est gardé sur cet appareil.'),
  ]);
}
$('#openSettings').addEventListener('click', openSettings);

function openVerify() {
  const url = h('input', { id: 'vUrl', type: 'url', placeholder: 'https://www.youtube.com/watch?v=…', inputmode: 'url' });
  const title = h('input', { id: 'vTitle', type: 'text', placeholder: 'Titre de la vidéo' });
  const desc = h('textarea', { id: 'vDesc', placeholder: 'Colle ici la description complète' });
  const result = h('div', { style: 'display:grid; gap:14px' });
  const readBtn = h('button', { type: 'button', class: 'ghost', hidden: true }, 'Lire la description depuis YouTube');
  const keep = h('button', { type: 'button', class: 'primary', disabled: true }, icon('heart'), 'Ajouter aux favoris');
  const draft = () => {
    const id = youtubeId(url.value);
    return { id: id || `m-${strip(title.value).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`, url: id ? `https://www.youtube.com/watch?v=${id}` : '', title: title.value.trim(), description: desc.value.trim().slice(0, DESC_MAX), status: 'done' };
  };
  const update = () => {
    const b = draft();
    readBtn.hidden = !youtubeId(url.value);
    const has = !!(b.title || b.description);
    keep.disabled = !has || isSaved(b.id);
    if (!has) { result.replaceChildren(); return; }
    const r = analyzed(b, null);
    result.replaceChildren(verdictBox(r.license, false), ...beatDetails(b, r).filter(Boolean));
  };
  const readFromLink = async () => {
    const id = youtubeId(url.value);
    if (!id) return;
    readBtn.disabled = true;
    readBtn.replaceChildren(h('span', { class: 'spinner' }), 'Lecture…');
    try {
      let pages = await readPages([id], 'www.youtube.com');
      let page = pages.get(id);
      let d = cleanDescription(page?.text, page?.title);
      if (!useful(d)) { pages = await readPages([id], 'm.youtube.com'); page = pages.get(id) || page; d = cleanDescription(page?.text, page?.title); }
      if (page?.title) title.value = page.title;
      if (useful(d)) desc.value = d; else toast('Description illisible : colle-la à la main.');
      update();
    } catch (e) {
      toast(errorKind(e) === 'connect' ? 'Branche Parallel Search pour lire les liens (claude.ai → Connecteurs).' : 'Lecture impossible : colle la description à la main.');
    } finally {
      readBtn.disabled = false;
      readBtn.replaceChildren('Lire la description depuis YouTube');
    }
  };
  readBtn.addEventListener('click', readFromLink);
  url.addEventListener('paste', () => setTimeout(() => { update(); if (youtubeId(url.value)) readFromLink(); }, 0));
  [url, title, desc].forEach((el) => el.addEventListener('input', () => { clearTimeout(update._t); update._t = setTimeout(update, 120); }));
  keep.addEventListener('click', () => { const b = draft(); if (!isSaved(b.id)) toggleSaved(b); update(); });
  openDrawer('Vérifier une prod', [
    h('p', { class: 'muted', style: 'margin:0' }, 'Colle le lien d’une vidéo : je lis sa description et je te dis si tu peux vraiment sortir ton son sur Spotify.'),
    h('label', { class: 'field', for: 'vUrl' }, 'Lien YouTube', url),
    readBtn,
    h('label', { class: 'field', for: 'vTitle' }, 'Titre', title),
    h('label', { class: 'field', for: 'vDesc' }, 'Description', desc),
    h('div', { class: 'chips', style: 'justify-content:flex-start; margin:0' }, h('span', { class: 'hint', style: 'align-self:center' }, 'Exemples :'),
      EXAMPLES.map(([label, vid]) => h('button', { type: 'button', class: 'chip', onclick: () => { const v = DEMO_VIDEOS.find((x) => x.id === vid); url.value = ''; title.value = v.title; desc.value = v.description; update(); } }, label))),
    result,
    keep,
  ]);
  setTimeout(() => url.focus(), 80);
}

// ---------------------------------------------------------------------------
// Avis de Claude (facultatif, capacité « sample »)

let sampleFn = null;
async function askClaude(item, slot) {
  slot.replaceChildren(h('span', { class: 'spinner' }), 'Claude lit la description…');
  const prompt = [
    'Tu aides un rappeur à savoir s’il peut sortir un son sur Spotify avec une prod (beat) trouvée sur YouTube.',
    'Lis le titre et la description. La description fait foi sur le titre.',
    'Catégories : "ffp" = free for profit sans limite ; "upto" = free for profit jusqu’à une limite de streams ; "fnp" = gratuit seulement non commercial, payer pour Spotify ; "paid" = payant ou vendue ; "unknown" = rien de clair.',
    'Réponds UNIQUEMENT avec ce JSON : {"categorie": "ffp|upto|fnp|paid|unknown", "limite_streams": nombre ou null, "explication": "2 phrases max en français simple", "citation": "phrase exacte qui décide, ou vide"}',
    '', `TITRE : ${item.title}`, 'DESCRIPTION :', String(item.description || '').slice(0, 6000),
  ].join('\n');
  try {
    const a = await sampleFn.json(prompt);
    const cat = CATEGORIES[a?.categorie] ? a.categorie : 'unknown';
    const algo = analyzed(item, null).license.category;
    slot.replaceChildren(h('div', { class: `claude-box cat-${cat}` },
      h('b', {}, `Claude : ${cat === 'upto' && a.limite_streams ? `Up to ${formatCount(Number(a.limite_streams))} streams` : CATEGORIES[cat].label}`),
      h('div', {}, String(a.explication || '')), a.citation ? h('q', {}, String(a.citation)) : null,
      h('div', { class: 'hint', style: 'margin-top:6px' }, cat === algo ? 'Même verdict que l’algo.' : `L’algo dit « ${CATEGORIES[algo].label} » : relis la description pour trancher.`)));
  } catch (e) {
    slot.replaceChildren(e?.code === 'not_granted' ? 'Tu n’as pas autorisé Claude pour cette page.' : e?.code === 'rate_limited' ? 'Trop de demandes : réessaie dans un moment.' : 'Claude n’a pas pu répondre.');
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e?.code)) sampleFn = null;
  }
}

// ---------------------------------------------------------------------------
// Démarrage

// ---------------------------------------------------------------------------
// Télécharger sur mon PC (version web) : l'app envoie la prod via ntfy.sh
// (messages gratuits, sans compte) ; le programme MelofindsPC.exe, sur le PC,
// la récupère et la télécharge avec yt-dlp. Marche en 5G comme en Wi-Fi.
// Le PC répond sur le sujet <code>-ok : en ligne, prod téléchargée, erreur.

const NTFY = 'https://ntfy.sh';
function pcCode() {
  let c = String(local.get('pcCode', '') || '');
  if (!/^melofinds-[a-f0-9]{32}$/.test(c)) {
    c = `melofinds-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
    local.set('pcCode', c);
  }
  return c;
}
const randHex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
// Clé secrète : elle ne passe JAMAIS par ntfy. Elle signe chaque envoi (HMAC-SHA256) ;
// le programme du PC ignore tout envoi sans la bonne signature.
function pcKey() {
  let k = String(local.get('pcKey', '') || '');
  if (!/^[a-f0-9]{64}$/.test(k)) { k = randHex(32); local.set('pcKey', k); }
  return k;
}
// Nom court de cet appareil, affiché dans « Appareils » sur le PC (ex. « iPhone · Safari »)
function deviceLabel() {
  const ua = navigator.userAgent || '';
  const dev = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Appareil';
  const br = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return br ? `${dev} · ${br}` : dev;
}
async function signed(obj) {
  const p = JSON.stringify({ mf: 2, ts: Date.now(), n: randHex(16), dev: deviceLabel(), ...obj });
  const raw = new Uint8Array(pcKey().match(/../g).map((x) => parseInt(x, 16)));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(p)));
  return JSON.stringify({ p, s: Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('') });
}
const pc = { queue: local.get('pcQueue', {}) || {}, info: local.get('pcInfo', null), es: null, onPong: null, cur: null, pairing: null };
function savePc() {
  const ids = Object.keys(pc.queue).sort((a, b) => (pc.queue[b].at || 0) - (pc.queue[a].at || 0)).slice(0, 150);
  pc.queue = Object.fromEntries(ids.map((id) => [id, pc.queue[id]]));
  local.set('pcQueue', pc.queue);
}
async function ntfyPublish(payload) {
  // Corps en texte brut, sans en-tête spécial : pas de requête préalable CORS.
  // Signé une fois : un envoi répété garde le même numéro, le PC ne le traite qu'une fois.
  let body = await signed(payload);
  // Site affiché dans Melofinds PC : directement au programme du PC, sans internet ni limite
  const br = typeof window.mfPc === 'object' && window.mfPc;
  if (br) {
    try { const r = await br.call('send', { code: pcCode(), body }); pcLocal.at = Date.now(); pcLocal.online = !!r?.online; return; } catch (e) {
      // cette page n'est plus reliée au PC (appareil retiré de la liste) : elle se relie toute seule
      if (/inconnu/i.test(String(e?.message || e))) {
        try {
          const p = await br.call('pairwin', {});
          if (/^melofinds-[a-f0-9]{32}$/.test(p?.code) && /^[a-f0-9]{64}$/.test(p?.key)) {
            local.set('pcCode', p.code); local.set('pcKey', p.key);
            pc.es?.close(); pc.es = null; listenPc();
            body = await signed(payload);
            const r = await br.call('send', { code: pcCode(), body });
            pcLocal.at = Date.now(); pcLocal.online = !!r?.online;
            return;
          }
        } catch { /* repli : ntfy.sh */ }
      }
    }
  }
  // Appli Android sur le même Wi-Fi que le PC : en direct, sans ntfy.sh ni sa limite d'envois
  if (await wifiSend(body)) return;
  let last = null;
  for (const wait of [0, 1500, 6000]) {  // coupure d'une seconde, ou ntfy.sh qui demande de ralentir (429)
    if (wait) await new Promise((r) => setTimeout(r, wait));
    let res;
    try { res = await fetch(`${NTFY}/${pcCode()}`, { method: 'POST', body }); } catch { last = Object.assign(new Error('network'), { net: true }); continue; }
    if (res.ok) return;
    last = Object.assign(new Error(`ntfy ${res.status}`), { limit: res.status === 429, status: res.status });
    if (res.status !== 429 && res.status < 500) break;
  }
  throw last;
}
// Message d'erreur d'envoi au PC : vraie coupure, ou limite du relais gratuit ntfy.sh
const NTFY_LIMIT_MSG = 'ntfy.sh (le relais gratuit entre le site et ton PC) limite les envois depuis ta connexion : réessaie dans une minute';
function netMsg(e) { return e?.limit ? NTFY_LIMIT_MSG : e?.status ? `ntfy.sh a refusé l’envoi (erreur ${e.status}) : réessaie dans un moment` : 'Pas de réseau'; }
const pcLocal = { at: 0, online: false };  // dernier envoi direct au PC (site dans le logiciel)

// Message du PC (ntfy.sh, ou boîte locale quand le site est dans le logiciel)
function handlePcMsg(d) {
  if (d?.event && d.event !== 'message') return;
  let m;
  try { m = JSON.parse(d.message || '{}'); } catch { return; }
  if (!m || typeof m !== 'object') return;
  const fresh = (d.time || 0) * 1000 > Date.now() - 90e3;
  // N'importe quel message du PC (liste, son, réponse…) prouve qu'il est en ligne : pas besoin
  // d'attendre son « signe de vie » (qui peut sauter quand ntfy.sh limite les envois).
  const at = (d.time || 0) * 1000;
  if (pc.info && !m.pc && !m.pong && at > (pc.info.at || 0)) {
    pc.info = { ...pc.info, at, offline: false, why: '' };
    local.set('pcInfo', pc.info);
  }
  if (onPcViewMessage(d, m, fresh)) return;
  if (m.update) {
    if (fresh) {
      if (m.update === 'none') toast(`Ton PC est déjà à jour (version ${String(m.version || '')})`);
      else if (m.update === 'start') toast(`Ton PC installe la version ${String(m.version || '')}…`);
      else toast(`Mise à jour impossible : ${String(m.err || '').slice(0, 80)}`);
    }
    return;
  }
  if (Array.isArray(m.lan)) wifiLearn(m.lan);
  if (m.pr || m.prf) { onPromoRemote(d, m); return; }  // onglet Promo (réponses du PC)
  if (m.pc === 'online' || m.pc === 'alive' || m.pc === 'offline' || m.pong) {
    const at = (d.time || 0) * 1000;
    if (at >= (pc.info?.at || 0)) {
      pc.info = { ...(pc.info || {}), at, offline: m.pc === 'offline', why: m.pc === 'offline' ? String(m.why || '').slice(0, 20) : '', version: String(m.version || pc.info?.version || ''), dossier: String(m.dossier || pc.info?.dossier || ''), name: String(m.name || pc.info?.name || '') };
      local.set('pcInfo', pc.info);
    }
    if (m.pong && pc.onPong) pc.onPong(m);
    if (m.pong || m.pc === 'online' || m.pc === 'alive') pcPairDone();
    // Le PC vient de se rallumer : on renvoie ce qui a pu expirer pendant qu'il était éteint.
    if (m.pc === 'online' && fresh) { setTimeout(resendPending, 15e3); setTimeout(() => pcSync(true), 20e3); }
    syncPcUi();
    return;
  }
  const id = String(m.v || '');
  if (!/^[\w-]{11}$/.test(id)) return;
  if (m.cancel) {  // le PC a bien sauté la prod annulée
    if (pc.queue[id] && pc.queue[id].state !== 'done' && (pc.queue[id].lastSent || 0) <= (d.time || 0) * 1000 + 5000) { delete pc.queue[id]; savePc(); syncPcUi(); }
    return;
  }
  const cur = pc.queue[id] || { t: id, at: (d.time || 0) * 1000 };
  // Réponse à un envoi plus ancien (relue au rechargement de la page) : on l'ignore,
  // sinon une vieille réponse « téléchargée » validerait un nouvel envoi pas encore fait.
  if (cur.lastSent && (d.time || 0) * 1000 < cur.lastSent - 5000) return;
  if (cur.state === 'done' && !m.ok) return;
  const was = cur.state;
  // Ce que le PC a trouvé sur Tunebat (affiché en bleu dans l'app)
  if (m.ok && m.tb && typeof m.tb === 'object') {
    const bpm = Number(m.tb.bpm) >= 50 && Number(m.tb.bpm) <= 220 ? Math.round(Number(m.tb.bpm)) : null;
    const key = /^[A-G][#b]? (min|maj)$/.test(String(m.tb.key || '')) ? String(m.tb.key) : null;
    if (bpm || key) {
      tbStore(id, { ...(tbFor(id) || {}), ...(bpm ? { bpm } : {}), ...(key ? { key } : {}), at: Date.now() });
      const it = session?.items?.get(id);
      if (it) refreshItem(it);
    }
  }
  pc.queue[id] = { ...cur, state: m.ok ? 'done' : 'error', file: m.file ? String(m.file) : cur.file, err: m.err ? String(m.err) : null, ...(m.lic ? { lic: String(m.lic) } : {}) };
  if (pc.cur?.v === id) pc.cur = null;
  pc.info = { ...(pc.info || {}), at: Math.max(pc.info?.at || 0, (d.time || 0) * 1000) };
  local.set('pcInfo', pc.info);
  savePc();
  syncPcUi();
  if (fresh && was !== pc.queue[id].state) {
    toast(m.ok ? (m.deja ? `Déjà sur ton PC : ${String(m.file || displayTitle(cur.t)).slice(0, 80)}` : m.lic === 'fnp' ? `Sur ton PC : ${displayTitle(cur.t)} · le PC a lu toute la description : pas libre pour Spotify, rangée en [F]` : `Sur ton PC : ${displayTitle(cur.t)}`)
      : `Le PC n’a pas pu télécharger : ${String(m.err || '').slice(0, 80)}`);
  }}
// --- Même Wi-Fi que le PC (appli Android) : le téléphone parle au programme du PC en direct,
// sans ntfy.sh. Chez toi, le téléphone et le PC partagent la limite d'envois de ntfy.sh (même
// connexion internet) : en direct, plus de limite. Loin de chez toi : ntfy.sh, comme avant.
const WIFI_RE = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):(\d{4,5})$/;
const wifi = { addrs: (local.get('pcWifi', []) || []).filter((a) => WIFI_RE.test(a)).slice(0, 6), seq: 0, ok: 0, fail: 0, running: false };
const wifiOn = () => Date.now() - wifi.ok < 75e3;
function wifiLearn(list, first = false) {
  const got = (list || []).map(String).filter((a) => WIFI_RE.test(a)).slice(0, 4);
  if (!got.length) return;
  const next = first ? [...got, ...wifi.addrs.filter((a) => !got.includes(a))] : [...wifi.addrs.filter((a) => got.includes(a)), ...got.filter((a) => !wifi.addrs.includes(a))];
  wifi.addrs = next.slice(0, 6);
  local.set('pcWifi', wifi.addrs);
  wifiStart();
}
async function wifiCall(path, body, timeout, bin = false, b64 = null) {
  if (!nativeYt.wifi || !wifi.addrs.length) return null;
  for (const a of [...wifi.addrs]) {
    const [host, port] = a.split(':');
    try {
      const r = await mfn().wifiPc({ host, port: Number(port), path, ...(body != null ? { body } : {}), ...(b64 != null ? { b64 } : {}), timeout, bin });
      if (wifi.addrs[0] !== a) { wifi.addrs = [a, ...wifi.addrs.filter((x) => x !== a)]; local.set('pcWifi', wifi.addrs); }
      return r;
    } catch { /* adresse suivante */ }
  }
  return null;
}
async function wifiSend(body) {
  if (!nativeYt.wifi || !wifi.addrs.length || !pcCode() || (wifi.fail && Date.now() - wifi.fail < 20e3 && !wifiOn())) return false;
  const r = await wifiCall(`/mf/${pcCode()}/send`, body, 3000);
  if (r?.status === 200) { wifi.ok = Date.now(); wifiStart(); return true; }
  wifi.fail = Date.now();
  return false;
}
// Relève les réponses du PC en continu, tant que l'appli est ouverte et le PC joignable
async function wifiStart() {
  if (wifi.running || !nativeYt.wifi || !wifi.addrs.length || !pcCode()) return;
  wifi.running = true;
  try {
    while (document.visibilityState === 'visible' && wifi.addrs.length && pcCode()) {
      const code = pcCode();
      const r = await wifiCall(`/mf/${code}/recv?since=${wifi.seq}&wait=20`, null, 26000);
      if (code !== pcCode()) continue;
      let d = null;
      try { d = r?.status === 200 ? JSON.parse(r.text || '{}') : null; } catch { d = null; }
      if (!d) {
        const was = wifiOn();
        wifi.ok = 0;
        if (was) syncPcUi();
        await new Promise((res) => setTimeout(res, 30e3));
        continue;
      }
      const was = wifiOn();
      wifi.ok = Date.now();
      if (Number(d.seq) < wifi.seq) wifi.seq = 0;  // le programme du PC a redémarré
      // le PC répond en direct (il ne répond qu'à un appareil relié) : il est en ligne
      pc.info = { ...(pc.info || {}), at: Date.now(), offline: false, why: '', version: String(d.v || pc.info?.version || '') };
      local.set('pcInfo', pc.info);
      for (const ev of Array.isArray(d.ev) ? d.ev : []) {
        wifi.seq = Math.max(wifi.seq, Number(ev.seq) || 0);
        const fid = String(ev?.attachment?.lan || '');
        if (/^[a-f0-9]{24}$/.test(fid)) ev.attachment = { ...ev.attachment, url: `wifi:${fid}` };
        handlePcMsg(ev);
      }
      if (!was) { syncPcUi(); pcPairDone(); }
    }
  } finally {
    wifi.running = false;
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wifiStart(); });

function listenPc() {
  if (!WEB || pc.es || typeof EventSource === 'undefined') return;
  const since = Math.floor((Date.now() - 12 * 3600e3) / 1000);
  const es = new EventSource(`${NTFY}/${pcCode()}-ok/sse?since=${since}`);
  pc.es = es;
  es.onmessage = (e) => { let d; try { d = JSON.parse(e.data); } catch { return; } handlePcMsg(d); };
  es.onerror = () => { /* EventSource se reconnecte tout seul */ };
}

// Fiche gardée avec chaque envoi : on peut l'ouvrir depuis la file d'attente, même après
// une autre recherche ou un rechargement de la page.
function pcSnapshot(item, id) {
  const pick = ({ url, title, description, views, viewCount, likeCount, age, partial, status, duration, channel, channelId, channelAvatar }) =>
    ({ id, url: url || `https://www.youtube.com/watch?v=${id}`, title, description: String(description || '').slice(0, 2500), views, viewCount, likeCount, age, partial, status, duration, channel, channelId, channelAvatar });
  return pick(item || {});
}
function pcQueueItem(id, q) {
  return session?.items?.get(id) || state.beats.find((b) => b.id === id)
    || (q?.it ? { ...q.it } : { id, url: `https://www.youtube.com/watch?v=${id}`, title: q?.t || id, description: '', status: 'unread' });
}
function openPcQueueItem(id) {
  openBeat(pcQueueItem(id, pc.queue[id]), session?.plan || null);
}
async function cancelPc(id) {
  const q = pc.queue[id];
  if (!q) return;
  const back = { ...q };
  if (q.state === 'unsent') delete pc.queue[id];  // jamais partie : rien à dire au PC
  else {
    pc.queue[id] = { ...q, state: 'cancel' };
    try { await ntfyPublish({ cancel: id }); delete pc.queue[id]; } catch { /* partira avec le réseau (resendPending) */ }
  }
  if (pc.cur?.v === id) pc.cur = null;
  savePc();
  syncPcUi();
  const old = pc.info?.version && versionLt(pc.info.version, '3.17.0');
  toast(old ? `Retirée de la file. Ton PC (${pc.info.version}) ne sait pas encore annuler : mets-le à jour` : 'Retirée de la file d’attente', { label: 'Annuler', run: () => sendToPc(pcQueueItem(id, back)) });
}
function pcQueueRow([id, q], n) {
  const waiting = q.state === 'sent' || q.state === 'unsent' || q.state === 'sending';
  const sub = q.state === 'done' ? pcName(String(q.file || 'Sur ton PC').replace(/\.wav$/i, ''))
    : q.state === 'error' ? (q.err || 'Erreur') : q.state === 'unsent' ? 'Partira dès que tu as du réseau' : pcOn() ? 'En file d’attente sur le PC' : 'Arrivera dès que le PC se rallume';
  return h('div', { class: `pc-row ${q.state}` },
    h('button', { type: 'button', class: 'pc-row-open', 'aria-label': `Fiche de « ${displayTitle(q.t || id)} »`, onclick: () => openPcQueueItem(id) },
      n != null ? h('span', { class: 'pcq-n' }, String(n + 1)) : h('span', { class: 'pc-ico' }, icon(q.state === 'done' ? 'check' : q.state === 'error' ? 'x' : 'clock')),
      h('span', { class: 'pc-row-main' }, h('b', {}, displayTitle(q.t || id)), h('span', {}, sub))),
    waiting ? h('button', { type: 'button', class: 'pcq-x', 'aria-label': 'Annuler', title: 'Annuler', onclick: () => cancelPc(id) }, icon('x'))
      : q.state === 'error' ? h('button', { type: 'button', class: 'ghost sm', onclick: () => sendToPc(pcQueueItem(id, q)) }, 'Renvoyer') : null);
}

async function sendToPc(item) {
  if (!WEB) return;
  const id = ytIdOf(item);
  if (!id) { toast('Pas de vidéo YouTube pour cette prod'); return; }
  if (!pc.info) { openPcSetup(item); return; }
  let r = null;
  try { r = analyzed(item, session?.plan || null); } catch { /* sans analyse */ }
  // Le PC nomme le fichier « Titre [Clé, BPM].wav » (sans « free ») ; il relit aussi la description.
  // Licence → étiquette du fichier sur le PC : [FFP], [F] ou [FFP, UPTO 5000]
  if (pc.queue[id]?.state === 'error' && pc.queue[id]?.err) toast(`Erreur d’avant : ${String(pc.queue[id].err).slice(0, 140)} · nouvel essai`);
  const msg = { v: id, t: String(item.title || '').slice(0, 200), bpm: r?.bpm || null, key: r?.key || null, tbBpm: r?.bpmTb || undefined, tbKey: r?.keyTb || undefined,
    lic: r?.license?.category || null, limit: r?.license?.limit || null, force: pc.queue[id]?.state === 'error' || undefined };
  pc.queue[id] = { t: item.title || id, at: Date.now(), lastSent: Date.now(), state: 'sending', msg, it: pcSnapshot(item, id) };
  syncPcUi();
  try {
    await ntfyPublish(msg);
    pc.queue[id].state = 'sent';
    pc.queue[id].lastSent = Date.now();
    const direct = Date.now() - pcLocal.at < 3000;
    toast(direct ? (pcLocal.online ? 'Envoyée à ton PC' : 'Envoyée : elle arrive dès que Melofinds PC est en ligne')
      : pcOn() ? 'Envoyée à ton PC' : 'Ton PC est éteint : la prod est en file d’attente, elle arrivera dès qu’il se rallume');
  } catch (e) {
    pc.queue[id].state = 'unsent';
    toast(e?.limit ? 'ntfy.sh (le relais gratuit entre le site et ton PC) limite les envois depuis ta connexion : la prod repartira toute seule dans 1 à 2 minutes'
      : e?.status ? `ntfy.sh a refusé l’envoi (erreur ${e.status}) : la prod repartira toute seule`
      : 'Pas de réseau : la prod partira toute seule dès que tu en auras');
    setTimeout(resendPending, e?.limit ? 90e3 : 30e3);
  }
  savePc();
  syncPcUi();
  listenPc();
}

// File d'attente : ntfy garde les envois ~12 h. Une prod pas encore reçue est
// renvoyée avant d'expirer (et dès que le réseau revient) : elle arrive dès que
// le PC se rallume, même des jours plus tard. Le PC ignore les doublons.
// Le PC se signale toutes les 50 min (limite de 250 envois par jour sur ntfy.sh)
const pcOn = () => (!!pc.info && !pc.info.offline && Date.now() - (pc.info.at || 0) < 110 * 60e3) || wifiOn();
let resending = false;
async function resendPending() {
  if (!WEB || !pc.info || resending || !navigator.onLine) return;
  resending = true;
  try {
    // une prod que le PC en ligne n'a pas prise au bout de 3 min est renvoyée une fois (nouvel envoi signé)
    const stuck = (id, q) => q.state === 'sent' && !q.retried && pcOn() && pc.cur?.v !== id && Date.now() - (q.lastSent || q.at || 0) > 3 * 60e3;
    const todo = Object.entries(pc.queue).filter(([id, q]) => q.state === 'unsent' || q.state === 'cancel' || stuck(id, q)
      || (q.state === 'sent' && Date.now() - (q.lastSent || q.at || 0) > 10 * 3600e3)).slice(0, 25);
    for (const [id, q] of todo) {
      try {
        if (q.state === 'cancel') {
          await ntfyPublish({ cancel: id });
          delete pc.queue[id];
          continue;
        }
        const retry = stuck(id, q);
        await ntfyPublish({ ...(q.msg || { v: id, t: String(q.t || '').slice(0, 200) }), force: undefined });
        pc.queue[id] = { ...q, state: 'sent', lastSent: Date.now(), ...(retry ? { retried: true } : {}) };
      } catch { break; }
    }
    if (todo.length) { savePc(); syncPcUi(); }
    await resendPcCmds();
  } finally { resending = false; }
}

const PC_LABEL = { sending: 'Envoi…', sent: 'En file d’attente pour ton PC', unsent: 'Partira dès que tu as du réseau', done: 'Sur ton PC', error: 'Erreur' };
const pcState = (id) => (pc.queue[id]?.state === 'cancel' ? '' : pc.queue[id]?.state || '');
// Libellé du bouton : pour une erreur, le vrai message du PC (pas juste « Erreur »)
const pcLabel = (id, st) => (st === 'error' ? `Erreur sur le PC : ${String(pc.queue[id]?.err || 'inconnue').slice(0, 160)} · touche pour réessayer` : PC_LABEL[st]);
function pcButton(item) {
  const id = ytIdOf(item);
  const st = pcState(id);
  return h('button', { type: 'button', class: `pc-btn${st ? ` ${st}` : ''}`, 'data-pc': id, 'aria-label': st ? pcLabel(id, st) : 'Télécharger sur mon PC', title: st ? pcLabel(id, st) : 'Télécharger sur mon PC',
    onclick: (e) => { e.stopPropagation(); sendToPc(item); } }, icon(st === 'done' ? 'check' : 'down'));
}
function syncPcUi() {
  $$('.pc-btn[data-pc]').forEach((b) => {
    const st = pcState(b.dataset.pc);
    b.className = `pc-btn${st ? ` ${st}` : ''}`;
    const label = st ? pcLabel(b.dataset.pc, st) : 'Télécharger sur mon PC';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.replaceChildren(icon(st === 'done' ? 'check' : 'down'));
  });
  const dot = $('#pcDot');
  if (dot) {
    const waiting = Object.values(pc.queue).filter((q) => q.state === 'sent' || q.state === 'unsent' || q.state === 'sending').length;
    dot.hidden = !pc.info && !waiting;
    dot.textContent = waiting ? String(waiting) : '✓';
    dot.classList.toggle('wait', waiting > 0);
  }
  if ($('#pcStatus')) renderPcStatus();
  renderPcView();
}

// « Que fait le PC ? » (page dans le logiciel) : ce que fait vraiment le programme en ligne, la fin
// de son journal, et « Débloquer » si un téléchargement est coincé
async function openPcDiag() {
  let r;
  try { r = await pcBridge().call('status', {}); } catch (e) { toast(String(e?.message || e).slice(0, 160)); return; }
  const p = r.progress;
  const busy = p && p.t ? `Il télécharge « ${String(p.t).slice(0, 80)} » (${{ info: 'infos de la vidéo', download: 'téléchargement', convert: 'conversion en WAV', tba: 'clé et BPM', tunebat: 'clé et BPM', flp: 'projet FL' }[p.stage] || 'en cours'}${p.pct != null ? ` ${Math.round(p.pct)} %` : ''})` : 'Il ne télécharge rien en ce moment.';
  const pre = h('pre', { class: 'pc-diag' }, (r.log || []).join('\n') || '(journal vide)');
  const unblock = h('button', { type: 'button', class: 'ghost', onclick: async () => {
    try { await pcBridge().call('unblock', {}); toast('Le PC arrête ce qui est coincé et passe à la suite'); closeDrawer(); } catch (e) { toast(String(e?.message || e).slice(0, 160)); }
  } }, 'Débloquer');
  openDrawer('Que fait le PC ?', [
    h('p', { style: 'margin:0' }, h('b', {}, r.running ? `Programme en ligne ${r.version} : actif` : 'Programme en ligne : ARRÊTÉ (mets-le en ligne dans le panneau)')),
    h('p', { style: 'margin:0' }, busy),
    r.inbox ? h('p', { class: 'hint', style: 'margin:0' }, `${r.inbox} envoi${r.inbox > 1 ? 's' : ''} pas encore lu${r.inbox > 1 ? 's' : ''} par le programme en ligne.`) : null,
    h('p', { class: 'hint', style: 'margin:0' }, 'Fin du journal (fais une capture si ça bloque encore) :'),
    pre,
    h('div', { class: 'actions' }, unblock, h('button', { type: 'button', class: 'ghost', onclick: closeDrawer }, 'Fermer')),
  ]);
}
function pcStatusText(short) {
  if (!pc.info) return { ok: false, t: 'PC pas encore connecté', s: 'Fais les 3 étapes ci-dessous.' };
  const ago = Date.now() - (pc.info.at || 0);
  const when = ago < 90e3 ? 'à l’instant' : ago < 3600e3 ? `il y a ${Math.round(ago / 60e3)} min` : ago < 864e5 ? `il y a ${Math.round(ago / 3600e3)} h` : `il y a ${Math.round(ago / 864e5)} j`;
  const waiting = Object.values(pc.queue).filter((q) => q.state === 'sent' || q.state === 'unsent').length;
  if (!pcOn()) return { ok: false, off: true, t: pc.info.offline ? (pc.info.why === 'shutdown' ? 'PC éteint' : 'PC hors ligne') : 'PC éteint ou hors ligne', s: `Dernier signe ${when}. ${waiting ? `${waiting} prod${waiting > 1 ? 's' : ''} en file d’attente : elle${waiting > 1 ? 's' : ''} arrivera${waiting > 1 ? 'nt' : ''} dès qu’il se rallume.` : 'Tes envois l’attendront et arriveront dès qu’il se rallume.'}` };
  if (short) return { ok: true, t: `PC en ligne${pc.info.version ? ` · ${pc.info.version}` : ''}`, s: `Dernier signe ${when}` };
  return { ok: true, t: `PC en ligne${pc.info.version ? ` · version ${pc.info.version}` : ''}`, s: `${pc.info.name ? `Ce téléphone s’appelle « ${pc.info.name} » sur le PC · ` : ''}Dernier signe ${when}${pc.info.dossier ? ` · dossier ${pc.info.dossier}` : ''}` };
}
function renderPcStatus() {
  const st = pcStatusText();
  $('#pcStatus').replaceChildren(h('div', { class: `pc-status${st.ok ? ' ok' : ''}${st.off ? ' off' : ''}` }, h('span', { class: 'pc-led', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, st.t), h('span', {}, st.s))));
  const list = Object.entries(pc.queue).filter(([, q]) => q.state !== 'cancel').sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 30);
  const box = $('#pcList');
  if (!box) return;
  box.replaceChildren(...(list.length ? list.map((e) => pcQueueRow(e))
    : [h('p', { class: 'muted' }, 'Aucune prod envoyée pour l’instant. Touche ', icon('down'), ' sur une prod.')]));
}

// ---------------------------------------------------------------------------
// Onglet « File d'attente » : la prod qui arrive sur le PC, celles qui attendent, puis
// tous les projets du PC (renommer, icône, couleur, favori, écouter l'instru et chaque
// version). La liste et les sons écoutés sont gardés sur ce téléphone : tout reste
// visible et écoutable quand le PC est éteint. Les changements faits PC éteint partent
// dès qu'il se rallume (ntfy les garde 12 h, l'app les renvoie ensuite).

const pcLib = { data: null, parts: {}, waiting: null, askedAt: 0, q: '', filter: local.get('pcLibFilter', 'all'), open: new Set(), cmds: local.get('pcCmds', []) || [], cached: new Map() };
const PC_COLOR = /^#[0-9a-f]{6}$/i;
const pcPlayer = { audio: null, fid: null, url: '', el: null, unlocked: false };
// Un seul lecteur, « débloqué » au moment où tu touches ▶ : le son peut démarrer tout seul
// quand il arrive du PC quelques secondes plus tard (iPhone compris).
const SILENT_WAV = 'data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA';
function pcAudioEl() {
  if (!pcPlayer.el) pcPlayer.el = new Audio();
  return pcPlayer.el;
}
function unlockPcAudio() {
  if (pcPlayer.unlocked || pcPlayer.audio) return;
  const el = pcAudioEl();
  try {
    el.src = SILENT_WAV;
    const r = el.play();
    pcPlayer.unlocked = true;
    if (r && r.catch) r.catch(() => { pcPlayer.unlocked = false; });
  } catch { /* lecteur indisponible */ }
}

function sanitizeLib(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.projects)) return null;
  const str = (v, n) => String(v ?? '').slice(0, n);
  const palette = (Array.isArray(raw.palette) ? raw.palette : []).filter((c) => PC_COLOR.test(String(c))).slice(0, 24);
  const icons = (Array.isArray(raw.icons) ? raw.icons : []).map((i) => str(i, 2)).filter(Boolean).slice(0, 40);
  const projects = raw.projects.slice(0, 300).filter((p) => p && typeof p === 'object' && typeof p.p === 'string').map((p) => ({
    p: str(p.p, 260), n: str(p.n, 200), t: str(p.t || p.n, 160), k: /^[A-G][#b]?( (min|maj))?$/.test(String(p.k || '')) ? String(p.k) : '',
    b: Number(p.b) >= 50 && Number(p.b) <= 220 ? Math.round(Number(p.b)) : 0, tb: Array.isArray(p.tb) ? p.tb.filter((x) => x === 'key' || x === 'bpm') : [],
    lic: str(p.lic, 30), fav: p.fav ? 1 : 0, c: PC_COLOR.test(String(p.c)) ? String(p.c) : '#8b5cf6', ic: str(p.ic, 2) || '♪', d: Number(p.d) || 0, fl: p.fl ? 1 : 0,
    y: /^[\w-]{11}$/.test(String(p.y || '')) ? String(p.y) : '', du: Number(p.du) > 0 && Number(p.du) < 36000 ? Math.round(Number(p.du)) : 0,
    files: (Array.isArray(p.files) ? p.files : []).slice(0, 60).filter((f) => f && /^[a-f0-9]{12}$/.test(String(f.f))).map((f) => ({
      f: String(f.f), n: str(f.n, 140), e: str(f.e, 6), v: /^v[\d.]{1,15}$/.test(String(f.v || '')) ? String(f.v) : '', s: Number(f.s) || 0, m: Number(f.m) || 0, i: f.i ? 1 : 0, l: f.l ? 1 : 0, x: f.x ? 1 : 0, g: f.g ? 1 : 0 })),
  }));
  return { at: Number(raw.at) || 0, projects, palette: palette.length ? palette : ['#8b5cf6'], icons: icons.length ? icons : ['♪'] };
}
pcLib.data = sanitizeLib(local.get('pcLib', null));
function savePcLib() {
  pcLib.cmds = pcLib.cmds.filter((c) => Date.now() - c.at < 7 * 864e5).slice(-60);
  local.set('pcCmds', pcLib.cmds);
  if (pcLib.data) local.set('pcLib', pcLib.data);
}

// Sons gardés dans ce navigateur (IndexedDB) : la dernière version de chaque projet
// arrive toute seule (synchronisation), plus ceux que tu écoutes ; 200 au plus.
const PC_KEEP = 200;
const pcAudioStore = {
  db: null,
  open() {
    if (this.db !== null) return this.db;
    this.db = new Promise((resolve) => {
      try {
        const req = indexedDB.open('melofinds-pc', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('audio', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return this.db;
  },
  async req(mode, fn) {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const t = db.transaction('audio', mode);
        const r = fn(t.objectStore('audio'));
        t.oncomplete = () => resolve(r?.result ?? null);
        t.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  },
  get(id) { return this.req('readonly', (st) => st.get(id)); },
  put(row) { pcLib.cached.set(row.id, row.m); return this.req('readwrite', (st) => st.put(row)); },
  del(id) { pcLib.cached.delete(id); return this.req('readwrite', (st) => st.delete(id)); },
  async load() {
    const rows = (await this.req('readonly', (st) => st.getAll())) || [];
    rows.forEach((r) => pcLib.cached.set(r.id, r.m));
    if (rows.length > PC_KEEP) {
      // on garde d'abord la dernière version de chaque projet, puis les plus récents
      const keep = new Set(pcTargets().map((f) => f.f));
      rows.sort((a, b) => (keep.has(a.id) - keep.has(b.id)) || (a.at - b.at)).slice(0, rows.length - PC_KEEP).forEach((r) => this.del(r.id));
    }
  },
};

const pcAttachment = (d) => {
  const u = String(d?.attachment?.url || '');
  return u.startsWith(`${NTFY}/file/`) || /^wifi:[a-f0-9]{24}$/.test(u) ? u : null;
};
// Fichier envoyé par le PC : par ntfy.sh, ou en direct sur le Wi-Fi (« wifi:<id> »)
async function pcGet(u) {
  if (!u.startsWith('wifi:')) return fetch(u);
  const r = await wifiCall(`/mf/${pcCode()}/file/${u.slice(5)}`, null, 30000, true);
  if (!r || r.status !== 200) return new Response(null, { status: r?.status || 502 });
  const bin = atob(r.b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { status: 200 });
}
function pcSeen(d) {
  if (!pc.info) return;
  pc.info = { ...pc.info, at: Math.max(pc.info.at || 0, (d.time || 0) * 1000), offline: false };
  local.set('pcInfo', pc.info);
}

// Messages du PC propres à cet onglet. Renvoie true si le message est traité.
function onPcViewMessage(d, m, fresh) {
  if (m.lib) { pcSeen(d); onPcLib(d, m); return true; }
  if (m.aud) { pcSeen(d); onPcAudio(d, m, fresh); return true; }
  if (m.desc) { pcSeen(d); onPcDesc(d); return true; }
  if (m.tba) { pcSeen(d); onPcTba(d, m); return true; }
  if (m.cmd === 'tba') {  // PC trop ancien
    for (const w of tbaWait.values()) w.done({ status: 'fail', err: 'mets Melofinds PC à jour' });
    return true;
  }
  if (m.listen) { pcSeen(d); onPcListen(d, m); return true; }
  if (m.cmd === 'listen') {  // PC trop ancien : il ne sait pas encore jouer une prod
    if (fresh && phonePc.s) { phonePc.s = ''; renderPhonePcBar(); toast('Mets à jour Melofinds PC pour écouter sur ton PC', { label: 'Mettre à jour', run: phonePcUpdate, ms: 7000 }); }
    return true;
  }
  if (m.cmd === 'desc') return true;  // PC d'avant 3.18 : il ne sait pas lire les descriptions
  if (m.q && typeof m.q === 'object') {
    pcSeen(d);
    const v = String(m.q.v || '');
    if (/^[\w-]{11}$/.test(v) && (d.time || 0) * 1000 > (pc.cur?.at || 0) && pc.queue[v]?.state !== 'done') {
      pc.cur = { v, t: String(m.q.t || pc.queue[v]?.t || v).slice(0, 160), left: Math.max(0, Number(m.q.left) || 0), at: (d.time || 0) * 1000 };
      renderPcView();
    }
    return true;
  }
  if (m.sync && typeof m.sync === 'object') {
    pcSeen(d);
    pcLib.syncInfo = { left: Math.max(0, Number(m.sync.left) || 0), wait: Math.max(0, Number(m.sync.wait) || 0), at: (d.time || 0) * 1000 };
    renderPcView();
    return true;
  }
  if (m.cmd) {
    pcSeen(d);
    const p = String(m.p || '');
    if (!m.ok) pcLib.cmds = pcLib.cmds.filter((c) => !(c.msg.p === p && c.msg.cmd === m.cmd && c.at < (d.time || 0) * 1000));
    savePcLib();
    if (fresh) {
      const what = { ren: 'Projet renommé sur ton PC', style: 'Icône et couleur changées sur ton PC', fav: 'Favori mis à jour sur ton PC', tags: 'BPM et clé ajoutés au nom sur ton PC' }[m.cmd] || 'Fait sur ton PC';
      toast(m.ok ? (m.new ? `${what} : ${String(m.new).slice(0, 80)}` : what) : `Le PC n’a pas pu le faire : ${String(m.err || '').slice(0, 90)}`);
    }
    renderPcView();
    return true;
  }
  return false;
}

async function onPcLib(d, m) {
  const url = pcAttachment(d);
  const at = Number(m.at) || 0;
  if (!url || (pcLib.data && pcLib.data.at >= at)) return;
  try {
    const res = await pcGet(url);
    if (!res.ok) return;
    const lib = sanitizeLib(await res.json());
    if (!lib || (pcLib.data && pcLib.data.at >= lib.at)) return;
    pcLib.data = lib;
    // les changements que le PC a reçus avant cette liste y sont déjà
    pcLib.cmds = pcLib.cmds.filter((c) => c.at > lib.at * 1000 + 2000);
    savePcLib();
    renderPcView();
    pcSync();
    pcSendLinks();
    pcSyncAllTags();
  } catch { /* pièce jointe expirée (3 h) : on garde la liste qu'on a */ }
}

async function onPcAudio(d, m, fresh) {
  const fid = String(m.aud || '');
  if (!/^[a-f0-9]{12}$/.test(fid)) return;
  if (m.err) {
    if (pcLib.waiting === fid) { pcLib.waiting = null; renderPcView(); if (fresh) toast(String(m.err).slice(0, 100)); }
    return;
  }
  const url = pcAttachment(d);
  const i = Number(m.i);
  const of = Number(m.of);
  const mt = Number(m.m) || 0;
  if (!url || !(of >= 1 && of <= 8 && i >= 0 && i < of)) return;
  if ((pcLib.cached.get(fid) || -1) >= mt) return;
  const key = `${fid}:${mt}`;
  const e = pcLib.parts[key] || (pcLib.parts[key] = { urls: Array(of).fill(null) });
  e.urls[i] = url;
  if (e.urls.some((x) => !x)) return;
  delete pcLib.parts[key];
  try {
    const blobs = await Promise.all(e.urls.map(async (u) => { const r = await pcGet(u); if (!r.ok) throw new Error(String(r.status)); return r.blob(); }));
    const blob = new Blob(blobs, { type: 'audio/mp4' });
    if (!blob.size || blob.size > 16e6) return;
    await pcAudioStore.put({ id: fid, m: mt, blob, n: String(m.n || '').slice(0, 140), v: String(m.v || '').slice(0, 20), p: String(m.p || '').slice(0, 260), at: Date.now() });
    if (pcLib.cached.size > PC_KEEP) pcAudioStore.load();
    if (pcLib.waiting === fid) { pcLib.waiting = null; playPcBlob(fid, blob); }
    renderPcView();
  } catch {
    if (pcLib.waiting === fid) { pcLib.waiting = null; renderPcView(); toast('Son pas récupéré : réessaie'); }
  }
}

// --- Synchronisation : la dernière version de chaque projet (sinon l'instru) est
// gardée sur ce téléphone, pour l'écouter même PC éteint. Le téléphone dit au PC ce qui
// lui manque ; le PC l'envoie petit à petit (limites de ntfy.sh : ~10 sons par 3 h).
// le son principal choisi par le PC (dernière version, sinon l'instru, sinon ton dernier export)
const pcTarget = (p) => p.files.find((f) => f.x) || p.files.find((f) => f.l) || p.files.find((f) => f.i) || null;
const pcTargets = () => pcProjects().map(pcTarget).filter(Boolean);
const pcHas = (f) => (pcLib.cached.has(f.f) ? pcLib.cached.get(f.f) : -1) >= f.m;
const pcSyncState = local.get('pcSyncState', null) || { at: 0, sig: '' };
function pcSync(force, reset) {
  if (!WEB || pcApp() || !pc.info || !pcLib.data || !pcOn() || versionLt(pc.info.version, '3.11.0')) return Promise.resolve(false);
  const miss = pcTargets().filter((f) => !pcHas(f)).map((f) => f.f);
  if (!miss.length) { pcLib.syncInfo = null; return Promise.resolve(false); }
  const sig = miss.join(',');
  // Le PC garde la liste (même après un redémarrage) et l'envoie dès que ntfy.sh le permet :
  // la renvoyer en boucle ne sert à rien et mange la limite d'envois de ta connexion (le PC et
  // le téléphone sur le même Wi-Fi partagent la même). Seulement s'il manque un NOUVEAU son
  // (un son reçu entre-temps ne compte pas), sinon toutes les 6 h.
  const asked = new Set(String(pcSyncState.sig || '').split(','));
  if (!force && miss.every((x) => asked.has(x)) && Date.now() - pcSyncState.at < 6 * 3600e3) return Promise.resolve(false);
  Object.assign(pcSyncState, { sig, at: Date.now() });
  local.set('pcSyncState', pcSyncState);
  return ntfyPublish({ cmd: 'sync', f: miss.slice(0, 300), reset: reset ? 1 : undefined }).then(() => true).catch(() => { pcSyncState.at = 0; local.set('pcSyncState', pcSyncState); return false; });
}

// Bouton « Vider et retélécharger » : efface tous les sons gardés sur ce téléphone, puis le
// PC renvoie seulement la dernière version de chaque projet. PC allumé et en ligne seulement.
function pcClearAll() {
  if (!pcOn()) { toast('Allume ton PC et mets-le en ligne pour faire ça'); return; }
  if (versionLt(pc.info.version, '3.15.0')) { toast('Mets d’abord le PC à jour (bouton « Mettre à jour le PC »)'); return; }
  const n = pcLib.cached.size;
  const targets = pcTargets().length;
  const yes = h('button', { type: 'button', class: 'primary danger-btn' }, 'Oui, tout effacer et retélécharger');
  const no = h('button', { type: 'button', class: 'ghost', onclick: closeDrawer }, 'Annuler');
  yes.addEventListener('click', async () => {
    if (!pcOn()) { closeDrawer(); toast('Le PC n’est plus en ligne : rien n’a été effacé'); return; }
    yes.disabled = true;
    pcStop(true);
    for (const id of [...pcLib.cached.keys()]) await pcAudioStore.del(id);
    pcLib.cached.clear();
    pcLib.parts = {};
    pcLib.waiting = null;
    pcLib.syncInfo = { left: targets, wait: 0, at: Date.now() };
    const sent = await pcSync(true, true);
    closeDrawer();
    renderPcView();
    toast(sent ? `Effacé : le PC renvoie la dernière version de tes ${targets} projets` : 'Effacé, mais pas de réseau : la demande partira dès que possible');
  });
  openDrawer('Vider et retélécharger ?', [
    h('p', { style: 'margin:0' }, `Tu es sûr ? Les ${n} son${n > 1 ? 's' : ''} gardé${n > 1 ? 's' : ''} sur ce téléphone (toutes les versions) vont être effacé${n > 1 ? 's' : ''}.`),
    h('p', { class: 'muted', style: 'margin:0' }, `Ensuite le PC renvoie tout seul seulement la dernière version de chacun de tes ${targets} projets (par exemple la 1.2 si c’est la plus récente). Environ 10 sons toutes les 3 h (limite du relais gratuit) : en attendant, ceux qui ne sont pas encore revenus ne s’écoutent pas PC éteint.`),
    h('p', { class: 'hint', style: 'margin:0' }, 'Rien n’est effacé sur ton PC.'),
    h('div', { class: 'actions' }, yes, no),
  ]);
}

// Liens YouTube des prods reçues avant que le PC les garde : ce téléphone sait quelle
// vidéo a donné quel fichier (« Sur ton PC : Haze [C# min].wav ») ; il les envoie au PC.
function pcVideoByFile() {
  const out = {};
  for (const [id, q] of Object.entries(pc.queue)) {
    if (q.state === 'done' && q.file && /^[\w-]{11}$/.test(id) && /\.wav$/i.test(q.file)) out[String(q.file).toLowerCase()] = id;
  }
  return out;
}
function pcLocalVideo(p) {
  const by = pcVideoByFile();
  const ins = p.files.find((f) => f.i);
  return (ins && by[`${ins.n}.wav`.toLowerCase()]) || by[`${p.n}.wav`.toLowerCase()] || '';
}
function pcSendLinks() {
  if (!WEB || !pc.info || !pcLib.data || !pcOn() || versionLt(pc.info.version, '3.14.0')) return;
  if (Date.now() - (Number(local.get('pcLinksAt', 0)) || 0) < 12 * 3600e3) return;
  if (!pcLib.data.projects.some((p) => !p.y)) return;
  const v = {};
  for (const [file, id] of Object.entries(pcVideoByFile()).slice(0, 300)) v[id] = file;
  if (!Object.keys(v).length) return;
  local.set('pcLinksAt', Date.now());
  ntfyPublish({ cmd: 'links', v }).catch(() => local.set('pcLinksAt', 0));
}

function askPcLib(force) {
  if (!WEB) return;
  if (pcApp()) {  // dans le logiciel : lus sur le disque, tout de suite
    if (!force && Date.now() - pcLib.askedAt < 4e3) return;
    pcLib.askedAt = Date.now(); appLib().catch(() => { /* prochaine ouverture */ }); return;
  }
  if (!pc.info) return;
  if (!force && (Date.now() - pcLib.askedAt < 60e3 || (pcLib.data && Date.now() - pcLib.data.at * 1000 < 60e3))) return;
  pcLib.askedAt = Date.now();
  ntfyPublish({ cmd: 'lib' }).then(() => { if (force) toast(pcOn() ? 'Le PC envoie sa liste…' : 'PC éteint : la liste arrivera quand il se rallume'); }).catch((e) => { if (force) toast(netMsg(e)); });
}

async function pcCommand(msg, label, quiet = false) {
  if (pcApp() && ['ren', 'style', 'fav'].includes(msg.cmd)) { appCmd(msg, label); return; }
  const c = { id: randHex(6), msg, at: Date.now(), lastSent: 0 };
  pcLib.cmds.push(c);
  savePcLib();
  renderPcView();
  try {
    await ntfyPublish(msg);
    c.lastSent = Date.now();
    if (!quiet) toast(pcOn() ? `${label}…` : `${label} : ton PC est éteint, ce sera fait dès qu’il se rallume`);
  } catch {
    if (!quiet) toast(`${label} : pas de réseau, ça partira dès que tu en as`);
  }
  savePcLib();
}
// BPM / clé trouvés (ou corrigés) après l'envoi : le PC les ajoute au nom de la prod
// (« [(Finded) Key B minor, 140 BPM] », sans marque si corrigés à la main). Jamais par-dessus
// ce que le beatmaker a écrit, sauf correction à la main.
function pcSyncTags(id) {
  if (!WEB || !pc.info || !pcLib.data || !id) return;
  if (!pc.info.version || versionLt(pc.info.version, '3.19.0')) return; // les PC d'avant ne savent pas
  const t = tbFor(id);
  if (!t) return;
  const user = t.src === 'user';
  for (const p of pcProjects().filter((x) => x.y === id)) {
    const canKey = t.key && t.key !== p.k && (!p.k || p.tb.includes('key') || user);
    const canBpm = t.bpm && t.bpm !== p.b && (!p.b || p.tb.includes('bpm') || user);
    const key = canKey ? t.key : null;
    const bpm = canBpm ? t.bpm : null;
    if (!key && !bpm) continue;
    if (pcLib.cmds.some((c) => c.msg.cmd === 'tags' && c.msg.p === p.p && c.msg.key === key && c.msg.bpm === bpm)) continue;
    pcCommand({ cmd: 'tags', p: p.p, key, bpm, fk: !user, fb: !user, user: user || undefined }, 'BPM et clé envoyés au PC', !user);
  }
}
function pcSyncAllTags() {
  for (const p of pcLib.data?.projects || []) if (p.y && tbFor(p.y)) pcSyncTags(p.y);
}
// Changements pas encore confirmés par le PC : renvoyés s'il était éteint trop longtemps
async function resendPcCmds() {
  for (const c of pcLib.cmds) {
    if (c.lastSent && Date.now() - c.lastSent < 10 * 3600e3) continue;
    try { await ntfyPublish(c.msg); c.lastSent = Date.now(); } catch { break; }
  }
  savePcLib();
}

function pcProjects() {
  const ps = (pcLib.data?.projects || []).map((p) => ({ ...p }));
  for (const c of pcLib.cmds) {
    const p = ps.find((x) => x.p === c.msg.p);
    if (!p) continue;
    p.pending = true;
    if (c.msg.cmd === 'fav') p.fav = c.msg.on ? 1 : 0;
    if (c.msg.cmd === 'style') { p.c = c.msg.c || p.c; p.ic = c.msg.i || p.ic; }
    if (c.msg.cmd === 'ren') { p.t = c.msg.t; p.renaming = true; }
    if (c.msg.cmd === 'tags') {
      const tb = new Set(p.tb);
      if (c.msg.key) { p.k = c.msg.key; if (c.msg.fk) tb.add('key'); else tb.delete('key'); }
      if (c.msg.bpm) { p.b = c.msg.bpm; if (c.msg.fb) tb.add('bpm'); else tb.delete('bpm'); }
      p.tb = [...tb];
    }
  }
  return ps;
}

// --- Lecture
function pcFindFile(fid) {
  for (const p of pcProjects()) {
    const f = p.files.find((x) => x.f === fid);
    if (f) return { p, f };
  }
  return null;
}
// « Haze [C# min, 150 BPM] [FFP] » → « Haze » (la clé / le BPM sont déjà sur la carte)
const pcName = (n) => String(n || '').replace(/(\s*\[[^[\]]*\])+\s*$/, '').trim() || String(n || '');
function pcStop(silent) {
  const a = pcPlayer.audio;
  if (a) { a.pause(); a.onended = null; a.ontimeupdate = null; a.onplay = null; a.onpause = null; URL.revokeObjectURL(pcPlayer.url); }
  Object.assign(pcPlayer, { audio: null, fid: null, url: '' });
  if (a && !player.item && 'mediaSession' in navigator) { try { navigator.mediaSession.playbackState = 'none'; } catch { /* rien */ } }
  renderPcMini();
  if (!silent) renderPcView();
}
// Barre d'avance : un clic ou un glissé, sans jamais toucher à lecture / pause
function seekable(run) {
  const at = (e) => { const r = e.currentTarget.getBoundingClientRect(); if (r.width) run(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
  return {
    onclick: (e) => e.stopPropagation(),
    onpointerdown: (e) => { if (e.button) return; e.stopPropagation(); e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sans glissé */ } at(e); },
    onpointermove: (e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) at(e); },
  };
}
const pcSeek = seekable((k) => { const a = pcPlayer.audio; if (a?.duration) { a.currentTime = k * a.duration; pcProgress(); } });
function pcProgress() {
  const a = pcPlayer.audio;
  if (!a) return;
  const pct = a.duration ? (a.currentTime / a.duration) * 100 : 0;
  $$(`.pcf[data-f="${pcPlayer.fid}"] .pcf-prog i, #pcMini .pcm-bar i`).forEach((i) => { i.style.width = `${pct}%`; });
  const t = `${fmtTime(a.currentTime)} / ${fmtTime(a.duration || 0)}`;
  $$(`.pcf[data-f="${pcPlayer.fid}"] .pcf-time, #pcMini .pcm-time`).forEach((el) => { el.textContent = t; });
}
// blob : un son gardé ici, ou l'adresse d'un son du disque (dans Melofinds PC)
function playPcBlob(fid, blob) {
  pcStop(true);
  if (player.item) stopPlayer();
  stopTake();
  const url = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
  const a = pcAudioEl();
  a.src = url;
  a.loop = loopOn;
  a.onended = () => {
    if (loopOn) { a.currentTime = 0; a.play().catch(() => pcStop()); return; } // si le navigateur ignore « loop »
    pcStop();
  };
  a.ontimeupdate = () => {
    pcProgress();
    if ('mediaSession' in navigator && a.duration) {
      try { navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.duration, a.currentTime), playbackRate: 1 }); } catch { /* non géré */ }
    }
  };
  const ms = (st) => { try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = st; } catch { /* rien */ } };
  a.onplay = () => { ms('playing'); renderPcMini(); renderPcView(); };
  a.onpause = () => { ms('paused'); renderPcMini(); renderPcView(); };
  Object.assign(pcPlayer, { audio: a, fid, url });
  pcMediaSession(fid);
  a.play().catch(() => {
    // le son est arrivé longtemps après le toucher : le navigateur demande un nouveau toucher
    if (pcPlayer.audio === a) pcStop();
    toast('Son prêt : touche ▶ pour l’écouter');
  });
  renderPcMini();
  renderPcView();
}
// Écran verrouillé : titre du son, projet, et les mêmes commandes que dans l'app
function pcMediaSession(fid) {
  if (!('mediaSession' in navigator)) return;
  const hit = pcFindFile(fid);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: hit ? (hit.f.i ? pcName(hit.p.t) : pcName(hit.f.n)) : 'Son du PC',
      artist: hit ? `${hit.f.i ? 'Instru' : hit.f.v || 'Son'} · ${pcName(hit.p.t)}` : 'Melofinds',
      album: 'Mes projets FL',
    });
    navigator.mediaSession.playbackState = 'playing';
  } catch { /* navigateur ancien */ }
  msHandlers();
}

// Barre de lecture en bas de l'écran : reste visible quand on fait défiler
function renderPcMini() {
  let bar = $('#pcMini');
  const a = pcPlayer.audio;
  if (!a) {
    if (bar) bar.hidden = true;
    document.body.classList.remove('pc-playing');
    return;
  }
  if (!bar) { bar = h('div', { class: 'pc-mini', id: 'pcMini', role: 'region', 'aria-label': 'Lecture d’un son du PC' }); document.body.append(bar); }
  const hit = pcFindFile(pcPlayer.fid);
  bar.style.setProperty('--pc', hit?.p.c || '#8b5cf6');
  bar.replaceChildren(
    h('span', { class: 'pc-tile sm' }, hit?.p.ic || '♪'),
    h('div', { class: 'pcm-main' },
      h('b', {}, hit ? (hit.f.i ? pcName(hit.p.t) : pcName(hit.f.n)) : 'Son du PC'),
      h('span', {}, hit ? `${hit.f.i ? 'Instru' : hit.f.v || hit.f.e.toUpperCase()} · ${pcName(hit.p.t)}` : ''),
      h('div', { class: 'pcm-bar', ...pcSeek }, h('i'))),
    h('span', { class: 'pcm-time' }, '0:00'),
    h('button', { type: 'button', class: `loop-btn${loopOn ? ' on' : ''}`, 'aria-label': 'Lire en boucle', 'aria-pressed': loopOn ? 'true' : 'false', title: loopOn ? 'Boucle activée' : 'Lire en boucle', onclick: toggleLoop }, icon('loop')),
    h('button', { type: 'button', class: 'pcm-btn', 'aria-label': a.paused ? 'Lecture' : 'Pause', onclick: () => (a.paused ? a.play().catch(() => {}) : a.pause()) }, icon(a.paused ? 'play' : 'pause')),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Arrêter', onclick: () => pcStop() }, icon('x')));
  bar.hidden = false;
  document.body.classList.add('pc-playing');
  pcProgress();
}
async function playPcFile(f) {
  if (pcPlayer.fid === f.f && pcPlayer.audio) {
    const a = pcPlayer.audio;
    if (a.paused) a.play().catch(() => {}); else a.pause();
    return;
  }
  unlockPcAudio();
  if (pcApp()) {
    try { const r = await pcApp().call('lib.audio', { f: f.f }); playPcBlob(f.f, prUrl(r.token)); } catch (e) { toast(String(e?.message || e)); askPcLib(true); }
    return;
  }
  const have = await pcAudioStore.get(f.f);
  if (have && (have.m >= f.m || !pcOn())) {
    if (have.m < f.m) toast('Version gardée sur ce téléphone (le son a changé depuis sur le PC)');
    playPcBlob(f.f, have.blob);
    return;
  }
  if (!pcOn()) { toast('PC éteint : ce son n’a pas encore été gardé sur ce téléphone'); return; }
  pcLib.waiting = f.f;
  renderPcView();
  try {
    await ntfyPublish({ cmd: 'play', f: f.f });
    toast('Le PC prépare le son… (quelques secondes)');
  } catch (e) { pcLib.waiting = null; renderPcView(); toast(netMsg(e)); return; }
  setTimeout(() => { if (pcLib.waiting === f.f) { pcLib.waiting = null; renderPcView(); toast('Pas de réponse du PC pour ce son'); } }, 120e3);
}

// --- Gestion (renommer, icône et couleur, favori)
function pcRename(p) {
  const inp = h('input', { type: 'text', class: 'pc-input', value: p.t, maxlength: 110, 'aria-label': 'Nouveau nom' });
  const err = h('p', { class: 'hint', style: 'color:var(--paid);min-height:1.2em;margin:6px 0 0' });
  const plan = pcApp() ? appPlan(p, inp, err) : null;
  const go = h('button', { type: 'button', class: 'primary' }, 'Renommer');
  const submit = () => {
    const t = inp.value.replace(/\s+/g, ' ').trim();
    if (!t) { err.textContent = 'Choisis un nom.'; return; }
    if (/[\\/:*?"<>|]/.test(t)) { err.textContent = 'Pas de \\ / : * ? " < > | dans un nom de fichier Windows.'; return; }
    if (t === p.t) { closeDrawer(); return; }
    closeDrawer();
    pcCommand({ cmd: 'ren', p: p.p, t }, 'Renommage envoyé au PC');
  };
  go.addEventListener('click', submit);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  openDrawer('Renommer le projet', [
    h('p', { class: 'muted', style: 'margin:0' }, 'Sur ton PC, le dossier du projet, la prod, le projet FL et tous les fichiers à son nom prennent le nouveau nom (tout ou rien). La clé, le BPM et la licence restent.'),
    inp, plan, err, h('div', { class: 'actions' }, go),
  ]);
  setTimeout(() => { inp.focus(); inp.select(); }, 80);
}
function pcStyle(p) {
  const lib = pcLib.data || { palette: ['#8b5cf6'], icons: ['♪'] };
  const st = { c: p.c, i: p.ic };
  const prev = h('span', { class: 'pc-tile big' });
  const sw = h('div', { class: 'pc-swatches' });
  const ig = h('div', { class: 'pc-icons' });
  const paint = () => {
    prev.style.setProperty('--pc', st.c);
    prev.textContent = st.i;
    $$('button', sw).forEach((b) => b.classList.toggle('on', b.dataset.c === st.c));
    $$('button', ig).forEach((b) => { b.classList.toggle('on', b.textContent === st.i); b.style.setProperty('--pc', st.c); });
  };
  lib.palette.forEach((c) => sw.append(h('button', { type: 'button', 'data-c': c, style: `--sw:${c}`, 'aria-label': `Couleur ${c}`, onclick: () => { st.c = c; paint(); } })));
  lib.icons.forEach((i) => ig.append(h('button', { type: 'button', onclick: () => { st.i = i; paint(); } }, i)));
  const save = h('button', { type: 'button', class: 'primary', onclick: () => { closeDrawer(); pcCommand({ cmd: 'style', p: p.p, c: st.c, i: st.i }, 'Icône et couleur envoyées au PC'); } }, 'Enregistrer');
  const reset = h('button', { type: 'button', class: 'ghost', onclick: () => { closeDrawer(); pcCommand({ cmd: 'style', p: p.p, c: null, i: null }, 'Style par défaut envoyé au PC'); } }, 'Par défaut');
  openDrawer('Icône et couleur', [
    h('div', { class: 'pc-style-head' }, prev, h('b', {}, p.t)),
    h('div', { class: 'd-sec' }, h('h4', {}, 'Couleur'), sw),
    h('div', { class: 'd-sec' }, h('h4', {}, 'Icône'), ig),
    h('div', { class: 'actions' }, save, reset),
  ]);
  paint();
}

// --- Affichage
function pcFileRow(p, f, sheet) {
  const cur = pcPlayer.fid === f.f && !!pcPlayer.audio;
  const playing = cur && !pcPlayer.audio.paused;
  const loading = pcLib.waiting === f.f;
  const kept = !pcApp() && pcLib.cached.has(f.f);
  const target = pcTarget(p)?.f === f.f;
  const state = pcApp() ? 'Clique pour l’écouter' : loading ? 'Le PC envoie ce son…' : kept ? (pcHas(f) ? 'Sur ce téléphone · écoutable hors ligne' : 'Sur ce téléphone (ancienne copie)')
    : target ? (pcOn() ? 'Arrive sur ce téléphone…' : 'Arrivera quand le PC sera allumé') : pcOn() ? 'Sur le PC · touche pour l’écouter' : 'Sur le PC (éteint)';
  const sub = cur ? null : `${state}${f.e && f.e !== 'wav' ? ` · ${f.e.toUpperCase()}` : ''}`;
  return h('div', { class: `pcf${cur ? ' on' : ''}${f.i ? ' instru' : f.v ? ' ver' : ''}`, 'data-f': f.f },
    h('button', { type: 'button', class: `pcf-play${loading ? ' loading' : ''}`, 'aria-label': playing ? 'Pause' : `Écouter ${f.n}`, onclick: () => playPcFile(f) }, icon(playing ? 'pause' : 'play')),
    h('div', { class: 'pcf-main', onclick: cur ? null : () => playPcFile(f) },
      h('div', { class: 'pcf-line' }, f.v ? h('span', { class: 'pcf-tag' }, f.v) : null, h('b', { title: f.n }, f.i ? 'Instru' : pcName(f.n)), f.l ? h('span', { class: 'pcf-last' }, 'dernière') : null),
      cur ? h('div', { class: 'pcf-prog', ...pcSeek }, h('i')) : null,
      h('span', { class: 'pcf-sub' }, cur ? h('span', { class: 'pcf-time' }, '0:00') : sub)),
    kept ? h('span', { class: 'pcf-kept', title: 'Écoutable même PC éteint' }) : null,
    pcApp() && sheet ? h('button', { type: 'button', class: 'ghost sm', onclick: () => appOpenSound(f) }, 'Ouvrir') : null);
}
function pcCard(p) {
  const files = p.files || [];
  const instru = files.filter((f) => f.i);
  const vers = files.filter((f) => !f.i && f.v);
  const other = files.filter((f) => !f.i && !f.v && !f.g);
  const flMade = files.filter((f) => f.g);
  const open = pcLib.open.has(p.p);
  const yt = p.y || pcLocalVideo(p);
  const chip = (txt, cls) => (txt ? h('span', { class: `pcp-chip ${cls || ''}` }, txt) : null);
  const sec = (title, list) => (list.length ? h('div', { class: 'pcp-sec' }, h('h5', {}, title), ...list.map((f) => pcFileRow(p, f))) : null);
  return h('article', { class: `pcp${p.fav ? ' fav' : ''}${p.pending ? ' pending' : ''}`, style: `--pc:${p.c}`, 'data-p': p.p },
    h('div', { class: 'pcp-top' },
      h('span', { class: 'pc-tile', ...(pcApp() ? { title: 'Icône et couleur', onclick: () => pcStyle(p) } : {}) }, p.ic),
      h('div', { class: 'pcp-tt' }, h('b', { title: p.t }, pcName(p.t)),
        h('span', {}, p.renaming ? 'Renommage en attente du PC…' : [p.fl ? 'Projet FL' : 'Prod', p.d ? fmtAgo(p.d * 1000) : '', vers.length ? `${vers.length} version${vers.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')),
        pcTarget(p) && !pcApp() ? h('em', { class: `pcp-off${pcHas(pcTarget(p)) ? ' ok' : ''}` }, pcHas(pcTarget(p)) ? '✓ Écoutable hors ligne' : '↓ Arrive sur ce téléphone') : null),
      h('button', { type: 'button', class: `pcp-star${p.fav ? ' on' : ''}`, 'aria-label': p.fav ? 'Retirer des favoris' : 'Mettre en favori',
        onclick: () => pcCommand({ cmd: 'fav', p: p.p, on: !p.fav }, p.fav ? 'Retiré des favoris' : 'Mis en favori') }, icon('star'))),
    p.k || p.b || p.lic || p.du || yt ? h('div', { class: 'pcp-chips' }, chip(p.k, p.tb.includes('key') ? 'tb' : ''), chip(p.b ? `${p.b} BPM` : '', p.tb.includes('bpm') ? 'tb' : ''), chip(p.lic, 'lic'),
      chip(p.du ? fmtTime(p.du) : '', 'dur'),
      yt ? h('a', { class: 'pcp-yt', href: `https://www.youtube.com/watch?v=${yt}`, target: '_blank', rel: 'noopener' }, icon('play'), 'YouTube') : null) : null,
    files.length ? null : h('p', { class: 'hint', style: 'margin:0' }, 'Aucun son dans ce projet.'),
    sec('Instru', instru),
    sec(`Versions · ${vers.length}`, vers),
    other.length ? h('div', { class: 'pcp-sec' },
      h('button', { type: 'button', class: 'pcp-more', 'aria-expanded': open ? 'true' : 'false', onclick: () => { if (open) pcLib.open.delete(p.p); else pcLib.open.add(p.p); renderPcView(); } },
        `${open ? '▾' : '▸'} Autres sons · ${other.length}`),
      ...(open ? other.map((f) => pcFileRow(p, f)) : [])) : null,
    flMade.length ? h('div', { class: 'pcp-sec' },
      h('button', { type: 'button', class: 'pcp-more', 'aria-expanded': pcLib.open.has(`${p.p}#fl`) ? 'true' : 'false',
        onclick: () => { const k = `${p.p}#fl`; if (pcLib.open.has(k)) pcLib.open.delete(k); else pcLib.open.add(k); renderPcView(); } },
      `${pcLib.open.has(`${p.p}#fl`) ? '▾' : '▸'} Créés par FL · ${flMade.length}`),
      ...(pcLib.open.has(`${p.p}#fl`) ? flMade.map((f) => pcFileRow(p, f)) : [])) : null,
    pcApp() ? appActs(p) : h('div', { class: 'pcp-acts' },
      h('button', { type: 'button', class: 'ghost', disabled: p.renaming, onclick: () => pcRename(p) }, 'Renommer'),
      h('button', { type: 'button', class: 'ghost', onclick: () => pcStyle(p) }, 'Icône et couleur')));
}
function fmtAgo(ms) {
  const s = (Date.now() - ms) / 1000;
  return s < 90 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : s < 86400 * 30 ? `il y a ${Math.round(s / 86400)} j` : new Date(ms).toLocaleDateString('fr-FR');
}
// Melofinds PC est passé de 3.20 à 1.20.1 (nouvelle numérotation) : 1.20 et plus = après 3.20
const verParts = (v) => {
  const x = String(v || '0').split('.').map(Number);
  if (x[0] === 1 && (x[1] || 0) >= 20) x[0] = 3;
  return x;
};
const versionLt = (a, b) => {
  const x = verParts(a);
  const y = verParts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};
function syncPcNav() {
  const dot = $('#pcNavDot');
  if (!dot) return;
  const n = Object.values(pc.queue).filter((q) => q.state === 'sent' || q.state === 'unsent' || q.state === 'sending').length;
  dot.hidden = !n;
  dot.textContent = String(n);
}
function pcUpdateBtn() {
  const b = h('button', { type: 'button', class: 'primary' }, 'Mettre à jour le PC');
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await ntfyPublish({ update: 1 }); toast(pcOn() ? 'Le PC se met à jour… il revient tout seul' : 'PC éteint : il se mettra à jour en se rallumant'); } catch (e) { toast(netMsg(e)); }
    setTimeout(() => { b.disabled = false; }, 5000);
  });
  return b;
}
function renderPcView() {
  appSt.sheet?.();
  syncPcNav();
  const view = $('#view-pc');
  if (!WEB || !view?.classList.contains('active')) return;
  // --- état + file d'attente
  const st = pcStatusText(true);
  if (pc.cur && (Date.now() - pc.cur.at > 30 * 60e3 || pc.queue[pc.cur.v]?.state === 'done' || pc.queue[pc.cur.v]?.state === 'error')) pc.cur = null;
  const waiting = Object.entries(pc.queue).filter(([id, q]) => (q.state === 'sent' || q.state === 'unsent' || q.state === 'sending') && id !== pc.cur?.v)
    .sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  const recent = Object.entries(pc.queue).filter(([, q]) => q.state === 'done' || q.state === 'error').sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 3);
  const row = pcQueueRow;
  const old = pc.info?.version && versionLt(pc.info.version, '3.11.0');
  const app = pcApp();  // dans le logiciel : l'état vient de lui, il n'y a rien à relier
  $('#pcLive').replaceChildren(...[
    app ? (appSt.d ? appOnline(appSt.d) : null) : h('div', { class: `pc-status${st.ok ? ' ok' : ''}${st.off ? ' off' : ''}` }, h('span', { class: 'pc-led', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, st.t), h('span', {}, st.s))),
    !pc.info && !app ? h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'primary', onclick: scanPcQr }, icon('qr'), 'Scanner le QR code du PC'),
      h('button', { type: 'button', class: 'ghost', onclick: () => openPcSetup() }, 'Installer / autre façon')) : null,
    old && !app ? h('div', { class: 'pc-old' }, h('div', {}, h('b', {}, `Ton PC a la version ${pc.info.version}`),
      h('span', {}, 'Mets-le à jour : tes projets et la dernière version de chacun arrivent alors tout seuls sur ce téléphone, écoutables même PC éteint.')), pcUpdateBtn()) : null,
    app ? appDl() : pc.cur ? h('button', { type: 'button', class: 'pcq-cur', 'aria-label': `Fiche de « ${displayTitle(pc.cur.t)} »`, onclick: () => openPcQueueItem(pc.cur.v) }, h('span', { class: 'pcq-k' }, 'En cours'), h('b', {}, displayTitle(pc.cur.t)),
      h('span', {}, `Téléchargement et conversion en WAV sur ton PC${pc.cur.left ? ` · +${pc.cur.left} derrière` : ''}`), h('span', { class: 'pcq-bar' }, h('i'))) : null,
    waiting.length ? h('div', { class: 'pcq-sec' }, h('h4', {}, `En attente · ${waiting.length}`), h('div', { class: 'pc-list' }, waiting.map((e, n) => row(e, n)))) : null,
    app ? appWait(waiting) : null,
    (waiting.length || pc.cur) && pcBridge() ? h('button', { type: 'button', class: 'ghost sm', onclick: openPcDiag }, 'Que fait le PC ?') : null,
    !pc.cur && !waiting.length && (app ? !appSt.d?.dl : pc.info) ? h('p', { class: 'hint pcq-empty' }, 'Rien en cours ni en attente. Touche ', icon('down'), ' sur une prod pour l’envoyer sur ton PC.') : null,
    recent.length && !appHist() ? h('div', { class: 'pcq-sec' }, h('h4', {}, 'Dernières arrivées'), h('div', { class: 'pc-list' }, recent.map((e) => row(e)))) : null,
    appHist(),
  ].filter(Boolean));
  // --- projets du PC
  const all = pcProjects();
  const q = strip(pcLib.q).toLowerCase();
  const list = all.filter((p) => (pcLib.filter !== 'fav' || p.fav) && (!q || strip(`${p.t} ${p.k} ${p.files.map((f) => `${f.n} ${f.v}`).join(' ')}`).toLowerCase().includes(q)));
  const tg = all.map(pcTarget).filter(Boolean);
  const have = tg.filter(pcHas).length;
  const si = pcLib.syncInfo && Date.now() - pcLib.syncInfo.at < 6 * 3600e3 ? pcLib.syncInfo : null;
  const waitTxt = si?.left && si.wait > 120 ? ` · ${si.left} en route, reprise dans ~${si.wait >= 3600 ? `${Math.floor(si.wait / 3600)} h ${String(Math.round((si.wait % 3600) / 60)).padStart(2, '0')}` : `${Math.round(si.wait / 60)} min`} (limite du relais gratuit)` : '';
  $('#pcLibMeta').textContent = pcLib.data ? `${app ? 'Clic droit : tout ce que tu peux faire · double-clic : ouvrir dans FL · glisse une carte pour la ranger — ' : ''}${list.length} projet${list.length > 1 ? 's' : ''}${list.length !== all.length ? ` sur ${all.length}` : ''}${pcApp() ? '' : ` · liste du PC ${fmtAgo(pcLib.data.at * 1000)}`}` : '';
  const sync = $('#pcSync');
  if (sync) {
    sync.hidden = !pcLib.data || !tg.length || !!pcApp();
    sync.replaceChildren(h('div', { class: 'pcs-top' }, h('b', {}, `${have} / ${tg.length} sons sur ce téléphone`),
      h('span', {}, have === tg.length ? 'Tout s’écoute même PC éteint' : pcOn() ? `Le PC envoie les autres${waitTxt}` : 'Les autres arriveront quand le PC sera allumé')),
      h('div', { class: 'pcs-bar' }, h('i', { style: `width:${tg.length ? (have / tg.length) * 100 : 0}%` })),
      h('div', { class: 'pcs-acts' },
        h('button', { type: 'button', class: 'ghost sm', disabled: !pcOn(), title: pcOn() ? 'Efface les sons gardés ici et retélécharge la dernière version de chaque projet' : 'Possible seulement quand le PC est allumé et en ligne', onclick: pcClearAll }, 'Vider et retélécharger'),
        pcOn() ? null : h('span', {}, 'PC allumé et en ligne seulement')));
  }
  $$('#pcLibSeg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.f === pcLib.filter));
  const grid = $('#pcLibGrid');
  if (!pcLib.data) {
    grid.replaceChildren(h('p', { class: 'muted' }, !pc.info ? 'Connecte ton PC pour voir tes projets ici.' : old ? 'La liste de tes projets arrivera après la mise à jour du PC.' : pcOn() ? 'Le PC envoie la liste de tes projets…' : 'La liste de tes projets arrivera dès que le PC sera allumé.'));
    return;
  }
  if (appDrag.on) { appDrag.late = true; return; }  // une carte est tenue à la souris : la liste attend
  grid.replaceChildren(...(list.length ? list.slice(0, app ? 400 : 120).map(pcCard) : [h('p', { class: 'muted' }, all.length ? 'Aucun projet ne correspond.' : 'Aucun projet dans le dossier des projets du PC.')]));
}

// --- Appairage par QR code : Melofinds PC affiche un QR (« Ajouter un appareil ») qui contient
// le lien de l'app avec « #pair=code.clé ». Scanné dans l'APK (scanner de Google), dans l'app
// (appareil photo), ou avec l'appareil photo du téléphone (le lien ouvre l'app et relie tout seul).
// La clé est après « # » : elle n'est jamais envoyée à un serveur.
const PAIR_RE = /^(melofinds-[a-f0-9]{32})\.([a-f0-9]{64})$/;
function pairFromText(t) {
  const s = String(t || '').trim();
  const m = s.match(/#pair=([^&\s]+)/);
  let raw = m ? m[1] : s;
  try { raw = decodeURIComponent(raw); } catch { /* tel quel */ }
  const p = raw.toLowerCase().match(PAIR_RE);
  const lan = (s.match(/[#&]lan=([^&\s]+)/) || [])[1] || '';
  return p ? { code: p[1], key: p[2], lan: decodeURIComponent(lan).split(',').filter(Boolean) } : null;
}
async function pcPairWith(p, pcwin = false) {
  if (!WEB || !p) return;
  const same = p.code === pcCode() && p.key === pcKey();
  if (!same) {
    local.set('pcCode', p.code);
    local.set('pcKey', p.key);
    pc.info = null;
    local.set('pcInfo', null);
    pc.es?.close();
    pc.es = null;
    pcLib.data = null;
    pcLib.cmds = [];
    savePcLib();
    wifi.seq = 0;
  }
  if (p.lan?.length) wifiLearn(p.lan, true);
  listenPc();
  wifiStart();
  haptic();
  // « Relié » seulement quand le PC a répondu (pcPairDone, appelé par listenPc)
  const job = { at: Date.now() };
  pc.pairing = job;
  toast(pcwin ? 'Fenêtre Melofinds : je la relie à ce PC…' : 'QR code lu : je préviens ton PC…');
  syncPcUi();
  let pairErr = null;
  const ping = async () => { try { await ntfyPublish({ ping: 1 }); return true; } catch (e) { pairErr = e; return false; } };
  if (!(await ping())) {
    if (pc.pairing === job) pc.pairing = null;
    haptic('warn');
    toast(pairErr?.limit ? 'ntfy.sh (le relais gratuit) bloque les envois de ta connexion pour aujourd’hui. Mets le téléphone sur le même Wi-Fi que le PC, mets Melofinds PC à jour, puis rescanne le QR code : ça passera en direct.'
      : 'Envoi impossible : vérifie ta connexion internet, puis rescanne le QR code du PC');
    return;
  }
  setTimeout(() => { if (pc.pairing === job) ping(); }, 20e3);
  setTimeout(() => {
    if (pc.pairing !== job) return;
    pc.pairing = null;
    haptic('warn');
    toast('Ton PC ne répond pas : laisse la fenêtre du QR code ouverte sur le PC (Melofinds PC à jour), puis rescanne', { label: 'Rescanner', run: scanPcQr });
    syncPcUi();
  }, 75e3);
}
// Le PC a répondu après le scan du QR code
function pcPairDone() {
  if (!pc.pairing) return;
  pc.pairing = null;
  haptic('success');
  toast('Téléphone relié à ton PC ✓');
  if ($('#drawer').classList.contains('open') && $('#pcStatus')) openPcSetup();
}
// Appareil photo dans la page (navigateurs qui savent lire les QR codes)
function webScanQr() {
  return new Promise((resolve) => {
    let stream = null; let stop = false; let timer = 0;
    const video = h('video', { playsinline: true, muted: true, autoplay: true, class: 'qr-video' });
    const close = (v) => {
      stop = true; clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      box.remove();
      resolve(v || null);
    };
    const box = h('div', { class: 'qr-scan', role: 'dialog', 'aria-label': 'Scanner le QR code du PC' },
      video, h('div', { class: 'qr-frame', 'aria-hidden': 'true' }),
      h('p', {}, 'Vise le QR code affiché sur ton PC'),
      h('button', { type: 'button', class: 'ghost', onclick: () => close(null) }, 'Annuler'));
    document.body.append(box);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.srcObject = stream;
        await video.play().catch(() => {});
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const tick = async () => {
          if (stop) return;
          try {
            const codes = video.readyState >= 2 ? await det.detect(video) : [];
            const hit = codes.find((c) => pairFromText(c.rawValue));
            if (hit) { close(hit.rawValue); return; }
          } catch { /* image suivante */ }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch {
        toast('Appareil photo refusé : ouvre l’appareil photo du téléphone et vise le QR code du PC');
        close(null);
      }
    })();
  });
}
async function scanPcQr() {
  haptic();
  let text = null;
  if (nativeYt.scan) {
    try { text = (await mfn().scanQr())?.text || null; } catch (e) {
      if (e?.code === 'cancel') return;
      if (!('BarcodeDetector' in window)) { toast('Scanner indisponible sur ce téléphone : ouvre l’appareil photo et vise le QR code du PC'); return; }
    }
  }
  if (!text && 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) text = await webScanQr();
  else if (!text && !nativeYt.scan) {
    toast(isNative() ? 'Mets l’appli à jour pour scanner (lien en bas de la recherche), ou ouvre l’appareil photo et vise le QR code du PC' : 'Ouvre l’appareil photo de ton téléphone et vise le QR code du PC : il ouvre Melofinds et relie tout seul');
    return;
  }
  if (!text) return;
  const p = pairFromText(text);
  if (!p) { haptic('warn'); toast('Ce QR code n’est pas celui de Melofinds PC'); return; }
  pcPairWith(p);
}
// Lien du QR ouvert avec l'appareil photo du téléphone : relié tout de suite
setTimeout(() => {
  if (!/#pair=/.test(location.hash)) return;
  const p = pairFromText(location.hash);
  const pcwin = /[&#]pcwin=1/.test(location.hash);  // fenêtre ouverte par Melofinds PC lui-même
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* rien */ }
  if (p) pcPairWith(p, pcwin); else toast('Ce lien d’appairage est incomplet : rescanne le QR code du PC');
}, 400);

function cmdBlock(text) {
  return h('div', { class: 'cmd' }, h('code', {}, text), h('button', { type: 'button', class: 'ghost', onclick: () => copyText(text) }, 'Copier'));
}
const PC_EXE_URL = 'https://github.com/kimany91/Melofinds/releases/latest/download/MelofindsSetup.exe';
function openPcSetup(pending) {
  listenPc();
  const pairing = `${pcCode()}.${pcKey()}`;
  const resetBtn = (b, label) => { b.disabled = false; b.textContent = label; };
  const test = h('button', { type: 'button', class: 'primary' }, 'Tester la connexion');
  test.addEventListener('click', async () => {
    test.disabled = true;
    test.textContent = 'J’attends ton PC… (jusqu’à 30 s)';
    const timer = setTimeout(() => { pc.onPong = null; resetBtn(test, 'Tester la connexion'); toast('Pas de réponse : MelofindsPC est-il installé et le PC allumé ?'); }, 35e3);
    pc.onPong = () => {
      clearTimeout(timer); pc.onPong = null; resetBtn(test, 'Tester la connexion'); toast('PC connecté !');
      if (pending) { const p = pending; pending = null; sendToPc(p); }
    };
    try { await ntfyPublish({ ping: 1 }); } catch { clearTimeout(timer); pc.onPong = null; resetBtn(test, 'Tester la connexion'); toast('Envoi impossible : vérifie ta connexion'); }
  });
  const upd = h('button', { type: 'button', class: 'ghost' }, 'Mettre à jour le PC');
  upd.addEventListener('click', async () => {
    upd.disabled = true;
    try { await ntfyPublish({ update: 1 }); toast('Demande envoyée : le PC vérifie s’il y a une nouvelle version'); } catch { toast('Envoi impossible : vérifie ta connexion'); }
    setTimeout(() => { upd.disabled = false; }, 4000);
  });
  openDrawer('Télécharger sur mon PC', [
    h('p', { class: 'muted', style: 'margin:0' }, 'Touche ', icon('down'), ' sur une prod : elle arrive en .wav sur ton PC, même si tu es loin (5G ou Wi-Fi). Il faut juste que le PC soit allumé.'),
    h('div', { id: 'pcStatus' }),
    h('div', { class: 'd-sec' }, h('h4', {}, '1. Installer Melofinds PC (sur le PC Windows)'),
      h('a', { class: 'primary dl-exe', href: PC_EXE_URL, target: '_blank', rel: 'noopener' }, icon('down'), 'MelofindsSetup.exe'),
      h('p', { class: 'hint' }, 'Ouvre ce lien sur ton PC (ou envoie-le-toi), lance le fichier : choisis où installer le programme et où arrivent les prods. Il installe tout seul ce qui manque et crée un raccourci « Melofinds PC » sur le bureau.'),
      h('p', { class: 'hint' }, 'Si Windows affiche « Windows a protégé votre ordinateur » : « Informations complémentaires » → « Exécuter quand même » (le programme n’est pas signé par Microsoft, c’est normal).')),
    h('div', { class: 'd-sec' }, h('h4', {}, '2. Relier ce téléphone'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: scanPcQr }, icon('qr'), 'Scanner le QR code du PC')),
      h('p', { class: 'hint' }, 'Sur le PC : « Melofinds PC » → onglet « Appareils » → « Ajouter un appareil » : un QR code s’affiche. Scanne-le ici (ou avec l’appareil photo du téléphone). Rien à copier.'),
      h('p', { class: 'hint' }, 'Autre façon : copie ce code et colle-le dans l’installateur ou dans « Ajouter un appareil ». Chaque téléphone a son propre code.'),
      cmdBlock(pairing),
      h('p', { class: 'hint' }, 'Dans le panneau Melofinds PC : « Mettre en ligne » / « Mettre hors ligne », démarrage automatique avec l’ordinateur, appareils connectés, dossier des prods.')),
    h('div', { class: 'd-sec' }, h('h4', {}, '3. Vérifier'), h('div', { class: 'actions' }, test, upd)),
    h('div', { class: 'd-sec' }, h('h4', {}, 'Envois récents'), h('div', { id: 'pcList', class: 'pc-list' })),
    h('div', { class: 'd-sec' }, h('h4', {}, 'Sécurité'),
      h('ul', { class: 'reasons' },
        h('li', {}, 'Chaque envoi est signé avec ta clé secrète (dans le code ci-dessus), qui ne passe jamais par Internet. Sans elle, le PC ignore l’envoi.'),
        h('li', {}, 'Un envoi contient seulement l’identifiant de la vidéo : jamais de lien, de fichier ou de commande.'),
        h('li', {}, 'Le PC n’écrit que des .wav vérifiés, dans le seul dossier choisi sur le PC (impossible à changer à distance). Nom : « Titre [Clé, BPM].wav », sans « free ».'),
        h('li', {}, 'Mises à jour : uniquement les versions officielles publiées sur ton GitHub, avec empreinte vérifiée. Il vérifie aussi tout seul une fois par jour.'),
        h('li', {}, 'Limites : vidéos de 15 min max, 40 téléchargements par heure, envois de plus de 48 h refusés.'))),
    h('p', { class: 'hint' }, 'Ne partage pas ce code. ',
      h('button', { type: 'button', class: 'link', onclick: () => { local.set('pcCode', ''); local.set('pcKey', ''); pc.info = null; local.set('pcInfo', null); pc.es?.close(); pc.es = null; openPcSetup(); toast('Nouveau code : sur le PC, ouvre MelofindsPC → « Changer le code / dossier »'); } }, 'Changer de code')),
    h('p', { class: 'hint' }, 'L’audio YouTube contient souvent le tag du beatmaker ; la version sans tag s’obtient via le lien de sa description. Si le PC est éteint plus de 12 h, renvoie la prod.'),
  ]);
  renderPcStatus();
}

// Bouton « remonter aux filtres » quand la barre de filtres est sortie de l'écran
(() => {
  const btn = $('#toTop');
  btn.addEventListener('click', () => $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const bar = $('#rbar');
      const out = !$('#results').hidden && $('#view-search').classList.contains('active') && bar.getBoundingClientRect().bottom < 0;
      btn.classList.toggle('show', out);
    });
  }, { passive: true });
})();

function setupTarget() {
  document.body.classList.add(WEB ? 'web' : 'claude-page');
  if (WEB) {
    $('#navRecs').hidden = false;
    $('#navPc').hidden = false;
    $('#navPromo').hidden = false;
    $('#pcLibSearch').addEventListener('input', (e) => { pcLib.q = e.target.value; renderPcView(); });
    $$('#pcLibSeg .seg-btn').forEach((b) => b.addEventListener('click', () => { pcLib.filter = b.dataset.f; local.set('pcLibFilter', pcLib.filter); renderPcView(); }));
    $('#pcLibRefresh').addEventListener('click', () => askPcLib(true));
    $('#pcSetupBtn').addEventListener('click', () => openPcSetup());
    pcAudioStore.load().then(() => { renderPcView(); pcSync(); });
    setInterval(() => pcSync(), 15 * 60e3);
    try { navigator.storage?.persist?.(); } catch { /* le navigateur décide */ }
    const keyBtn = h('button', { type: 'button', class: 'link', id: 'keyBtn', onclick: openKeySettings }, ytKey() ? 'Clé YouTube' : 'Descriptions complètes (clé YouTube, facultatif)');
    $('.results-foot').append(keyBtn);
    if (!isNative()) $('.results-foot').append(h('a', { class: 'link apk-link', href: APK_URL, rel: 'noopener' }, 'Télécharger l’app Android (APK)'));
    if (!ytKey()) pipedInstances();
    const pcBtn = h('button', { type: 'button', class: 'verify-btn pc-head', id: 'pcHead', title: 'Télécharger les prods sur mon PC', onclick: () => openPcSetup() }, icon('down'), h('span', {}, 'Mon PC'), h('em', { class: 'dot', id: 'pcDot', hidden: !pc.info }, '✓'));
    $('#openVerify').before(pcBtn);
    if (pc.info || Object.values(pc.queue).some((q) => q.state === 'sent')) listenPc();
    syncPcUi();
    // Le PC ne s'est pas signalé depuis longtemps (il ne prévient plus que les appareils utilisés) :
    // on lui demande s'il est là, au plus toutes les 20 min (limite d'envois de ntfy.sh). Sa réponse met « en ligne » à jour.
    const askPc = () => {
      if (!pc.info || pcOn() || Date.now() - (local.get('pcAskAt', 0) || 0) < 20 * 60e3) return;
      local.set('pcAskAt', Date.now());
      ntfyPublish({ ping: 1 }).catch(() => { /* hors ligne */ });
    };
    setTimeout(askPc, 2500);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') askPc(); });
    setTimeout(resendPending, 6000);
    setInterval(resendPending, 3 * 60e3);  // ne renvoie que ce qui en a besoin
    window.addEventListener('online', () => setTimeout(resendPending, 1500));
    $('.hero-sub').textContent = 'Décris la vibe ou cite un rappeur (Luther, Damso, Bu$hi…). Je trouve les type beats sur YouTube, je lis chaque description pour vérifier la licence, et tu écoutes direct ici.';
  } else {
    $('#hero').append(h('p', { class: 'web-tip' }, icon('play'), 'Pour écouter les prods sans quitter l’app, ouvre ',
      h('a', { href: WEB_URL, target: '_blank', rel: 'noopener' }, 'Melofinds Web'), '. La page Claude interdit les lecteurs vidéo.'));
  }
}

// ---------------------------------------------------------------------------
// Promo (dans Melofinds PC) : vidéo TikTok / Reels avec tes paroles en sous-titres, calées
// mot à mot (Whisper sur le PC), sur le visuel choisi (ta vidéo ou une vidéo Instagram),
// et la description à copier (tes # et « visuel : @compte »). Le PC fait le travail lourd
// (transcription, vidéo). Dans la fenêtre du logiciel : directement. Sur le site ou l'appli :
// par messages signés au programme du PC (en direct sur le même Wi-Fi, sinon par ntfy.sh).

const PROMO_DURS = [10, 15, 20, 30, 45, 60];
// Texte géant (réglages) : mise en page, encre, couleur secondaire, « suit le son »
function promoKinClean(k) {
  k = k && typeof k === 'object' ? k : {};
  return { layout: KIN_LAYOUTS[k.layout] ? k.layout : 'classique', ink: KIN_INKS[k.ink] ? k.ink : 'blanc',
    accent: k.accent in KIN_ACCENTS ? k.accent : 'aucune', adapt: Boolean(k.adapt), bord: promoBord(k.bord), marge: promoMarge(k.marge) };
}
// Marge sur les côtés : 0 (le texte va presque au bord) à 1 (grosse marge), par pas de 0.05 (même valeur pour la vidéo du PC)
function promoMarge(m) { m = Number(m); return Number.isFinite(m) ? Math.round(Math.max(0, Math.min(1, m)) * 20) / 20 : 0; }
// Bordure du texte : 0 (aucune) à 3 fois celle du style, 1 par défaut (même valeur pour la vidéo du PC)
function promoBord(b) { b = Number(b); return Number.isFinite(b) ? Math.round(Math.max(0, Math.min(3, b)) * 4) / 4 : 1; }
// contour du texte géant : un peu plus marqué quand la bordure est plus épaisse
const kinLineAlpha = (b) => (b > 1 ? Math.min(0.9, 0.5 + 0.2 * (b - 1)) : 0.5);
const promo = {
  hello: null, projects: null, visuals: null, audio: null, vocals: null, start: 0, dur: 20, lines: [], bg: null,
  style: local.get('promoStyle', 'impact'), fx: local.get('promoFx', 'pop'), warp: local.get('promoWarp', 'aucune'), kin: promoKinClean(local.get('promoKin', null)), pos: local.get('promoPos', 'centre'), scale: Number(local.get('promoScale', 1)) || 1,
  job: null, result: null, igUrl: null, desc: null,
  tags: local.get('promoTags', ['#rap', '#rapfr', '#spotify']), keepTags: local.get('promoKeepTags', true) !== false,
  accounts: local.get('promoAccounts', null), raf: 0, cur: -1,
  text: local.get('promoText', ''), vis: { start: 0, len: null, speed: 1 }, vdur: 0, gen: null, w3d: null, genFeats: null,
  mode: local.get('promoMode', 'court'), asrModel: ['leger', 'puissant'].includes(local.get('promoAsr', 'precis')) ? local.get('promoAsr', 'precis') : 'precis', localVisuals: [],
};
// Whisper coupé en route (le téléphone a manqué de mémoire et a fermé la page) : la prochaine
// écoute prend le modèle plus léger, et on le dit.
// page fermée normalement (rechargée, quittée) : ce n'est pas un manque de mémoire. Une page tuée
// par le téléphone, elle, ne passe pas par là : sa marque reste.
addEventListener('pagehide', () => local.set('asrBusy', null));
{
  const cut = local.get('asrBusy', null);
  if (cut) {
    local.set('asrBusy', null);
    const down = { puissant: 'precis', 'gpu-small': 'precis', precis: 'leger' }[cut.model];
    if (down && Date.now() - (cut.t || 0) < 2 * 3600e3) {
      promo.asrModel = down;
      local.set('promoAsr', down);
      setTimeout(() => toast(`Ton téléphone a manqué de mémoire ${cut.after ? 'juste après' : 'pendant'} l’écoute des paroles : le modèle « ${ASR_MODELS[down].label} », moins gourmand, sera utilisé. Rechoisis ton son : ${cut.after ? 'tes paroles sont gardées' : 'relance l’écoute'}.`), 1500);
    } else if (Date.now() - (cut.t || 0) < 2 * 3600e3) {
      setTimeout(() => toast('Ton téléphone a manqué de mémoire pendant l’écoute des paroles : ferme les autres applis, choisis un extrait plus court, ou fais-le sur ton PC.'), 1500);
    }
  }
}
// Où ça se fait : dans le logiciel → le PC ; ailleurs → ce téléphone (par défaut), ou le PC relié au choix
const promoPcOk = () => Boolean(pcBridge()) || prRemoteOk();
function promoEngine() {
  if (pcBridge()) return 'pc';
  return prRemoteOk() && local.get('promoEngine', 'phone') === 'pc' ? 'pc' : 'phone';
}
function promoStep(text, pct) {
  if (!promo.job) promo.job = { cmd: 'local', text, pct };
  promo.job.text = text || promo.job.text;
  promo.job.pct = pct;
  renderPromoJob();
}
async function promoRunLocal(label, fn) {
  promo.job = { cmd: 'local', text: label, pct: null };
  renderPromoJob();
  try { return await fn(); } finally { promo.job = null; renderPromoJob(); }
}
function mediaDur(url, kind) {
  return new Promise((resolve) => {
    const m = document.createElement(kind === 'video' ? 'video' : 'audio');
    m.preload = 'metadata';
    m.muted = true;
    m.onloadedmetadata = () => resolve(Number.isFinite(m.duration) ? Math.round(m.duration * 100) / 100 : 0);
    m.onerror = () => resolve(0);
    m.src = url;
  });
}
async function videoPoster(url) {
  try {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await once(v, 'loadedmetadata');
    v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    await once(v, 'seeked');
    const c = document.createElement('canvas');
    c.width = 180; c.height = 320;
    drawCover(c.getContext('2d'), 180, 320, v);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return ''; }
}
// Fichier de ce téléphone utilisé sur le PC (moteur « PC ») : envoyé une seule fois
async function prOnPc(item, kind) {
  if (item.token) return item.token;
  if (!item.blob) throw new Error('Fichier introuvable : choisis-le à nouveau');
  promo.job = { cmd: 'upload', text: 'Envoi au PC…', pct: 0 };
  renderPromoJob();
  try { const r = await prUpload(item.blob, kind); item.token = r.token; if (r.file && kind === 'video') item.pcFile = r.file; return r.token; } finally { promo.job = null; renderPromoJob(); }
}
// Un fichier du PC, dans le logiciel : le pont le sert par morceaux (2 Mo) → on les demande tous
async function prBridgeBlob(token) {
  const url = prUrl(token);
  const parts = [];
  let at = 0;
  let total = Infinity;
  let type = '';
  while (at < total) {
    const r = await fetch(url, { headers: { Range: `bytes=${at}-` } });
    if (!r.ok) throw new Error('Fichier du PC illisible (recharge la page Promo)');
    const b = await r.arrayBuffer();
    type = r.headers.get('content-type') || type;
    parts.push(b);
    at += b.byteLength;
    const cr = r.headers.get('content-range');
    if (r.status !== 206 || !cr || !b.byteLength) break;
    total = Number(cr.split('/')[1]) || at;
  }
  return new Blob(parts, { type });
}
async function promoAudioFull(a) { return !a.blob && pcBridge() && a.token ? prBridgeBlob(a.token) : promoAudioBlob(a); }
// Vidéo faite dans la page du logiciel → gardée sur le PC (envoyée par morceaux au logiciel)
async function promoKeepOnPc(media, title) {
  const uid = randHex(8);
  const size = 3e6;
  const of = Math.max(1, Math.ceil(media.blob.size / size));
  promo.job = { cmd: 'keep', text: 'Enregistrement sur le PC…', pct: 0 };
  renderPromoJob();
  try {
    for (let i = 0; i < of; i++) {
      const buf = await media.blob.slice(i * size, Math.min(media.blob.size, (i + 1) * size)).arrayBuffer();
      await pcBridge().call('keep.part', { uid, i, of, b64: b64Of(buf) });
      promo.job.pct = Math.round(((i + 1) / of) * 100);
      renderPromoJob();
    }
    return await pcBridge().call('keep.done', { uid, of, title: String(title || 'promo').slice(0, 120), mime: media.mime });
  } finally { promo.job = null; renderPromoJob(); }
}
// Ton son pour le moteur du téléphone : ton fichier, sinon la copie légère reçue du PC
async function promoAudioBlob(a) {
  if (a.blob) return a.blob;
  if (a.token) return (await prFetch('preview', { token: a.token }, `pv:${a.token}`, 'Ton son arrive sur ce téléphone…')).blob;
  throw new Error('Choisis d’abord ton son');
}
function renderPromoEngine() {
  const el = $('#prEngine');
  if (!el) return;
  el.hidden = Boolean(pcBridge());
  if (pcBridge()) return;
  const eng = promoEngine();
  const set = (k) => { local.set('promoEngine', k); promo.result = null; renderPromoAll(); };
  prFill(el,
    h('div', { class: 'pr-row' }, h('b', {}, 'Ça se fait'),
      h('div', { class: 'seg' },
        h('button', { type: 'button', class: `seg-btn${eng === 'phone' ? ' active' : ''}`, onclick: () => set('phone') }, 'Sur ce téléphone'),
        prRemoteOk() ? h('button', { type: 'button', class: `seg-btn${eng === 'pc' ? ' active' : ''}`, onclick: () => set('pc') }, 'Sur mon PC (plus précis)') : null)),
    h('p', { class: 'hint' }, eng === 'phone'
      ? (prRemoteOk() ? 'Tout se fait ici, sans ton PC. Il sert juste à piocher dans tes projets FL et tes visuels si tu veux.' : 'Tout se fait ici, sans PC. Relie ton PC (onglet File) seulement si tu veux piocher dans tes projets FL.')
      : 'Ton PC écrit les paroles avec son gros modèle (et ta voix séparée du beat) puis crée la vidéo ; tes fichiers de ce téléphone lui sont envoyés.'),
    eng === 'phone' ? h('div', { class: 'pr-row' }, h('span', { class: 'hint' }, 'Écoute des paroles :'),
      h('div', { class: 'seg' }, Object.entries(ASR_MODELS).filter(([, m]) => !m.gpu || asr.gpu?.ok).map(([k, m]) => h('button', { type: 'button', class: `seg-btn${promo.asrModel === k ? ' active' : ''}`,
        onclick: () => { promo.asrModel = k; local.set('promoAsr', k); renderPromoEngine(); } }, `${m.label} (${m.gpu && (!asr.gpu?.f16 || asrLowMem()) ? ASR_GPU_SMALL : m.size})`)))) : null,
    eng === 'phone' && promo.asrModel === 'puissant' && asr.gpu?.ok ? h('p', { class: 'hint' }, asr.gpu.f16 && !asrLowMem()
      ? `Puissant : Whisper Turbo (comme le mode « Rapide » du PC), version allégée, sur la carte graphique de ton téléphone. Bien plus juste et plus rapide sur un gros téléphone récent. ${ASR_MODELS.puissant.size.replace('~', '')} téléchargés une seule fois : en Wi-Fi.`
      : 'Puissant : Whisper sur la carte graphique de ton téléphone, bien plus rapide. 600 Mo téléchargés une seule fois.') : null);
  if (eng === 'phone' && !asr.gpu && !asr.gpuProbe) asrGpuProbe().then((g) => { if (!g.ok && promo.asrModel === 'puissant') promo.asrModel = 'precis'; if (document.body.contains(el)) renderPromoEngine(); });
}
let prTabsQ = false;
const prFill = (el, ...k) => {
  el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
  // une étape redessinée : les coches des onglets suivent (une seule fois par tour)
  if (!prTabsQ && el.closest?.('.pr-panels')) { prTabsQ = true; queueMicrotask(() => { prTabsQ = false; promoTabsSync(); }); }
};
const pcBridge = () => (typeof window.mfPc === 'object' && window.mfPc ? window.mfPc : null);
const prUrl = (token) => pcBridge()?.url(token) || '';
const fmtSec = (t) => { t = Math.max(0, Number(t) || 0); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`; };
const parseSec = (s) => { const m = String(s || '').trim().match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/); return m ? (Number(m[1] || 0) * 60 + Number(m[2].replace(',', '.'))) : null; };

async function prCall(cmd, args, label) {
  const b = pcBridge();
  if (label) { promo.job = { cmd, text: label, pct: null }; renderPromoJob(); }
  try { return b ? await b.call(cmd, args || {}) : await prRemote(cmd, args || {}); } finally { if (label && promo.job?.cmd === cmd) { promo.job = null; renderPromoJob(); } }
}

// --- Promo à distance (site, appli) : commande signée « promo » → le programme du PC répond
// (réponse courte, ou en pièce jointe ; fichiers en morceaux).
const prRem = { pend: new Map(), parts: new Map(), media: new Map() };
const PR_LONG = new Set(['prepare', 'transcribe', 'render', 'ig.use', 'upload', 'vclip', 'media', 'preview']);
const prRemoteOk = () => WEB && Boolean(pcCode() && pcKey() && (pc.info || wifiOn()));
function prRemote(cmd, args) {
  if (!prRemoteOk()) return Promise.reject(new Error('Relie d’abord ton PC (onglet Mon PC)'));
  const id = randHex(8);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { prRem.pend.delete(id); reject(new Error(pcOn() ? 'Le PC ne répond pas : réessaie' : 'PC éteint ou hors ligne : allume-le et mets-le en ligne')); },
      PR_LONG.has(cmd) ? 40 * 60e3 : 3 * 60e3);
    prRem.pend.set(id, { resolve, reject, timer, cmd });
    ntfyPublish({ cmd: 'promo', id, c: cmd, a: args }).catch((e) => { clearTimeout(timer); prRem.pend.delete(id); reject(new Error(netMsg(e))); });
  });
}
async function onPromoRemote(d, m) {
  if (m.prf) {  // morceau d'un fichier (son, aperçu, vidéo)
    const url = pcAttachment(d);
    const i = Number(m.i);
    const of = Number(m.of);
    if (!url || !(of >= 1 && of <= 40 && i >= 0 && i < of)) return;
    const e = prRem.parts.get(m.prf) || { urls: Array(of).fill(null), mime: String(m.mime || ''), at: Date.now() };
    e.urls[i] = url;
    prRem.parts.set(m.prf, e);
    return;
  }
  const job = prRem.pend.get(String(m.pr));
  if (!job) return;
  if (m.p) {  // avancement (sur le Wi-Fi seulement)
    if (promo.job) { promo.job.text = String(m.p[0] || promo.job.text); promo.job.pct = m.p[1] == null ? null : Number(m.p[1]); renderPromoJob(); }
    return;
  }
  prRem.pend.delete(String(m.pr));
  clearTimeout(job.timer);
  if (m.err) { job.reject(new Error(String(m.err).slice(0, 300))); return; }
  try {
    let r = m.r;
    if (m.att) { const res = await pcGet(pcAttachment(d)); if (!res.ok) throw new Error('Réponse du PC pas récupérée'); r = (await res.json()).r; }
    if (r && r.of && (job.cmd === 'media' || job.cmd === 'preview' || job.cmd === 'vclip')) r = await prAssemble(String(m.pr), r);
    job.resolve(r);
  } catch (e) { job.reject(e); }
}
async function prAssemble(id, info) {
  let e = prRem.parts.get(id);
  for (let k = 0; k < 60 && !(e && e.urls.every(Boolean)); k++) { await new Promise((r) => setTimeout(r, 500)); e = prRem.parts.get(id); }
  if (!e || !e.urls.every(Boolean)) throw new Error('Fichier du PC incomplet : réessaie');
  prRem.parts.delete(id);
  const blobs = [];
  for (const u of e.urls) { const r = await pcGet(u); if (!r.ok) throw new Error('Fichier du PC pas récupéré'); blobs.push(await r.blob()); }
  const blob = new Blob(blobs, { type: info.mime || e.mime || 'application/octet-stream' });
  return { blob, url: URL.createObjectURL(blob), name: info.name || 'promo', mime: info.mime };
}
// Un fichier du PC sur ce téléphone (son en léger, aperçu du visuel, vidéo finie) : gardé le temps de la page
async function prFetch(cmd, args, key, label) {
  if (prRem.media.has(key)) return prRem.media.get(key);
  const r = await prCall(cmd, args, label);
  prRem.media.set(key, r);
  return r;
}

// Fichier du téléphone → PC (ton son, ta vidéo) : morceaux signés, en direct sur le Wi-Fi si possible
async function hmacHex(text) {
  const raw = new Uint8Array(pcKey().match(/../g).map((x) => parseInt(x, 16)));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');
}
const hexOf = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
function b64Of(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function prUpload(file, kind) {
  const viaWifi = nativeYt.wifi && wifiOn() && nativeYt.wifiUp;
  const max = viaWifi ? 80e6 : 6e6;
  if (file.size > max) throw new Error(viaWifi ? 'Fichier trop gros (80 Mo au plus)' : 'Fichier trop gros sans Wi-Fi (6 Mo au plus) : mets le téléphone sur le même Wi-Fi que le PC, ou envoie un .mp3');
  const size = viaWifi ? 6e6 : 1.9e6;
  const of = Math.max(1, Math.ceil(file.size / size));
  const uid = randHex(8);  // 16 caractères
  for (let i = 0; i < of; i++) {
    if (promo.job) { promo.job.text = `Envoi au PC… ${i + 1}/${of}`; promo.job.pct = Math.round((i / of) * 100); renderPromoJob(); }
    const buf = await file.slice(i * size, Math.min(file.size, (i + 1) * size)).arrayBuffer();
    const dg = hexOf(await crypto.subtle.digest('SHA-256', buf));
    if (viaWifi) {
      const sig = await hmacHex(`up:${uid}:${i}:${of}:${dg}`);
      const r = await wifiCall(`/mf/${pcCode()}/up/${uid}/${i}/${of}/${sig}`, null, 90000, false, b64Of(buf));
      if (r?.status !== 200) throw new Error('Envoi au PC raté (Wi-Fi) : réessaie');
    } else {
      const msg = await signed({ up: uid, i, of, h: dg });
      const res = await fetch(`${NTFY}/${pcCode()}?filename=part.bin&message=${encodeURIComponent(msg)}`, { method: 'POST', body: new Blob([buf]) });
      if (!res.ok) throw new Error(res.status === 429 ? NTFY_LIMIT_MSG : `Envoi au PC raté (ntfy.sh ${res.status})`);
    }
  }
  return prCall('upload', { uid, of, name: file.name || (kind === 'video' ? 'video.mp4' : 'son.wav'), kind });
}
// ===== Promo sur le téléphone, sans PC =====
// Les paroles : Whisper tourne dans le navigateur (transformers.js, modèle téléchargé une fois puis
// gardé par le navigateur), dans un fil à part pour que l'appli reste fluide. La vidéo : dessinée
// image par image (canvas 1080x1920, mêmes styles que le PC) et enregistrée avec ton son.
const ASR_LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/dist/transformers.min.js';
// Mesuré (CI, voix française posée sur un beat, 27 mots) : « Précis » 27/27 mots justes,
// « Léger » 16/27. Les deux datent les mots ~0,09 s en retard : corrigé.
const ASR_MODELS = {
  precis: { id: 'onnx-community/whisper-small_timestamped', label: 'Précis', size: '~250 Mo' },
  leger: { id: 'onnx-community/whisper-base_timestamped', label: 'Léger', size: '~80 Mo' },
  // gros téléphones récents (S23–S25, Pixel 8+…) : Whisper Turbo (le modèle « Rapide » du PC) sur la
  // carte graphique (WebGPU). Proposé seulement si ce téléphone en a une utilisable ; sinon repli automatique.
  // Poids compressés (4 bits) : en demi-précision, l'encodeur seul pèse 1,3 Go et le navigateur le
  // garde 2 à 3 fois en mémoire pendant le chargement → le téléphone fermait l'appli.
  puissant: { id: 'onnx-community/whisper-large-v3-turbo_timestamped', label: 'Puissant', size: '~700 Mo', gpu: true },
};
const ASR_GPU_SMALL = '~600 Mo';
// Whisper Turbo compressé : encodeur et décodeur en 4 bits (calcul en demi-précision sur la carte graphique)
const ASR_TURBO_DTYPE = { encoder_model: 'q4f16', decoder_model_merged: 'q4' };
// téléphone avec peu de mémoire vive (3 Go ou moins) : Whisper Turbo n'y tient pas, même compressé
const asrLowMem = () => { const m = Number(navigator.deviceMemory); return m > 0 && m < 4; };
const PHONE_SHIFT = 0.08;
const PHONE_LEAD = 0.5;  // silence ajouté avant l'extrait : Whisper ne saute plus les premiers mots
const ASR_WORKER_SRC = `
let pipe = null, cur = '';
const bad = new Set();
self.onmessage = async (e) => {
  const { id, plan, audio, language } = e.data;
  try {
    const T = await import('${ASR_LIB}');
    T.env.allowLocalModels = false;
    let last = null;
    // moteurs essayés dans l'ordre (carte graphique, puis processeur) : le premier qui marche
    for (const [model, device, dtype] of plan) {
      const key = JSON.stringify([model, device, dtype]);
      if (bad.has(key)) continue;
      try {
        if (!pipe || cur !== key) {
          if (pipe) { try { await pipe.dispose(); } catch (x) { /* rien */ } pipe = null; cur = ''; }
          const progress_callback = (p) => { if (p && p.status === 'progress') self.postMessage({ id, type: 'dl', file: p.file, loaded: p.loaded || 0, total: p.total || 0, model }); };
          pipe = await T.pipeline('automatic-speech-recognition', model, { dtype, device, progress_callback });
          cur = key;
        }
        self.postMessage({ id, type: 'run', device });
        const out = await pipe(audio, { language, task: 'transcribe', return_timestamps: 'word', ...(audio.length > 16000 * 29.5 ? { chunk_length_s: 29, stride_length_s: 5 } : {}) });
        self.postMessage({ id, type: 'done', chunks: out.chunks || [], text: out.text || '', engine: model.split('/').pop() + '@' + device });
        return;
      } catch (err) {
        last = err; bad.add(key);
        if (pipe) { try { await pipe.dispose(); } catch (x) { /* rien */ } }
        pipe = null; cur = '';
      }
    }
    throw last || new Error('aucun moteur');
  } catch (err) { self.postMessage({ id, type: 'err', msg: String((err && err.message) || err) }); }
};`;
const asr = { worker: null, jobs: new Map(), gpu: null, gpuProbe: null, gpuBad: false };
const PHONE_GPU_MAX = 120;  // s : une écoute sur la carte graphique prend quelques secondes sur un gros téléphone
// carte graphique utilisable par le navigateur ? (et calcul en demi-précision, pour Whisper Turbo)
function asrGpuProbe() {
  if (!asr.gpuProbe) {
    asr.gpuProbe = (async () => {
      try {
        const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
        return { ok: Boolean(ad), f16: Boolean(ad?.features?.has('shader-f16')) };
      } catch { return { ok: false, f16: false }; }
    })().then((g) => { asr.gpu = g; return g; });
  }
  return asr.gpuProbe;
}
// moteurs à essayer pour ce réglage, dans l'ordre
function asrPlan(model) {
  // fp32 seulement en secours du petit modèle : sur Whisper small, il prend ~1 Go et le téléphone ferme l'appli
  const wasm = (mid) => [[mid, 'wasm', { encoder_model: 'q8', decoder_model_merged: 'q8' }], ...(mid === ASR_MODELS.leger.id ? [[mid, 'wasm', 'fp32']] : [])];
  const small = ASR_MODELS.precis.id;
  if (model !== 'puissant' && model !== 'gpu-small') return wasm((ASR_MODELS[model] || ASR_MODELS.precis).id);
  const g = asr.gpuBad ? {} : asr.gpu || {};
  return [
    ...(g.ok && g.f16 && model === 'puissant' && !asrLowMem() ? [[ASR_MODELS.puissant.id, 'webgpu', ASR_TURBO_DTYPE]] : []),
    ...(g.ok ? [[small, 'webgpu', { encoder_model: 'fp32', decoder_model_merged: 'q4' }]] : []),
    ...wasm(small),
  ];
}
function asrWorker() {
  if (asr.worker) return asr.worker;
  // Whisper (80 à 700 Mo) gardé pour de bon : sans ça, le navigateur peut l'effacer quand il fait
  // de la place, et il serait retéléchargé.
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* pas disponible */ }
  const w = new Worker(URL.createObjectURL(new Blob([ASR_WORKER_SRC], { type: 'text/javascript' })), { type: 'module' });
  w.onmessage = (e) => { const j = asr.jobs.get(e.data.id); if (j) j(e.data); };
  w.onerror = (e) => { for (const j of asr.jobs.values()) j({ type: 'err', msg: e.message || 'Whisper indisponible' }); };
  asr.worker = w;
  return w;
}
// Ton son → 16 kHz mono (l'extrait choisi) pour Whisper
async function decodeExtract(blob, start, dur, rate = 16000) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new AC(1, rate, rate);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const a = Math.max(0, Math.floor(start * rate));
  const b = Math.min(buf.length, Math.floor((start + dur) * rate));
  const out = new Float32Array(Math.max(0, b - a));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += d[a + i] / buf.numberOfChannels;
  }
  return { samples: out, total: buf.duration };
}
// Whisper qui « boucle » sur une musique sans voix (« 2 3 2 3 2 3… ») : une suite de 1 à 3 mots
// répétée plus de 3 fois d'affilée n'est gardée que 2 fois
function cutLoops(words) {
  const k = (w) => lyricKey(w.w);
  const out = [];
  for (let i = 0; i < words.length;) {
    let cut = false;
    for (let n = 1; n <= 3 && !cut; n++) {
      let rep = 1;
      while (i + (rep + 1) * n <= words.length && words.slice(i + rep * n, i + (rep + 1) * n).every((w, q) => k(w) === k(words[i + q]))) rep++;
      if (rep > 3) { out.push(...words.slice(i, i + 2 * n)); i += rep * n; cut = true; }
    }
    if (!cut) { out.push(words[i]); i++; }
  }
  return out;
}
// Une passe de Whisper sur ce téléphone (lead = secondes de silence ajoutées devant l'extrait)
function asrRun(samples16k, model, step, lead) {
  const audio = new Float32Array(samples16k.length + Math.round(lead * 16000));
  audio.set(samples16k, Math.round(lead * 16000));
  const id = randHex(6);
  const files = {};
  return new Promise((resolve, reject) => {
    let slow = null;
    asr.jobs.set(id, (m) => {
      if (m.type === 'run' && m.device === 'webgpu') {
        // carte graphique bloquée ou trop lente sur ce téléphone : arrêtée, l'écoute reprend sur le processeur
        slow = setTimeout(() => {
          asr.gpuBad = true;
          asr.jobs.delete(id);
          try { asr.worker?.terminate(); } catch { /* déjà arrêté */ }
          asr.worker = null;
          step('Carte graphique trop lente ici : écoute sur le processeur…', null);
          asrRun(samples16k, model, step, lead).then(resolve, reject);
        }, PHONE_GPU_MAX * 1000);
      }
      if (m.type === 'done' || m.type === 'err') clearTimeout(slow);
      if (m.type === 'dl') {
        files[m.file] = [m.loaded, m.total];
        const v = Object.values(files);
        const tot = v.reduce((x, y) => x + y[1], 0);
        const size = m.model === ASR_MODELS.puissant.id ? ASR_MODELS.puissant.size : model === 'puissant' || model === 'gpu-small' ? ASR_GPU_SMALL : (ASR_MODELS[model] || ASR_MODELS.precis).size;
        step(`Téléchargement de Whisper (une seule fois, ${size}${model === 'puissant' || model === 'gpu-small' ? ', en Wi-Fi de préférence' : ''})…`, tot ? Math.round((v.reduce((x, y) => x + y[0], 0) / tot) * 100) : null);
      } else if (m.type === 'run') step(m.device === 'webgpu' ? 'Écoute des paroles (carte graphique)…' : 'Écoute des paroles sur ce téléphone…', null);
      else if (m.type === 'done') { asr.jobs.delete(id); resolve(m); } else if (m.type === 'err') { asr.jobs.delete(id); reject(new Error(`Whisper sur ce téléphone : ${m.msg}`.slice(0, 260))); }
    });
    asrWorker().postMessage({ id, plan: asrPlan(model), audio, language: 'french' }, [audio.buffer]);
  });
}
const ASR_MUSIC = /^\W*(musique|music|applaudissements|rires|silence|instrumental)\W*$/i;
const ASR_JUNK = /amara\.org|sous-titr|merci d'avoir regard|abonnez-vous/i;
// Les mots rendus par Whisper → mots datés sur l'extrait (le silence ajouté devant est retiré)
function asrWords(chunks, lead, dur, real) {
  const lim = Math.min(dur, real - 0.1);
  const out = [];
  for (const c of chunks || []) {
    // « ... », « ♪ », « [Musique] » : du bruit, pas des paroles (sinon des lignes vides s'affichent)
    const w = lyricFrFix(String(c?.text || '').replace(/[♪♫♬*]/g, '')).trim();
    if (!/[\p{L}\p{N}]/u.test(w) || ASR_MUSIC.test(w)) continue;
    const ts = Array.isArray(c?.timestamp) ? c.timestamp : [];
    const a = ts[0] == null ? NaN : Number(ts[0]);
    const b = ts[1] == null ? NaN : Number(ts[1]);
    // date manquante : juste après le mot d'avant (jamais un mot perdu pour ça)
    const s0 = Number.isFinite(a) ? a - lead : out.length ? out[out.length - 1].e : Number.isFinite(b) ? b - lead - 0.3 : 0;
    if (!w || ASR_JUNK.test(w)) continue;
    const s = Math.max(0, s0 - PHONE_SHIFT);
    if (s >= lim) continue;
    // « d » + « 'aigle » : un seul mot
    if (/^['’]/.test(w) && out.length) { const p = out[out.length - 1]; p.w += w; if (Number.isFinite(b)) p.e = b - lead + 0.01; continue; }
    const e = Number.isFinite(b) ? b - lead + 0.01 : s + 0.25;
    out.push({ w, s, e, g: 0 });
  }
  return out;
}
// Whisper s'arrête parfois en route (rap rapide sur un beat) : un passage de plus de PHONE_GAP s
// sans aucun mot est réécouté tout seul (morceaux de 12 s au plus), jusqu'à PHONE_RELISTEN fois
const PHONE_GAP = 3.5;
const PHONE_RELISTEN = 10;
function asrGaps(words, real) {
  const gaps = [];
  let at = 0;
  for (const w of words) { if (w.s - at > PHONE_GAP) gaps.push([Math.max(0, at - 0.2), w.s]); at = Math.max(at, w.e); }
  if (real - at > PHONE_GAP) gaps.push([Math.max(0, at - 0.2), real]);
  return gaps.flatMap(([a, b]) => { const out = []; for (let x = a; x < b - 1; x += PHONE_PIECE) out.push([x, Math.min(b, x + PHONE_PIECE + 1)]); return out; });
}
function asrMerge(words, add) {
  const k = (w) => lyricKey(w.w);
  const fresh = add.filter((n) => !words.some((w) => k(w) === k(n) && Math.abs(w.s - n.s) < 0.8) && !words.some((w) => n.s < w.e - 0.05 && n.e > w.s + 0.05));
  return [...words, ...fresh].sort((x, y) => x.s - y.s);
}
// Son long : découpé par nous en fenêtres de 26 s au plus, coupées au moment le plus calme, avec
// 1 s de son en plus de chaque côté (le mot à la frontière est entendu en entier). Le découpage
// automatique de la bibliothèque perdait des passages entiers et décalait les mots.
const PHONE_WIN = 26;
const PHONE_PIECE = 11;  // une fenêtre où Whisper n'entend rien (intro sans voix qui le « décroche ») : réécoutée en morceaux
const PHONE_PAD = 1;
// coupes entre a et b (s) : morceaux de `win` s au plus, coupés au moment le plus calme
function asrCuts(samples, a = 0, b = samples.length / 16000, win = PHONE_WIN, rate = 16000) {
  const cuts = [a];
  const fr = Math.round(rate * 0.2);
  const lo = win * 0.6;
  while (b - cuts[cuts.length - 1] > win) {
    const c = cuts[cuts.length - 1];
    let best = c + win;
    let bv = Infinity;
    for (let t = c + lo; t <= c + win - 0.2; t += 0.1) {
      const i0 = Math.floor(t * rate);
      let e = 0;
      for (let i = i0; i < i0 + fr && i < samples.length; i += 4) e += samples[i] * samples[i];
      if (e < bv) { bv = e; best = t + 0.1; }
    }
    cuts.push(best);
  }
  cuts.push(b);
  return cuts;
}
// écoute du passage [a, b] (avec 1 s de marge de chaque côté) → mots qui commencent dans [a, b[
async function asrSpan(ext, real, model, step, lead, a, b, first, last) {
  const off = Math.max(0, a - PHONE_PAD);
  const end = Math.min(real, b + PHONE_PAD);
  const sub = off === 0 && end >= real ? ext.samples : ext.samples.slice(Math.floor(off * 16000), Math.floor(end * 16000));
  const res = await asrRun(sub, model, step, lead);
  const got = asrWords(res.chunks, lead, end - off, end - off).map((w) => ({ ...w, s: w.s + off, e: w.e + off }));
  return { words: got.filter((w) => (first || w.s >= a - 0.05) && (last || w.s < b - 0.05)), text: String(res.text || ''), chunks: (res.chunks || []).length, engine: res.engine };
}
async function asrWindows(ext, real, model, step, lead, log) {
  const cuts = asrCuts(ext.samples, 0, real);
  const parts = cuts.length - 1;
  const words = [];
  let raw = '';
  for (let k = 0; k < parts; k++) {
    const say = (t, p) => step(parts > 1 && /Écoute/.test(t) ? `Écoute des paroles (partie ${k + 1}/${parts})…` : t, p);
    const r = await asrSpan(ext, real, model, say, lead, cuts[k], cuts[k + 1], k === 0, k === parts - 1);
    log.push({ lead, partie: [+cuts[k].toFixed(2), +cuts[k + 1].toFixed(2)], moteur: r.engine, mots: r.words.length, texte: r.text.slice(0, 200) });
    raw += ` ${r.text}`;
    if (r.words.length || cuts[k + 1] - cuts[k] <= PHONE_PIECE + 1) { words.push(...r.words); continue; }
    // rien entendu sur toute la fenêtre : en morceaux plus courts (souvent une intro sans voix l'a « décroché »)
    const sc = asrCuts(ext.samples, cuts[k], cuts[k + 1], PHONE_PIECE);
    for (let q = 0; q < sc.length - 1; q++) {
      const r2 = await asrSpan(ext, real, model, say, lead, sc[q], sc[q + 1], k === 0 && q === 0, k === parts - 1 && q === sc.length - 2);
      log.push({ lead, morceau: [+sc[q].toFixed(2), +sc[q + 1].toFixed(2)], mots: r2.words.length, texte: r2.text.slice(0, 200) });
      raw += ` ${r2.text}`;
      if (r2.words.length >= 2) words.push(...r2.words);  // un mot seul sur du beat : Whisper qui invente
    }
  }
  return { words: words.sort((x, y) => x.s - y.s), raw };
}
async function transcribeOnPhone(blob, start, dur, opts = {}) {
  local.set('asrBusy', { model: opts.model || 'precis', t: Date.now() });
  try {
    return await transcribeOnPhoneRun(blob, start, dur, opts);
  } finally {
    local.set('asrBusy', null);
    asrFree();
  }
}
// Whisper arrêté : sa mémoire (plusieurs centaines de Mo) est rendue au téléphone. Il est relu
// depuis le cache (pas retéléchargé) à la prochaine écoute.
function asrFree() {
  try { asr.worker?.terminate(); } catch { /* déjà arrêté */ }
  asr.worker = null;
  for (const j of asr.jobs.values()) j({ type: 'err', msg: 'arrêté' });
  asr.jobs.clear();
}
async function transcribeOnPhoneRun(blob, start, dur, { mode = 'court', text = '', model = 'precis', onStep } = {}) {
  const step = onStep || (() => {});
  step('Lecture de ton son…', null);
  if (model === 'puissant') await asrGpuProbe();
  const ext = await decodeExtract(blob, start, dur);
  const real = ext.samples.length / 16000;  // le son peut finir avant la durée choisie
  if (!(real > 0.3)) throw new Error('Cet extrait est vide : choisis un autre début (ton son est plus court)');
  // 1re écoute avec un peu de silence devant (les premiers mots ne sont plus sautés) ;
  // si Whisper n'y entend rien, 2e écoute du son tel quel
  const log = [];
  let words = [];
  let raw = '';
  for (const lead of [PHONE_LEAD, 0]) {
    const res = await asrWindows(ext, real, model, step, lead, log);
    raw = String(res.raw || '').replace(/[♪♫♬*]|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    words = res.words.filter((w) => w.s < Math.min(dur, real - 0.1));
    if (words.length) break;
    // Whisper Turbo sur la carte graphique (demi-précision) qui n'entend rien : Whisper small sur la carte graphique
    if (model === 'puissant' && asr.gpu?.f16) { model = 'gpu-small'; log.push({ repli: 'gpu-small' }); }
  }
  // les passages sautés par Whisper : réécoutés un par un
  const tried = new Set();
  for (let n = 0; words.length && n < PHONE_RELISTEN; n++) {
    // chaque trou : écouté tel quel, puis (s'il reste muet) 2 s plus loin sans silence devant — Whisper
    // « décroche » parfois sur le beat qui précède la voix
    const gap = asrGaps(words, real).flatMap(([a, b]) => [[a, b, PHONE_LEAD], [a + 2, b, 0]]).find(([a, b]) => b - a > 3 && !tried.has(Math.round(a * 10)));
    if (!gap) break;
    const [a, b, lead] = gap;
    tried.add(Math.round(a * 10));
    const sub = ext.samples.slice(Math.floor(a * 16000), Math.floor(b * 16000));
    const res = await asrRun(sub, model, (t, p) => step(/Écoute/.test(t) ? 'Écoute de la suite des paroles…' : t, p), lead);
    const add = asrWords(res.chunks, lead, b - a, b - a).map((w) => ({ ...w, s: w.s + a, e: w.e + a })).filter((w) => w.s >= a - 0.05 && w.s < b);
    log.push({ reecoute: [+a.toFixed(2), +b.toFixed(2)], mots: add.length, texte: String(res.text || '').slice(0, 200) });
    if (add.length >= 3) words = asrMerge(words, add);  // 1 ou 2 mots sur un passage de beat : Whisper qui invente (« Merci. »)
  }
  // Whisper a écrit du texte sans le dater : ce texte est quand même placé sur ta voix
  const mine = Boolean(String(text || '').trim());
  if (!words.length && /[\p{L}\p{N}]/u.test(raw) && !ASR_JUNK.test(raw) && !ASR_MUSIC.test(raw) && !mine) text = lyricFrFix(raw);
  try { window.__mfAsrLog = log; } catch { /* rien */ }
  words = cutLoops(words);
  words.forEach((w) => { if (!(w.e > w.s)) w.e = w.s + 0.25; w.s = Math.round(w.s * 100) / 100; w.e = Math.round(Math.min(dur, w.e) * 100) / 100; });
  words = paceWords(words, Math.min(dur, real));  // mots datés en paquet : remis à un rythme qu'on peut dire
  let aligned = null;
  if (String(text || '').trim()) {  // tes paroles : toujours placées (alignées, sinon réparties sur ta voix)
    const r = placeText(words, text, Math.min(dur, real), voicedFromWords(words, Math.min(dur, real)));
    if (!r.words.length) throw new Error('Aucun mot dans tes paroles');
    aligned = mine ? r.info : null;
    words = r.words;
  }
  return { words, lines: linesFromWords(words, mode, 1.2, Math.min(dur, real)), aligned };
}

// --- la vidéo, dessinée sur ce téléphone
// Polices des paroles (libres, Google Fonts) rangées par ambiance — même liste que Melofinds PC
// (pc/mf_promo.py). px = hauteur des lettres sur une vidéo de 1080 de large (identique à la vidéo du PC).
const PROMO_STYLES = {
  impact: { label: 'Impact', cat: 'Rap', font: 'Anton', weight: 400, px: 87, outline: 7, shadow: 3, kase: 'upper', spacing: 1 },
  bebas: { label: 'Bebas', cat: 'Rap', font: 'Bebas Neue', weight: 400, px: 112, outline: 7, shadow: 3, kase: 'upper', spacing: 2 },
  bold: { label: 'Gras', cat: 'Rap', font: 'Archivo Black', weight: 400, px: 70, outline: 6, shadow: 2, kase: '', spacing: 0 },
  ops: { label: 'Commando', cat: 'Rap', font: 'Black Ops One', weight: 400, px: 72, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  marker: { label: 'Marqueur', cat: 'Graffiti', font: 'Permanent Marker', weight: 400, px: 78, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  spray: { label: 'Bombe', cat: 'Graffiti', font: 'Rubik Spray Paint', weight: 400, px: 76, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  tag: { label: 'Tag', cat: 'Graffiti', font: 'Sedgwick Ave Display', weight: 400, px: 92, outline: 6, shadow: 2, kase: '', spacing: 0 },
  drip: { label: 'Coulures', cat: 'Graffiti', font: 'Rubik Wet Paint', weight: 400, px: 72, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  pixel: { label: 'Pixel', cat: 'Arcade', font: 'Silkscreen', weight: 700, px: 58, outline: 6, shadow: 0, kase: 'lower', spacing: 0 },
  arcade: { label: 'Arcade', cat: 'Arcade', font: 'Press Start 2P', weight: 400, px: 40, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  vhs: { label: 'VHS', cat: 'Arcade', font: 'VT323', weight: 400, px: 112, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  bungee: { label: 'Bungee', cat: 'Arcade', font: 'Bungee', weight: 400, px: 64, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  glitch: { label: 'Glitch', cat: 'Glitch', font: 'Rubik Glitch', weight: 400, px: 76, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  sale: { label: 'Sale', cat: 'Glitch', font: 'Rubik Dirt', weight: 400, px: 76, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  fraktur: { label: 'Fraktur', cat: 'Gothique', font: 'UnifrakturMaguntia', weight: 400, px: 104, outline: 6, shadow: 2, kase: '', spacing: 0 },
  pirate: { label: 'Pirate', cat: 'Gothique', font: 'Pirata One', weight: 400, px: 96, outline: 6, shadow: 2, kase: '', spacing: 0 },
  gotisch: { label: 'Gotisch', cat: 'Gothique', font: 'Grenze Gotisch', weight: 800, px: 82, outline: 6, shadow: 2, kase: '', spacing: 0 },
  metal: { label: 'Metal', cat: 'Rock', font: 'Metal Mania', weight: 400, px: 88, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  rocker: { label: 'Rocker', cat: 'Rock', font: 'New Rocker', weight: 400, px: 84, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  horreur: { label: 'Horreur', cat: 'Rock', font: 'Creepster', weight: 400, px: 98, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  sang: { label: 'Sang', cat: 'Rock', font: 'Nosifer', weight: 400, px: 48, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  futur: { label: 'Futur', cat: 'Futur', font: 'Orbitron', weight: 800, px: 64, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  neon: { label: 'Néon', cat: 'Futur', font: 'Monoton', weight: 400, px: 64, outline: 4, shadow: 0, kase: 'upper', spacing: 0 },
  y2k: { label: 'Y2K', cat: 'Futur', font: 'Audiowide', weight: 400, px: 68, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  relief: { label: 'Relief', cat: 'Futur', font: 'Bungee Shade', weight: 400, px: 62, outline: 3, shadow: 0, kase: 'upper', spacing: 0 },
  // nouvelles polices (même liste que Melofinds PC)
  stade: { label: 'Stade', cat: 'Rap', font: 'Staatliches', weight: 400, px: 109, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  conde: { label: 'Condensé', cat: 'Rap', font: 'League Gothic', weight: 400, px: 112, outline: 7, shadow: 3, kase: 'upper', spacing: 0 },
  slab: { label: 'Slab', cat: 'Rap', font: 'Alfa Slab One', weight: 400, px: 62, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  passion: { label: 'Passion', cat: 'Rap', font: 'Passion One', weight: 400, px: 102, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  russe: { label: 'Russo', cat: 'Rap', font: 'Russo One', weight: 400, px: 69, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  titan: { label: 'Titan', cat: 'Rap', font: 'Titan One', weight: 400, px: 73, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  bowlby: { label: 'Bowlby', cat: 'Rap', font: 'Bowlby One SC', weight: 400, px: 64, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  oswald: { label: 'Oswald', cat: 'Rap', font: 'Oswald', weight: 700, px: 90, outline: 7, shadow: 3, kase: 'upper', spacing: 0 },
  teko: { label: 'Teko', cat: 'Rap', font: 'Teko', weight: 700, px: 97, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  mono: { label: 'Mono', cat: 'Rap', font: 'Rubik Mono One', weight: 400, px: 47, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  pochoir: { label: 'Pochoir', cat: 'Rap', font: 'Big Shoulders Stencil Display', weight: 900, px: 100, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  comics: { label: 'Comics', cat: 'Graffiti', font: 'Bangers', weight: 400, px: 112, outline: 6, shadow: 3, kase: 'upper', spacing: 0 },
  brush: { label: 'Pinceau', cat: 'Graffiti', font: 'Knewave', weight: 400, px: 79, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  feutre: { label: 'Feutre', cat: 'Graffiti', font: 'Rock Salt', weight: 400, px: 66, outline: 5, shadow: 2, kase: '', spacing: 0 },
  flaques: { label: 'Flaques', cat: 'Graffiti', font: 'Rubik Puddles', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  doigts: { label: 'Doigts', cat: 'Graffiti', font: 'Finger Paint', weight: 400, px: 69, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  tagfin: { label: 'Tag fin', cat: 'Graffiti', font: 'Sedgwick Ave', weight: 400, px: 100, outline: 6, shadow: 2, kase: '', spacing: 0 },
  laque: { label: 'Laque', cat: 'Graffiti', font: 'Lacquer', weight: 400, px: 76, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  bit8: { label: '8-bit', cat: 'Arcade', font: 'Pixelify Sans', weight: 700, px: 77, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  maillot: { label: 'Maillot', cat: 'Arcade', font: 'Jersey 10', weight: 400, px: 112, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  tiny: { label: 'Mini', cat: 'Arcade', font: 'Tiny5', weight: 400, px: 78, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  micro: { label: 'Micro', cat: 'Arcade', font: 'Micro 5', weight: 400, px: 112, outline: 6, shadow: 0, kase: 'upper', spacing: 0 },
  inline: { label: 'Inline', cat: 'Arcade', font: 'Bungee Inline', weight: 400, px: 65, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  glitchpop: { label: 'Glitch pop', cat: 'Glitch', font: 'Rubik Glitch Pop', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  use: { label: 'Usé', cat: 'Glitch', font: 'Rubik Distressed', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  brule: { label: 'Brûlé', cat: 'Glitch', font: 'Rubik Burned', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  laby: { label: 'Labyrinthe', cat: 'Glitch', font: 'Rubik Maze', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  microbe: { label: 'Microbe', cat: 'Glitch', font: 'Rubik Microbe', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  vinyle: { label: 'Vinyle', cat: 'Glitch', font: 'Rubik Vinyl', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  bug: { label: 'Bug', cat: 'Glitch', font: 'Monofett', weight: 400, px: 81, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  germania: { label: 'Germania', cat: 'Gothique', font: 'Germania One', weight: 400, px: 110, outline: 6, shadow: 2, kase: '', spacing: 0 },
  medieval: { label: 'Médiéval', cat: 'Gothique', font: 'MedievalSharp', weight: 400, px: 94, outline: 6, shadow: 2, kase: '', spacing: 0 },
  jacquard: { label: 'Jacquard', cat: 'Gothique', font: 'Jacquard 24', weight: 400, px: 112, outline: 6, shadow: 2, kase: '', spacing: 0 },
  fruktur: { label: 'Fruktur', cat: 'Gothique', font: 'Fruktur', weight: 400, px: 96, outline: 6, shadow: 2, kase: '', spacing: 0 },
  zombie: { label: 'Zombie', cat: 'Rock', font: 'Eater', weight: 400, px: 70, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  boucher: { label: 'Boucher', cat: 'Rock', font: 'Butcherman', weight: 400, px: 86, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  western: { label: 'Western', cat: 'Rock', font: 'Rye', weight: 400, px: 65, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  frijole: { label: 'Frijole', cat: 'Rock', font: 'Frijole', weight: 400, px: 48, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  bete: { label: 'Bête', cat: 'Rock', font: 'Rubik Beastly', weight: 400, px: 69, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
  epice: { label: 'Épicé', cat: 'Rock', font: 'Spicy Rice', weight: 400, px: 87, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  ranch: { label: 'Ranch', cat: 'Rock', font: 'Ranchers', weight: 400, px: 97, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  zen: { label: 'Zen', cat: 'Futur', font: 'Zen Dots', weight: 400, px: 52, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  mur: { label: 'Mur', cat: 'Futur', font: 'Wallpoet', weight: 400, px: 58, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  michroma: { label: 'Michroma', cat: 'Futur', font: 'Michroma', weight: 400, px: 51, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  islande: { label: 'Islande', cat: 'Futur', font: 'Iceland', weight: 400, px: 89, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  aldrich: { label: 'Aldrich', cat: 'Futur', font: 'Aldrich', weight: 400, px: 67, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  quantico: { label: 'Quantico', cat: 'Futur', font: 'Quantico', weight: 700, px: 75, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  chakra: { label: 'Chakra', cat: 'Futur', font: 'Chakra Petch', weight: 700, px: 73, outline: 6, shadow: 2, kase: 'upper', spacing: 0 },
  major: { label: 'Major', cat: 'Futur', font: 'Major Mono Display', weight: 400, px: 54, outline: 6, shadow: 2, kase: 'lower', spacing: 0 },
  contour: { label: 'Contour', cat: 'Futur', font: 'Bungee Outline', weight: 400, px: 65, outline: 3, shadow: 0, kase: 'upper', spacing: 0 },
  vitesse: { label: 'Vitesse', cat: 'Futur', font: 'Faster One', weight: 400, px: 64, outline: 5, shadow: 2, kase: 'upper', spacing: 0 },
};
const PROMO_CATS = ['Rap', 'Graffiti', 'Arcade', 'Glitch', 'Gothique', 'Rock', 'Futur'];
const promoStyleOf = (k) => PROMO_STYLES[k] || PROMO_STYLES.impact;
const promoCase = (st, text) => (st.kase === 'upper' ? text.toUpperCase() : st.kase === 'lower' ? text.toLowerCase() : text);
function promoWrap(g, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (cur && g.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  if (lines.length === 2) {  // deux lignes équilibrées (comme les sous-titres de la vidéo du PC)
    const all = words;
    let best = null;
    for (let k = 1; k < all.length; k++) {
      const a = all.slice(0, k).join(' ');
      const b = all.slice(k).join(' ');
      const wa = g.measureText(a).width;
      const wb = g.measureText(b).width;
      if (wa <= maxW && wb <= maxW && (!best || Math.abs(wa - wb) < best[0])) best = [Math.abs(wa - wb), [a, b]];
    }
    if (best) return best[1];
  }
  return lines;
}
// Une ligne de paroles dessinée comme dans la vidéo ; fx = état de l'animation (textfx.js) ou null
// Déformation (fxWarp) : le texte est dessiné à part, puis recollé en tranches qui glissent ou en
// colonnes étirées (même découpage que la vidéo du PC)
let promoWarpCv = null;
function drawPromoSub(g, W, H, text, style, pos, scale, fx, ink, warp, bord = 1, marge = 0) {
  if (!warp) { drawPromoSubOn(g, W, H, text, style, pos, scale, fx, ink, bord, marge); return; }
  const o = promoWarpCanvas(W, H);
  const box = drawPromoSubOn(o, W, H, text, style, pos, scale, fx, ink, bord, marge);
  if (!box) return;
  const { left, right, top, bottom, ay, sy, pad } = box;
  promoWarpBlit(g, W, H, promoWarpCv, warp, left - pad, right + pad, ay + (top - pad) * sy, ay + (bottom + pad) * sy, ay);
}
function promoWarpCanvas(W, H) {
  if (!promoWarpCv || promoWarpCv.width !== W || promoWarpCv.height !== H) {
    promoWarpCv = document.createElement('canvas');
    promoWarpCv.width = W;
    promoWarpCv.height = H;
  }
  const o = promoWarpCv.getContext('2d');
  o.clearRect(0, 0, W, H);
  return o;
}
// recolle src (texte dessiné à part) dans g : tranches qui glissent (rows, à l'opacité a si donnée) ou colonnes étirées
// (cols) autour de y = ay (pin « mid »), ou coulures / épines sur le texte intact (« drip » / « spike ») ; découpées dans la zone
// x0..x1 / y0..y1 ; le premier et le dernier morceau vont jusqu'au bord (comme la vidéo du PC)
function promoWarpBlit(g, W, H, src, warp, x0, x1, y0, y1, ay) {
  const same = (p, q) => p[2] === q[2] && (p[3] ?? 1) === (q[3] ?? 1);
  const merge = (list, k) => list.reduce((acc, p) => { const last = acc[acc.length - 1]; if (last && same(last, p)) last[1] = p[1]; else acc.push([...p]); return acc; }, []).map((p, i, a) => [i === 0 ? 0 : null, i === a.length - 1 ? k : null, ...p]);
  if (warp.rows) {
    const a0 = g.globalAlpha;
    for (const [lo, hi, u0, u1, dx, al] of merge(warp.rows, H)) {
      const a = Math.max(0, lo ?? y0 + u0 * (y1 - y0));
      const b = Math.min(H, hi ?? y0 + u1 * (y1 - y0));
      g.globalAlpha = a0 * (al ?? 1);
      if (b > a) g.drawImage(src, 0, a, W, b - a, dx, a, W, b - a);
    }
    g.globalAlpha = a0;
  } else if (warp.cols && (warp.pin === 'drip' || warp.pin === 'spike')) {
    // texte intact, puis les colonnes étirées : seulement sous cy (l'encre coule) ou au-dessus (les épines jaillissent)
    g.drawImage(src, 0, 0);
    const down = warp.pin === 'drip';
    const cy = y0 + (down ? WARP_DRIP : WARP_SPIKE) * (y1 - y0);
    for (const [, , u0, u1, ky] of merge(warp.cols, W)) {
      if (ky === 1) continue;
      const a = Math.max(0, x0 + u0 * (x1 - x0));
      const b = Math.min(W, x0 + u1 * (x1 - x0));
      if (b <= a) continue;
      if (down) g.drawImage(src, a, cy, b - a, H - cy, a, cy, b - a, (H - cy) * ky);
      else g.drawImage(src, a, 0, b - a, cy, a, cy * (1 - ky), b - a, cy * ky);
    }
  } else if (warp.cols) {
    const cy = ay;
    for (const [lo, hi, u0, u1, ky] of merge(warp.cols, W)) {
      const a = Math.max(0, lo ?? x0 + u0 * (x1 - x0));
      const b = Math.min(W, hi ?? x0 + u1 * (x1 - x0));
      if (b > a) g.drawImage(src, a, 0, b - a, H, a, cy * (1 - ky), b - a, H * ky);  // étirée autour de cy
    }
  }
}
function drawPromoSubOn(g, W, H, text, style, pos, scale, fx, ink, bord = 1, marge = 0) {
  const fill = ink === 'noir' ? '#0c0c0c' : '#fff';
  const line = ink === 'noir' ? '#fff' : '#000';
  const st = promoStyleOf(style);
  const f = fx || { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, reveal: -1, rr: 0, ra: 0, split: 0, gx: 0, gy: 0, ga: 0, glow: 0 };
  if (f.alpha <= 0) return;
  const size = st.px * kinScale(scale);
  const t = promoCase(st, kinJoinElided(text));  // « j' m'arrêterais » jamais coupé
  g.save();
  g.font = `${st.weight} ${size}px "${st.font}"`;
  try { g.letterSpacing = `${st.spacing}px`; } catch { /* ancien navigateur */ }
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const lines = promoWrap(g, t, W - 2 * (90 + 250 * promoMarge(marge)));  // marge sur les côtés choisie
  const lh = size * 1.18;
  const block = lh * lines.length;
  // point d'accroche comme la vidéo : bas du bloc (bas), haut (haut) ou milieu
  const ay = pos === 'bas' ? H - 430 : pos === 'haut' ? 360 : pos === 'milhaut' ? 660 : pos === 'milbas' ? 1260 : H / 2;
  const top = pos === 'bas' ? -block : pos === 'haut' ? 0 : -block / 2;
  // machine / mot à mot : reveal lettres pleines, puis rr lettres qui arrivent en fondu (ra) ; le reste attend, place gardée
  let o = 0;
  const runs = lines.map((ln, i) => {
    const chars = [...ln];
    const cut = (x) => Math.max(0, Math.min(chars.length, x - o));
    const a = f.reveal < 0 ? chars.length : cut(f.reveal);
    const b = f.reveal < 0 ? a : cut(f.reveal + f.rr);
    o += chars.length + 1;
    const vis = chars.slice(0, a).join('');
    return { vis, part: chars.slice(a, b).join(''), px: vis ? g.measureText(vis).width : 0, w: g.measureText(ln).width, y: top + lh * (i + 0.5) };
  });
  const draw = (ox, oy, paint) => runs.forEach((r) => {
    if (r.vis) paint(r.vis, -r.w / 2 + ox, r.y + oy);
    if (r.part && f.ra > 0) {
      const a0 = g.globalAlpha;
      g.globalAlpha = a0 * f.ra;
      paint(r.part, -r.w / 2 + r.px + ox, r.y + oy);
      g.globalAlpha = a0;
    }
  });
  g.translate(W / 2 + f.dx, ay + f.dy);
  if (f.rot) g.rotate((f.rot * Math.PI) / 180);
  g.scale(f.sx, f.sy);
  if (f.blur) { try { g.filter = `blur(${f.blur}px)`; } catch { /* sans flou */ } }
  const ow = st.outline * 2 * promoBord(bord);
  const stroke = (s, x, y) => { if (ow > 0) { g.lineWidth = ow; g.strokeText(s, x, y); } };  // lineWidth 0 : ignoré par le canvas
  if (f.ga) {  // lag : image fantôme
    g.globalAlpha = f.ga * f.alpha;
    draw(f.gx, f.gy, (s, x, y) => { g.strokeStyle = line; stroke(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); });
  }
  if (f.glow) {  // néon : lueur douce
    g.globalAlpha = 0.4 * f.glow;
    g.shadowColor = `rgb(${FX_NEON.join(',')})`;
    g.shadowBlur = 20;
    draw(0, 0, (s, x, y) => { g.lineWidth = st.outline * 4; g.strokeStyle = g.shadowColor; g.strokeText(s, x, y); });
    g.shadowBlur = 0;
  }
  if (f.split) {  // glitch : léger dédoublement (couleurs adoucies)
    g.globalAlpha = 0.35 * f.alpha;
    draw(-f.split, 0, (s, x, y) => { g.fillStyle = `rgb(${FX_SPLIT[0].join(',')})`; g.fillText(s, x, y); });
    draw(f.split, 0, (s, x, y) => { g.fillStyle = `rgb(${FX_SPLIT[1].join(',')})`; g.fillText(s, x, y); });
  }
  g.globalAlpha = f.alpha;
  draw(0, 0, (s, x, y) => {
    if (st.shadow) { g.fillStyle = 'rgba(0,0,0,.53)'; g.strokeStyle = 'rgba(0,0,0,.53)'; stroke(s, x + st.shadow, y + st.shadow); g.fillText(s, x + st.shadow, y + st.shadow); }
    g.strokeStyle = line; stroke(s, x, y);
    g.fillStyle = fill; g.fillText(s, x, y);
  });
  g.restore();
  const wmax = Math.max(...runs.map((r) => r.w));
  return { left: W / 2 - wmax / 2, right: W / 2 + wmax / 2, top, bottom: top + block, ay: ay + f.dy, sy: f.sy, pad: ow + st.shadow + 6 };
}
// Texte géant : plan (mots, places, couleurs, réactions au son) calculé une fois, puis chaque image
// dessine les mots visibles à l'instant t (même rendu que la vidéo du PC)
function promoKinPlan(g, lines, style, pos, scale, kin, feats) {
  const st = promoStyleOf(style);
  g.save();
  g.font = `${st.weight} 100px "${st.font}"`;
  try { g.letterSpacing = '0px'; } catch { /* ancien navigateur */ }
  const memo = new Map();
  const measure = (w) => { if (!memo.has(w)) memo.set(w, g.measureText(w).width / 100); return memo.get(w); };
  const plan = kinPlan(lines, st.font, measure, { layout: kin.layout, pos, scale, kase: st.kase === 'upper' ? 'upper' : st.kase === 'lower' ? 'lower' : '', ink: kin.ink, accent: kin.accent, adapt: kin.adapt, marge: kin.marge, feats });
  g.restore();
  return plan;
}
// lines + warp : texte géant déformé (même découpage que la vidéo du PC, kinWarpAt) ; fx : animation des paroles,
// jouée sur chaque mot quand il arrive (kinFxAt, comme la vidéo du PC)
function drawPromoKin(g, plan, style, t, lines, warp, fx, bord = 1) {
  const ws = lines && warp ? kinWarpAt(plan, lines, warp, t, promoStyleOf(style).font) : null;
  if (!ws) { drawPromoKinOn(g, plan, style, t, fx, bord); return; }
  drawPromoKinOn(promoWarpCanvas(KIN_W, KIN_H), plan, style, t, fx, bord);
  promoWarpBlit(g, KIN_W, KIN_H, promoWarpCv, ws.w, ...ws.box, ws.ay);
}
function drawPromoKinOn(g, plan, style, t, fx, bord = 1) {
  const st = promoStyleOf(style);
  const kb = promoBord(bord);
  const la = kinLineAlpha(kb);
  const desc = KIN_DESC[st.font] ?? 0.3;
  const cap = KIN_CAP[st.font] ?? 0.72;
  const rgb = (c) => `rgb(${c.join(',')})`;
  for (const p of plan) {
    if (t < p.t0 || t >= p.t1 || p.alpha <= 0) continue;
    const f = fx ? kinFxAt(fx, p, t) : null;
    const A = p.alpha * (f ? f.alpha : 1);
    if (A <= 0) continue;
    g.save();
    g.font = `${st.weight} ${p.em}px "${st.font}"`;
    try { g.letterSpacing = '0px'; } catch { /* ancien navigateur */ }
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    const z = kinFxZoom(p.em);
    const fsx = f ? f.sx : 1;
    const fsy = f ? f.sy : 1;
    const wpx = g.measureText(p.w).width;
    // l'animation grossit le mot depuis son centre et le décale à l'échelle du mot
    const ax = p.x + p.dx + (f ? f.dx * z - ((fsx - 1) * wpx * p.sc) / 2 : 0);
    const ay = p.y + desc * p.em + (f ? f.dy * z + (fsy - 1) * (desc + cap / 2) * p.em * p.sc : 0);  // coin bas-gauche (\an1 de la vidéo du PC)
    const paint = (ox, fn) => {
      g.save();
      g.translate(ax + ox, ay);
      if (f && f.rot) g.rotate((f.rot * Math.PI) / 180);
      g.scale(p.sc * fsx, p.sc * fsy);
      fn(0, -desc * p.em);
      g.restore();
    };
    // machine / mot à mot : lettres déjà là, puis celles qui arrivent en fondu (ra) ; le reste attend
    const text = (fn) => {
      if (!f || f.reveal < 0) { fn(p.w, 0, 1); return; }
      const ch = [...p.w];
      const full = ch.slice(0, f.reveal).join('');
      const part = ch.slice(f.reveal, f.reveal + f.rr).join('');
      if (full) fn(full, 0, 1);
      if (part && f.ra > 0) fn(part, g.measureText(full).width, f.ra);
    };
    const each = (ox, base, fn) => paint(ox, (x, y) => text((s, dx, a) => { g.globalAlpha = base * a; fn(s, x + dx, y); }));
    if (f && f.blur) { try { g.filter = `blur(${f.blur * z}px)`; } catch { /* sans flou */ } }
    if (f && f.glow) {  // lueur douce
      g.shadowColor = `rgb(${FX_NEON.join(',')})`;
      g.shadowBlur = p.em * 0.08;
      g.lineWidth = p.em * 0.05;
      g.strokeStyle = g.shadowColor;
      each(0, 0.4 * f.glow * A, (s, x, y) => g.strokeText(s, x, y));
      g.shadowBlur = 0;
    }
    if (p.split) { g.fillStyle = rgb(p.alt); each(p.split, 0.55 * A, (s, x, y) => g.fillText(s, x, y)); }
    if (f && f.split) {  // glitch : léger dédoublement
      g.fillStyle = rgb(FX_SPLIT[0]); each(-f.split * z, 0.35 * A, (s, x, y) => g.fillText(s, x, y));
      g.fillStyle = rgb(FX_SPLIT[1]); each(f.split * z, 0.35 * A, (s, x, y) => g.fillText(s, x, y));
    }
    const other = p.col.join(',') === '12,12,12' ? '#fff' : '#0c0c0c';
    if (kb > 0) {
      g.lineWidth = 2 * Math.max(2, p.em * 0.012) * kb;
      g.strokeStyle = other;
      each(0, la * A, (s, x, y) => g.strokeText(s, x, y));
    }
    g.fillStyle = rgb(p.col);
    each(0, A, (s, x, y) => g.fillText(s, x, y));
    g.restore();
  }
}
const promoGiant = () => promo.kin.layout !== 'classique';
// État de l'animation de la ligne i, t secondes après son début (comme la vidéo : 30 images / s)
if (!PROMO_FX[promo.fx]) promo.fx = 'pop';
if (!PROMO_WARPS[promo.warp]) promo.warp = 'aucune';
if (!PROMO_STYLES[promo.style]) promo.style = 'impact';
const PROMO_WARP_HINT = { tranches: 'Le texte se déchire en tranches qui glissent, par salves', onde: 'Le texte ondule comme sur l’eau',
  pics: 'Les lettres s’étirent en pics qui jaillissent', vague: 'Les lettres grandissent et rétrécissent en vague',
  coupure: 'Coupé net en deux : les moitiés glissent puis se recollent', signal: 'Lignes de balayage, bandes qui décrochent comme un écran sans signal',
  encre: 'L’encre coule : quelques lettres s’allongent vers le bas', epines: 'Des épines fines jaillissent du haut des lettres',
  biais: 'Arrive penché et se redresse d’un coup', etire: 'Arrive étiré en hauteur et se tasse d’un coup' };
// déformation du texte (tranches, onde, pics, vague) de la ligne i, t s après son début
function promoWarpAt(warp, lines, i, t) {
  if (!warp || warp === 'aucune' || i < 0 || !lines[i]) return null;
  return fxWarp(warp, Math.max(0, Math.floor(t * FX_FPS + 1e-6)), fxSeed(kinJoinElided(lines[i].t), i));
}
function promoFxAt(fx, lines, i, t) {
  if (!fx || fx === 'aucune' || i < 0 || !lines[i]) return null;
  const l = lines[i];
  const text = kinJoinElided(l.t);
  // même texte que la vidéo du PC (\\ { } remplacés comme dans les sous-titres)
  const shown = promoCase(promoStyleOf(promo.style), String(text).replace(/\\/g, '/').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, ' '));
  return fxState(fx, Math.max(0, Math.floor(t * FX_FPS + 1e-6)), Math.max(0.05, l.e - l.s), [...shown].length, fxSeed(text, i), shown);
}
function drawCover(g, W, H, v) {
  const vw = v.videoWidth || W;
  const vh = v.videoHeight || H;
  const k = Math.max(W / vw, H / vh);
  const w = vw * k;
  const h2 = vh * k;
  g.drawImage(v, (W - w) / 2, (H - h2) / 2, w, h2);
}
function recorderMime() {
  for (const m of ['video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
    try { if (window.MediaRecorder?.isTypeSupported?.(m)) return m; } catch { /* suivant */ }
  }
  return '';
}
// Vidéo calculée image par image (fond généré, monde 3D) : chaque image est encodée à son rythme
// (WebCodecs) au lieu d'être filmée en temps réel → fluide même sur un appareil lent. Sinon : enregistreur.
const PR_MUX = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.1/build/mp4-muxer.mjs';
async function prEncoder(W, H, fps) {
  if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame || !window.AudioData || !window.OfflineAudioContext) return null;
  try {
    let vc = null;
    for (const [codec, kind] of [['avc1.640028', 'avc'], ['avc1.4d0028', 'avc'], ['avc1.42E028', 'avc'], ['vp09.00.40.08', 'vp9']]) {
      const c = { codec, width: W, height: H, bitrate: 8e6, framerate: fps, ...(kind === 'avc' ? { avc: { format: 'avc' } } : {}) };
      if ((await VideoEncoder.isConfigSupported(c)).supported) { vc = [c, kind]; break; }
    }
    let ac = null;
    for (const [codec, kind] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
      const c = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
      if ((await AudioEncoder.isConfigSupported(c)).supported) { ac = [c, kind]; break; }
    }
    if (!vc || !ac) return null;
    return { M: await import(PR_MUX), vc, ac, fps, W, H };
  } catch { return null; }
}
// l'extrait du son en 48 kHz stéréo, avec le même fondu que l'enregistreur
async function prAudioSlice(buf, start, dur) {
  const sr = 48000;
  const oc = new OfflineAudioContext(2, Math.max(1, Math.ceil(dur * sr)), sr);
  const src = oc.createBufferSource();
  src.buffer = buf;
  const gain = oc.createGain();
  src.connect(gain).connect(oc.destination);
  gain.gain.setValueAtTime(0, 0);
  gain.gain.linearRampToValueAtTime(1, 0.03);
  gain.gain.setValueAtTime(1, Math.max(0.05, dur - 0.4));
  gain.gain.linearRampToValueAtTime(0, dur);
  src.start(0, start, dur);
  return oc.startRendering();
}
async function prEncodeOffline(enc, cv, dur, audio, draw, onPct) {
  const { M, vc, ac, fps, W, H } = enc;
  const target = new M.ArrayBufferTarget();
  const muxer = new M.Muxer({ target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: vc[1], width: W, height: H, frameRate: fps }, audio: { codec: ac[1], numberOfChannels: 2, sampleRate: 48000 } });
  let err = null;
  const ve = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { err = e; } });
  const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { err = e; } });
  try {
    ve.configure(vc[0]);
    ae.configure(ac[0]);
    const B = 4800;
    for (let i = 0; i < audio.length; i += B) {
      const n = Math.min(B, audio.length - i);
      const data = new Float32Array(n * 2);
      for (let c = 0; c < 2; c++) data.set(audio.getChannelData(Math.min(c, audio.numberOfChannels - 1)).subarray(i, i + n), c * n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / 48000), data });
      ae.encode(ad);
      ad.close();
    }
    const n = Math.max(1, Math.round(dur * fps));
    let last = -1;
    for (let k = 0; k < n; k++) {
      if (err) throw err;
      draw(k / fps);
      const f = new VideoFrame(cv, { timestamp: Math.round((k * 1e6) / fps), duration: Math.round(1e6 / fps) });
      ve.encode(f, { keyFrame: k % (fps * 2) === 0 });
      f.close();
      while (ve.encodeQueueSize > 3 && !err) await new Promise((r) => setTimeout(r, 4));
      const pct = Math.round((k / n) * 100);
      if (pct !== last) { last = pct; onPct(pct); await new Promise((r) => setTimeout(r, 0)); }
    }
    await ve.flush();
    await ae.flush();
    if (err) throw err;
    muxer.finalize();
  } finally {
    try { ve.close(); } catch { /* déjà fermé */ }
    try { ae.close(); } catch { /* déjà fermé */ }
  }
  return new Blob([target.buffer], { type: 'video/mp4' });
}
const once = (el, ev) => new Promise((resolve, reject) => { el.addEventListener(ev, resolve, { once: true }); el.addEventListener('error', () => reject(new Error('Visuel illisible sur ce téléphone')), { once: true }); });
async function renderOnPhone({ audioBlob, start, dur, lines, bgUrl, vis, style, pos, scale, title, gen, fx, warp, kin, w3d }, onStep) {
  kin = promoKinClean(kin);
  const step = onStep || (() => {});
  const mime = recorderMime();
  if (!mime || !HTMLCanvasElement.prototype.captureStream) throw new Error('Ce navigateur ne sait pas créer de vidéo : utilise l’appli, Chrome, ou ton PC');
  const st = promoStyleOf(style);
  try { await document.fonts.load(`${st.weight} 100px "${st.font}"`); } catch { /* police du système */ }
  const W = 1080;
  const H = 1920;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let v = null;
  let vs = 0;
  let vlen = 1;
  if (!gen && !w3d) {
    v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = bgUrl;
    await once(v, 'loadedmetadata');
    vs = Math.max(0, Math.min(Number(vis?.start) || 0, (v.duration || 1) - 0.3));
    vlen = vis?.len ? Number(vis.len) : (v.duration || 1) - vs;
    v.currentTime = vs;
    await once(v, 'seeked');
    v.playbackRate = Number(vis?.speed) || 1;
  }
  step('Préparation de ton son…', null);
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await ac.decodeAudioData(await audioBlob.arrayBuffer());
  // fond généré : mesures du son, puis chaque image calculée en 180x320 et agrandie
  let gfeats = null;
  let gcv = null;
  let gimg = null;
  if (gen || w3d) gfeats = genFeatures(await prGenSamples(buf, start, dur), GEN_SR, GEN_FPS, Math.max(1, Math.round(dur * GEN_FPS)));
  // monde 3D : d'abord filmé image par image, à son rythme (fluide même sur un téléphone lent),
  // les kicks du son font bouger la caméra et les effets ; puis rejoué avec le son pendant l'enregistrement
  let w3frames = null;
  const w3fps = dur > 60 ? 24 : 30;
  const w3bm = new Map();
  const w3wait = new Set();
  let w3last = null;
  let w3live = null;  // encodage image par image : le monde est filmé directement
  const enc = gen || w3d ? await prEncoder(W, H, w3d ? w3fps : 30) : null;
  if (w3d && enc) {
    step('Construction du monde 3D…', null);
    w3live = await w3VideoScene(w3d, dur);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  } else if (w3d) {
    step('Construction du monde 3D…', null);
    const s3 = await w3VideoScene(w3d, dur);
    try {
      const n = Math.max(1, Math.ceil(dur * w3fps));
      w3frames = new Array(n);
      for (let k = 0; k < n; k++) {
        const t = k / w3fps;
        s3.render(t, gfeats[Math.min(gfeats.length - 1, Math.floor(t * GEN_FPS))]);
        w3frames[k] = await new Promise((ok, no) => s3.canvas.toBlob((b) => (b ? ok(b) : no(new Error('Image 3D impossible'))), 'image/jpeg', 0.9));
        if (k % 3 === 0) step('Tournage du monde 3D (garde l’écran allumé)…', Math.round((k / n) * 100));
      }
    } finally { s3.dispose(); }
    w3last = await createImageBitmap(w3frames[0]);
    w3bm.set(0, w3last);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  }
  const w3want = (k) => {  // les images suivantes décodées à l'avance
    for (let j = k; j < Math.min(w3frames.length, k + 8); j++) {
      if (w3bm.has(j) || w3wait.has(j)) continue;
      w3wait.add(j);
      createImageBitmap(w3frames[j]).then((bm) => { w3wait.delete(j); w3bm.set(j, bm); }).catch(() => w3wait.delete(j));
    }
    for (const [j, bm] of w3bm) if (j < k - 1 && bm !== w3last) { bm.close(); w3bm.delete(j); }
  };
  if (gen) {
    gcv = document.createElement('canvas');
    gcv.width = PR_GEN_W; gcv.height = PR_GEN_H;
    gimg = gcv.getContext('2d').createImageData(PR_GEN_W, PR_GEN_H);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  }
  let gk = -1;
  const giant = kin.layout !== 'classique';
  let kplan = null;
  if (giant) {  // texte géant : mesures du son (s'il suit le son), puis le plan des mots
    const kf = kin.adapt ? gfeats || genFeatures(await prGenSamples(buf, start, dur), GEN_SR, GEN_FPS, Math.max(1, Math.round(dur * GEN_FPS))) : null;
    kplan = promoKinPlan(g, lines.filter((l) => String(l.t || '').trim()), style, pos, scale, kin, kf);
  }
  const clean = lines.filter((l) => String(l.t || '').trim());
  const frame = (t) => {
    if (w3live) {
      w3live.render(t, gfeats[Math.min(gfeats.length - 1, Math.floor(t * GEN_FPS))]);
      g.drawImage(w3live.canvas, 0, 0, W, H);
    } else if (w3frames) {
      const k = Math.min(w3frames.length - 1, Math.max(0, Math.floor(t * w3fps)));
      w3want(k);
      const bm = w3bm.get(k);
      if (bm) w3last = bm;
      g.drawImage(w3last, 0, 0, W, H);
    } else if (gen) {
      const k = Math.min(gfeats.length - 1, Math.max(0, Math.floor(t * GEN_FPS)));
      if (k !== gk) { gk = k; genFrame(gen.style, gen.palette, gfeats[k], PR_GEN_W, PR_GEN_H, gimg.data); gcv.getContext('2d').putImageData(gimg, 0, 0); }
      g.drawImage(gcv, 0, 0, W, H);
    } else {
      if (v.currentTime >= vs + vlen - 0.04 || v.ended) { try { v.currentTime = vs; v.play().catch(() => {}); } catch { /* boucle */ } }
      drawCover(g, W, H, v);
    }
    if (giant) { drawPromoKin(g, kplan, style, t, clean, warp, fx, kin.bord); return; }
    const l = clean.find((x) => t >= x.s && t < x.e);
    const li = l ? clean.indexOf(l) : -1;
    if (l) drawPromoSub(g, W, H, l.t, style, pos, scale, promoFxAt(fx, clean, li, t - l.s), kin.ink, promoWarpAt(warp, clean, li, t - l.s), kin.bord, kin.marge);
  };
  const fileName = (type) => `${String(title || 'promo').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'promo'} - promo.${type === 'video/mp4' ? 'mp4' : 'webm'}`;
  if (enc) {
    try {
      step('Préparation de ton son…', null);
      const audio = await prAudioSlice(buf, start, dur);
      const blob = await prEncodeOffline(enc, cv, dur, audio, frame, (pct) => step(w3live ? 'Tournage du monde 3D (garde l’écran allumé)…' : 'Création de la vidéo (garde l’écran allumé)…', pct));
      if (!blob.size) throw new Error('Vidéo vide : réessaie');
      return { blob, url: URL.createObjectURL(blob), name: fileName('video/mp4'), mime: 'video/mp4' };
    } finally {
      if (w3live) w3live.dispose();
      ac.close().catch(() => {});
    }
  }
  const dest = ac.createMediaStreamDestination();
  const src = ac.createBufferSource();
  src.buffer = buf;
  const gain = ac.createGain();
  src.connect(gain).connect(dest);
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6, audioBitsPerSecond: 192e3 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });
  frame(0);
  if (ac.state === 'suspended') await ac.resume();
  if (v) await v.play().catch(() => {});
  rec.start(1000);
  const t0 = ac.currentTime + 0.08;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(1, t0 + 0.03);
  gain.gain.setValueAtTime(1, t0 + Math.max(0.05, dur - 0.4));
  gain.gain.linearRampToValueAtTime(0, t0 + dur);
  src.start(t0, start, dur);
  await new Promise((resolve) => {
    let last = -1;
    const tick = () => {
      const t = ac.currentTime - t0;
      if (t >= dur) { resolve(); return; }
      frame(Math.max(0, t));
      const pct = Math.round((Math.max(0, t) / dur) * 100);
      if (pct !== last) { last = pct; step('Création de la vidéo sur ce téléphone (garde l’écran allumé)…', pct); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await stopped;
  if (v) v.pause();
  for (const bm of w3bm.values()) bm.close();
  w3frames = null;
  ac.close().catch(() => {});
  const type = mime.split(';')[0];
  const blob = new Blob(parts, { type });
  if (!blob.size) throw new Error('Vidéo vide : réessaie en gardant l’écran allumé');
  return { blob, url: URL.createObjectURL(blob), name: fileName(type), mime: type };
}

// Vidéo finie → téléphone (galerie Films/Melofinds dans l'appli, téléchargement sur le site)
async function prSave(media, name) {
  if (isNative() && nativeYt.saveMedia) {
    const r = await mfn().saveMedia({ b64: b64Of(await media.blob.arrayBuffer()), name });
    toast(`Vidéo enregistrée : ${r?.where || 'Films/Melofinds'}`);
    return;
  }
  const a = h('a', { href: media.url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

function promoInit() {
  const b = pcBridge();
  if (!b || promo.hello) return;
  $('#navPromo').hidden = false;
  b.on((e) => {
    if (e?.type === 'toast' && e.text) toast(String(e.text).slice(0, 300));
    if (e?.type === 'app') appLoad();
    if (e?.type === 'progress' && promo.job && e.cmd === promo.job.cmd) { promo.job.text = e.text || promo.job.text; promo.job.pct = e.pct; renderPromoJob(); }
    if (e?.type === 'open' && e.view) promoOpenView(e.view);
    if (e?.type === 'ig-url') { promo.igUrl = e.url || null; renderPromoVisual(); }
    if (e?.type === 'pc-msg' && e.code === pcCode() && typeof e.message === 'string') handlePcMsg({ event: 'message', time: e.time || Math.floor(Date.now() / 1000), message: e.message });
  });
  b.call('hello').then((r) => {
    promo.hello = r;
    if (!promo.accounts) promo.accounts = (r.accounts || []).slice();
    if (r.view) promoOpenView(r.view);
    else if ($('#view-promo')?.classList.contains('active')) renderPromo();  // lien prêt après l'ouverture de Promo
  }).catch(() => {});
}
window.addEventListener('mfpc-ready', () => { promoInit(); appInit(); });
function promoOpenView(v) { if (v === 'search' && m3.on && m3.menu) return; if (v === 'promo3d-pc') { window.mfW3OpenPc?.(); return; } if (v === 'promo3d') { showView('promo'); setTimeout(() => w3Open(), 300); } else showView(v); }

function renderPromo() {
  const root = $('#promoRoot');
  if (!root) return;
  if (root.dataset.built) { renderPromoAll(); return; }
  if (!pcBridge() && prRemoteOk() && !promo.hello) {
    prCall('hello').then((r) => { promo.hello = r; if (!promo.accounts) promo.accounts = (r.accounts || []).slice(); renderPromoAll(); }).catch(prErr);
  }
  root.dataset.built = '1';
  const panel = (k, ...cards) => h('div', { class: 'pr-panel', id: `prPanel-${k}`, role: 'tabpanel', 'aria-labelledby': `prTab-${k}`, hidden: promoTab() !== k }, cards);
  prFill(root,
    h('div', { class: 'pr-studio' },
      h('div', { class: 'pr-head' },
        h('div', { class: 'pr-title' }, h('h2', {}, 'Promo'), h('span', { class: 'pr-sub' }, 'Vidéo TikTok / Reels de ton son')),
        h('div', { class: 'pr-preset-wrap', id: 'prPreset' })),
      h('div', { class: 'pr-cols' },
        h('div', { class: 'pr-stage' },
          h('div', { class: 'pr-phone', id: 'prPhone' },
            h('video', { id: 'prBg', muted: true, loop: true, playsinline: true, preload: 'auto' }),
            h('canvas', { id: 'prGen', width: PR_GEN_W, height: PR_GEN_H, hidden: true }),
            h('canvas', { id: 'prW3d', width: W3_PW, height: W3_PH, hidden: true }),
            h('canvas', { class: 'pr-subcv', id: 'prSub', 'aria-hidden': 'true' }),
            h('div', { class: 'pr-empty', id: 'prEmpty' }, h('span', {}, 'Aperçu'), h('small', {}, 'Choisis ton son pour commencer'))),
          h('audio', { id: 'prAudio', preload: 'auto' }),
          h('div', { class: 'pr-ctl' },
            h('button', { type: 'button', class: 'pr-playbtn', id: 'prPlay', 'aria-label': 'Lire l’aperçu', onclick: () => promoPlay() }, icon('play')),
            h('div', { class: 'pr-ctl-t' }, h('b', {}, 'Aperçu'), h('span', { class: 'pr-time', id: 'prTime' }, ''))),
          h('div', { class: 'pr-job', id: 'prJob', hidden: true })),
        h('div', { class: 'pr-editor' },
          h('div', { class: 'pr-tabs', role: 'tablist', id: 'prTabs' }, PR_TABS.map(([k, lab, ic], i) => h('button', {
            type: 'button', role: 'tab', class: 'pr-tab', id: `prTab-${k}`, 'data-tab': k, 'aria-controls': `prPanel-${k}`, onclick: () => promoTabGo(k) },
            h('span', { class: 'pr-tab-ic' }, icon(ic), h('i', { class: 'pr-tab-ok' }, icon('check'))), h('span', { class: 'pr-tab-l' }, h('small', {}, String(i + 1)), lab)))),
          h('div', { class: 'pr-panels' },
            panel('son', h('div', { class: 'pr-card', id: 'prSound' }), h('div', { class: 'pr-card pr-card-soft', id: 'prEngine' })),
            panel('paroles', h('div', { class: 'pr-card', id: 'prLyrics' })),
            panel('visuel', h('div', { class: 'pr-card', id: 'prVisual' })),
            panel('style', h('div', { class: 'pr-card', id: 'prStyle' })),
            panel('video', h('div', { class: 'pr-card', id: 'prExport' }), h('div', { class: 'pr-card', id: 'prDesc' }))),
          h('div', { class: 'pr-nav', id: 'prNav' })))));
  // saisie au clavier (téléphone) : l'aperçu ne reste pas collé en haut ; il revient un instant après,
  // pour que le doigt posé sur un onglet ou un bouton ne tombe pas sur l'aperçu qui réapparaît
  let typing = 0;
  const isField = (t) => t?.matches?.('.pr-panels input:not([type=checkbox]):not([type=range]), .pr-panels textarea');
  root.addEventListener('focusin', (e) => { if (isField(e.target)) { clearTimeout(typing); document.body.classList.add('pr-typing'); } });
  root.addEventListener('focusout', (e) => {
    if (!isField(e.target)) return;
    clearTimeout(typing);
    typing = setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('pr-typing'); }, 400);
  });
  $('#prBg').muted = true;
  $('#prBg').addEventListener('timeupdate', promoBgLoop);
  $('#prAudio').addEventListener('pause', () => { $('#prBg').pause(); const was = promo.listen; promo.listen = null; syncPromoPlay(); if (was) promo.lastT = 0; promoTrimDraw(); });
  $('#prAudio').addEventListener('play', syncPromoPlay);
  renderPromoAll();
  if (promoPcOk()) {  // tes projets FL et tes visuels du PC (facultatif)
    prCall('projects').then((p) => { promo.projects = p || []; renderPromoSound(); }).catch(() => { promo.projects = []; renderPromoSound(); });
    prCall('visuals').then((v) => { promo.visuals = v || []; renderPromoVisual(); }).catch(() => { promo.visuals = []; renderPromoVisual(); });
  } else { promo.projects = []; promo.visuals = []; }
}
function renderPromoAll() { renderPromoPreset(); renderPromoEngine(); renderPromoSound(); renderPromoLyrics(); renderPromoVisual(); renderPromoStyle(); renderPromoExport(); renderPromoDesc(); renderPromoPreview(); }
// Studio : une étape à la fois (onglets), l'aperçu toujours visible
const PR_TABS = [['son', 'Son', 'music'], ['paroles', 'Paroles', 'type'], ['visuel', 'Visuel', 'image'], ['style', 'Style', 'palette'], ['video', 'Vidéo', 'film']];
const promoTab = () => { const t = local.get('promoTab', 'son'); return PR_TABS.some(([k]) => k === t) ? t : 'son'; };
function promoStepDone(k) {
  if (k === 'son') return Boolean(promo.audio);
  if (k === 'paroles') return promo.lines.some((l) => String(l.t || '').trim());
  if (k === 'visuel') return Boolean(promo.bg || promo.gen || promo.w3d);
  if (k === 'style') return false;
  return Boolean(promo.result);
}
function promoTabGo(k) {
  local.set('promoTab', k);
  promoTabsSync();
  const ed = $('#promoRoot .pr-editor');
  if (ed && ed.getBoundingClientRect().top < 0) ed.scrollIntoView({ block: 'start', behavior: 'smooth' });
  $(`#prTab-${k}`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}
function promoTabsSync() {
  const cur = promoTab();
  $$('#prTabs .pr-tab').forEach((b) => {
    const k = b.dataset.tab;
    b.classList.toggle('on', k === cur);
    b.classList.toggle('done', promoStepDone(k));
    b.setAttribute('aria-selected', String(k === cur));
  });
  PR_TABS.forEach(([k]) => { const p = $(`#prPanel-${k}`); if (p) p.hidden = k !== cur; });
  const nav = $('#prNav');
  if (!nav) return;
  const i = PR_TABS.findIndex(([k]) => k === cur);
  const prev = PR_TABS[i - 1];
  const next = PR_TABS[i + 1];
  prFill(nav,
    prev ? h('button', { type: 'button', class: 'ghost pr-nav-b', onclick: () => promoTabGo(prev[0]) }, h('span', { class: 'pr-nav-arrow' }, '←'), prev[1]) : h('span'),
    next ? h('button', { type: 'button', class: `${promoStepDone(cur) ? 'primary' : 'ghost'} pr-nav-b`, onclick: () => promoTabGo(next[0]) }, `Suivant : ${next[1]}`, h('span', { class: 'pr-nav-arrow' }, '→')) : null);
}

function renderPromoJob() {
  const el = $('#prJob');
  if (!el) return;
  el.hidden = !promo.job;
  if (promo.job) prFill(el, h('b', {}, promo.job.text || 'En cours…'), h('div', { class: 'pr-bar' }, h('i', { style: `width:${promo.job.pct == null ? 100 : promo.job.pct}%`, class: promo.job.pct == null ? 'indet' : '' })));
  $$('#promoRoot [data-busy]').forEach((b) => { b.disabled = Boolean(promo.job); });
}
function prErr(e) { toast(String(e?.message || e || 'Erreur').slice(0, 220)); }

// ----- 1. Le son
function setPromoAudio(a, opt = {}) {
  promo.audio = a;
  promo.lines = [];
  promo.result = null;
  promo.desc = null;
  { const r = trimClamp(promo.start, promo.start + promo.dur, a.dur || 0, 'move'); promo.start = r.start; promo.dur = r.dur; }
  promoWaveLoad(a);
  if (a.dur == null && a.token) prCall('info', { token: a.token }).then((r) => { if (promo.audio === a) { a.dur = r.dur; renderPromoSound(); } }).catch(() => {});
  const au = $('#prAudio');
  if (pcBridge()) au.src = prUrl(a.token);
  else if (a.local) au.src = a.local;  // ton son de ce téléphone : déjà là
  else {
    au.removeAttribute('src');
    prFetch('preview', { token: a.token }, `pv:${a.token}`, 'Ton son arrive sur ce téléphone…')
      .then((m) => { if (promo.audio === a) { au.src = m.url; promoWaveLoad(a); } }).catch(prErr);
  }
  // le même son qu'avant une fermeture de l'appli : ses paroles déjà trouvées reviennent
  const sv = local.get('promoLinesSave', null);
  if (!opt.preset && sv && sv.key === promoLinesKey(a) && Array.isArray(sv.lines) && sv.lines.length && Date.now() - (sv.t || 0) < 7 * 86400e3) {
    promo.start = sv.start; promo.dur = sv.dur;
    promo.lines = sv.lines.map((l) => ({ ...l }));
    normLines();
    toast('Paroles retrouvées pour ce son');
  }
  renderPromoAll();
}
// ----- Presets : tout ce que tu as réglé (son, extrait, paroles placées, fond, police, style, #) sous un nom.
// « Enregistrer » met à jour le preset ouvert, « Enregistrer sous » en crée un nouveau (comme sur Windows).
// Gardés sur ce téléphone (IndexedDB), avec ton son et ton visuel de ce téléphone.
const PRESET_BLOB_MAX = 300e6;
const prePre = { cur: null, ui: null, items: null, busy: false };
const presetStore = {
  db: null, mem: [],
  open() {
    if (this.db !== null) return this.db;
    this.db = new Promise((resolve) => {
      try {
        const req = indexedDB.open('melofinds-presets', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('presets', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return this.db;
  },
  async tx(mode, fn) {
    const db = await this.open();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction('presets', mode);
      const out = fn(t.objectStore('presets'));
      t.oncomplete = () => resolve(out?.result ?? out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('abandon'));
    });
  },
  async all() {
    let rows = null;
    try { rows = await this.tx('readonly', (st) => (st ? st.getAll() : null)); } catch { /* mémoire */ }
    return (Array.isArray(rows) ? rows : this.mem).filter((r) => r && r.id && r.name).sort((a, b) => b.at - a.at);
  },
  async put(r) {
    const db = await this.open();
    if (!db) { this.mem = [r, ...this.mem.filter((x) => x.id !== r.id)]; return 'mem'; }
    await this.tx('readwrite', (st) => st.put(r));
    return 'db';
  },
  async del(id) {
    this.mem = this.mem.filter((r) => r.id !== id);
    try { await this.tx('readwrite', (st) => st?.delete(id)); } catch { /* déjà absent */ }
  },
};
function presetName(name, items, skip) {
  const base = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Preset';
  const taken = new Set(items.filter((p) => p.id !== skip).map((p) => p.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base.slice(0, 54)} (${n})`.toLowerCase())) n++;
  return `${base.slice(0, 54)} (${n})`;
}
function promoSnap() {
  const a = promo.audio;
  const bg = promo.bg;
  const copy = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)));
  return {
    audio: a ? { kind: a.blob ? 'tel' : (a.token ? 'pc' : ''), title: a.title || '', label: a.label || '', voice: a.voice !== false, dur: a.dur || null, color: a.color || null } : null,
    start: promo.start, dur: promo.dur, lines: copy(promo.lines) || [], text: promo.text || '', desc: promo.desc,
    style: promo.style, fx: promo.fx, warp: promo.warp, kin: copy(promo.kin), pos: promo.pos, scale: promo.scale, mode: promo.mode, tags: copy(promo.tags),
    bg: bg ? { file: bg.file || '', name: bg.name || '', user: bg.user || '', local: Boolean(bg.local) } : null,
    vis: copy(promo.vis), gen: copy(promo.gen), w3d: copy(promo.w3d),
  };
}
async function promoPresetSave(asNew, name) {
  if (prePre.busy) return;
  prePre.busy = true;
  try {
    const items = await presetStore.all();
    const old = !asNew && prePre.cur ? items.find((p) => p.id === prePre.cur.id) : null;
    const data = promoSnap();
    const rec = { id: old ? old.id : randHex(6), name: presetName(name || old?.name, items, old?.id), at: Date.now(), data, audioBlob: null, visBlob: null };
    const lost = [];
    if (data.audio?.kind === 'tel') { if (promo.audio.blob.size <= PRESET_BLOB_MAX) rec.audioBlob = promo.audio.blob; else lost.push('le son'); }
    if (data.bg?.local && promo.bg.blob) { if (promo.bg.blob.size <= PRESET_BLOB_MAX) rec.visBlob = promo.bg.blob; else lost.push('le visuel'); }
    let where;
    try { where = await presetStore.put(rec); } catch {
      // plus de place : le réglage est gardé, sans les fichiers
      if (rec.audioBlob) lost.push('le son');
      if (rec.visBlob) lost.push('le visuel');
      rec.audioBlob = null; rec.visBlob = null;
      where = await presetStore.put(rec);
    }
    prePre.cur = { id: rec.id, name: rec.name };
    prePre.ui = null;
    prePre.items = null;
    toast((old ? `Preset « ${rec.name} » enregistré` : `Nouveau preset « ${rec.name} » enregistré`)
      + (lost.length ? ` (sans ${lost.join(' ni ')} : trop lourd pour ce téléphone)` : '')
      + (where === 'mem' ? ' — gardé seulement jusqu’à la fermeture de la page' : ''));
  } catch (e) { prErr(e); } finally { prePre.busy = false; renderPromoPreset(); }
}
async function promoPresetApply(rec) {
  const d = rec.data || {};
  const miss = [];
  $('#prAudio')?.pause();
  let a = null;
  if (d.audio?.kind === 'tel' && rec.audioBlob) {
    a = { local: URL.createObjectURL(rec.audioBlob), blob: rec.audioBlob, title: d.audio.title, label: d.audio.label, dur: d.audio.dur, voice: d.audio.voice };
  } else if (d.audio?.kind === 'pc' && promoPcOk()) {
    if (!promo.projects?.length) { try { promo.projects = (await prCall('projects')) || []; } catch { /* PC éteint */ } }
    const pj = (promo.projects || []).find((x) => x.title === d.audio.title);
    const f = pj?.files?.find((x) => x.label === d.audio.label);
    if (f) a = { token: f.token, title: pj.title, dur: null, label: f.label, voice: f.voice, color: pj.color };
  }
  if (a) setPromoAudio(a, { preset: true });
  else if (d.audio) miss.push(d.audio.kind === 'pc' ? 'le son (relie ton PC)' : 'le son');
  promo.start = Number(d.start) || 0;
  promo.dur = Number(d.dur) || 20;
  promo.lines = Array.isArray(d.lines) ? d.lines.map((l) => ({ ...l })) : [];
  promo.text = String(d.text || '');
  if (PROMO_STYLES[d.style]) promo.style = d.style;
  if (PROMO_FX[d.fx]) promo.fx = d.fx;
  promo.warp = PROMO_WARPS[d.warp] ? d.warp : 'aucune';
  promo.kin = promoKinClean(d.kin);
  if (KIN_POS[d.pos]) promo.pos = d.pos;
  promo.scale = Number(d.scale) || 1;
  if (LYRIC_MODES[d.mode]) promo.mode = d.mode;
  if (Array.isArray(d.tags)) promo.tags = d.tags.slice();
  promo.gen = null; promo.w3d = null;
  if (d.bg) {
    let v = null;
    if (d.bg.local && rec.visBlob) {
      const url = URL.createObjectURL(rec.visBlob);
      v = { local: url, blob: rec.visBlob, file: d.bg.file || `tel:${randHex(6)}`, name: d.bg.name, user: d.bg.user || '', thumb_data: await videoPoster(url) };
      promo.localVisuals = [v, ...promo.localVisuals.filter((x) => x.file !== v.file)];
    } else if (!d.bg.local) {
      if (promoPcOk() && !promo.visuals?.length) { try { promo.visuals = (await prCall('visuals')) || []; } catch { /* PC éteint */ } }
      v = (promo.visuals || []).find((x) => x.file === d.bg.file) || null;
    }
    if (v) { promoChooseVisual(v); if (d.vis) promo.vis = { ...d.vis }; } else { promo.bg = null; miss.push('le visuel'); }
  } else if (d.gen) {
    promo.bg = null; promo.gen = { ...d.gen };
  } else if (d.w3d && typeof w3dClean === 'function') {
    promo.bg = null; promo.w3d = JSON.parse(JSON.stringify(w3dClean(d.w3d)));
  } else promo.bg = null;
  promo.desc = d.desc == null ? null : String(d.desc);
  promo.result = null;
  prePre.cur = { id: rec.id, name: rec.name };
  prePre.ui = null;
  if (promo.audio && promo.lines.length) promoLinesKeep();
  renderPromoAll();
  toast(`Preset « ${rec.name} » ouvert` + (miss.length ? ` (${miss.join(' et ')} introuvable)` : ''));
}
function renderPromoPreset() {
  const el = $('#prPreset');
  if (!el) return;
  const ui = prePre.ui;
  const cur = prePre.cur;
  const nameForm = (initial, label, done) => {
    const inp = h('input', { class: 'pc-input', value: initial, maxlength: 60, 'aria-label': 'Nom du preset' });
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
    return h('form', { class: 'pr-row', onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); if (v) done(v); else inp.focus(); } },
      inp, h('button', { type: 'submit', class: 'primary' }, label),
      h('button', { type: 'button', class: 'ghost', onclick: () => { prePre.ui = null; renderPromoPreset(); } }, 'Annuler'));
  };
  const head = h('div', { class: 'pr-row pr-preset-head' },
    icon('folder'), h('span', { class: 'pr-preset-k' }, 'Preset'),
    h('b', { class: cur ? '' : 'hint' }, cur ? cur.name : 'Nouveau projet'));
  const btns = h('div', { class: 'pr-row' },
    h('button', { type: 'button', class: `ghost sm${ui === 'list' ? ' active' : ''}`, onclick: () => { prePre.ui = ui === 'list' ? null : 'list'; prePre.items = null; renderPromoPreset(); } }, 'Ouvrir…'),
    h('button', { type: 'button', class: 'ghost sm', disabled: prePre.busy, onclick: () => { if (cur) promoPresetSave(false); else { prePre.ui = 'new'; renderPromoPreset(); } } }, 'Enregistrer'),
    h('button', { type: 'button', class: 'ghost sm', disabled: prePre.busy, onclick: () => { prePre.ui = 'new'; renderPromoPreset(); } }, 'Enregistrer sous…'),
    cur ? h('button', { type: 'button', class: 'link', onclick: () => { prePre.cur = null; prePre.ui = null; renderPromoPreset(); } }, 'Nouveau') : null);
  let body = null;
  if (ui === 'new') {
    const base = cur ? `${cur.name} v2` : (promo.audio?.title || 'Ma promo');
    body = nameForm(base.slice(0, 60), 'Enregistrer', (v) => promoPresetSave(true, v));
  } else if (ui && typeof ui === 'object' && ui.rename) {
    const it = (prePre.items || []).find((p) => p.id === ui.rename);
    body = it ? nameForm(it.name, 'Renommer', async (v) => {
      const items = await presetStore.all();
      const rec = items.find((p) => p.id === it.id);
      if (rec) {
        rec.name = presetName(v, items, rec.id);
        try { await presetStore.put(rec); } catch (e) { prErr(e); }
        if (prePre.cur?.id === rec.id) prePre.cur.name = rec.name;
      }
      prePre.ui = 'list'; prePre.items = null; renderPromoPreset();
    }) : null;
  } else if (ui === 'list') {
    if (!prePre.items) {
      body = h('p', { class: 'hint' }, 'Lecture de tes presets…');
      presetStore.all().then((items) => { prePre.items = items; if (prePre.ui === 'list') renderPromoPreset(); });
    } else if (!prePre.items.length) {
      body = h('p', { class: 'hint' }, 'Aucun preset pour l’instant : règle ta Promo puis « Enregistrer ».');
    } else {
      body = h('div', { class: 'pr-presets' }, prePre.items.slice(0, 80).map((p) => {
        const d = p.data || {};
        const n = (d.lines || []).length;
        const meta = [d.audio?.title, n ? `${n} ligne${n > 1 ? 's' : ''}` : '', new Date(p.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ');
        return h('div', { class: `pr-preset${prePre.cur?.id === p.id ? ' on' : ''}` },
          h('div', { class: 'pr-preset-t' }, h('b', {}, p.name), h('span', { class: 'hint' }, meta)),
          h('div', { class: 'pr-row' },
            h('button', { type: 'button', class: 'primary', onclick: () => promoPresetApply(p) }, 'Ouvrir'),
            h('button', { type: 'button', class: 'link', onclick: () => { prePre.ui = { rename: p.id }; renderPromoPreset(); } }, 'Renommer'),
            h('button', { type: 'button', class: 'link', onclick: async () => {
              if (!confirm(`Supprimer le preset « ${p.name} » ?`)) return;
              await presetStore.del(p.id);
              if (prePre.cur?.id === p.id) prePre.cur = null;
              prePre.items = null; renderPromoPreset();
            } }, 'Supprimer')));
      }));
    }
  }
  prFill(el, h('div', { class: 'pr-preset-bar' }, head, btns), body ? h('div', { class: 'pr-preset-pop' }, body) : null);
}
function promoLinesKey(a) { return `${a?.title || a?.name || ''}|${a?.blob?.size || a?.size || ''}|${a?.token || ''}`; }
function promoLinesKeep() {
  if (promo.audio && promo.lines.length) local.set('promoLinesSave', { key: promoLinesKey(promo.audio), lines: promo.lines, start: promo.start, dur: promo.dur, t: Date.now() });
}
// Choisir un fichier : dans le logiciel, la fenêtre du PC ; ailleurs, un fichier de ce téléphone envoyé au PC
function chooseLocalFile(accept) {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept, style: 'display:none' });
    i.addEventListener('change', () => { resolve(i.files?.[0] || null); i.remove(); });
    document.body.append(i);
    i.click();
  });
}
async function prPick(kind) {
  if (pcBridge()) return prCall('pick', { kind }, kind === 'video' ? 'Ajout de ta vidéo…' : null);
  // un fichier de ce téléphone : il reste ici (envoyé au PC seulement si tu choisis « Sur mon PC »)
  const f = await chooseLocalFile(kind === 'video' ? 'video/*,.mp4,.mov,.webm,.mkv' : 'audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aac');
  if (!f) return null;
  const url = URL.createObjectURL(f);
  if (kind === 'audio') return { local: url, blob: f, title: f.name.replace(/\.[^.]+$/, '').slice(0, 120), dur: await mediaDur(url, 'audio'), voice: true };
  return { local: url, blob: f, file: `tel:${randHex(6)}`, name: f.name, user: '', thumb_data: await videoPoster(url) };
}
// ----- Le moment exact de l'extrait (comme CapCut) : forme d'onde du son entier avec deux poignées,
// loupe pour régler à la milliseconde, écoute de l'extrait, de son début ou de sa fin
const PR_WAVE_SR = 8000;
const PR_LOUPES = [1, 4, 15];
const prTrimUi = { edge: 'start', step: 0.01, loupe: 4, loop: false, drag: null };
const prEnd = () => trimMs(promo.start + promo.dur);
const prTotal = () => promo.audio?.dur || (promo.wave?.data ? promo.wave.data.length / promo.wave.sr : 0);
const prDurTxt = (d) => `${String(trimMs(d)).replace('.', ',')} s`;
async function promoWaveLoad(a) {
  const key = a.token || a.local || a.title;
  if (promo.wave?.key === key) return;
  if (!a.blob && !pcBridge() && !prRem.media.has(`pv:${a.token}`)) return;  // rappelé quand le son du PC est arrivé
  promo.wave = { key, data: null, sr: PR_WAVE_SR, overview: null };
  try {
    const blob = a.blob || (pcBridge() && a.token ? await prBridgeBlob(a.token) : await promoAudioBlob(a));  // son du PC : sa copie légère, déjà reçue
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const raw = await blob.arrayBuffer();
    let buf = null;
    let sr = PR_WAVE_SR;
    for (const r of [PR_WAVE_SR, 16000, 44100]) {
      try { buf = await new AC(1, r, r).decodeAudioData(raw.slice(0)); sr = r; break; } catch { /* autre fréquence */ }
    }
    if (!buf || promo.wave?.key !== key) return;
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / buf.numberOfChannels; }
    promo.wave = { key, data: out, sr, overview: null };
    if (!a.dur) a.dur = buf.duration;
    promoTrimDraw();
  } catch { /* pas de forme d'onde : les poignées et les champs marchent quand même */ }
}
function prCss(name, fb) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb; }
function prCanvas(cv) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.max(10, cv.clientWidth), hh = Math.max(10, cv.clientHeight);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, hh);
  return { g, w, h: hh };
}
function prBars(g, peaks, x0, w, hh, colorAt) {
  const n = peaks.length;
  for (let i = 0; i < n; i++) {
    const v = Math.max(0.03, peaks[i]);
    const x = x0 + (i * w) / n;
    g.fillStyle = colorAt(i);
    g.fillRect(x, hh / 2 - (v * hh) / 2 * 0.92, Math.max(1, w / n - 1), v * hh * 0.92);
  }
}
function promoTrimDraw() {
  const ov = $('#prWave');
  const lp = $('#prLoupe');
  if (!ov || !lp || !promo.audio) return;
  const T = prTotal() || Math.max(prEnd(), 1);
  const s = promo.start, e = prEnd();
  const acc = prCss('--accent', '#f2a33a'), mut = prCss('--line-2', '#33363d'), txt = prCss('--text', '#eee'), dim = prCss('--faint', '#777');
  const au = $('#prAudio');
  const head = au && !au.paused ? au.currentTime : null;
  const W = promo.wave;
  // vue d'ensemble : le son entier
  {
    const { g, w, h: hh } = prCanvas(ov);
    const bins = Math.max(40, Math.floor(w / 3));
    if (W?.data && (!W.overview || W.overview.length !== bins)) W.overview = trimPeaks(W.data, W.sr, 0, W.data.length / W.sr, bins);
    const pk = W?.overview || new Array(bins).fill(0.04);
    prBars(g, pk, 0, w, hh, (i) => { const t = ((i + 0.5) / pk.length) * T; return t >= s && t <= e ? txt : mut; });
    const xs = (s / T) * w, xe = (e / T) * w;
    g.fillStyle = acc; g.globalAlpha = 0.14; g.fillRect(xs, 0, xe - xs, hh); g.globalAlpha = 1;
    g.strokeStyle = acc; g.lineWidth = 2; g.strokeRect(xs + 1, 1, Math.max(2, xe - xs - 2), hh - 2);
    for (const [x, k] of [[xs, 'start'], [xe, 'end']]) {
      g.fillStyle = acc;
      g.fillRect(k === 'start' ? x : x - 10, 0, 10, hh);
      g.fillStyle = prCss('--on-accent', '#1b1204');
      g.fillRect((k === 'start' ? x : x - 10) + 4, hh / 2 - 8, 2, 16);
      if (prTrimUi.edge === k) { g.fillStyle = acc; g.fillRect((k === 'start' ? x : x - 10), hh - 3, 10, 3); }
    }
    if (head != null) { g.fillStyle = txt; g.fillRect((head / T) * w - 1, 0, 2, hh); }
  }
  // loupe : autour du bord choisi, à la milliseconde
  {
    const { g, w, h: hh } = prCanvas(lp);
    const c = prTrimUi.edge === 'end' ? e : s;
    const span = prTrimUi.loupe;
    const a0 = c - span / 2, a1 = c + span / 2;
    const bins = Math.max(40, Math.floor(w / 2));
    const pk = W?.data ? trimPeaks(W.data, W.sr, a0, a1, bins) : new Array(bins).fill(0.04);
    prBars(g, pk, 0, w, hh - 14, (i) => { const t = a0 + ((i + 0.5) / bins) * span; return t >= s && t <= e && t >= 0 && t <= T ? txt : mut; });
    g.fillStyle = dim; g.font = '600 10px system-ui, sans-serif';
    // graduations : 10 par fenêtre
    const tick = span <= 1 ? 0.1 : span <= 4 ? 0.5 : 1;
    for (let t = Math.ceil(a0 / tick) * tick; t <= a1; t += tick) {
      const x = ((t - a0) / span) * w;
      g.fillRect(x, hh - 12, 1, 4);
    }
    g.textAlign = 'left'; g.fillText(trimFmt(Math.max(0, a0)), 2, hh - 1);
    g.textAlign = 'right'; g.fillText(trimFmt(a1), w - 2, hh - 1);
    g.fillStyle = acc; g.fillRect(w / 2 - 1, 0, 2, hh - 14);
    g.beginPath(); g.moveTo(w / 2 - 6, 0); g.lineTo(w / 2 + 6, 0); g.lineTo(w / 2, 7); g.fill();
    if (head != null && head >= a0 && head <= a1) { g.fillStyle = txt; g.fillRect(((head - a0) / span) * w - 1, 0, 2, hh - 14); }
  }
}
// Applique un nouveau début / fin : les paroles déjà écrites restent calées sur ta voix
function promoTrimSet(start, end, which, from) {
  const r = trimClamp(start, end, prTotal(), which);
  const base = from || { start: promo.start, lines: promo.lines };
  promo.start = r.start;
  promo.dur = r.dur;
  promo.lines = trimShiftLines(base.lines, r.start - base.start, r.dur, true);  // pas de ligne qui flashe au cut
  promo.result = null;
  promoTrimText();
  promoTrimDraw();
  return r;
}
function promoTrimText() {
  const si = $('#prTrimS'), ei = $('#prTrimE'), d = $('#prTrimD');
  if (si && document.activeElement !== si) si.value = trimFmt(promo.start);
  if (ei && document.activeElement !== ei) ei.value = trimFmt(prEnd());
  if (d) d.textContent = prDurTxt(promo.dur);
  $$('#prSound .pr-trim-edge').forEach((b) => b.classList.toggle('on', b.dataset.edge === prTrimUi.edge));
  $$('#prSound .pr-dur-btn').forEach((b) => b.classList.toggle('active', Math.abs(Number(b.dataset.d) - promo.dur) < 0.0005));
}
function promoTrimDone() { renderPromoLyrics(); renderPromoExport(); renderPromoPreview(); }
// Écoute de a à b (secondes du son), puis arrêt (ou en boucle)
function promoListen(a, b, loop = false) {
  const au = $('#prAudio');
  if (!au || !promo.audio) return;
  if (isPlaying()) { player.userPaused = true; ytSend('pauseVideo'); }
  promo.listen = { a: Math.max(0, a), b, loop };
  au.currentTime = Math.max(0, a);
  au.play().catch(() => toast('Lecture impossible'));
}
function promoTrimPoint(e, cv) {
  const r = cv.getBoundingClientRect();
  return { x: e.clientX - r.left, w: r.width };
}
function promoTrimWire() {
  const ov = $('#prWave'), lp = $('#prLoupe');
  if (!ov || !lp) return;
  ov.addEventListener('pointerdown', (e) => {
    const { x, w } = promoTrimPoint(e, ov);
    const T = prTotal() || Math.max(prEnd(), 1);
    const xs = (promo.start / T) * w, xe = (prEnd() / T) * w;
    const t = (x / w) * T;
    let mode = null;
    if (Math.abs(x - xs) <= 16 && Math.abs(x - xs) <= Math.abs(x - xe)) mode = 'start';
    else if (Math.abs(x - xe) <= 16) mode = 'end';
    else if (x > xs && x < xe) mode = 'move';
    prTrimUi.drag = { mode, x0: x, t0: t, moved: false, from: { start: promo.start, end: prEnd(), lines: promo.lines }, cv: 'ov', T, w };
    if (mode === 'start' || mode === 'end') prTrimUi.edge = mode;
    ov.setPointerCapture(e.pointerId);
    promoTrimText();
    promoTrimDraw();
  });
  ov.addEventListener('pointermove', (e) => {
    const d = prTrimUi.drag;
    if (!d || d.cv !== 'ov') return;
    const { x } = promoTrimPoint(e, ov);
    if (!d.moved && Math.abs(x - d.x0) < 4) return;
    d.moved = true;
    const dt = ((x - d.x0) / d.w) * d.T;
    if (d.mode === 'start') promoTrimSet(d.from.start + dt, d.from.end, 'start', d.from);
    else if (d.mode === 'end') promoTrimSet(d.from.start, d.from.end + dt, 'end', d.from);
    else if (d.mode === 'move') promoTrimSet(d.from.start + dt, d.from.end + dt, 'move', d.from);
  });
  const ovUp = () => {
    const d = prTrimUi.drag;
    if (!d || d.cv !== 'ov') return;
    prTrimUi.drag = null;
    if (!d.moved) { promoListen(d.t0, d.mode ? prEnd() : d.t0 + 6); return; }  // un tap : écoute depuis là
    promoTrimDone();
    if (d.mode === 'end') promoListen(prEnd() - 1.5, prEnd()); else promoListen(promo.start, promo.start + 1.5);
  };
  ov.addEventListener('pointerup', ovUp);
  ov.addEventListener('pointercancel', ovUp);
  // loupe : on fait glisser le son sous le trait (comme CapCut)
  lp.addEventListener('pointerdown', (e) => {
    const { x, w } = promoTrimPoint(e, lp);
    prTrimUi.drag = { cv: 'lp', x0: x, w, moved: false, from: { start: promo.start, end: prEnd(), lines: promo.lines } };
    lp.setPointerCapture(e.pointerId);
  });
  lp.addEventListener('pointermove', (e) => {
    const d = prTrimUi.drag;
    if (!d || d.cv !== 'lp') return;
    const { x } = promoTrimPoint(e, lp);
    if (!d.moved && Math.abs(x - d.x0) < 3) return;
    d.moved = true;
    const dt = -((x - d.x0) / d.w) * prTrimUi.loupe;
    if (prTrimUi.edge === 'end') promoTrimSet(d.from.start, d.from.end + dt, 'end', d.from);
    else promoTrimSet(d.from.start + dt, d.from.end, 'start', d.from);
  });
  const lpUp = () => {
    const d = prTrimUi.drag;
    if (!d || d.cv !== 'lp') return;
    prTrimUi.drag = null;
    if (!d.moved) { promoTrimListenEdge(); return; }
    promoTrimDone();
    promoTrimListenEdge();
  };
  lp.addEventListener('pointerup', lpUp);
  lp.addEventListener('pointercancel', lpUp);
  if (!promo.trimRO && window.ResizeObserver) { promo.trimRO = new ResizeObserver(() => promoTrimDraw()); }
  promo.trimRO?.observe(ov);
}
function promoTrimListenEdge() { if (prTrimUi.edge === 'end') promoListen(prEnd() - 1.5, prEnd()); else promoListen(promo.start, promo.start + 1.5); }
function promoTrimNudge(sign) {
  const from = { start: promo.start, end: prEnd(), lines: promo.lines };
  const d = sign * prTrimUi.step;
  if (prTrimUi.edge === 'end') promoTrimSet(from.start, from.end + d, 'end', from);
  else promoTrimSet(from.start + d, from.end, 'start', from);
  promoTrimDone();
}
function promoTrimUI() {
  const field = (id, edge, label) => h('label', { class: 'pr-trim-f' }, h('button', { type: 'button', class: `pr-trim-edge${prTrimUi.edge === edge ? ' on' : ''}`, 'data-edge': edge,
    onclick: () => { prTrimUi.edge = edge; promoTrimText(); promoTrimDraw(); promoTrimListenEdge(); } }, label),
  h('input', { id, class: 'pr-trim-in', inputmode: 'decimal', value: trimFmt(edge === 'end' ? prEnd() : promo.start), 'aria-label': `${label} (minutes:secondes.millisecondes)`,
    onfocus: () => { prTrimUi.edge = edge; promoTrimText(); promoTrimDraw(); },
    onchange: (e) => {
      const v = trimParse(e.target.value);
      if (v == null) { toast('Écris le temps comme 1:23.456 (minutes:secondes.millisecondes)'); promoTrimText(); return; }
      if (edge === 'end') promoTrimSet(promo.start, v, 'end'); else promoTrimSet(v, prEnd(), 'start');
      e.target.value = trimFmt(edge === 'end' ? prEnd() : promo.start);
      promoTrimDone();
    } }));
  const wrap = h('div', { class: 'pr-trim' },
    h('canvas', { id: 'prWave', class: 'pr-wave', 'aria-label': 'Ton son entier : fais glisser les poignées du début et de la fin, touche pour écouter' }),
    h('div', { class: 'pr-loupe-row' },
      h('canvas', { id: 'prLoupe', class: 'pr-loupe', 'aria-label': 'Loupe : fais glisser le son sous le trait pour régler à la milliseconde' })),
    h('div', { class: 'pr-trim-fields' }, field('prTrimS', 'start', 'Début'), field('prTrimE', 'end', 'Fin')),
    h('div', { class: 'pr-trim-row' },
      h('button', { type: 'button', class: 'pr-trim-nb', title: 'Plus tôt', 'aria-label': 'Plus tôt', onclick: () => promoTrimNudge(-1) }, '−'),
      h('div', { class: 'seg' }, [[0.001, '1 ms'], [0.01, '10 ms'], [0.1, '0,1 s'], [1, '1 s']].map(([v, l]) => h('button', { type: 'button', class: `seg-btn${prTrimUi.step === v ? ' active' : ''}`,
        onclick: (e) => { prTrimUi.step = v; $$('.seg-btn', e.target.parentNode).forEach((b) => b.classList.toggle('active', b === e.target)); } }, l))),
      h('button', { type: 'button', class: 'pr-trim-nb', title: 'Plus tard', 'aria-label': 'Plus tard', onclick: () => promoTrimNudge(1) }, '+')),
    h('div', { class: 'pr-trim-row' },
      h('span', { class: 'hint pr-trim-k' }, 'Loupe'),
      h('div', { class: 'seg' }, PR_LOUPES.map((v) => h('button', { type: 'button', class: `seg-btn${prTrimUi.loupe === v ? ' active' : ''}`,
        onclick: (e) => { prTrimUi.loupe = v; $$('.seg-btn', e.target.parentNode).forEach((b) => b.classList.toggle('active', b === e.target)); promoTrimDraw(); } }, `${v} s`))),
      h('span', { class: 'hint pr-trim-dur' }, 'Durée ', h('b', { id: 'prTrimD' }, prDurTxt(promo.dur)))),
    h('div', { class: 'pr-trim-row pr-trim-listen' },
      h('button', { type: 'button', class: 'ghost', onclick: () => promoListen(promo.start, prEnd(), prTrimUi.loop) }, icon('play'), 'Extrait'),
      h('button', { type: 'button', class: 'ghost', onclick: () => promoListen(promo.start, promo.start + 2) }, icon('play'), 'Début'),
      h('button', { type: 'button', class: 'ghost', onclick: () => promoListen(prEnd() - 2, prEnd()) }, icon('play'), 'Fin'),
      h('label', { class: 'pr-adapt' }, h('input', { type: 'checkbox', checked: prTrimUi.loop, onchange: (e) => { prTrimUi.loop = e.target.checked; if (promo.listen) promo.listen.loop = prTrimUi.loop; } }), 'En boucle')),
    h('div', { class: 'pr-trim-row' },
      h('div', { class: 'seg' }, PROMO_DURS.map((d) => h('button', { type: 'button', class: `seg-btn pr-dur-btn${Math.abs(promo.dur - d) < 0.0005 ? ' active' : ''}`, 'data-d': d,
        onclick: () => { promoTrimSet(promo.start, promo.start + d, 'end'); promoTrimDone(); } }, `${d} s`)))));
  requestAnimationFrame(() => { promoTrimWire(); promoTrimDraw(); });
  return wrap;
}
function renderPromoSound() {
  const el = $('#prSound');
  if (!el) return;
  const a = promo.audio;
  const dur = a?.dur || 0;
  const head = h('h3', {}, h('span', { class: 'pr-n' }, '1'), 'Ton son');
  if (a) {
    prFill(el, head,
      h('div', { class: 'pr-sel' }, h('span', { class: 'pr-dot', style: a.color ? `background:${a.color}` : '' }), h('b', {}, a.title),
        a.label ? h('span', { class: `chip on${a.voice === false ? ' pr-novoice' : ''}` }, a.label) : null,
        h('span', { class: 'hint' }, dur ? `${fmtSec(dur).slice(0, -2)} au total` : '…'),
        h('button', { type: 'button', class: 'link', onclick: () => { promo.audio = null; renderPromoAll(); } }, 'Changer de son')),
      a.voice === false ? h('p', { class: 'hint pr-warn' }, 'C’est l’instru (sans ta voix) : choisis plutôt une version pour que les paroles soient écrites.') : null,
      promoTrimUI(),
      promoEngine() !== 'pc' ? null : h('div', { class: 'pr-voc' }, promo.vocals
        ? [h('span', {}, 'Voix seule : ', h('b', {}, promo.vocals.title)), h('button', { type: 'button', class: 'link', onclick: () => { promo.vocals = null; renderPromoSound(); } }, 'Retirer')]
        : h('button', { type: 'button', class: 'link', onclick: async () => {
          try { const v = await prPick('audio'); if (v) { promo.vocals = v; renderPromoSound(); } } catch (e) { prErr(e); }
        } }, '+ Voix seule (facultatif : export de ta piste voix, paroles encore plus justes)')));
    return;
  }
  // Pas encore de son : tous tes projets FL, tu choisis une version (le .wav avec ta voix)
  const q = strip(promo.q || '').toLowerCase();
  const list = (promo.projects || []).filter((p) => !q || strip(p.title).toLowerCase().includes(q));
  const pick = (p, f) => setPromoAudio({ token: f.token, title: p.title, dur: null, label: f.label, voice: f.voice, color: p.color });
  const cards = list.slice(0, promo.more ? 600 : 60).map((p) => h('div', { class: 'pr-proj' },
    h('div', { class: 'pr-ptop' }, h('span', { class: 'pr-dot', style: p.color ? `background:${p.color}` : '' }), h('b', {}, p.title),
      h('em', {}, [p.key, p.bpm ? `${p.bpm} BPM` : '', p.fl ? 'FL' : ''].filter(Boolean).join(' · '))),
    h('div', { class: 'pr-files' }, p.files.map((f) => h('button', { type: 'button',
      class: `chip${f.latest ? ' on' : ''}${f.voice ? '' : ' pr-novoice'}`, title: f.voice ? `${f.label} (.${f.ext})` : 'Instru, sans ta voix',
      onclick: () => pick(p, f) }, f.kind === 'instru' ? 'Instru' : f.label, f.latest ? h('small', {}, ' dernière') : null)))));
  const search = h('input', { class: 'pc-input', type: 'search', placeholder: 'Chercher un projet', value: promo.q || '', 'aria-label': 'Chercher un projet',
    oninput: (e) => {
      promo.q = e.target.value;
      renderPromoSound();
      const i = $('#prSound input[type=search]');
      if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    } });
  const pickBtn = h('button', { type: 'button', class: pcBridge() ? 'ghost' : 'primary', 'data-busy': '1', onclick: async () => {
    try { const f = await prPick('audio'); if (f) setPromoAudio({ ...f, voice: true }); } catch (e) { prErr(e); }
  } }, icon('plus'), pcBridge() ? 'Autre fichier…' : 'Choisir un son sur ce téléphone');
  if (!promoPcOk()) {  // pas de PC relié : tes sons de ce téléphone
    prFill(el, head, h('p', { class: 'hint' }, 'Choisis ton son (la version avec ta voix) : .wav, .mp3, .m4a…'), h('div', { class: 'pr-row' }, pickBtn),
      h('p', { class: 'hint' }, 'Tes projets FL du PC peuvent aussi apparaître ici : relie ton PC (onglet File). C’est facultatif.'));
    return;
  }
  prFill(el, head,
    h('p', { class: 'hint' }, 'Choisis la version de ton son (le .wav avec ta voix) : les paroles seront écrites à partir d’elle.'),
    h('div', { class: 'pr-row' }, search, pickBtn),
    pcBridge() ? null : h('p', { class: 'hint' }, 'Ou un son de tes projets FL ci-dessous (ton téléphone en reçoit une copie légère).'),
    promo.projects == null ? h('p', { class: 'hint' }, 'Lecture de tes projets FL…')
      : h('div', { class: 'pr-projs' }, cards.length ? cards : h('p', { class: 'hint' }, q ? 'Aucun projet trouvé.' : 'Aucun son dans tes projets FL.')),
    promo.projects && list.length > 60 && !promo.more ? h('button', { type: 'button', class: 'link', onclick: () => { promo.more = true; renderPromoSound(); } }, `Voir les ${list.length} projets`) : null,
    promo.projects ? h('p', { class: 'hint' }, `${promo.projects.length} projets`) : null);
}

// ----- 2. Les paroles
function normLines() {
  promo.lines.sort((x, y) => x.s - y.s);
  for (let i = 0; i < promo.lines.length; i++) {
    const n = promo.lines[i + 1];
    if (n && (promo.lines[i].e > n.s || n.s - promo.lines[i].e <= 1.2)) promo.lines[i].e = n.s;  // pas de trou
    if (!n) promo.lines[i].e = Math.min(promo.dur, Math.max(promo.lines[i].e, promo.lines[i].s + 0.3));
  }
  promoLinesKeep();  // tes retouches aussi
}
async function promoTranscribe() {
  if (!promo.audio) return;
  try {
    const text = String(promo.text || '').trim();
    let r;
    if (promoEngine() === 'phone') {
      const a = promo.audio;
      r = await promoRunLocal('Lecture de ton son…', async () => {
        const out = await transcribeOnPhone(await promoAudioBlob(a), promo.start, promo.dur,
          { mode: promo.mode, text, model: promo.asrModel, onStep: promoStep });
        // marque « juste après » + une pause : la mémoire de Whisper est rendue avant l'aperçu (monde 3D…)
        local.set('asrBusy', { model: promo.asrModel, t: Date.now(), after: true });
        promoStep('Paroles trouvées, préparation de l’aperçu…', null);
        await new Promise((ok) => { setTimeout(ok, 1200); });
        return out;
      });
    } else {
      if (!promo.hello) promo.hello = await prCall('hello');
      const rd = promo.hello?.ready || {};
      if (!rd.model || !rd.whisper) { promo.hello.ready = await prCall('prepare', {}, 'Installation du moteur de paroles sur le PC (une seule fois, ~3 Go)…'); }
      const audio = await prOnPc(promo.audio, 'audio');
      const vocals = promo.vocals ? await prOnPc(promo.vocals, 'audio') : undefined;
      r = await prCall('transcribe', { audio, vocals, start: promo.start, dur: promo.dur, title: promo.audio.title, text, mode: promo.mode },
        text ? 'Placement de tes paroles…' : 'Écoute des paroles…');
    }
    promo.lines = (r.lines || []).map((l) => ({ ...l }));
    normLines();
    promoLinesKeep();
    promo.result = null;
    if (promoEngine() === 'phone') setTimeout(() => local.set('asrBusy', null), 6000);  // l'aperçu est passé sans souci
    if (!promo.lines.length) toast(promoEngine() === 'phone' ? 'Whisper n’a entendu aucune parole sur cet extrait : choisis le passage où tu rappes, ou colle tes paroles (elles seront placées sur ton son)'
      : 'Aucune parole entendue sur cet extrait : choisis un autre début, ou ajoute la voix seule');
    else if (text && r.aligned) toast(r.aligned.mode === 'reparti' ? 'Tes paroles sont placées à peu près sur ta voix (Whisper entend mal ce passage) : écoute et recale une ligne avec − / + si besoin'
      : `Tes paroles sont placées au moment où tu les dis (${Math.round(r.aligned.retrouves * 100)} % des mots entendus tels quels)`);
    renderPromoAll();
  } catch (e) { prErr(e); }
}
function promoGoLabel() {
  const mine = Boolean(String(promo.text || '').trim());
  return mine ? (promo.lines.length ? 'Replacer mes paroles' : 'Placer mes paroles au bon moment')
    : (promo.lines.length ? 'Réécouter les paroles' : 'Écrire les paroles automatiquement');
}
function renderPromoLyrics() {
  const el = $('#prLyrics');
  if (!el) return;
  const rows = promo.lines.map((l, i) => h('div', { class: 'pr-line' },
    h('input', { class: 'pr-t', value: fmtSec(l.s), 'aria-label': 'Début', onchange: (e) => { const v = parseSec(e.target.value); if (v != null && v < promo.dur) { l.s = v; normLines(); renderPromoLyrics(); } else e.target.value = fmtSec(l.s); } }),
    h('button', { type: 'button', class: 'pr-nudge', title: 'Plus tôt (0,1 s)', onclick: () => { l.s = Math.max(0, l.s - 0.1); normLines(); renderPromoLyrics(); } }, '−'),
    h('button', { type: 'button', class: 'pr-nudge', title: 'Plus tard (0,1 s)', onclick: () => { l.s = Math.min(promo.dur - 0.1, l.s + 0.1); normLines(); renderPromoLyrics(); } }, '+'),
    h('input', { class: 'pr-txt', value: l.t, 'aria-label': 'Paroles', oninput: (e) => { l.t = e.target.value; promo.result = null; promoLinesKeep(); } }),
    h('button', { type: 'button', class: 'pr-nudge', title: 'Écouter depuis cette ligne', onclick: () => promoPlay(l.s) }, icon('play')),
    h('button', { type: 'button', class: 'pr-nudge', title: 'Supprimer', onclick: () => { promo.lines.splice(i, 1); normLines(); renderPromoLyrics(); } }, icon('x'))));
  prFill(el, 
    h('h3', {}, h('span', { class: 'pr-n' }, '2'), 'Les paroles'),
    !promo.audio ? h('p', { class: 'hint' }, 'Choisis d’abord ton son.') : [
      h('label', { class: 'pr-lbl', for: 'prText' }, 'Tes paroles (facultatif)'),
      h('textarea', { class: 'pr-desc pr-text', id: 'prText', rows: 4, placeholder: 'Colle ton texte : tout le morceau ou juste ce passage. Il sera placé au moment exact où tu le dis. Vide : Whisper écrit les paroles tout seul.',
        oninput: (e) => {
          const had = Boolean(String(promo.text || '').trim());
          promo.text = e.target.value.slice(0, 20000);
          local.set('promoText', promo.text);
          if (had !== Boolean(promo.text.trim())) { const b = $('#prGo'); if (b) b.lastChild.textContent = promoGoLabel(); }
        } }, promo.text || ''),
      h('div', { class: 'pr-row' }, h('span', { class: 'hint' }, 'Découpage'),
        h('div', { class: 'seg' }, Object.entries(LYRIC_MODES).map(([k, m]) => h('button', { type: 'button', class: `seg-btn${promo.mode === k ? ' active' : ''}`,
          onclick: () => { promo.mode = k; local.set('promoMode', k); renderPromoLyrics(); } }, m.label)))),
      h('div', { class: 'pr-row' },
        h('button', { type: 'button', class: 'primary', id: 'prGo', 'data-busy': '1', onclick: promoTranscribe }, icon('mic'), h('span', {}, promoGoLabel())),
        h('span', { class: 'hint' }, promoEngine() === 'phone' ? 'Whisper, sur ce téléphone : chaque phrase arrive au moment où tu la dis.' : 'Whisper, sur ton PC : chaque phrase arrive au moment exact où tu la dis.'))],
    rows.length ? h('div', { class: 'pr-lines' }, rows) : null,
    promo.audio ? h('button', { type: 'button', class: 'link', onclick: () => {
      const last = promo.lines[promo.lines.length - 1];
      promo.lines.push({ t: '', s: last ? Math.min(promo.dur - 0.5, last.s + 1.5) : 0, e: promo.dur });
      normLines(); renderPromoLyrics();
      $$('#prLyrics .pr-txt').pop()?.focus();
    } }, '+ Ajouter une ligne') : null);
  renderPromoExport();
}

// ----- 3. Le visuel
function promoAccounts() { return (promo.accounts || []).filter((u) => /^[\w.]{1,30}$/.test(u)); }
function saveAccounts() { local.set('promoAccounts', promo.accounts); renderPromoVisual(); }
async function promoUseIg(url) {
  try {
    const v = await prCall('ig.use', { url }, 'Téléchargement du visuel Instagram…');
    promo.visuals = [v, ...(promo.visuals || []).filter((x) => x.file !== v.file)];
    promo.igUrl = null;
    promoChooseVisual(v);
    toast(v.user ? `Visuel de @${v.user} prêt` : 'Visuel prêt');
  } catch (e) { prErr(e); }
}
function renderPromoVisual() {
  const el = $('#prVisual');
  if (!el) return;
  const cards = [...promo.localVisuals, ...(promo.visuals || [])].map((v) => {
    const vid = h('video', { muted: true, loop: true, playsinline: true, preload: 'none', poster: v.thumb_data || (v.thumb ? prUrl(v.thumb) : null) });
    const card = h('button', { type: 'button', class: `pr-vcard${promo.bg?.file === v.file ? ' on' : ''}`, title: v.user ? `@${v.user}` : v.name,
      onclick: () => promoChooseVisual(v),
      onpointerenter: () => { if (!pcBridge()) return; if (!vid.src) vid.src = prUrl(v.token); vid.muted = true; vid.play().catch(() => {}); },
      onpointerleave: () => vid.pause() }, vid, h('span', { class: 'pr-vuser' }, v.user ? `@${v.user}` : v.local ? 'Ce téléphone' : 'Ma vidéo'));
    const del = h('span', { class: 'pr-vdel', role: 'button', title: 'Retirer', onclick: async (e) => {
      e.stopPropagation();
      if (v.local) { promo.localVisuals = promo.localVisuals.filter((x) => x !== v); if (promo.bg === v) promo.bg = null; renderPromoAll(); return; }
      try { await prCall('visual.remove', { file: v.file }); promo.visuals = promo.visuals.filter((x) => x.file !== v.file); if (promo.bg?.file === v.file) promo.bg = null; renderPromoAll(); } catch (er) { prErr(er); }
    } }, icon('x'));
    card.append(del);
    return card;
  });
  const linkIn = h('input', { class: 'pc-input', placeholder: 'Lien d’une vidéo Instagram (reel ou post)', 'aria-label': 'Lien Instagram' });
  const addIn = h('input', { class: 'pc-input', placeholder: 'Ajouter un compte (ex : psxsht)', 'aria-label': 'Compte Instagram' });
  prFill(el, 
    h('h3', {}, h('span', { class: 'pr-n' }, '3'), 'Le visuel'),
    promoGenBox(),
    promoW3dBox(),
    promo.igUrl ? h('div', { class: 'pr-ig' }, h('span', {}, 'Vidéo ouverte dans Instagram'),
      h('button', { type: 'button', class: 'primary', 'data-busy': '1', onclick: () => promoUseIg(promo.igUrl) }, icon('down'), 'Utiliser cette vidéo')) : null,
    h('div', { class: 'pr-vgrid' }, promo.visuals == null && promoPcOk() ? h('p', { class: 'hint' }, 'Chargement…') : cards.length ? cards : h('p', { class: 'hint' }, 'Tes visuels s’afficheront ici.')),
    promo.bg ? promoCutBox() : null,
    h('div', { class: 'pr-row' },
      h('button', { type: 'button', class: 'ghost', 'data-busy': '1', onclick: async () => {
        try {
          const v = await prPick('video');
          if (!v) return;
          if (v.local) promo.localVisuals = [v, ...promo.localVisuals]; else promo.visuals = [v, ...(promo.visuals || [])];
          promoChooseVisual(v);
        } catch (e) { prErr(e); }
      } }, icon('plus'), pcBridge() ? 'Ma vidéo…' : 'Choisir une vidéo sur ce téléphone'),
      promoPcOk() ? h('form', { class: 'pr-inline', onsubmit: (e) => { e.preventDefault(); if (linkIn.value.trim()) promoUseIg(linkIn.value.trim()); } }, linkIn,
        h('button', { type: 'submit', class: 'ghost', 'data-busy': '1' }, 'Utiliser')) : null),
    h('p', { class: 'hint' }, pcBridge() ? 'Comptes de visualizers : ouvre-en un, choisis une vidéo, puis « Utiliser cette vidéo ». Le nom du compte est mis dans la description.'
      : promoPcOk() ? 'Comptes de visualizers : ouvre-en un dans Instagram, copie le lien d’une vidéo et colle-le au-dessus (ton PC la télécharge). Le nom du compte est mis dans la description.'
        : 'Comptes de visualizers : ouvre-en un dans Instagram, enregistre la vidéo sur ton téléphone, puis « Choisir une vidéo sur ce téléphone ». Pense à mettre @le_compte dans la description.'),
    h('div', { class: 'pr-acc' }, promoAccounts().map((u) => h('div', { class: 'pr-acard' },
      h('span', { class: 'pr-av' }, u[0].toUpperCase()), h('b', {}, `@${u}`),
      pcBridge() ? h('button', { type: 'button', class: 'ghost sm', onclick: () => prCall('ig.open', { user: u }).catch(prErr) }, 'Voir ses vidéos')
        : h('a', { class: 'ghost sm', href: `https://www.instagram.com/${u}/reels/`, target: '_blank', rel: 'noopener' }, 'Voir ses vidéos'),
      h('button', { type: 'button', class: 'pr-x', title: 'Retirer ce compte', onclick: () => { promo.accounts = promoAccounts().filter((x) => x !== u); saveAccounts(); } }, icon('x'))))),
    h('form', { class: 'pr-inline', onsubmit: (e) => {
      e.preventDefault();
      const u = addIn.value.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '');
      if (/^[\w.]{1,30}$/.test(u) && !promoAccounts().includes(u)) { promo.accounts = [...promoAccounts(), u]; saveAccounts(); }
    } }, addIn, h('button', { type: 'submit', class: 'ghost' }, 'Ajouter')));
  renderPromoPreview();
  renderPromoExport();
  renderPromoDesc();
}

// Visuel choisi : la partie utilisée (moment, durée, vitesse) repart de zéro
function promoChooseVisual(v) {
  promo.bg = v; promo.gen = null; promo.w3d = null; promo.desc = null; promo.result = null;
  promo.vis = { start: 0, len: null, speed: 1 };
  promo.vdur = 0;
  renderPromoAll();
  const got = (d) => { if (promo.bg === v) { promo.vdur = Number(d) || 0; renderPromoVisual(); } };
  if (v.local) mediaDur(v.local, 'video').then(got);
  else prCall('info', { token: v.token }).then((r) => got(r.dur)).catch(() => {});
}
function promoCutBox() {
  const vd = promo.vdur;
  const v = promo.vis;
  const box = h('div', { class: 'pr-cut' }, h('b', {}, 'Partie du visuel'));
  if (!vd) { box.append(h('p', { class: 'hint' }, 'Lecture de la vidéo…')); return box; }
  const left = () => Math.max(0.3, vd - v.start);
  const used = () => Math.min(v.len || left(), left());
  const t1 = h('span', {}, '');
  const t2 = h('span', {}, '');
  const texts = () => {
    t1.textContent = `Commence à ${fmtSec(v.start).slice(0, -2)} de la vidéo (sur ${fmtSec(vd).slice(0, -2)})`;
    const loop = used() / (v.speed || 1);
    t2.textContent = `Durée utilisée : ${used().toFixed(1)} s${v.len ? '' : ' (jusqu’à la fin)'}${loop < promo.dur ? ` · en boucle toutes les ${loop.toFixed(1)} s` : ''}`;
  };
  const changed = () => { promo.result = null; texts(); clearTimeout(promo.visT); promo.visT = setTimeout(() => renderPromoPreview(), 400); };
  box.append(
    h('label', { class: 'pr-lbl' }, t1),
    h('input', { type: 'range', min: 0, max: Math.max(0.1, vd - 0.3), step: 0.1, value: v.start, oninput: (e) => { v.start = Number(e.target.value); changed(); } }),
    h('label', { class: 'pr-lbl' }, t2),
    h('input', { type: 'range', min: 0.5, max: Math.max(0.6, vd), step: 0.1, value: v.len || vd, oninput: (e) => { const x = Number(e.target.value); v.len = x >= vd - 0.05 ? null : x; changed(); } }),
    h('div', { class: 'seg' }, [0.5, 0.75, 1, 1.25, 1.5, 2].map((k) => h('button', { type: 'button', class: `seg-btn${v.speed === k ? ' active' : ''}`,
      onclick: () => { v.speed = k; promo.result = null; renderPromoVisual(); } }, `x${k}`))));
  texts();
  return box;
}

// ----- Fond généré (sans IA) : de l'art en formules qui bouge avec la musique (src/core/genart.js, comme le PC)
const PR_GEN_W = 180;
const PR_GEN_H = 320;
const PR_GEN_IDLE = { b: 0.5, m: 0.4, h: 0.3, beat: 0, phase: 1.3 };
function prGenPaint(cv, style, palette, f) {
  const g = cv.getContext('2d');
  const img = g.createImageData(cv.width, cv.height);
  genFrame(style, palette, f, cv.width, cv.height, img.data);
  g.putImageData(img, 0, 0);
}
function promoGenBox() {
  const cur = promo.gen;
  const pal = cur?.palette || local.get('promoGenPal', 'neon');
  const cards = Object.entries(GEN_STYLES).map(([k, lab]) => {
    const cv = h('canvas', { width: 54, height: 96, class: 'pr-gthumb' });
    prGenPaint(cv, k, pal, PR_GEN_IDLE);
    return h('button', { type: 'button', class: `pr-gcard${cur?.style === k ? ' on' : ''}`, onclick: () => promoGenChoose(k, pal) }, cv, h('span', {}, lab));
  });
  return h('div', { class: 'pr-gen' },
    h('b', {}, 'Fond généré (sans IA), qui bouge avec ta musique'),
    h('p', { class: 'hint' }, 'Les basses font pulser, les coups font flasher, les médiums changent les couleurs.'),
    h('div', { class: 'pr-ggrid' }, cards),
    h('div', { class: 'seg' }, Object.entries(GEN_PALETTE_NAMES).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${cur && pal === k ? ' active' : ''}`,
      onclick: () => promoGenChoose(cur?.style || 'aurore', k) }, lab))));
}
function promoGenChoose(style, palette) {
  promo.gen = { style, palette };
  promo.bg = null;
  promo.w3d = null;
  promo.result = null;
  promo.desc = null;
  local.set('promoGenPal', palette);
  renderPromoAll();
  promoGenFeats().then(() => promoGenDraw(true)).catch(() => {});
}
// Mesures de la musique (basses, médiums, aigus, coups) : une fois par extrait
const prGenBufs = new Map();
async function prGenSamples(buf, start, dur) {
  const n = Math.max(1, Math.ceil(dur * GEN_SR));
  const oc = new OfflineAudioContext(1, n, GEN_SR);
  const src = oc.createBufferSource();
  src.buffer = buf;
  src.connect(oc.destination);
  src.start(0, Math.max(0, start), dur);
  return (await oc.startRendering()).getChannelData(0);
}
async function promoGenFeats() {
  const a = promo.audio;
  if (!a) return null;
  const key = `${a.token || a.local || a.title}|${promo.start}|${promo.dur}`;
  if (promo.genFeats?.key === key) return promo.genFeats.feats;
  if (promo.genFeats?.pending === key) return promo.genFeats.wait;
  const wait = (async () => {
    let buf = prGenBufs.get(a);
    if (!buf) {
      const src = $('#prAudio')?.src;
      const blob = a.blob || (pcBridge() && a.token ? await prBridgeBlob(a.token) : src ? await (await fetch(src)).blob() : await promoAudioBlob(a));
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      try { buf = await ac.decodeAudioData(await blob.arrayBuffer()); } finally { ac.close().catch(() => {}); }
      prGenBufs.clear();
      prGenBufs.set(a, buf);
    }
    const feats = genFeatures(await prGenSamples(buf, promo.start, promo.dur), GEN_SR, GEN_FPS, Math.max(1, Math.round(promo.dur * GEN_FPS)));
    if (promo.audio === a) promo.genFeats = { key, feats };
    return feats;
  })();
  promo.genFeats = { pending: key, wait };
  try { return await wait; } catch (e) { if (promo.genFeats?.pending === key) promo.genFeats = null; throw e; }
}
// Aperçu : l'image du moment écouté (immobile à l'arrêt)
function promoGenDraw(force) {
  const cv = $('#prGen');
  if (!cv) return;
  cv.hidden = !promo.gen;
  if (!promo.gen) return;
  const feats = promo.genFeats?.feats;
  if (!feats && promo.audio && !promo.genFeats?.pending) promoGenFeats().then(() => promoGenDraw(true)).catch(() => {});
  const k = feats ? Math.min(feats.length - 1, Math.max(0, Math.floor(promoNow() * GEN_FPS))) : -1;
  const sig = `${promo.gen.style}|${promo.gen.palette}|${k}|${feats ? feats.length : 0}`;
  if (!force && cv.dataset.sig === sig) return;
  cv.dataset.sig = sig;
  prGenPaint(cv, promo.gen.style, promo.gen.palette, k >= 0 ? feats[k] : PR_GEN_IDLE);
}

// ----- 4. Le style
let promoFontCat = null;  // famille de polices affichée (par défaut : celle de la police choisie)
function renderPromoStyle() {
  const el = $('#prStyle');
  if (!el) return;
  const changed = () => { promo.result = null; renderPromoStyle(); renderPromoPreview(); };
  const seg = (opts, cur, set) => h('div', { class: 'seg' }, Object.entries(opts).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${cur === k ? ' active' : ''}`, onclick: () => { set(k); changed(); } }, lab)));
  const setKin = (o, play) => {
    promo.kin = promoKinClean({ ...promo.kin, ...o }); local.set('promoKin', promo.kin);
    if (o.layout || o.adapt) { const a = $('#prAudio'); if (play !== false && a && a.paused && promo.audio && promo.lines.length && promoGiant()) promoPlay(promo.lines[Math.max(0, promo.cur)].s); }
  };
  const curSt = PROMO_STYLES[promo.style] || {};
  const fcat = PROMO_CATS.includes(promoFontCat) ? promoFontCat : (curSt.cat || PROMO_CATS[0]);
  const sec = (title, ...k) => h('section', { class: 'pr-sec' }, h('h4', {}, title), k);
  prFill(el,
    sec('Police',
      h('div', { class: 'pr-fcats', role: 'tablist' }, PROMO_CATS.map((cat) => h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(cat === fcat), class: `pr-fcat-b${cat === fcat ? ' on' : ''}${cat === curSt.cat ? ' has' : ''}`,
        onclick: () => { promoFontCat = cat; renderPromoStyle(); } }, cat))),
      h('div', { class: 'pr-fgrid' }, Object.entries(PROMO_STYLES).filter(([, v]) => v.cat === fcat).map(([k, v]) => h('button', {
        type: 'button', class: `pr-font${promo.style === k ? ' on' : ''}`, title: v.font, 'aria-pressed': String(promo.style === k),
        onclick: () => { promo.style = k; local.set('promoStyle', k); changed(); } },
        h('span', { class: 'pr-font-s', style: `font-family:"${v.font}";font-weight:${v.weight};--fl:${Math.max(6, [...v.label].length)}` }, promoCase(v, v.label)))))),
    sec('Mise en page',
      seg(KIN_LAYOUTS, promo.kin.layout, (k) => setKin({ layout: k })),
      promoGiant() ? h('label', { class: 'pr-adapt' },
        h('input', { type: 'checkbox', checked: promo.kin.adapt, onchange: (e) => { setKin({ adapt: e.target.checked }); changed(); } }),
        h('span', {}, h('b', {}, 'Suit le son'), ' — le texte pulse sur chaque kick ; les plus gros coups le décalent net, et le mot qui tombe dessus prend la couleur secondaire')) : null),
    sec('Couleurs', h('div', { class: 'pr-kin' },
      h('div', {}, h('p', { class: 'pr-lbl' }, 'Texte'), seg({ blanc: 'Blanc', noir: 'Noir' }, promo.kin.ink, (k) => setKin({ ink: k }))),
      h('div', {}, h('p', { class: 'pr-lbl' }, 'Couleur secondaire'),
        h('div', { class: 'pr-swatches' }, Object.entries(KIN_ACCENTS).map(([k, c]) => h('button', {
          type: 'button', class: `pr-sw${promo.kin.accent === k ? ' on' : ''}${c ? '' : ' none'}`, title: k === 'aucune' ? 'Aucune' : k,
          'aria-label': k === 'aucune' ? 'Aucune couleur secondaire' : `Couleur ${k}`, style: c ? `background:rgb(${c.join(',')})` : '',
          onclick: () => { setKin({ accent: k }); changed(); } })))))),
    sec('Effets',
    h('p', { class: 'pr-lbl' }, promoGiant() ? 'Animation des mots (chaque mot quand il arrive)' : 'Animation des paroles'),
    h('div', { class: 'seg pr-fx' }, Object.entries(PROMO_FX).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${promo.fx === k ? ' active' : ''}`,
      onclick: () => {
        promo.fx = k; local.set('promoFx', k); changed();
        const a = $('#prAudio');  // montre l'animation tout de suite
        if (a && a.paused && promo.audio && promo.lines.length) promoPlay(promo.lines[Math.max(0, promo.cur)].s);
      } }, lab))),
    h('p', { class: 'pr-lbl' }, 'Déformation du texte (glitch, pics…)'),
    h('div', { class: 'seg pr-fx' }, Object.entries(PROMO_WARPS).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${promo.warp === k ? ' active' : ''}`,
      title: PROMO_WARP_HINT[k] || '',
      onclick: () => {
        promo.warp = k; local.set('promoWarp', k); changed();
        const a = $('#prAudio');  // montre la déformation tout de suite
        if (a && a.paused && promo.audio && promo.lines.length) promoPlay(promo.lines[Math.max(0, promo.cur)].s);
      } }, lab)))),
    sec('Place et taille',
      h('div', { class: 'pr-row' }, seg(KIN_POS, promo.pos, (k) => { promo.pos = k; local.set('promoPos', k); })),
      h('label', { class: 'pr-scale' }, 'Taille', h('input', { type: 'range', min: 0.4, max: 1.4, step: 0.05, value: promo.scale, 'aria-label': 'Taille du texte',
        title: 'Taille de tout le texte, mots géants compris (à gauche : plus petit)', oninput: (e) => {
        promo.scale = Number(e.target.value); local.set('promoScale', promo.scale); promo.result = null; renderPromoPreview();
      } })),
      h('label', { class: 'pr-scale' }, 'Bordure', h('input', { type: 'range', min: 0, max: 3, step: 0.25, value: promo.kin.bord, 'aria-label': 'Épaisseur de la bordure du texte',
        title: 'Épaisseur du contour des lettres (tout à gauche : pas de contour)', oninput: (e) => {
          promo.kin = promoKinClean({ ...promo.kin, bord: e.target.value }); local.set('promoKin', promo.kin); promo.result = null; renderPromoPreview();
        } })),
      h('label', { class: 'pr-scale' }, 'Marge', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: promo.kin.marge, 'aria-label': 'Marge sur les côtés',
        title: 'Espace laissé à gauche et à droite du texte (à gauche : le texte va presque au bord)', oninput: (e) => {
          promo.kin = promoKinClean({ ...promo.kin, marge: e.target.value }); local.set('promoKin', promo.kin); promo.result = null; renderPromoPreview();
        } }))));
}

// ----- Aperçu (même rendu que la vidéo : 1080x1920 réduit)
function renderPromoPreview() {
  const bg = $('#prBg');
  if (!bg) return;
  promoBgSource(bg);
  $('#prEmpty').hidden = Boolean(promo.bg || promo.gen || promo.w3d);
  const es = $('#prEmpty small');
  if (es) es.textContent = !promo.audio ? 'Choisis ton son pour commencer' : 'Choisis un visuel (étape 3)';
  $('#prEmpty').classList.toggle('quiet', promo.lines.some((l) => String(l.t || '').trim()));  // les paroles passent devant
  promoTabsSync();
  promoGenDraw(true);
  promoW3dDraw(true);
  const st = promoStyleOf(promo.style);
  try { document.fonts.load(`${st.weight} 40px "${st.font}"`).then(() => promoTick(true)); } catch { /* police du système */ }
  promoTick(true);
}
// Le visuel derrière l'aperçu : dans le logiciel, la vidéo entière (la partie choisie est rejouée
// en boucle ici) ; ailleurs, la partie choisie déjà découpée par le PC, en petit.
function promoBgSource(bg) {
  if (!promo.bg) { if (bg.dataset.src) { bg.dataset.src = ''; bg.removeAttribute('src'); } return; }
  const v = promo.vis;
  const full = pcBridge() ? prUrl(promo.bg.token) : promo.bg.local;  // la vidéo entière est là : partie rejouée ici
  bg.dataset.full = full ? '1' : '';
  if (full) {
    const want = full;
    if (bg.dataset.src !== want) { bg.dataset.src = want; bg.src = want; bg.muted = true; }
    bg.playbackRate = v.speed || 1;
    if (bg.currentTime < v.start - 0.05 || bg.currentTime > v.start + (v.len || 1e9)) { try { bg.currentTime = v.start; } catch { /* pas prêt */ } }
    bg.play().catch(() => {});
    return;
  }
  const key = `vc:${promo.bg.token}:${v.start}:${v.len}:${v.speed}`;
  if (bg.dataset.src === key) return;
  bg.dataset.src = key;
  bg.playbackRate = 1;
  prFetch('vclip', { token: promo.bg.token, vis: { ...v } }, key, 'Aperçu du visuel…')
    .then((m) => { if (bg.dataset.src === key) { bg.src = m.url; bg.muted = true; bg.play().catch(() => {}); } })
    .catch((e) => { if (bg.dataset.src === key) bg.dataset.src = ''; prErr(e); });
}
function promoBgLoop() {
  const bg = $('#prBg');
  if (!bg || bg.dataset.full !== '1' || !promo.bg) return;
  const v = promo.vis;
  const end = v.start + (v.len || 1e9);
  if (bg.currentTime >= end - 0.03 || bg.currentTime < v.start - 0.3) bg.currentTime = v.start;
}
// Paroles de l'aperçu : dessinées comme la vidéo (même police, même taille, même animation), en réduit
function promoSubDraw(i, t, playing) {
  const cv = $('#prSub');
  if (!cv) return;
  const w = cv.clientWidth || $('#prPhone')?.clientWidth || 300;
  const r = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(w * r);
  const ph = Math.round((w * 16 / 9) * r);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  const g = cv.getContext('2d');
  g.clearRect(0, 0, pw, ph);
  const k = !playing && i < 0 && promo.lines.length ? 0 : i;  // à l'arrêt : la première ligne, pour voir le style
  const l = promo.lines[k];
  if (!l || !String(l.t || '').trim()) return;
  g.save();
  g.scale(pw / 1080, ph / 1920);
  if (promoGiant()) {
    const plan = promoKinPreviewPlan(g, playing);
    // à l'arrêt : la ligne entière (tous ses mots), pour voir la mise en page ; en lecture : avec la déformation
    drawPromoKin(g, plan, promo.style, playing ? t : l.e - 0.04, playing ? promo.lines.filter((x) => String(x.t || '').trim()) : null, promo.warp, playing ? promo.fx : null, promo.kin.bord);
  } else drawPromoSub(g, 1080, 1920, l.t, promo.style, promo.pos, promo.scale, playing ? promoFxAt(promo.fx, promo.lines, k, t - l.s) : null, promo.kin.ink, playing ? promoWarpAt(promo.warp, promo.lines, k, t - l.s) : null, promo.kin.bord, promo.kin.marge);
  g.restore();
}
// plan du texte géant pour l'aperçu (recalculé quand les paroles, le style ou le son changent)
function promoKinPreviewPlan(g, playing) {
  const kin = { ...promo.kin, adapt: promo.kin.adapt && playing };  // à l'arrêt : le texte au calme
  const feats = kin.adapt ? promo.genFeats?.feats || null : null;
  if (kin.adapt && !feats && promo.audio && !promo.genFeats?.pending) promoGenFeats().then(() => promoTick(true)).catch(() => {});
  const lines = promo.lines.filter((l) => String(l.t || '').trim());
  const key = JSON.stringify([lines.map((l) => [l.t, l.s, l.e, l.wo]), promo.style, promo.pos, promo.scale, kin, feats ? feats.length : 0, promo.genFeats?.key, promoFontReady()]);
  if (promo.kinCache?.key !== key) promo.kinCache = { key, plan: promoKinPlan(g, lines, promo.style, promo.pos, promo.scale, kin, feats) };
  return promo.kinCache.plan;
}
function promoFontReady() { const st = promoStyleOf(promo.style); try { return document.fonts.check(`${st.weight} 40px "${st.font}"`); } catch { return true; } }
function promoNow() { const a = $('#prAudio'); return a && !a.paused ? a.currentTime - promo.start : (promo.lastT || 0); }
function promoTick(once) {
  const a = $('#prAudio');
  const t = promoNow();
  if (a && !a.paused && promo.listen) {  // écoute du choix de l'extrait : s'arrête (ou reboucle) pile à la fin demandée
    if (a.currentTime >= promo.listen.b - 0.01) { if (promo.listen.loop) a.currentTime = promo.listen.a; else a.pause(); }
  } else if (a && !a.paused && t >= promo.dur) { a.pause(); a.currentTime = promo.start; promo.lastT = 0; }
  if (a && !a.paused) promoTrimDraw();
  const i = promo.lines.findIndex((l) => t >= l.s && t < l.e);
  const playing = a && !a.paused;
  if (i !== promo.cur || once || (playing && i >= 0 && (promo.fx !== 'aucune' || promo.warp !== 'aucune' || promoGiant()))) { promo.cur = i; promoSubDraw(i, t, playing); }
  promoGenDraw();
  promoW3dDraw();
  const tm = $('#prTime');
  if (tm) tm.textContent = `${fmtSec(Math.max(0, t)).slice(0, -2)} / ${fmtSec(promo.dur).slice(0, -2)}`;
  if (!once && a && !a.paused) promo.raf = requestAnimationFrame(() => promoTick());
}
function syncPromoPlay() {
  const a = $('#prAudio');
  const b = $('#prPlay');
  if (!a || !b) return;
  b.replaceChildren(icon(a.paused ? 'play' : 'pause'));
  b.setAttribute('aria-label', a.paused ? 'Lire l’aperçu' : 'Pause');
  b.classList.toggle('on', !a.paused);
  if (!a.paused) { cancelAnimationFrame(promo.raf); promoTick(); } else promo.lastT = Math.max(0, a.currentTime - promo.start);
}
function promoPlay(from) {
  const a = $('#prAudio');
  if (!a || !promo.audio) { toast('Choisis d’abord ton son'); return; }
  if (from == null && !a.paused) { a.pause(); return; }
  if (isPlaying()) { player.userPaused = true; ytSend('pauseVideo'); }  // la prod du site se tait
  promo.listen = null;
  const off = from != null ? from : (promo.lastT && promo.lastT < promo.dur - 0.2 ? promo.lastT : 0);
  a.currentTime = promo.start + off;
  a.play().catch(() => toast('Lecture impossible'));
  const bg = $('#prBg');
  if (promo.bg && bg) { bg.play().catch(() => {}); }
}

// ----- 5. La vidéo
function renderPromoExport() {
  const el = $('#prExport');
  if (!el) return;
  const ok = promo.audio && (promo.bg || promo.gen || promo.w3d) && promo.lines.some((l) => l.t.trim());
  const r = promo.result;
  prFill(el, 
    h('h3', {}, h('span', { class: 'pr-n' }, '5'), 'La vidéo'),
    h('div', { class: 'pr-row' },
      h('button', { type: 'button', class: 'primary', 'data-busy': '1', disabled: !ok || Boolean(promo.job), onclick: async () => {
        try {
          const lines = trimFitLines(promo.lines.filter((l) => l.t.trim()).map((l) => ({ t: l.t.trim(), s: l.s, e: l.e, ...(Array.isArray(l.wo) ? { wo: l.wo } : {}) })), promo.dur);
          if (promoEngine() === 'phone' || promo.w3d) {  // dessinée et enregistrée ici (le monde 3D se filme toujours dans le navigateur)
            const a = promo.audio;
            const v = promo.bg;
            const gen = promo.gen ? { ...promo.gen } : null;
            const w3d = promo.w3d ? JSON.parse(JSON.stringify(promo.w3d)) : null;
            const media = await promoRunLocal('Préparation…', async () => {
              const audioBlob = await promoAudioFull(a);
              const bgUrl = gen || w3d ? null : v.local || (await prFetch('media', { token: v.token, kind: 'video' }, `vfull:${v.token}`, 'Le visuel arrive sur ce téléphone…')).url;
              promoStep(pcBridge() ? 'Création de la vidéo…' : 'Création de la vidéo sur ce téléphone…', 0);
              return renderOnPhone({ audioBlob, start: promo.start, dur: promo.dur, lines, bgUrl, vis: { ...promo.vis }, style: promo.style, pos: promo.pos, scale: promo.scale, title: a.title, gen, fx: promo.fx, warp: promo.warp, kin: { ...promo.kin }, w3d }, promoStep);
            });
            if (pcBridge()) {  // dans le logiciel : gardée dans le dossier Promo du PC
              promo.result = await promoKeepOnPc(media, a.title);
              renderPromoExport();
              toast('Vidéo prête : dans le dossier Promo de tes projets');
              return;
            }
            promo.result = { phone: true, name: media.name, media };
            renderPromoExport();
            toast('Vidéo prête : enregistre-la');
            return;
          }
          const audio = await prOnPc(promo.audio, 'audio');
          const gen = promo.gen ? { ...promo.gen } : null;
          const bgTok = gen ? undefined : await prOnPc(promo.bg, 'video');
          promo.result = await prCall('render', { audio, bg: bgTok, gen: gen || undefined, start: promo.start, dur: promo.dur, lines,
            style: promo.style, fx: promo.fx, warp: promo.warp, kin: { ...promo.kin }, pos: promo.pos, scale: promo.scale, title: promo.audio.title, visual: gen ? undefined : { ...promo.vis } }, 'Création de la vidéo…');
          renderPromoExport();
          toast(pcBridge() ? 'Vidéo prête : dans le dossier Promo de tes projets' : 'Vidéo prête sur ton PC : récupère-la sur ce téléphone');
        } catch (e) { prErr(e); }
      } }, icon('down'), promoEngine() === 'phone' || (promo.w3d && !pcBridge()) ? 'Créer la vidéo ici (1080x1920)' : 'Créer la vidéo (1080x1920)'),
      h('span', { class: 'hint' }, ok ? `${prDurTxt(promo.dur)} · ${promo.lines.length} lignes` : 'Son, paroles et visuel d’abord.')),
    r && pcBridge() ? h('div', { class: 'pr-result' },
      h('video', { src: prUrl(r.token), controls: true, playsinline: true, preload: 'metadata' }),
      h('div', {}, h('b', {}, r.name), h('p', { class: 'hint' }, r.path),
        h('button', { type: 'button', class: 'ghost', onclick: () => prCall('reveal', { token: r.token }).catch(prErr) }, 'Montrer dans le dossier'))) : null,
    r && r.phone ? h('div', { class: 'pr-result' },
      h('video', { src: r.media.url, controls: true, playsinline: true, preload: 'metadata' }),
      h('div', {}, h('b', {}, r.name), h('p', { class: 'hint' }, r.media.mime === 'video/mp4' ? 'Vidéo MP4, prête pour TikTok et Reels.' : 'Vidéo WebM (ce navigateur ne sait pas faire de MP4) : TikTok et Reels l’acceptent.'),
        h('button', { type: 'button', class: 'primary', onclick: () => prSave(r.media, r.name).catch(prErr) }, icon('down'), isNative() ? 'Enregistrer dans la galerie' : 'Télécharger'))) : null,
    r && !r.phone && !pcBridge() ? h('div', { class: 'pr-result' },
      r.media ? h('video', { src: r.media.url, controls: true, playsinline: true, preload: 'metadata' }) : null,
      h('div', {}, h('b', {}, r.name), h('p', { class: 'hint' }, `Gardée sur ton PC : ${r.path}`),
        r.media ? h('button', { type: 'button', class: 'primary', onclick: () => prSave(r.media, r.name).catch(prErr) }, icon('down'), isNative() ? 'Enregistrer dans la galerie' : 'Télécharger')
          : h('button', { type: 'button', class: 'primary', 'data-busy': '1', onclick: async () => {
            try { r.media = await prFetch('media', { token: r.token, kind: 'video' }, `vid:${r.token}`, 'La vidéo arrive sur ce téléphone…'); renderPromoExport(); } catch (e) { prErr(e); }
          } }, icon('down'), 'Récupérer la vidéo sur ce téléphone'))) : null);
  renderPromoJob();
}

// ----- 6. La description (à copier)
function promoTags() { return [...new Set((promo.tags || []).map((t) => `#${String(t).replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((t) => t.length > 1))]; }
function promoDescText() {
  const credit = !promo.gen && promo.bg?.user ? `visuel : @${promo.bg.user}` : '';
  return [promo.audio?.title || '', promoTags().join(' '), credit].filter(Boolean).join('\n\n');
}
function renderPromoDesc() {
  const el = $('#prDesc');
  if (!el) return;
  if (promo.desc == null) promo.desc = promoDescText();
  const ta = h('textarea', { class: 'pr-desc', rows: 5, oninput: (e) => { promo.desc = e.target.value; } });
  ta.value = promo.desc;
  const tagIn = h('input', { class: 'pc-input', placeholder: '#tag', 'aria-label': 'Ajouter un #' });
  const saveTags = () => { if (promo.keepTags) local.set('promoTags', promoTags()); promo.desc = null; renderPromoDesc(); };
  prFill(el, 
    h('h3', {}, h('span', { class: 'pr-n' }, '6'), 'La description'),
    h('div', { class: 'pr-tags' }, promoTags().map((t) => h('span', { class: 'chip on' }, t,
      h('button', { type: 'button', class: 'pr-tx', 'aria-label': `Retirer ${t}`, onclick: () => { promo.tags = promoTags().filter((x) => x !== t); saveTags(); } }, '×')))),
    h('form', { class: 'pr-inline', onsubmit: (e) => {
      e.preventDefault();
      const add = tagIn.value.split(/[\s,]+/).map((x) => x.replace(/^#*/, '#')).filter((x) => x.length > 1);
      if (add.length) { promo.tags = [...promoTags(), ...add]; saveTags(); }
    } }, tagIn, h('button', { type: 'submit', class: 'ghost' }, 'Ajouter')),
    h('label', { class: 'pr-keep' }, h('input', { type: 'checkbox', checked: promo.keepTags, onchange: (e) => {
      promo.keepTags = e.target.checked; local.set('promoKeepTags', promo.keepTags); if (promo.keepTags) local.set('promoTags', promoTags());
    } }), 'Toujours mettre ces #'),
    ta,
    h('div', { class: 'pr-row' },
      h('button', { type: 'button', class: 'primary', onclick: async () => {
        try { await navigator.clipboard.writeText(promo.desc); toast('Description copiée'); } catch { ta.select(); document.execCommand('copy'); toast('Description copiée'); }
      } }, icon('check'), 'Copier la description'),
      h('button', { type: 'button', class: 'link', onclick: () => { promo.desc = null; renderPromoDesc(); } }, 'Refaire')));
}

/*__STUDIO3D__*/

/*__MACHINE3D__*/

// ---------------------------------------------------------------------------
// Train : des instrus au hasard qui s'enchaînent (sans pub), tu rappes dessus, et l'écran
// te souffle des rimes (à plusieurs syllabes) qui tombent sur le tempo de la prod. Quand
// un mot a sa silhouette (l'arbre, l'oiseau, le mec…), elle se dessine derrière.

const trn = {
  on: false,
  theme: String(local.get('trainTheme', 'hasard') || 'hasard'),
  custom: String(local.get('trainCustom', '') || ''),
  bars: [2, 4, 8].includes(local.get('trainBars', 4)) ? local.get('trainBars', 4) : 4,
  cap: [0, 60, 120].includes(local.get('trainCap', 0)) ? local.get('trainCap', 0) : 0,
  queue: [], seen: new Set((local.get('trainSeen', []) || []).filter((x) => typeof x === 'string')),
  cur: null, bpm: 140, bpmSrc: '', offset: 0, taps: [], fam: -1, data: null, shown: 0, avoid: [],
  raf: 0, fetching: null, busy: false, wake: null, drums: null, pin: null, err: '', skipT: 0,
  silName: '', lastBeat: -1, lastPlaying: null, prevTimer: 0,
};
const trainMobile = () => device === 'mobile';
const trainN = () => (trainMobile() ? 6 : 8);
const trainThemeLabel = () => (trn.theme === 'custom' ? trn.custom : TRAIN_THEMES.find((t) => t.id === trn.theme)?.label) || 'Au hasard';

// Instrus : recherches YouTube (clé YouTube si tu en as mis une, sinon Piped)
async function trainSearch(q) {
  const found = [];
  if (ytKey()) {
    const b = await ytApi('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '30', q });
    for (const it of b.items || []) {
      if (it.id?.videoId) found.push({ id: it.id.videoId, title: decodeHtml(it.snippet?.title || ''), channel: String(it.snippet?.channelTitle || '').slice(0, 80), text: decodeHtml(it.snippet?.description || '') });
    }
    return found;
  }
  const { body } = await pipedGet(`/search?q=${encodeURIComponent(q)}&filter=videos`, { good: pipedHasVideos });
  for (const it of body?.items || []) {
    const id = pipedId(it);
    if (!id || it.type !== 'stream' || it.isShort) continue;
    found.push({ id, title: it.title || '', channel: String(it.uploaderName || '').slice(0, 80), text: it.shortDescription || '', dur: it.duration > 0 ? it.duration : 0 });
  }
  return found;
}
function trainFill() {
  if (!WEB || trn.fetching || trn.queue.length >= 4) return trn.fetching || Promise.resolve();
  const qs = trainQueries(trn.theme === 'custom' ? trn.custom : trn.theme, { artists: FR_ARTISTS.map((a) => a.name), n: 3 });
  trn.fetching = (async () => {
    const got = [];
    await pool(qs, 3, async (q) => {
      try { got.push(...await trainSearch(q)); } catch (e) { trn.err = String(e?.message || e?.code || e || '').slice(0, 120); }
    });
    for (let i = got.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [got[i], got[j]] = [got[j], got[i]]; }
    const ids = new Set(trn.queue.map((x) => x.id));
    if (trn.cur) ids.add(trn.cur.id);
    for (const v of got) {
      if (ids.has(v.id) || trn.seen.has(v.id) || !trainIsBeat(v.title, v.dur)) continue;
      ids.add(v.id);
      trn.queue.push(v);
    }
    if (trn.queue.length > 24) trn.queue.length = 24;
  })().finally(() => { trn.fetching = null; });
  return trn.fetching;
}
async function trainNext() {
  if (!trn.on || trn.busy) return;
  if (!WEB) { trainDrumsStart(); return; }
  trn.busy = true;
  try {
    for (let i = 0; i < 3 && !trn.queue.length && trn.on; i++) {
      trainStatus(i ? 'Je cherche encore des instrus…' : 'Je cherche des instrus…');
      await trainFill();
    }
    if (!trn.on) return;
    const v = trn.queue.shift();
    if (!v) {
      trainStatus(`Pas d’instru trouvée${trn.err ? ` (${trn.err})` : ''}. Le train roule sur la boucle batterie.`, 6000);
      trainDrumsStart();
      return;
    }
    trainStatus(null);
    trn.seen.add(v.id);
    local.set('trainSeen', [...trn.seen].slice(-600));
    const item = { id: v.id, url: `https://www.youtube.com/watch?v=${v.id}`, title: v.title || 'Instru', channel: v.channel || '', description: v.text || '', foundBy: ['train'], status: 'done' };
    trn.cur = item;
    const b = extractBpm(item.title, item.description);
    trainSetBpm(b || trainDefaultBpm(trn.theme), b ? 'écrit sur la prod' : 'estimé · tape le tempo');
    trn.offset = 0;
    trn.taps = [];
    trn.skipT = 0;
    trainDrumsStop();
    playItem(item);
    trainHud();
    trainFill();
    if (trn.queue[0]) setTimeout(() => adFreePrefetch(trn.queue[0].id), 3000);
  } finally { trn.busy = false; }
}
function trainSetBpm(bpm, src) {
  trn.bpm = Math.max(50, Math.min(220, Number(bpm) || 140));
  trn.bpmSrc = src;
  trn.fam = -1;
  trainHud();
}

// Boucle batterie (sans instru : version Claude, ou si YouTube ne répond pas)
function trainDrumsStart() {
  if (trn.drums) return;
  if (player.item) stopPlayer();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { trainStatus('Ton navigateur ne peut pas jouer la boucle batterie.'); return; }
  const ctx = new AC();
  const out = ctx.createGain();
  out.gain.value = 0.75;
  out.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const d = { ctx, out, noise, t0: ctx.currentTime + 0.12, step: 0, on: true, timer: 0 };
  trn.drums = d;
  trn.cur = null;
  if (!trn.bpmSrc || trn.bpmSrc === 'écrit sur la prod') trainSetBpm(trainDefaultBpm(trn.theme), 'boucle batterie');
  trn.offset = 0;
  const hit = (when, kind, vol = 1) => {
    if (kind === 'k') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(150, when);
      o.frequency.exponentialRampToValueAtTime(42, when + 0.13);
      g.gain.setValueAtTime(vol, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.42);
      o.connect(g).connect(out);
      o.start(when);
      o.stop(when + 0.45);
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = kind === 's' ? 1400 : 7500;
    const g = ctx.createGain();
    const len = kind === 's' ? 0.2 : kind === 'o' ? 0.22 : 0.045;
    g.gain.setValueAtTime(vol * (kind === 's' ? 0.7 : 0.22), when);
    g.gain.exponentialRampToValueAtTime(0.001, when + len);
    s.connect(f).connect(g).connect(out);
    s.start(when);
    s.stop(when + len + 0.02);
    if (kind === 's') {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.frequency.value = 185;
      og.gain.setValueAtTime(0.35 * vol, when);
      og.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
      o.connect(og).connect(out);
      o.start(when);
      o.stop(when + 0.14);
    }
  };
  const bass = (when, f, dur) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.55, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + dur + 0.05);
  };
  const ROOTS = [55, 55, 49, 41.2];
  const tick = () => {
    if (!trn.drums || trn.drums !== d) return;
    const stepDur = 60 / trainPace(trn.bpm) / 4;
    while (d.t0 + d.step * stepDur < ctx.currentTime + 0.14) {
      const when = d.t0 + d.step * stepDur;
      const s = d.step % 16;
      if (when >= ctx.currentTime - 0.01) {
        if (s === 0 || s === 7 || s === 10) { hit(when, 'k', s ? 0.85 : 1); bass(when, ROOTS[Math.floor(d.step / 16) % 4], stepDur * (s === 0 ? 6 : 3)); }
        if (s === 4 || s === 12) hit(when, 's');
        if (s % 2 === 0) hit(when, 'h', s % 4 === 0 ? 1 : 0.6);
        else if (s === 15 || s === 13) hit(when, 'h', 0.35);
        if (s === 14) hit(when, 'o', 0.7);
      }
      d.step++;
    }
  };
  d.timer = setInterval(tick, 25);
  tick();
  trainHud();
}
function trainDrumsStop() {
  const d = trn.drums;
  if (!d) return;
  trn.drums = null;
  clearInterval(d.timer);
  try { d.ctx.close(); } catch { /* rien */ }
}
const trainTime = () => (trn.drums ? Math.max(0, trn.drums.ctx.currentTime - trn.drums.t0) : playerNow());
const trainPlaying = () => (trn.drums ? trn.drums.ctx.state === 'running' : isPlaying());
function trainToggle() {
  haptic();
  if (trn.drums) {
    const c = trn.drums.ctx;
    if (c.state === 'running') c.suspend(); else c.resume();
    return;
  }
  if (player.item) togglePlay(); else trainNext();
}
function trainSkip() {
  haptic();
  if (!WEB) { trainReroll(); return; }
  trainDrumsStop();
  trainNext();
}
function trainReroll() {
  haptic();
  trn.fam = -2;  // nouvelle famille tout de suite
  trn.forceFam = true;
}
function trainBarsCycle() {
  trn.bars = trn.bars === 4 ? 2 : trn.bars === 2 ? 8 : 4;
  local.set('trainBars', trn.bars);
  trn.fam = -1;
  trainHud();
  toast(`Nouvelles rimes toutes les ${trn.bars} mesures`);
}
function trainTap() {
  haptic();
  const now = performance.now() / 1000;
  const t = trainTime();
  if (trn.taps.length && now - trn.taps[trn.taps.length - 1].w > 2.5) trn.taps = [];
  trn.taps.push({ w: now, t });
  const b = $('#trTap');
  b?.classList.remove('hit');
  void b?.offsetWidth;
  b?.classList.add('hit');
  const bpm = trainTapBpm(trn.taps.map((x) => x.w));
  if (!bpm) { if (b) b.lastChild.textContent = trn.taps.length < 3 ? `Encore ${3 - trn.taps.length}…` : 'Régulier !'; return; }
  const keep = trn.data;
  trn.bpm = bpm;
  trn.bpmSrc = 'tapé par toi';
  // ta dernière tape tombe sur un temps
  const per = 60 / trainPace(bpm);
  trn.offset = ((t % per) + per) % per;
  trn.fam = trainClock(trainTime(), { bpm: trn.bpm, offset: trn.offset, bars: trn.bars }).fam;
  trn.data = keep;
  if (b) b.lastChild.textContent = 'Tape le tempo';
  trainHud();
}
function trainNudge(d) {
  haptic();
  trainSetBpm(Math.round(trn.bpm) + d, 'réglé à la main');
  trn.fam = trainClock(trainTime(), { bpm: trn.bpm, offset: trn.offset, bars: trn.bars }).fam;
}
function trainPinWord(w) {
  haptic();
  trn.pin = w;
  trn.forceFam = true;
}
async function trainFull() {
  const st = $('#trainStage');
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await st.requestFullscreen({ navigationUI: 'hide' });
  } catch { toast('Plein écran refusé par le navigateur'); }
}
async function trainWake() {
  if (!trn.on || trn.wake || !navigator.wakeLock || document.hidden) return;
  try { trn.wake = await navigator.wakeLock.request('screen'); trn.wake.addEventListener('release', () => { trn.wake = null; }); } catch { /* refusé */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) trainWake(); });

function trainStatus(msg, ms = 0) {
  const s = $('#trStatus');
  if (!s) return;
  clearTimeout(trainStatus.t);
  s.hidden = !msg;
  if (msg) s.textContent = msg;
  if (msg && ms) trainStatus.t = setTimeout(() => { s.hidden = true; }, ms);
}
function trainHud() {
  if (!$('#trainStage')) return;
  $('#trTheme').textContent = trainThemeLabel();
  $('#trTitle').textContent = trn.drums ? 'Boucle batterie Melofinds' : trn.cur ? displayTitle(trn.cur.title) : '…';
  $('#trBpm').textContent = `${Math.round(trn.bpm)} BPM`;
  const half = trainPace(trn.bpm) !== trn.bpm;
  $('#trBpmSub').textContent = [half ? 'en demi-temps' : '', trn.bpmSrc].filter(Boolean).join(' · ');
  $('#trBars').lastChild.textContent = `${trn.bars} mesures`;
}

// Une famille : le mot de départ, ses rimes qui tombent une à une, et la silhouette
function trainSplit(w, syll) {
  const i = rimeTailStart(w, Math.min(3, Math.max(1, syll)));
  return [w.slice(0, i), w.slice(i)];
}
const TRAIN_SLOTS = [[17, 24], [83, 24], [11, 50], [89, 50], [19, 75], [81, 75], [36, 15], [64, 84], [64, 15], [36, 84]];
function trainFamily(fam) {
  trn.fam = fam;
  trn.forceFam = false;
  const n = trainN();
  const avoid = new Set(trn.avoid);
  let d = null;
  if (trn.pin) {
    const fam2 = rimeFamily(trn.pin, { n, rnd: Math.random, avoid });
    if (fam2.length >= 3) d = { w: trn.pin, icon: rimeIconOf(trn.pin), family: fam2 };
    trn.pin = null;
  }
  d ||= rimeAnchor({ n, rnd: Math.random, avoid });
  trn.avoid.push(d.w, ...d.family.map((x) => x.w));
  if (trn.avoid.length > 500) trn.avoid.splice(0, trn.avoid.length - 500);
  trn.data = d;
  trn.shown = 0;
  trn.slots = TRAIN_SLOTS.slice(0, Math.max(n, 8)).sort(() => Math.random() - 0.5);
  const anchor = $('#trAnchor');
  const best = d.family.reduce((m, x) => Math.max(m, x.multi), 1);
  const [a, b] = trainSplit(d.w, Math.min(2, best));
  anchor.replaceChildren(h('span', { class: 'tr-a-in' }, a, h('em', {}, b)));
  anchor.classList.toggle('long', d.w.length > 9);
  anchor.classList.remove('slam');
  void anchor.offsetWidth;
  anchor.classList.add('slam');
  const words = $('#trWords');
  for (const el of [...words.children]) {
    el.classList.add('out');
    setTimeout(() => el.remove(), 700);
  }
  const fl = $('#trFlash');
  fl.classList.remove('go');
  void fl.offsetWidth;
  fl.classList.add('go');
  trainSil(d.icon);
}
function trainReveal(i, burst = 0) {
  const r = trn.data?.family[i];
  if (!r) return;
  const [a, b] = trainSplit(r.w, r.multi);
  const el = h('button', { type: 'button', class: `tr-w${r.multi >= 2 ? ' multi' : ''}${r.phrase ? ' phr' : ''}`, title: 'Faire rimer sur ce mot', onclick: () => trainPinWord(r.w) },
    a, h('em', {}, b), r.multi >= 2 ? h('sup', {}, `×${r.multi}`) : null);
  if (!trainMobile()) {
    const [x, y] = trn.slots[i % trn.slots.length];
    el.style.left = `${x + (Math.random() * 4 - 2)}%`;
    el.style.top = `${y + (Math.random() * 4 - 2)}%`;
    el.style.setProperty('--dx', `${(50 - x) * 0.6}px`);
    el.style.setProperty('--dy', `${(46 - y) * 0.6}px`);
    el.style.setProperty('--rot', `${(Math.random() * 6 - 3).toFixed(1)}deg`);
  }
  if (burst) el.style.animationDelay = `${burst * 90}ms`;
  $('#trWords').append(el);
  if (r.icon) trainSil(r.icon);
}
function trainSil(name) {
  const box = $('#trSil');
  if (!box || !name || trn.silName === name) return;
  trn.silName = name;
  for (const old of [...box.children]) { old.classList.add('out'); setTimeout(() => old.remove(), 1200); }
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.innerHTML = rimeIconSvg(name);
  for (const p of svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')) p.setAttribute('pathLength', '1');
  box.append(svg);
}

function trainTick() {
  trn.raf = requestAnimationFrame(trainTick);
  const st = $('#trainStage');
  if (!st || !trn.on) return;
  const t = trainTime();
  const c = trainClock(t, { bpm: trn.bpm, offset: trn.offset, bars: trn.bars });
  if (trn.forceFam || c.fam !== trn.fam || !trn.data) {
    const forced = trn.forceFam;
    trainFamily(c.fam);
    if (forced) trn.base = c.inFam; else trn.base = 0;
  }
  const every = Math.max(1, Math.floor(c.famLen / (trainN() + 1)));
  const want = Math.min(trn.data.family.length, Math.floor(Math.max(0, c.inFam - (trn.base || 0)) / every) + (trn.base ? 1 : 0));
  let burst = 0;
  while (trn.shown < want) trainReveal(trn.shown++, burst++);
  const playing = trainPlaying();
  st.style.setProperty('--pulse', playing ? ((1 - c.frac) ** 3).toFixed(3) : '0');
  st.style.setProperty('--prog', (c.inFam / c.famLen).toFixed(4));
  if (c.beatIn !== trn.lastBeat) {
    trn.lastBeat = c.beatIn;
    $$('#trDots i').forEach((d, i) => d.classList.toggle('on', i === c.beatIn && playing));
    if (playing && c.beatIn === 0) { st.classList.remove('down'); void st.offsetWidth; st.classList.add('down'); }
  }
  if (playing !== trn.lastPlaying) {
    trn.lastPlaying = playing;
    $('#trPlay').replaceChildren(icon(playing ? 'pause' : 'play'));
    st.classList.toggle('paused', !playing);
  }
  if (!trn.drums && WEB) {
    $('#trTapPlay').hidden = player.status !== 'tap';
    if (trn.cap && playing && t > trn.cap) trainNext();
    if (player.status === 'blocked' && trn.cur) {
      if (!trn.skipT) { trn.skipT = performance.now(); trainStatus('Cette instru ne se lit pas ici : je passe à la suivante…', 2500); }
      else if (performance.now() - trn.skipT > 2500) { trn.skipT = 0; trainNext(); }
    }
  }
}

function trainStageEl() {
  let st = $('#trainStage');
  if (st) return st;
  const btn = (attrs, ...kids) => h('button', { type: 'button', ...attrs }, ...kids);
  st = h('div', { id: 'trainStage', class: 'tr-stage', hidden: true, role: 'dialog', 'aria-label': 'Mode Train' },
    h('div', { class: 'tr-bg' }), h('div', { class: 'tr-sil', id: 'trSil', 'aria-hidden': 'true' }),
    h('div', { class: 'tr-grain' }), h('div', { class: 'tr-vig' }), h('div', { class: 'tr-flash', id: 'trFlash' }),
    h('div', { class: 'tr-top' },
      h('div', { class: 'tr-brand' }, h('b', {}, 'TRAIN'), h('span', { id: 'trTheme' })),
      h('div', { class: 'tr-now' },
        h('span', { class: 'tr-title', id: 'trTitle' }),
        h('span', { class: 'tr-bpm' },
          btn({ class: 'tr-nudge', 'aria-label': 'Tempo -1', onclick: () => trainNudge(-1) }, '−'),
          h('b', { id: 'trBpm' }),
          btn({ class: 'tr-nudge', 'aria-label': 'Tempo +1', onclick: () => trainNudge(1) }, '+'),
          h('small', { id: 'trBpmSub' }))),
      btn({ class: 'tr-x', 'aria-label': 'Quitter le train', onclick: trainStop }, icon('x'))),
    h('div', { class: 'tr-center' }, h('div', { class: 'tr-anchor', id: 'trAnchor' }), h('div', { class: 'tr-words', id: 'trWords' })),
    h('div', { class: 'tr-status', id: 'trStatus', hidden: true }),
    btn({ class: 'tr-tapplay', id: 'trTapPlay', hidden: true, onclick: () => togglePlay() }, icon('play'), h('span', {}, 'Touche pour lancer le son')),
    h('div', { class: 'tr-bottom' },
      h('div', { class: 'tr-meter' }, h('div', { class: 'tr-dots', id: 'trDots' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'tr-prog' }, h('i'))),
      h('div', { class: 'tr-ctrl' },
        btn({ class: 'tr-b', id: 'trTap', onclick: trainTap, title: 'Tape au moins 3 fois sur le temps (touche T)' }, icon('clock'), h('span', {}, 'Tape le tempo')),
        btn({ class: 'tr-b', onclick: trainReroll, title: 'Autres rimes (touche R)' }, icon('loop'), h('span', {}, 'Autres rimes')),
        btn({ class: 'tr-big', id: 'trPlay', onclick: trainToggle, 'aria-label': 'Lecture / pause' }, icon('pause')),
        btn({ class: 'tr-b', onclick: trainSkip, title: WEB ? 'Instru suivante (flèche droite)' : 'Nouvelles rimes' }, icon('arrow'), h('span', {}, WEB ? 'Instru suivante' : 'Suivant')),
        btn({ class: 'tr-b', id: 'trBars', onclick: trainBarsCycle, title: 'Changer de rimes toutes les 2, 4 ou 8 mesures' }, icon('spark'), h('span', {}, '')),
        trainMobile() ? null : btn({ class: 'tr-b', onclick: trainFull, title: 'Plein écran (touche F)' }, icon('ext'), h('span', {}, 'Plein écran')))));
  document.body.append(st);
  return st;
}
window.addEventListener('keydown', (e) => {
  if (!trn.on || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const k = e.key.toLowerCase();
  const act = { ' ': trainToggle, arrowright: trainSkip, t: trainTap, r: trainReroll, f: trainMobile() ? null : trainFull, escape: document.fullscreenElement ? null : trainStop, arrowup: () => trainNudge(1), arrowdown: () => trainNudge(-1) }[k];
  if (!act) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat || k.startsWith('arrow')) act();
}, true);

function trainStart() {
  const st = trainStageEl();
  st.classList.toggle('m', trainMobile());
  trn.on = true;
  trn.fam = -1;
  trn.data = null;
  trn.silName = '';
  trn.lastPlaying = null;
  st.hidden = false;
  document.body.classList.add('tr-on');
  trainSetBpm(trainDefaultBpm(trn.theme), WEB ? 'estimé · tape le tempo' : 'boucle batterie');
  trainHud();
  cancelAnimationFrame(trn.raf);
  trn.raf = requestAnimationFrame(trainTick);
  trainWake();
  if (trainMobile() && st.requestFullscreen) st.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  if (WEB) { trn.queue = trn.queue.filter((v) => !trn.seen.has(v.id)); trainNext(); } else trainDrumsStart();
}
function trainStop() {
  trn.on = false;
  cancelAnimationFrame(trn.raf);
  trainDrumsStop();
  if (trn.cur && player.item && player.vid === trn.cur.id) stopPlayer();
  trn.cur = null;
  try { trn.wake?.release(); } catch { /* rien */ }
  trn.wake = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const st = $('#trainStage');
  if (st) st.hidden = true;
  document.body.classList.remove('tr-on');
  $('#trWords')?.replaceChildren();
  $('#trSil')?.replaceChildren();
}

// Page Train : réglages + aperçu animé des rimes
function renderTrain() {
  const box = $('#trainSetup');
  if (!box) return;
  if (!box.dataset.ready) {
    box.dataset.ready = '1';
    const chips = h('div', { class: 'tr-chips', role: 'radiogroup', 'aria-label': 'Thème des instrus' });
    const custom = h('input', { type: 'text', class: 'tr-custom', placeholder: 'Ou un rappeur, une vibe… (Ninho, trap triste)', 'aria-label': 'Thème libre', value: trn.custom, maxlength: '60' });
    const paint = () => $$('.chip', chips).forEach((c) => c.classList.toggle('on', c.dataset.id === trn.theme));
    for (const t of TRAIN_THEMES) {
      chips.append(h('button', { type: 'button', class: 'chip', 'data-id': t.id, onclick: () => { trn.theme = t.id; local.set('trainTheme', t.id); trn.queue = []; paint(); } }, t.label));
    }
    custom.addEventListener('input', () => {
      trn.custom = custom.value.trim();
      local.set('trainCustom', trn.custom);
      trn.queue = [];
      trn.theme = trn.custom ? 'custom' : 'hasard';
      local.set('trainTheme', trn.theme);
      paint();
    });
    const seg = (label, opts, get, set) => h('div', { class: 'tr-opt' }, h('span', {}, label),
      h('div', { class: 'tr-seg' }, ...opts.map(([v, txt]) => {
        const b = h('button', { type: 'button', class: get() === v ? 'on' : null, onclick: () => { set(v); $$('button', b.parentNode).forEach((x) => x.classList.toggle('on', x === b)); } }, txt);
        return b;
      })));
    box.append(
      h('div', { class: 'tr-hero' },
        h('p', { class: 'tr-kicker' }, 'Mode entraînement'),
        h('h1', {}, 'Train'),
        h('p', { class: 'tr-lead' }, WEB
          ? 'Des instrus au hasard, à la suite, sans fin et sans pub. Tu rappes, et l’écran te souffle des rimes qui tombent sur le tempo de la prod.'
          : 'Tu rappes, et l’écran te souffle des rimes qui tombent sur le tempo. Ici le train roule sur une boucle batterie ; les instrus YouTube au hasard sont dans l’appli et sur le site.'),
        h('div', { class: 'tr-preview', id: 'trPreview', 'aria-live': 'off' })),
      WEB ? h('div', { class: 'tr-card' }, h('h2', {}, 'Le thème des instrus'), chips, custom) : null,
      h('div', { class: 'tr-card' }, h('h2', {}, 'Le rythme'),
        seg('Nouvelles rimes toutes les', [[8, '8 mesures'], [4, '4 mesures'], [2, '2 mesures']], () => trn.bars, (v) => { trn.bars = v; local.set('trainBars', v); }),
        WEB ? seg('Chaque instru', [[0, 'En entier'], [120, '2 min'], [60, '1 min']], () => trn.cap, (v) => { trn.cap = v; local.set('trainCap', v); }) : null),
      h('button', { type: 'button', class: 'go tr-go', onclick: trainStart }, h('span', {}, 'Monter dans le train'), icon('arrow')),
      h('p', { class: 'tr-how' },
        `Les rimes viennent d’un lexique de ${rimeLexicon().list.length.toLocaleString('fr-FR')} mots et expressions avec leur prononciation : rimes riches, assonances et rimes à plusieurs syllabes (×2, ×3). `,
        'Le tempo est lu dans le titre de la prod ; sinon tape-le (touche T). Touche un mot pour faire rimer la suite dessus. ',
        trainMobile() ? 'L’écran reste allumé pendant le train.' : 'Raccourcis : Espace pause, → instru suivante, R autres rimes, F plein écran.'),
      h('p', { class: 'tr-credit' }, 'Prononciations : Wiktionnaire (CC BY-SA 4.0) via @langle/fr · silhouettes : Lucide (ISC)'));
    paint();
  }
  trainPreview();
}
function trainPreview() {
  clearInterval(trn.prevTimer);
  const p = $('#trPreview');
  if (!p) return;
  const show = () => {
    if (!$('#view-train')?.classList.contains('active') || trn.on) { clearInterval(trn.prevTimer); return; }
    const d = rimeAnchor({ n: 5, rnd: Math.random });
    const [a, b] = trainSplit(d.w, Math.min(2, d.family.reduce((m, x) => Math.max(m, x.multi), 1)));
    p.replaceChildren(...[
      d.icon ? h('span', { class: 'tr-p-sil', 'aria-hidden': 'true' }) : null,
      h('b', {}, a, h('em', {}, b)),
      h('span', { class: 'tr-p-list' }, ...d.family.map((r, i) => {
        const [x, y] = trainSplit(r.w, r.multi);
        return h('span', { style: `animation-delay:${0.35 + i * 0.22}s` }, x, h('em', {}, y));
      }))].filter(Boolean));
    if (d.icon) {
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.innerHTML = rimeIconSvg(d.icon);
      for (const q of svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')) q.setAttribute('pathLength', '1');
      p.firstChild.append(svg);
    }
  };
  show();
  trn.prevTimer = setInterval(show, 3600);
}

applyDevice();
syncLoopUi();
syncBpmPill();
syncVerifiedPill();
restoreSession();
renderHistory();
renderSavedProds();
renderSavedSearches();
updateDots();
setSeg('prods');
showView(location.hash.slice(1) || local.get('view', 'search'));
// « ?q=… » (Melofinds PC, liens) : la recherche ou le lien de prod se lance à l'ouverture
{
  const q0 = String(new URLSearchParams(location.search).get('q') || '').trim().slice(0, 400);
  if (q0) {
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* rien */ }
    promptEl.value = q0;
    showView('search');
    setTimeout(startSearch, 300);
  }
}
setupTarget();
persist.init();
promoInit();
appInit();
m3Init();
window.claude?.use?.('sample').then((s) => { sampleFn = s || null; }).catch(() => {});
})();
