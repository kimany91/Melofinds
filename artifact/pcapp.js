// ===== Melofinds PC en 3D : le logiciel entier passe par la machine. Tes projets sont lus sur le disque
// (sans internet), et FLmake, Appareils et Réglages sont des pages de la machine. Le logiciel répond par
// le pont : pc/mf_app.py (« lib… », « app… »). Rien de tout ça n'existe sur le site ou le téléphone.

const APP_VIEWS = ['flmake', 'devices', 'settings'];
const pcApp = () => { const b = pcBridge(); return b?.app ? b : null; };
const appSt = { d: null, sig: '', busy: false, tm: 0, sheet: null };

function appInit() {
  if (!pcApp()) return;
  for (const v of APP_VIEWS) $(`#view-${v}`).hidden = false;
  document.body.classList.add('pc-app');
  m3.mac?.sync?.().catch(() => { /* la machine garde ses postes */ });
  if (appSt.tm) return;
  let n = 0;  // pendant un téléchargement : chaque seconde
  appSt.tm = setInterval(() => { if (document.visibilityState === 'visible' && appOpen() && (++n % 3 === 0 || (appSt.d?.dl && appOpen() === 'pc'))) appLoad(); }, 1000);
  appLoad(); askPcLib(true); appDesk();
}
const appOpen = () => APP_VIEWS.find((v) => $(`#view-${v}`).classList.contains('active')) || ($('#view-pc').classList.contains('active') ? 'pc' : '');
function appTake(d) {
  if (!d || typeof d !== 'object') return;
  appSt.d = d; appDlPaint(); const sig = JSON.stringify([{ ...d, dl: d.dl && { ...d.dl, pct: 0, stage: 0 } }, appOpen()]);
  if (sig === appSt.sig) return; appSt.sig = sig;
  if (d.hist?.[0]?.ok && d.hist[0].at !== appSt.last) { if (appSt.last) askPcLib(true); appSt.last = d.hist[0].at; }  // une prod vient d'arriver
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
    ...((d.devices || []).length ? d.devices.map((x) => appCard(x.name || 'Appareil', [x.ua, x.seen ? `vu ${fmtAgo(x.seen * 1000)}` : 'jamais vu', x.added ? `ajouté le ${new Date(x.added * 1000).toLocaleDateString('fr-FR')}` : ''].filter(Boolean).join(' · '), [appBtn('Renommer', () => appRename(x)), appBtn('Retirer', () => appRemove(x))]))
      : [h('p', { class: 'muted' }, 'Aucun appareil. Ajoute ton téléphone avec le QR code.')]));
  if (v === 'settings') box.replaceChildren(
    appOnline(d), folder,
    setRow('Mode 3D', 'Coupé : Melofinds revient à son menu classique, à gauche.', m3.on, (x) => { m3Set(x); }),
    sfxRow(),
    appCard('Plein écran', 'Ou la touche F11, partout dans Melofinds.', [appBtn('Activer / quitter', appFull)]),
    setRow('Écouter et gérer depuis ton téléphone', 'Ta liste de projets et des copies d’écoute passent par ntfy.sh.', !!d.set?.remote, (x) => appSet('remote', x)),
    setRow('Clé et BPM automatiques', 'La prod est analysée quand sa clé ou son BPM manquent.', !!d.set?.tunebat_analyzer, (x) => appSet('tunebat_analyzer', x)),
    setRow('Analyser sur ce PC', 'Rapide et invisible. Coupé : par tunebat.com.', !!d.set?.analyse_locale, (x) => appSet('analyse_locale', x)),
    appCard('Tunebat bloque ?', 'Fais la vérification « je ne suis pas un robot » une fois.', [appBtn('Vérifier Tunebat', () => appDo('tunebat'))]),
    appCard('Compte YouTube', 'Seulement si YouTube bloque les téléchargements.', [appBtn(d.youtube ? 'Déconnecter' : 'Connecter YouTube', () => appDo('youtube'))], { state: d.youtube ? 'Compte relié' : '', ok: true }),
    appCard('Mises à jour', `Version ${d.version}. Vérifiée toute seule chaque jour.`, [appBtn('Vérifier maintenant', () => appDo('update'))]),
    appCard('Programme', '', [appBtn('Ouvrir le dossier', () => appDo('base.open')), appBtn('Journal', () => appDo('log')), appBtn('Désinstaller…', appUninstall)], { path: d.base }));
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
function appUninstall() {
  openDrawer('Désinstaller Melofinds PC', [h('p', { style: 'margin:0' }, 'Enlever Melofinds de ce PC ? Tes projets et tes sons restent dans leur dossier.'),
    h('div', { class: 'actions' }, appBtn('Désinstaller', () => { closeDrawer(); appDo('uninstall'); }, 'primary'), appBtn('Annuler', closeDrawer))]);
}

// ---------- File d'attente : ce qui arrive, ce qui attend, ce qui est arrivé (de tous les appareils)
function appDl() {
  const x = appSt.d?.dl; if (!x) return null;
  if (x.inbox) return appCard('Prod reçue : elle part dans un instant', 'Le programme en ligne finit ce qu’il fait (une fenêtre YouTube ou Tunebat attend peut-être ta validation), puis la télécharge.');
  return h('div', { class: 'pcq-cur', id: 'appDl' }, h('span', { class: 'pcq-k' }, x.queue ? `Téléchargement · +${x.queue} en attente` : 'Téléchargement'), h('b', {}, displayTitle(x.t)),
    h('span', { class: 'app-stage' }, x.stage, x.pct == null ? '' : ` ${x.pct} %`), h('span', { class: `pcq-bar${x.pct == null ? '' : ' fix'}` }, h('i', x.pct == null ? {} : { style: `width:${x.pct}%` })));
}
function appDlPaint() {  // le pourcentage avance sans redessiner la page
  const el = $('#appDl'), x = appSt.d?.dl; if (!el || !x || x.inbox) return;
  $('.app-stage', el).textContent = `${x.stage}${x.pct == null ? '' : ` ${x.pct} %`}`; $('.pcq-bar', el).classList.toggle('fix', x.pct != null); $('.pcq-bar i', el).style.width = x.pct == null ? '' : `${x.pct}%`;
}
function appWait(mine) {
  const has = new Set(mine.map(([, q]) => q.t)), l = (appSt.d?.dl?.wait || []).filter((t) => !has.has(t)); if (!l.length) return null;
  return h('div', { class: 'pcq-sec' }, h('h4', {}, `${mine.length ? 'Envoyées par tes autres appareils' : 'En attente'} · ${l.length}`), h('div', { class: 'pc-list' }, l.map((t, n) => h('div', { class: 'pc-row' }, h('span', { class: 'pcq-n' }, String(n + 1)), h('span', { class: 'pc-row-main' }, h('b', {}, displayTitle(t)))))));
}
function appHist() {
  const d = appSt.d; if (!pcApp() || !d?.hist?.length) return null;
  const row = (x) => [h('span', { class: 'pc-ico' }, icon(x.ok ? 'check' : 'x')), h('span', { class: 'pc-row-main' }, h('b', {}, x.ok ? pcName(x.t) : x.t), h('span', {}, [x.err, x.fl ? 'projet FL ✓' : '', x.at ? fmtAgo(x.at * 1000) : ''].filter(Boolean).join(' · ')))];
  return h('div', { class: 'pcq-sec' }, h('h4', {}, 'Arrivées sur ce PC'), h('div', { class: 'pc-list' }, d.hist.map((x) => h('div', { class: `pc-row ${x.ok ? 'done' : 'error'}` },
    x.ok ? row(x) : h('button', { type: 'button', class: 'pc-row-open', onclick: () => appErr(x) }, row(x)), x.ok ? null : appBtn('Que faire ?', () => appErr(x), 'ghost sm')))));
}
function appErr(x) {
  openDrawer('Erreur de téléchargement', [h('b', {}, x.t), h('p', { style: 'margin:0' }, x.help), h('p', { class: 'app-err' }, x.err),
    h('div', { class: 'actions' }, appBtn('Ouvrir le journal', () => appDo('log')), appBtn('Fermer', closeDrawer, 'primary'))]);
}

// ---------- Mes projets : tout ce que fait la page 2D du logiciel
const appMsg = (e) => { const t = String(e?.message || e); return /(commande|action) inconnue/.test(t) ? 'Mets Melofinds PC à jour pour ça (Réglages → Vérifier maintenant).' : t; };
const appProj = (id) => pcProjects().find((x) => x.p === id);
const appLibCmd = (args) => pcApp().call('lib.cmd', args);
const appTry = (pr) => pr.catch((e) => toast(appMsg(e)));
const appOpenTxt = (p) => (p.fl ? 'Ouvrir dans FL' : appSt.d?.fl?.template ? 'Créer le projet FL' : 'Ouvrir la prod');
const appDir = (p) => appTry(appLibCmd({ cmd: 'dir', p: p.p }));
const appOpenSound = (f) => { if (pcPlayer.audio) pcStop(); appTry(appLibCmd({ cmd: 'sound', f: f.f })); };
const appFav = (p) => pcCommand({ cmd: 'fav', p: p.p, on: !p.fav }, p.fav ? 'Retiré des favoris' : 'Mis en favori');
function appVideo(p) {
  const v = p.y || pcLocalVideo(p); if (!v) { toast('Pas de vidéo YouTube : ce projet ne vient pas d’une prod envoyée depuis Melofinds'); return; }
  window.open(`https://www.youtube.com/watch?v=${v}`, '_blank', 'noopener'); toast('Vidéo ouverte dans ton navigateur');
}
const appActs = (p) => h('div', { class: 'pcp-acts app' }, appBtn(appOpenTxt(p), () => appOpenFl(p), 'primary'),
  appBtn('Renommer', () => pcRename(p)), appBtn('Clé / BPM', () => appKeyBpm(p)), appBtn('Sons', () => appSounds(p)), appBtn('Dossier', () => appDir(p)));
const appMenu = (p) => [[appOpenTxt(p), () => appOpenFl(p)], ['Renommer…', () => pcRename(p)], ['Clé / BPM (Re-Tunebat)…', () => appKeyBpm(p)], ['Icône et couleur…', () => pcStyle(p)],
  [p.fav ? 'Retirer des favoris' : 'Favori ★', () => appFav(p)], null, ['Écouter les sons (instru, versions)…', () => appSounds(p)], ['Ouvrir le dossier', () => appDir(p)], ['Voir la vidéo YouTube', () => appVideo(p)]];

// tous les sons d'un projet, dans l'ordre des versions
function appSounds(p) {
  const list = h('div', { class: 'app-sounds' }), paint = () => {
    const x = appProj(p.p) || p, fs = x.files || [], a = fs.filter((f) => !f.g), g = fs.filter((f) => f.g);
    list.replaceChildren(...(fs.length ? a.map((f) => pcFileRow(x, f, true)) : [h('p', { class: 'muted' }, 'Aucun son dans ce projet.')]), ...(g.length ? [h('h4', {}, 'Créés par FL · enregistrements, rendus, samples'), ...g.map((f) => pcFileRow(x, f, true))] : [])); pcProgress();
  };
  const nv = (p.files || []).filter((f) => f.v).length;
  openDrawer(pcName(p.t), [h('p', { class: 'muted', style: 'margin:0' }, `${p.files.length} son${p.files.length > 1 ? 's' : ''}${nv ? ` · ${nv} version${nv > 1 ? 's' : ''}, de la plus ancienne à la plus récente` : ''}`), list]);
  list.style.setProperty('--pc', p.c); paint(); appSt.sheet = paint; drawerOnClose = () => { appSt.sheet = null; };
}
// ce que le renommage va faire, écrit pendant que tu tapes
function appPlan(p, inp, err) {
  const out = h('p', { class: 'app-plan' }); let n = 0, tm = 0;
  const run = async () => { const k = ++n; try { const r = await appLibCmd({ cmd: 'plan', p: p.p, t: inp.value }); if (k !== n) return; err.textContent = ''; out.replaceChildren(h('b', {}, r.new), h('span', {}, r.folder ? `Renommé : le dossier et ${r.files} fichier${r.files > 1 ? 's' : ''}` : 'Renommé : le projet')); } catch (e) { if (k === n) { out.replaceChildren(); err.textContent = appMsg(e); } } };
  inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 160); }); run(); return out;
}
// clé et BPM : Tunebat réécoute l'instru, ou tu les écris ; puis appliqués partout
const APP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], APP_FLATS = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
async function appKeyBpm(p) {
  const kb = (what, a = {}) => pcApp().call('lib.kb', { ...a, do: what, p: p.p }), split = (k) => { const [n, m] = String(k || '').split(' '); return [APP_FLATS[n] || n || '', m || '']; };
  let d; try { d = await kb('get'); } catch (e) { toast(appMsg(e)); return; }
  const [n0, m0] = split(d.key), st = { n: n0, m: m0 || 'min', found: false, fl: true, busy: false, k: 0 };
  const info = h('p', { class: 'muted app-info' }, 'Re-Tunebat écoute le fichier de l’instru. S’il bloque sur « je ne suis pas un robot » : « Dans mon navigateur », glisse le fichier, puis écris ici ce qu’il trouve.');
  const err = h('p', { class: 'hint', style: 'color:var(--paid);margin:0' }), name = h('p', { class: 'app-plan' });
  const bpm = h('input', { type: 'text', inputmode: 'numeric', class: 'pc-input', value: d.bpm || '', maxlength: 5, 'aria-label': 'BPM' });
  const val = () => { const b = Math.round(parseFloat(bpm.value.replace(',', '.'))); return { key: st.n ? `${st.n} ${st.m}` : '', bpm: b >= 50 && b <= 220 ? b : 0, found: st.found }; };
  const paint = async () => {
    for (const b of $$('button', notes)) b.classList.toggle('on', b.dataset.n === st.n); for (const b of $$('button', modes)) b.classList.toggle('on', b.dataset.m === st.m);
    const k = ++st.k; try { const r = await kb('name', val()); if (k === st.k) name.replaceChildren(...(r.name ? [h('span', {}, 'Nouveau nom'), h('b', {}, r.name)] : [])); } catch { /* sans aperçu */ }
  };
  const pick = (o) => { Object.assign(st, o, { found: false }); paint(); };
  const notes = h('div', { class: 'app-notes' }, APP_NOTES.map((n) => h('button', { type: 'button', class: 'chip', 'data-n': n, onclick: () => pick({ n }) }, n)));
  const modes = h('div', { class: 'app-notes' }, [['min', 'Mineur'], ['maj', 'Majeur']].map(([m, t]) => h('button', { type: 'button', class: 'chip', 'data-m': m, onclick: () => pick({ m }) }, t)));
  const step = (t, f) => appBtn(t, () => { const v = parseFloat(bpm.value) || d.bpm || 140; bpm.value = Math.max(50, Math.min(220, Math.round(f(v)))); pick({}); });
  bpm.addEventListener('input', () => pick({}));
  const auto = appBtn('Re-Tunebat', async () => {
    if (st.busy) return; if (!d.wav) { err.textContent = 'Pas de .wav d’instru dans ce projet.'; return; }
    st.busy = true; auto.disabled = true; err.textContent = ''; info.textContent = 'Tunebat écoute l’instru… (si une fenêtre demande « je ne suis pas un robot », fais-la puis ferme-la)';
    try { const r = await kb('auto'), [n, m] = split(r.key); if (n) { st.n = n; st.m = m || st.m; } if (r.bpm) bpm.value = Math.round(r.bpm); st.found = true; info.textContent = `Tunebat a trouvé : ${r.key || '?'}, ${r.bpm || '?'} BPM. Vérifie, puis « Appliquer partout ».`; paint(); }
    catch (e) { info.textContent = `Tunebat : ${appMsg(e)}. Essaie « Dans mon navigateur ».`; } st.busy = false; auto.disabled = false;
  }, 'primary');
  const web = appBtn('Dans mon navigateur', async () => { try { const r = await kb('web'); info.textContent = `Tunebat est ouvert dans ton navigateur et le fichier est montré dans l’Explorateur : glisse « ${r.wav || 'l’instru'} » dessus, puis écris ici la clé et le BPM.`; } catch (e) { err.textContent = appMsg(e); } });
  const go = appBtn('Appliquer partout', async () => {
    const v = val(); if (!v.key && !v.bpm) { err.textContent = 'Choisis une clé ou écris un BPM entre 50 et 220.'; return; }
    if (pcPlayer.audio) pcStop(); go.disabled = true; err.textContent = '';
    try { const r = await kb('set', { ...v, fl: st.fl }); closeDrawer(); toast(r.msg); await appLib().catch(() => {}); } catch (e) { err.textContent = appMsg(e); go.disabled = false; }
  }, 'primary');
  openDrawer('Clé et BPM', [h('div', {}, h('b', {}, pcName(p.t)), h('p', { class: 'muted', style: 'margin:4px 0 0' }, `En ce moment : ${d.key || 'clé inconnue'}, ${d.bpm ? `${d.bpm} BPM` : 'BPM inconnu'}${d.found ? ' (trouvés par une analyse)' : ''}`)),
    h('div', { class: 'actions' }, auto, web), info, h('div', { class: 'd-sec' }, h('h4', {}, 'Clé'), notes, modes),
    h('div', { class: 'd-sec' }, h('h4', {}, 'BPM'), h('div', { class: 'app-bpm' }, bpm, step('−', (v) => v - 1), step('+', (v) => v + 1), step('÷2', (v) => v / 2), step('×2', (v) => v * 2))),
    setRow('Ouvrir dans FL et régler Graillon', 'Le tempo du projet FL change aussi. Ferme d’abord ce projet dans FL s’il est ouvert.', true, (x) => { st.fl = x; }),
    name, err, h('div', { class: 'actions' }, go, appBtn('Annuler', closeDrawer))]);
  paint();
}

// ---------- le clic droit : une plaque en 3D, avec les mêmes choix que le logiciel
function ctxClose() { const m = $('#ctx'); if (m && !m.hidden) { m.hidden = true; m.replaceChildren(); m3.pg && m3Paint(); } }
function ctxOpen(x, y, items, title) {
  let m = $('#ctx'); if (!m) { m = h('div', { class: 'ctx', id: 'ctx', role: 'menu', hidden: true }); document.body.append(m); }
  m.remove(); m = h('div', { class: 'ctx', id: 'ctx', role: 'menu' }, title ? h('b', { class: 'ctx-t' }, title) : null,
    items.map((i) => (i ? h('button', { type: 'button', class: 'ctx-item', role: 'menuitem', disabled: !!i[2], onclick: () => { ctxClose(); i[1](); }, onpointerenter: (e) => ctxHot(e.currentTarget) }, i[0]) : h('hr'))));
  document.body.append(m); const r = m.getBoundingClientRect(), W = document.documentElement.clientWidth;
  m.style.left = `${Math.max(10, Math.min(x, W - r.width - 10))}px`; m.style.top = `${Math.max(10, Math.min(y, innerHeight - r.height - 10))}px`; m3.pg && m3Paint(); m3Wake?.(700); sfxPlay('ctx', { x: x / innerWidth, big: true });
}
const ctxHot = (b) => { for (const x of $$('#ctx .ctx-item')) x.classList.toggle('hot', x === b); };
function ctxKey(e) {
  const m = $('#ctx'); if (!m || m.hidden) return false; const l = $$('.ctx-item:not([disabled])', m), i = l.findIndex((x) => x.classList.contains('hot'));
  if (e.key === 'Escape') ctxClose(); else if (e.key === 'ArrowDown') ctxHot(l[(i + 1) % l.length]); else if (e.key === 'ArrowUp') ctxHot(l[(i - 1 + l.length) % l.length]); else if (e.key === 'Enter' && i >= 0) l[i].click(); else return false;
  e.preventDefault(); e.stopPropagation(); return true;
}

// ---------- glisser une carte : elle suit la souris, les autres se poussent, on lâche, c'est rangé
const appDrag = { on: false, el: null, late: false };
function dragDown(e) {
  if (e.button || e.pointerType === 'touch') return; const el = e.target.closest('#pcLibGrid .pcp'); if (!el || e.target.closest('button, a, input, .pcf, .pc-tile')) return;
  const r = el.getBoundingClientRect(); Object.assign(appDrag, { el, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, on: false, moved: false });
}
function dragMove(e) {
  const D = appDrag; if (!D.el) return; if (!e.buttons) { dragUp(); return; }
  if (!D.on) { if (Math.abs(e.clientX - D.x) + Math.abs(e.clientY - D.y) < 10) return; D.on = true; sfxPlay('lift', { x: e.clientX / innerWidth, big: true }); D.el.classList.add('drag'); document.documentElement.classList.add('dragging'); if (m3.on && m3.pg) m3.pg.grab = { el: D.el, dx: D.dx, dy: D.dy }; D.tm = setInterval(dragScroll, 16); }
  const g = m3.pg?.grab; if (g) { g.vx = (g.vx || 0) + (e.clientX - (g.x ?? e.clientX)); g.x = e.clientX; g.y = e.clientY; } D.x = e.clientX; D.y = e.clientY; m3Wake?.(500); dragPlace();
}
function dragPlace() {  // les places de la page, sans les mouvements en cours
  const D = appDrag, grid = $('#pcLibGrid'), b = grid.getBoundingClientRect(), x = D.x - b.left + grid.offsetLeft, y = D.y - b.top + grid.offsetTop;
  const t = [...grid.children].find((c) => c !== D.el && x >= c.offsetLeft && x < c.offsetLeft + c.offsetWidth && y >= c.offsetTop && y < c.offsetTop + c.offsetHeight); if (!t) return;
  const one = t.offsetWidth > grid.offsetWidth * 0.7, after = one ? y > t.offsetTop + t.offsetHeight / 2 : x > t.offsetLeft + t.offsetWidth / 2, ref = after ? t.nextElementSibling : t;
  if (ref === D.el || (ref ? ref.previousElementSibling : grid.lastElementChild) === D.el) return; grid.insertBefore(D.el, ref); D.moved = true; sfxPlay('slide', { x: D.x / innerWidth });
}
function dragScroll() { const D = appDrag, v = D.y < 110 ? -(110 - D.y) / 6 : D.y > innerHeight - 90 ? (D.y - innerHeight + 90) / 6 : 0; if (v) { scrollBy({ top: Math.max(-16, Math.min(16, v)), behavior: 'instant' }); m3Wake?.(300); dragPlace(); } }
async function dragUp() {
  const D = appDrag, el = D.el; D.el = null; if (!el || !D.on) return; clearInterval(D.tm); if (m3.pg) m3.pg.grab = null; el.classList.remove('drag'); document.documentElement.classList.remove('dragging'); m3Wake?.(900); sfxPlay('drop', { x: D.x / innerWidth, big: true });
  const no = (e) => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', no, true); await new Promise((r) => { setTimeout(r, 0); }); removeEventListener('click', no, true);  // lâcher n'est pas cliquer
  if (D.moved) {
    const ids = $$('#pcLibGrid .pcp').map((x) => x.dataset.p), by = new Map(pcLib.data.projects.map((p) => [p.p, p])), set = new Set(ids); let i = 0;
    pcLib.data.projects = pcLib.data.projects.map((p) => (set.has(p.p) ? by.get(ids[i++]) : p));
    try { await appLibCmd({ cmd: 'order', ids }); toast('Projet rangé · ton ordre est gardé'); } catch (e) { toast(appMsg(e)); D.late = true; }
  }
  D.on = false; if (D.late) { D.late = false; await appLib().catch(() => {}); renderPcView(); }
}

// ---------- plus rien d'un navigateur : ni son menu, ni ses raccourcis
const appEdit = (t) => t?.closest?.('input:not([type="checkbox"]):not([type="range"]), textarea, [contenteditable="true"]');
function appRight(e) {
  if (!pcApp()) return; e.preventDefault(); ctxClose(); if (m3.menu) return;
  const t = e.target, f = t.closest('.pcf'), c = t.closest('.pcp'), ed = appEdit(t), at = (l, n) => ctxOpen(e.clientX, e.clientY, l, n), hit = f && pcFindFile(f.dataset.f), x = hit?.p || (c && appProj(c.dataset.p));
  if (hit) at([[pcPlayer.fid === hit.f.f && pcPlayer.audio && !pcPlayer.audio.paused ? 'Pause' : 'Écouter', () => playPcFile(hit.f)], ['Ouvrir le son dans son logiciel', () => appOpenSound(hit.f)], null, ...appMenu(x).filter(Boolean)], hit.f.i ? 'Instru' : pcName(hit.f.n));
  else if (x) at(appMenu(x), pcName(x.t));
  else if (ed) {
    const has = ed.selectionStart !== ed.selectionEnd, go = (cmd) => () => { ed.focus(); document.execCommand(cmd); };
    at([['Couper', go('cut'), !has], ['Copier', go('copy'), !has], ['Coller', () => { ed.focus(); appTry(pcApp().call('paste')); }], ['Tout sélectionner', () => { ed.focus(); ed.select?.(); }, !ed.value]]);
  } else if (String(getSelection())) at([['Copier', () => document.execCommand('copy')]]);
}
// F11 : le logiciel prend tout l'écran
const appFull = () => appTry(pcApp().call('app.do', { do: 'full' }).then((r) => { if (r?.msg) toast(r.msg); }));
function appKeys(e) {
  if (!pcApp() || ctxKey(e)) return; const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'f') { e.preventDefault(); const q = $('.view.active input[type="search"], .view.active input[type="text"]'); if (q && !m3.menu) { q.focus(); q.select(); } return; }
  if (k === 'f11') { e.preventDefault(); if (!e.repeat) appFull(); return; }
  if (['f1', 'f3', 'f5', 'f6', 'f7', 'f12', 'browserback', 'browserforward', 'browserrefresh'].includes(k) || (e.altKey && ['arrowleft', 'arrowright'].includes(k)) || (ctrl && !e.altKey && ('rpsugjhdntwo+-=0'.includes(k) || (e.shiftKey && 'ijcbk'.includes(k))))) e.preventDefault();
}
function appDesk() {
  if (appSt.desk) return; appSt.desk = true;
  addEventListener('contextmenu', appRight); addEventListener('keydown', appKeys, true); addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); else if (!e.target.closest?.('#ctx')) ctxClose(); }, { passive: false });
  addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#ctx')) ctxClose(); if (e.button === 3 || e.button === 4) e.preventDefault(); dragDown(e); }, true); addEventListener('mouseup', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
  addEventListener('pointermove', dragMove); addEventListener('pointerup', dragUp); addEventListener('pointercancel', dragUp); addEventListener('blur', ctxClose); addEventListener('resize', ctxClose);
  for (const n of ['dragstart', 'dragover', 'drop']) addEventListener(n, (e) => { if (!appEdit(e.target) && !e.defaultPrevented) e.preventDefault(); });
  addEventListener('dblclick', (e) => { const c = e.target.closest('#pcLibGrid .pcp'); if (!c || e.target.closest('button, a, input, .pcf, .pc-tile')) return; const p = appProj(c.dataset.p); if (p) appOpenFl(p); });
}
// tes projets, lus sur le disque
async function appLib() {
  const lib = sanitizeLib(await pcApp().call('lib')); if (!lib) return;
  const sig = (x) => JSON.stringify([x?.projects, x?.palette]), same = sig(lib) === sig(pcLib.data);
  pcLib.data = lib; pcLib.cmds = pcLib.cmds.filter((c) => c.at > lib.at * 1000 + 2000); savePcLib();
  if (!same) { renderPcView(); m3.mac?.fresh?.(); if (m3.on && m3.at === 'sounds') m3SoundsHead(); }
}
async function appCmd(msg, label) {
  try { await pcApp().call('lib.cmd', msg); if (msg.cmd !== 'fav') toast(label.replace(/ envoy.*$/, ' : c’est fait')); } catch (e) { toast(appMsg(e)); }
  await appLib().catch(() => {});
}
const appOpenFl = (p) => pcApp().call('lib.open', { p: p.p }).then((r) => { toast(r?.msg || 'Ouverture dans FL Studio…'); if (!p.fl) askPcLib(true); }).catch((e) => toast(appMsg(e)));
