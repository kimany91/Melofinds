// ---------------------------------------------------------------------------
// Bruitages du mode 3D : chaque objet a le son de sa matière (verre de la loupe, vapeur de Promo, ressort de
// l'horloge…). De vrais enregistrements, montés par scripts/sfx/mix.py.
// Règle d'or : jamais par-dessus un son. Dès que quelque chose joue (ou que le micro écoute), silence ; et rien sur
// les boutons de lecture ni sur les barres d'avancement.
const SFX_MAP = /*__SFX__*/{};
const sfx = window.mfSfx = { ctx: null, buf: null, load: null, out: null, live: new Set(), last: 0, lastHover: 0, big: 0, turn: {}, media: new Set(), nodes: new Set(), log: null, idle: 0 };
const sfxOn = () => m3.on && local.get('sfx', true) !== false;

// ---------- ce qui joue : tout lecteur de la page, même créé hors de la page (new Audio)
if (window.HTMLMediaElement) {
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { sfx.media.add(this); if (sfxHeard(this)) sfxHush(); return play.apply(this, a); };
  document.addEventListener('play', (e) => { sfx.media.add(e.target); if (sfxHeard(e.target)) sfxHush(); }, true);
}
if (window.AudioBufferSourceNode) {  // prises de voix, prods découpées
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    if (this.context !== sfx.ctx && !(this.context instanceof OfflineAudioContext)) { sfx.nodes.add(this); this.addEventListener('ended', () => sfx.nodes.delete(this)); sfxHush(); }
    return start.apply(this, a);
  };
}
function sfxHeard(el) { return !el.muted && el.volume > 0 && el.currentSrc !== SILENT_WAV && el.src !== SILENT_WAV; }
// quelque chose joue, va jouer, ou le micro enregistre
function sfxBusy() {
  for (const el of sfx.media) if (el.paused || el.ended) sfx.media.delete(el); else if (sfxHeard(el)) return true;
  for (const n of sfx.nodes) if (n.context.state === 'running') return true; else if (n.context.state === 'closed') sfx.nodes.delete(n);
  return isPlaying() || (!!player.item && player.status === 'loading') || rec.state !== 'idle' || !!take.id || !!phone.state?.playing || ['sent', 'loading', 'playing'].includes(phonePc.s);
}

// ---------- jouer
function sfxLoad() {
  if (sfx.load || !WEB || !window.AudioContext) return sfx.load;
  return (sfx.load = (async () => {
    const r = await fetch(`sfx.flac?${encodeURIComponent(window.MF_BUILD || '')}`);
    if (!r.ok) throw new Error('bruitages absents');
    sfx.ctx ||= new AudioContext({ latencyHint: 'interactive' });
    sfx.out ||= new GainNode(sfx.ctx, { gain: 1 }); sfx.out.connect(sfx.ctx.destination);
    sfx.buf = await sfx.ctx.decodeAudioData(await r.arrayBuffer());
    sfxRest();
  })().catch(() => { sfx.load = null; }));
}
// au repos, la sortie audio est rendue à l'appareil (batterie, enceintes Bluetooth)
function sfxRest() { clearTimeout(sfx.idle); sfx.idle = setTimeout(() => { if (!sfx.live.size) sfx.ctx?.suspend().catch(() => {}); else sfxRest(); }, 20000); }
function sfxHush() { for (const v of sfx.live) { v.g.gain.setTargetAtTime(0, sfx.ctx.currentTime, 0.02); try { v.s.stop(sfx.ctx.currentTime + 0.12); } catch { /* déjà fini */ } } }
// name : son de scripts/sfx/mix.py ; x : place à l'écran (0 gauche, 1 droite) ; wait : retard en secondes
function sfxPlay(name, { x = 0.5, wait = 0, big = false } = {}) {
  const vs = SFX_MAP[name];
  if (!vs || !sfxOn() || document.hidden || sfxBusy()) return false;
  if (big) { const now = performance.now(); if (!wait && now - sfx.big < 60) return false; sfx.big = now; }  // la page qui change ferme aussi son panneau : un seul bruit
  sfx.log?.push(name);
  if (!sfx.buf) { sfxLoad(); return false; }
  const c = sfx.ctx;
  if (c.state !== 'running') { if (!navigator.userActivation?.hasBeenActive) return false; c.resume().catch(() => {}); }
  // trois sons à la fois au plus : leur somme ne peut pas saturer (crêtes à −11 dB)
  if (sfx.live.size >= 3) { const o = sfx.live.values().next().value; o.g.gain.setTargetAtTime(0, c.currentTime, 0.01); try { o.s.stop(c.currentTime + 0.06); } catch { /* déjà fini */ } sfx.live.delete(o); }
  const i = sfx.turn[name] = ((sfx.turn[name] ?? -1) + 1) % vs.length, [at, len] = vs[i], r = 0.97 + Math.random() * 0.06;
  const s = new AudioBufferSourceNode(c, { buffer: sfx.buf, playbackRate: r }), g = new GainNode(c, { gain: 0.86 + Math.random() * 0.14 }), v = { s, g };
  const pan = c.createStereoPanner?.(); if (pan) pan.pan.value = Math.max(-0.35, Math.min(0.35, (x - 0.5) * 0.7));
  s.connect(g); if (pan) g.connect(pan).connect(sfx.out); else g.connect(sfx.out);
  sfx.live.add(v); s.onended = () => sfx.live.delete(v);
  s.start(c.currentTime + wait, at, len); sfxRest();
  return true;
}

// ---------- quel son pour quoi
// lecteurs, barres d'avancement, boutons qui lancent un son : toujours muets
const SFX_MUTE = '.mini, .pc-mini, .pp, #phonePlayBar, .cover, .pcf-main, .pcf-play, .pcf-prog, .pcm-bar, .seek, .take-seek, .take-play, .take-bar, .pr-playbtn, .pr-wave, .pr-loupe, .pr-trim-listen, .pr-stage, .ph-pc, .tr-tapplay, .tr-go, .tr-prog, .tr-meter, .tr-big, #trPlay, .loop-btn, .rec-btn, video, audio, input[type="range"]';
const SFX_ACT = 'button, a[href], [role="button"], [role="switch"], [role="tab"], select, summary, label.pr-file, input[type="checkbox"], input[type="color"]';
const SFX_CARD = '.card, .pcp, .plan-card, .ph-row, .row-item, .app-card, .rec-group, .pcq, .m3-src > button';
const sfxPlays = (b) => !b.matches('[role="switch"]') && (!!b.querySelector('use[href="#i-play"], use[href="#i-pause"]') || /^\s*(lire|écouter|réécouter|pause|lecture)/i.test(b.getAttribute('aria-label') || b.textContent || ''));
const sfxMute = (el, act) => !!el.closest(SFX_MUTE) || !!(act && sfxPlays(act));
const sfxX = (e) => e.clientX / innerWidth;
function sfxKind(b, was) {  // juste après le clic : was = déjà en favori avant
  if (b.matches('[role="switch"]')) return b.getAttribute('aria-checked') === 'true' ? 'on' : 'off';
  if (b.matches('input[type="checkbox"]')) return b.checked ? 'on' : 'off';
  if (b.matches('.heart, .star, .pcp-star, .ph-heart, .fav')) return was ? 'unfav' : 'fav';
  if (b.matches('.danger-btn, .danger') || /^\s*(supprimer|retirer|effacer|vider)/i.test(b.getAttribute('aria-label') || b.textContent || '')) return 'trash';
  if (b.matches('.seg-btn, .pr-tab, [role="tab"], .tr-seg button')) return 'tab';
  if (b.matches('.go, .primary, .verify-btn')) return 'tap_big';
  if (b.matches('.chip, .pill, .tool-pill, .pr-chip, .lic-chip, .pcp-chip, .pr-sw, [aria-pressed]')) return 'chip';
  return 'tap';
}
let sfxOver = null, sfxCard = null, sfxAt = [-1, -1];
addEventListener('pointermove', (e) => { sfxAt = [e.clientX, e.clientY]; }, { capture: true, passive: true });
document.addEventListener('pointerover', (e) => {
  if (!m3.on || e.pointerType !== 'mouse' || m3.going || e.buttons) return;
  const t = e.target, act = t.closest?.(SFX_ACT), card = t.closest?.(SFX_CARD) || null, el = act || card, was = sfxOver, wasCard = sfxCard;
  sfxOver = el; sfxCard = card;
  if (!el || el === was || (!act && card === wasCard)) return;
  const now = performance.now();
  // la page qui défile sous une souris immobile n'est pas un survol ; et pas de rafale en traversant l'écran
  if ((e.clientX === sfxAt[0] && e.clientY === sfxAt[1]) || now - sfx.lastHover < 75 || act?.disabled || sfxMute(t, act)) return;
  sfx.lastHover = now;
  sfxPlay(act?.id === 'm3Door' ? 'h_door' : act && act !== card ? 'hov' : 'hov_card', { x: sfxX(e) });
}, { passive: true });
addEventListener('click', (e) => {
  if (!m3.on || !e.isTrusted) return;
  const b = e.target.closest?.(SFX_ACT) || e.target.closest?.('.ctx-item'), t0 = performance.now();
  if (!b || b.disabled || sfxMute(e.target, b) || (b.matches('.ph-row') && !e.target.closest('button')) || sfxBusy()) return;
  const x = e.clientX ? sfxX(e) : 0.5, was = b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true';
  // après l'action : si elle a lancé un son ou déjà fait son bruit (page, panneau, menu…), rien de plus
  setTimeout(() => { if (sfx.big < t0) sfxPlay(sfxKind(b, was), { x }); }, 0);
}, true);
// la machine : le poste sous la souris
function sfxStation(id, x) {
  const now = performance.now(); if (!id || now - sfx.lastHover < 75) return;
  sfx.lastHover = now; sfxPlay(`h_${id}`, { x });
}
function sfxEnter(id) { const s = m3.mac?.stations?.find((q) => q.id === id); if (sfxPlay(SFX_MAP[`c_${id}`] ? `c_${id}` : 'tap_big', { x: s?.sfxX ?? 0.5, big: true })) sfxPlay('go', { wait: 0.1, big: true }); }
