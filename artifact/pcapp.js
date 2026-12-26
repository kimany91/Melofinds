// ===== Melofinds PC en 3D : le logiciel entier passe par la machine. Tes projets sont lus sur le disque
// (sans internet), et FLmake, Appareils et Réglages sont des pages de la machine. Le logiciel répond par
// le pont : pc/mf_app.py (« lib… », « app… »). Rien de tout ça n'existe sur le site ou le téléphone.

const APP_VIEWS = ['flmake', 'devices', 'settings'];
const pcApp = () => { const b = pcBridge(); return b?.app ? b : null; };
const appSt = { d: null, sig: '', busy: false, tm: 0 };

function appInit() {
  if (!pcApp()) return;
  for (const v of APP_VIEWS) $(`#view-${v}`).hidden = false;
  document.body.classList.add('pc-app');
  m3.mac?.sync?.().catch(() => { /* la machine garde ses postes */ });
  if (appSt.tm) return;
  appSt.tm = setInterval(() => { if (document.visibilityState === 'visible' && appOpen()) appLoad(); }, 3000);
  appLoad(); askPcLib(true);
}
const appOpen = () => APP_VIEWS.find((v) => $(`#view-${v}`).classList.contains('active')) || ($('#view-pc').classList.contains('active') ? 'pc' : '');
function appTake(d) {
  if (!d || typeof d !== 'object') return;
  appSt.d = d; const sig = JSON.stringify([d, appOpen()]);
  if (sig === appSt.sig) return; appSt.sig = sig;
  const v = appOpen(); if (v === 'pc') renderPcView(); else if (v) renderApp(v);
}
async function appLoad() {
  if (appSt.busy) return; appSt.busy = true;
  try { appTake(await pcApp().call('app.get')); } catch { /* prochain passage */ } finally { appSt.busy = false; }
}
// une action du logiciel : il répond avec un message et son nouvel état
async function appDo(what, args = {}) {
  try { const r = await pcApp().call('app.do', { ...args, do: what }); if (r?.msg) toast(r.msg); appTake(r?.state); } catch (e) { toast(String(e?.message || e)); }
}
const appSet = (k, v) => pcApp().call('app.set', { k, v }).then(appTake).catch((e) => { toast(String(e?.message || e)); appSt.sig = ''; appLoad(); });

const appBtn = (txt, run, cls = 'ghost') => h('button', { type: 'button', class: cls, onclick: run }, txt);
const appCard = (title, sub, btns = [], o = {}) => h('div', { class: 'app-card' },
  h('div', { class: 'app-txt' }, h('b', {}, title), sub ? h('span', {}, sub) : null, o.path ? h('code', { title: o.path }, o.path) : null, o.state ? h('em', { class: o.ok ? 'ok' : 'ko' }, o.state) : null),
  btns.length ? h('div', { class: 'app-btns' }, btns) : null);
const appOnline = (d) => appCard(d.online ? 'En ligne' : d.wants ? 'Reconnexion…' : 'Hors ligne',
  d.online ? 'Prêt à recevoir les prods de tes appareils.' : d.wants ? 'Melofinds se remet en ligne tout seul.' : 'Les prods envoyées t’attendent : elles arrivent dès que tu remets en ligne.',
  [appBtn(d.online || d.wants ? 'Mettre hors ligne' : 'Mettre en ligne', () => appDo('online'), d.online || d.wants ? 'ghost' : 'primary')]);

function renderApp(v) {
  const box = $(`#app-${v}`), d = appSt.d; if (!box) return;
  if (!d) { box.replaceChildren(h('p', { class: 'muted' }, 'Lecture des réglages…')); appLoad(); return; }
  const fl = d.fl || {}, folder = appCard('Dossier des projets', 'Chaque prod y arrive dans son propre dossier, avec son projet FL.', [appBtn('Changer…', () => appDo('folder.pick')), appBtn('Ouvrir', () => appDo('folder.open'))], { path: fl.dossier });
  if (v === 'flmake') box.replaceChildren(
    setRow('Activer FLmake', 'Pour chaque prod reçue, un projet FL à son nom, dans son dossier.', !!fl.on, (x) => appSet('fl.on', x)),
    setRow('Ouvrir FL Studio tout seul', 'Dès que la prod arrive.', !!fl.open, (x) => appSet('fl.open', x)),
    appCard('Ton preset de voix', 'Le projet FL qui sert de modèle.', [appBtn('Choisir…', () => appDo('tpl.pick'), fl.tpl_ok ? 'ghost' : 'primary'), appBtn('Comment le créer ?', () => appDo('tpl.help'))], { path: fl.template, state: fl.tpl_msg, ok: fl.tpl_ok }),
    folder,
    appCard('FL Studio', '', [appBtn('Choisir…', () => appDo('fl.pick'))], { path: fl.exe, state: fl.exe ? '' : 'Introuvable : choisis FL64.exe' }),
    appCard('Clé de Graillon automatique', '', [appBtn('Installer le script', () => appDo('script.install')), appBtn('Comment l’activer ?', () => appDo('script.help'))], { state: fl.script_msg, ok: fl.script_ok }),
    appCard('Tester', 'Choisis une prod : son projet FL est créé, puis ouvert.', [appBtn('Tester avec une prod…', () => appDo('fl.test'))]));
  if (v === 'devices') box.replaceChildren(
    h('div', { class: 'app-add' }, appBtn('Ajouter un appareil', () => appDo('dev.add'), 'primary')),
    ...((d.devices || []).length ? d.devices.map((x) => appCard(x.name || 'Appareil', [x.ua, x.seen ? `vu ${fmtAgo(x.seen * 1000)}` : 'jamais vu'].filter(Boolean).join(' · '), [appBtn('Renommer', () => appRename(x)), appBtn('Retirer', () => appRemove(x))]))
      : [h('p', { class: 'muted' }, 'Aucun appareil. Ajoute ton téléphone avec le QR code.')]));
  if (v === 'settings') box.replaceChildren(
    appOnline(d), folder,
    setRow('Mode 3D', 'Coupé : Melofinds revient à son menu classique, à gauche.', m3.on, (x) => { m3Set(x); }),
    setRow('Écouter et gérer depuis ton téléphone', 'Ta liste de projets et des copies d’écoute passent par ntfy.sh.', !!d.set?.remote, (x) => appSet('remote', x)),
    setRow('Clé et BPM automatiques', 'La prod est analysée quand sa clé ou son BPM manquent.', !!d.set?.tunebat_analyzer, (x) => appSet('tunebat_analyzer', x)),
    setRow('Analyser sur ce PC', 'Rapide et invisible. Coupé : par tunebat.com.', !!d.set?.analyse_locale, (x) => appSet('analyse_locale', x)),
    appCard('Tunebat bloque ?', 'Fais la vérification « je ne suis pas un robot » une fois.', [appBtn('Vérifier Tunebat', () => appDo('tunebat'))]),
    appCard('Compte YouTube', 'Seulement si YouTube bloque les téléchargements.', [appBtn(d.youtube ? 'Déconnecter' : 'Connecter YouTube', () => appDo('youtube'))], { state: d.youtube ? 'Compte relié' : '', ok: true }),
    appCard('Mises à jour', `Version ${d.version}. Vérifiée toute seule chaque jour.`, [appBtn('Vérifier maintenant', () => appDo('update'))]),
    appCard('Programme', '', [appBtn('Ouvrir le dossier', () => appDo('base.open')), appBtn('Journal', () => appDo('log'))], { path: d.base }));
}
function appRename(x) {
  const inp = h('input', { type: 'text', class: 'pc-input', value: x.name || '', maxlength: 40, 'aria-label': 'Nom de l’appareil' });
  const ok = () => { const n = inp.value.trim(); if (!n) return; closeDrawer(); appDo('dev.rename', { id: x.id, name: n }); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
  openDrawer('Renommer l’appareil', [inp, h('div', { class: 'actions' }, appBtn('Renommer', ok, 'primary'))]);
  setTimeout(() => { inp.focus(); inp.select(); }, 80);
}
function appRemove(x) {
  openDrawer('Retirer l’appareil', [h('p', { style: 'margin:0' }, `Retirer « ${x.name || 'Appareil'} » ? Il ne pourra plus envoyer de prods à ce PC.`),
    h('div', { class: 'actions' }, appBtn('Retirer', () => { closeDrawer(); appDo('dev.remove', { id: x.id }); }, 'primary'), appBtn('Annuler', closeDrawer))]);
}
// les prods arrivées sur le PC (de tous les appareils), dans « File d'attente »
function appHist() {
  const d = appSt.d; if (!pcApp() || !d?.hist?.length) return null;
  return h('div', { class: 'pcq-sec' }, h('h4', {}, 'Arrivées sur ce PC'), h('div', { class: 'pc-list' }, d.hist.map((x) => h('div', { class: `pc-row ${x.ok ? 'done' : 'error'}` },
    h('span', { class: 'pc-ico' }, icon(x.ok ? 'check' : 'x')), h('span', { class: 'pc-row-main' }, h('b', {}, x.ok ? pcName(x.t) : x.t), h('span', {}, [x.err, x.fl ? 'projet FL ✓' : '', x.at ? fmtAgo(x.at * 1000) : ''].filter(Boolean).join(' · ')))))));
}
// tes projets, lus sur le disque
async function appLib() {
  const lib = sanitizeLib(await pcApp().call('lib')); if (!lib) return;
  const sig = (x) => JSON.stringify([x?.projects, x?.palette]), same = sig(lib) === sig(pcLib.data);
  pcLib.data = lib; pcLib.cmds = pcLib.cmds.filter((c) => c.at > lib.at * 1000 + 2000); savePcLib();
  if (!same) { renderPcView(); m3.mac?.fresh?.(); if (m3.on && m3.at === 'sounds') m3SoundsHead(); }
}
async function appCmd(msg, label) {
  try { await pcApp().call('lib.cmd', msg); if (msg.cmd !== 'fav') toast(label.replace(/ envoy.*$/, ' : c’est fait')); } catch (e) { toast(String(e?.message || e)); }
  await appLib().catch(() => {});
}
const appOpenFl = (p) => pcApp().call('lib.open', { p: p.p }).then((r) => toast(r?.msg || 'Ouverture dans FL Studio…')).catch((e) => toast(String(e?.message || e)));
