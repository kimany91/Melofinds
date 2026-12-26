// ===== Mode 3D : les pages. Chaque carte, bouton, champ et titre de la page est un vrai volume dans la
// même image que la machine (lumières, ombres portées, reflets). La page HTML reste devant, en transparence :
// elle ne donne que les textes et les clics. L'échelle est réglée pour que le plan z = 0 tombe pile sur les
// pixels de la page ; quand un objet bouge, son texte reçoit la même transformation que son volume.
// 1 unité = 100 pixels. Mouvements et maillages : src/core/machine.js.

const M3_U = 100, M3_WALL = -1.36;
// [sélecteur, genre, épaisseur, sortie du support, { m métal, r rugosité, e lumière, rim bord, d creux, keep }]
const M3_SOLID = [
  ['.top', 'box', 0.34, 0, { r: 0.6 }], ['.mini', 'box', 0.4, 0, { r: 0.4 }], ['#m3Door', 'box', 0.44, 0, { r: 0.3 }], ['.to-top', 'box', 0.3, 0, { r: 0.35 }],
  ['.nav', 'box', 0.34, 0, { r: 0.42, only: 'mobile' }], ['.drawer', 'box', 0.5, 0, { r: 0.5 }], ['.ctx', 'box', 0.4, 0, { r: 0.42 }], ['.ctx-item', 'box', 0.14, 0.07, { r: 0.34, key: 1 }], ['.drawer-head', 'box', 0.1, 0.16, { r: 0.42 }],
  ['.searchbar', 'tray', 0.6, 0, { r: 0.34, rim: 0.08, d: 0.3, m: 0.15 }],
  ['.card', 'box', 0.58, 0, { r: 0.4 }], ['.skel', 'box', 0.4, 0, { r: 0.45 }],
  ['.nav-item.active', 'tray', 0.1, 0.05, { r: 0.4, rim: 0.015, d: 0.07 }],
  ['.set-row', 'box', 0.3, 0.06, { r: 0.42 }], ['.set-sw', 'tray', 0.16, 0.06, { r: 0.4, rim: 0.02, d: 0.1 }], ['.set-sw i', 'box', 0.16, 0.06, { r: 0.3 }],
  [':is(.find, select, .bpm-pop input, .dur-pop input, .field input, .field textarea, .pc-input, .pr-in, textarea, .status-bar, .pcs-bar, .tr-custom input)', 'tray', 0.18, 0.08, { r: 0.4, rim: 0.02, d: 0.12 }],
  [':is(.seg, .tr-seg)', 'tray', 0.24, 0.05, { r: 0.4, rim: 0.03, d: 0.12 }],
  [':is(.go, .primary, .secondary, .ghost, .chip, .pill, .tool-pill, .verify-btn, .seg-btn, .chan-tag, .m3-key, .icon-btn, .pc-btn, .yt-link, .mini-toggle, .mini-rec, .mini-ext, .loop-btn, .ph-playall, .ph-shuffle, .pcf-play, .pcp-star, .rec-btn, .tr-go, .tr-seg button.on, .pr-tab, .pr-chip)', 'box', 0.17, 0.12, { r: 0.3, key: 1 }],
  [':is(.pcp-chip, .pcp-yt, .fact, .verdict-ico, .pcf-tag)', 'box', 0.08, 0.04, { r: 0.4 }], ['.pr-phone', 'tray', 0.3, 0.1, { r: 0.35, rim: 0.05, d: 0.2 }],
  [':is(.pcp, .pcf, .pr-preset-bar, .notice, .row-item, .plan-card, .pc-card, .pc-live > *, .ph-row, .pp, .tr-setup > *, .claude-box, .pr-card, .pr-top, .pr-tabs, .pr-stage, .pr-side, .m3-src > button, .pc-sync, .empty, .rec-group, .verdict, .bpm-pop, .note-game, .pr-preview, .rec-take, .ver-row, .pcv, .app-card)', 'box', 0.42, 0.06, { r: 0.46 }],
];
const M3_ALL = M3_SOLID.map((d) => d[0]).join(', ');
const M3_HEAD = '.hero-title, .page-head h2, .m3-sounds-head h2';
const M3_NIGHT = 0x1c3048, M3_LED = 0xff9a34;  // le mur est le même partout : on sait toujours où on est

const M3_SV = `
attribute vec4 aC; attribute vec3 aOff, aZk; attribute vec2 aNr; attribute vec3 iH, iC, iB; attribute vec4 iP, iM;`;
const M3_SB = `
float oo = aOff.x * iP.y + aOff.y * iP.z;
vec3 transformed = vec3(aC.xy * (iH.xy - max(iP.x, oo)) + aC.zw * max(iP.x - oo, 0.), aZk.x * iH.z + aZk.y * iP.y + aZk.z * iP.w);`;

class M3Pages {
  constructor(mac) {
    const T = this.T = mac.T; this.mac = mac;
    this.q = 1; this.units = []; this.map = new Map(); this.tex = new Map(); this.heads = new Map(); this.dirty = true; this.ox = 0; this.oy = 0; this.t = 0;
    this.dk = 0; this.peek = 0; this.peekTo = 0; this.swap = null;  this.busy = 0;
    const sc = this.scene = new T.Scene(); sc.environment = mac.scene.environment; sc.environmentIntensity = 0.26;
    this.cam = new T.PerspectiveCamera(34, 1.6, 1, 60);
    sc.add(new T.HemisphereLight(0xe6eefb, 0x1c2430, 1.0));
    const k = this.key = new T.DirectionalLight(0xfff6ea, 2.0); k.castShadow = true; k.shadow.mapSize.set(mac.q.shadow, mac.q.shadow); k.shadow.bias = -0.0006; k.shadow.normalBias = 0.02; k.shadow.radius = 6;
    sc.add(k, k.target);
    const rim = new T.DirectionalLight(0x9cc8ff, 0.7); rim.position.set(9, -3, 3); sc.add(rim);
    this.lamp = new T.PointLight(0xffe2bd, 5, 11, 2); sc.add(this.lamp);
    this.mat = this.solidMat();
    this.dep = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }); this.dep.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${M3_SV}`).replace('#include <begin_vertex>', M3_SB); };
    this.box = this.pool(false, 900); this.tray = this.pool(true, 160); this.slats = this.pool(false, 90); this.slats.castShadow = false;  // le mur et l'en-tête ne font pas d'ombre
    // titres : dessus émail crème, tranches laiton ; chaque lettre peut tourner sur elle-même
    this.hU = { uA: { value: 0 } };
    const letter = (o) => { const m = new T.MeshStandardMaterial(o); m.onBeforeCompile = (s) => {
      s.uniforms.uA = this.hU.uA;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aG; uniform float uA; float la(){ return uA * (1. + aG.z * .22); } vec3 lr(vec3 v){ float c = cos(la()), n = sin(la()); return vec3(v.x, v.y * c - v.z * n, v.y * n + v.z * c); }')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = lr(normal);').replace('#include <begin_vertex>', 'vec3 gc = vec3(aG.xy, -.08); vec3 transformed = lr(position - gc) + gc;'); }; return m; };
    this.hM = [letter({ color: 0xf7ecd6, roughness: 0.38 }), letter({ color: 0xd9a95a, metalness: 1, roughness: 0.3 })];
    // calque : l'en-tête, le menu du téléphone, le lecteur et la fiche passent devant les textes de la page
    this.over = ['m3OverA', 'm3OverB', 'm3OverC'].map((id) => { const c = h('canvas', { class: 'm3-over', id, 'aria-hidden': 'true' }); document.body.append(c); return c.getContext('2d'); });
    this.emb = new Map();
    this.watch();
  }
  solidMat() {
    const T = this.T, phys = this.mac.q.phys, m = new (phys ? T.MeshPhysicalMaterial : T.MeshStandardMaterial)({ roughness: 1, metalness: 1, ...(phys ? { clearcoat: 0.35, clearcoatRoughness: 0.3 } : {}) });
    this.sU = { uScr: { value: 0 } };
    m.onBeforeCompile = (s) => {
      s.uniforms.uScr = this.sU.uScr;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${M3_SV} varying vec3 vC, vP; varying vec4 vM; varying float vFl;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(aC.zw * aNr.x, aNr.y);')
        .replace('#include <begin_vertex>', `${M3_SB}\nvC = aNr.y < -.5 ? iB : iC; vP = transformed; float fw = floor(-iM.w + .001); vM = vec4(iM.xyz, max(0., iM.w)); vFl = aOff.z;`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (fw > .5) gl_Position.z -= .03 * fw * gl_Position.w;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vC, vP; varying vec4 vM; varying float vFl; uniform float uScr; ${M3_NOISE}`)
        .replace('#include <color_fragment>', `float kd = floor(vM.z), sd = fract(vM.z), gr = 0.; vec3 cc = vC;
          if (kd > .5) { vec2 w = vec2(vP.x + vP.z, vP.y + uScr); gr = m3f(vec2(w.x * 7. + sd * 40. + .5 * m3n(w * vec2(1., .8)), w.y * .5 + sd * 20.)); cc *= .88 + .22 * gr; cc *= 1. - .06 * smoothstep(.5, .8, m3n(vec2(w.x * 46., w.y * 1.4 + sd * 9.))); }
          else cc *= .93 + .12 * m3f(vP.xy * 2.6 + sd * 9.);
          cc = mix(cc, vec3(.006, .010, .016), vFl); diffuseColor.rgb = cc;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(vM.y + (kd > .5 ? (gr - .5) * .3 : 0.), .05, 1.), .8, vFl);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vM.x * (1. - vFl);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += cc * vM.w;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= (1. - vFl) * (kd > .5 ? .25 : 1.);\n#endif');
    };
    return m;
  }
  // un lot : tous les blocs d'un genre en un seul dessin
  pool(tray, max) {
    const T = this.T, k = solidMesh(tray), g = new T.InstancedBufferGeometry(), at = (n, a, s) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), s));
    at('position', new Float32Array(k.n * 3), 3); at('aC', k.aC, 4); at('aOff', k.aOff, 3); at('aZk', k.aZk, 3); at('aNr', k.aNr, 2); g.setIndex(k.idx);
    for (const [n, s] of [['iH', 3], ['iC', 3], ['iB', 3], ['iP', 4], ['iM', 4]]) { const a = new T.InstancedBufferAttribute(new Float32Array(max * s), s); a.setUsage(T.DynamicDrawUsage); g.setAttribute(n, a); }
    const o = new T.InstancedMesh(g, this.mat, max); o.customDepthMaterial = this.dep; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.count = 0; o.max = max; this.scene.add(o);
    return o;
  }
  put(o, M, hx, hy, hz, r, b, rim, d, c, c2, m, ro, kind, e) {
    const i = o.count; if (i >= o.max) return; o.count++;
    const a = o.geometry.attributes; M.toArray(o.instanceMatrix.array, i * 16);
    a.iH.setXYZ(i, hx, hy, hz); a.iP.setXYZW(i, Math.max(b, Math.min(r, hx, hy)), b, rim, d); a.iC.setXYZ(i, c.r, c.g, c.b); a.iB.setXYZ(i, c2.r, c2.g, c2.b); a.iM.setXYZW(i, m, ro, kind, e);
  }

  // ---------- ce qu'il y a dans la page
  watch() {
    const mark = () => { this.dirty = true; m3Wake(500); };
    this.mo = new MutationObserver((l) => { if (l.some((x) => !(x.type === 'attributes' && x.attributeName === 'style' && this.map.has(x.target)) && !x.target.closest?.('.m3-load, .m3-tip'))) mark(); });
    this.ro = new ResizeObserver(mark);
    this.onScroll = (e) => { if (e.target !== document || Math.abs(scrollY - (this.my || 0)) > innerHeight * 0.4) this.dirty = true; m3Wake(400); };
    this.onOver = (e) => { const el = e.target.closest?.(M3_ALL); this.hot = el || null; m3Wake(700); };
    this.onDown = (e) => { this.down = e.target.closest?.(M3_ALL) || null; m3Wake(700); };
    this.onUp = () => { this.down = null; m3Wake(700); };
    this.onMove = (e) => { if (e.pointerType !== 'mouse') return; this.mx = e.clientX; this.myy = e.clientY; m3Wake(700); };
    this.onEnd = mark;
  }
  listen(on) {
    if (this.on === on) return; this.on = on; const f = on ? 'addEventListener' : 'removeEventListener', o = { passive: true, capture: true };
    window[f]('scroll', this.onScroll, o); window[f]('pointerover', this.onOver, o); window[f]('pointerdown', this.onDown, o); window[f]('pointermove', this.onMove, o); window[f]('pointerup', this.onUp, o); window[f]('pointercancel', this.onUp, o); window[f]('transitionend', this.onEnd, o); window[f]('load', this.onEnd, o);
    if (on) { this.mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style', 'aria-pressed', 'disabled'] }); this.ro.observe($('main')); this.ro.observe($('header.top')); this.dirty = true; }
    else { this.mo.disconnect(); this.ro.disconnect(); this.endSwap(); for (const u of this.map.values()) this.clean(u); this.map.clear(); this.units = []; for (const c of this.over) c.canvas.style.display = 'none'; for (const x of this.tex.values()) x.o.visible = false; $$('.m3-tx').forEach((i) => i.classList.remove('m3-tx')); }
  }
  clean(u) { const s = u.el.style; if (u.moved) { s.transform = ''; s.transformOrigin = ''; s.opacity = ''; u.moved = false; } if (u.head) { u.head.o.visible = false; u.el.classList.remove('m3-tx'); } }
  def(el) { for (const d of M3_SOLID) if (el.matches(d[0]) && (d[4].only !== 'mobile' || document.body.classList.contains('mobile'))) return d; return null; }
  look(u) {  // couleur et arrondi : écrits dans mode3d.css (column-rule-color, border-radius)
    const el = u.el, k = `${el.className}|${el.getAttribute('aria-pressed')}|${el.disabled}`;
    if (u.lk === k && u.c) return; u.lk = k;
    const cs = getComputedStyle(el), m = cs.columnRuleColor.match(/[\d.]+(?:e-?\d+)?/g)?.map(Number) || [80, 70, 60], f = cs.columnRuleColor.startsWith('color(') ? 1 : 255;
    u.c = new this.T.Color().setRGB(m[0] / f, m[1] / f, m[2] / f, 'srgb'); const rr = cs.borderTopLeftRadius; u.rad = rr.endsWith('%') ? 1e3 : parseFloat(rr) || 0; u.off = el.disabled;
  }
  rect(el, fixed) { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top + (fixed ? 0 : scrollY), w: b.width, h: b.height }; }
  measure() {
    this.dirty = false; this.my = scrollY;
    const old = this.map, seen = new Map(), out = [], menu = m3.menu && this.q >= 1, W = this.W = $('#m3').clientWidth, H = this.H = innerHeight;
    for (const u of old.values()) if (u.moved && !u.old) { u.el.style.transform = 'none'; }
    // une liste redessinée (lecture, pause, avance, réponse du PC…) : le bloc remplacé garde sa place et son
    // état, il ne refait pas son entrée. Seul un contenu vraiment nouveau entre en scène.
    const gone = [], sig = (el) => el.textContent.replace(/[\d\s:]+/g, '').slice(0, 32);
    for (const u of old.values()) if (!u.old && !u.el.isConnected) { u.sig = sig(u.el); gone.push(u); this.clean(u); }
    const heir = (el, d, r) => {
      if (!gone.length) return null; const t = sig(el), card = el.matches('.card, .row-item, .pcp, .pc-card'); let best = -1, bd = 1e9;
      gone.forEach((g, i) => { const dy = Math.abs(g.r.y - r.y); if (g.d !== d || Math.abs(g.r.x - r.x) > 8 || Math.abs(g.r.w - r.w) > 8 || !(g.sig === t || (!card && dy < 8))) return; const k = dy + (g.sig === t ? 0 : 500); if (k < bd) { bd = k; best = i; } });
      return best < 0 ? null : gone.splice(best, 1)[0];
    };
    const add = (el, d, scope, fixed) => {
      const r = this.rect(el, fixed); if (r.w < 2 || r.h < 2) return null;
      let u = old.get(el); const g = u ? null : heir(el, d, r);
      if (g) { u = { el, l: g.l, tx: g.tx, ty: g.ty, fx: g.fx, fy: g.fy, fz: g.fz, rnd: g.rnd, born: g.born, wait: g.wait, r: g.r }; if (this.hot === g.el) this.hot = el; }
      if (!u) { u = { el, l: 0, tx: 0, ty: 0, fx: 0, fy: 0, fz: 0, rnd: (Math.sin(this.seq = (this.seq || 0) + 1.7) * 43758.5453) % 1, born: this.settled && scope === 'view' && d ? 1 : 0, wait: 0 }; u.rnd = Math.abs(u.rnd); if (u.born) u.wait = Math.min(0.5, (this.newN = (this.newN || 0) + 1) * 0.045); }
      else if (u.r && scope === 'view' && !fixed && el.matches('.card, .row-item, .pcp, .pc-card') && !u.born) { const dx = u.r.x - r.x, dy = u.r.y - r.y; if (this.grab?.el !== el && Math.abs(dx) + Math.abs(dy) > 6 && Math.abs(dy) < 1600 && u.r.w === r.w) { u.fx += dx / M3_U; u.fy -= dy / M3_U; u.fz += 0.8; } }
      u.d = d; u.r = r; u.scope = scope; u.fixed = fixed; u.kids = []; if (d) this.look(u); seen.set(el, u); return u;
    };
    const root = (el, scope, fixed) => { const u = add(el, this.def(el), scope, fixed); if (u) { this.kids(u, seen, add); out.push(u); } return u; };
    this.newN = 0;
    const sheet = () => { if ($('#drawer').classList.contains('open') || this.dk > 0.01) root($('#drawer'), 'drawer', true); const x = $('#ctx'); if (x && !x.hidden) root(x, 'pop', true); };
    if (menu) { root($('#m3Gear'), 'menu', true); for (const b of $('#m3Dock').children) root(b, 'menu', true); sheet(); }
    else {
      const mob = document.body.classList.contains('mobile');
      root($('header.top'), 'top', !mob);
      if (mob) root($('header .nav'), 'nav', true);
      for (const s of ['#m3Door', '#toTop', '#mini']) { const e = $(s); if (e && !e.hidden && (s === '#m3Door' || e.classList.contains('show') || (s === '#mini' && getComputedStyle(e).opacity > 0.5))) root(e, 'side', true); }
      const walk = (el) => {
        if (el.tagName === 'CANVAS' && el.id.startsWith('m3')) return;
        if (el.classList?.contains('ac') || el.tagName === 'STYLE') return;
        if (el.matches(M3_ALL) && this.def(el)) { root(el, 'view', false); return; }
        const leaf = !el.children.length || el.matches('svg, img, canvas, video, p, h1, h2, h3, h4, a, label, span, button') || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
        if (leaf) { const u = add(el, null, 'view', false); if (u) { out.push(u); if (el.matches(M3_HEAD)) { this.heading(u); u.badge = m3.at === 'verify' ? 'search' : m3.at; } } return; }
        for (const c of el.children) if (c.getClientRects().length) walk(c);
      };
      const v = $('.view.active'); if (v) for (const c of v.children) if (c.getClientRects().length) walk(c);
      this.viewTop = v ? v.getBoundingClientRect().top + scrollY : 0; this.viewEl = v;
      sheet();
    }
    for (const [el, u] of old) if (!seen.has(el) && !u.old) this.clean(u);
    this.map = seen; if (this.swap) for (const u of this.swap.units) out.push(u);
    this.units = out; this.settled = !menu && this.q <= 0 && !this.swap;
  }
  kids(u, seen, add) {
    const y = u.fixed ? u.r.y : u.r.y - scrollY; if (y > this.H * 1.8 || y + u.r.h < -this.H * 0.8) { u.far = true; return; } u.far = false;
    for (const el of u.el.querySelectorAll(`${M3_ALL}, img.thumb`)) {
      if (!el.getClientRects().length || (u.scope === 'top' && el.closest('.nav') && document.body.classList.contains('mobile') && !el.matches('.x')) || el.matches('.nav')) continue;
      const img = el.tagName === 'IMG', d = img ? null : this.def(el); if (!img && !d) continue;
      const k = add(el, d, 'kid', u.fixed); if (!k) continue; k.dr = u.scope === 'pop' ? 2 : u.scope === 'drawer'; if (k.born) k.born = 0; k.img = img; k.hidden = !img && getComputedStyle(el).opacity < 0.3;
      let p = el.parentElement, lv = 0; while (p && p !== u.el) { const w = seen.get(p); if (w && w.d) { k.up = w; lv = 1; break; } p = p.parentElement; } if (!lv) k.up = u;
      k.fz0 = undefined; if (!k.hidden) u.kids.push(k);
    }
  }

  // ---------- un titre sculpté : on dessine ses lettres là où la page les pose, on suit leur contour, on extrude
  heading(u) {
    const el = u.el, key = `${el.textContent}|${Math.round(u.r.w)}|${Math.round(u.r.h)}`; if (u.head?.key === key) { u.head.o.visible = true; return; }
    if (u.r.h < 12 || getComputedStyle(el).opacity < 0.5) { if (u.head) u.head.o.visible = false; el.classList.remove('m3-tx'); return; }
    let hd = this.heads.get(key);
    if (!hd) {
      const T = this.T, cs = getComputedStyle(el), K = 4, W = Math.ceil(u.r.w + 12) * K, H = Math.ceil(u.r.h + 12) * K, c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      c.canvas.width = W; c.canvas.height = H; c.scale(K, K); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff';
      const mt = c.measureText('Mg'), as = mt.fontBoundingBoxAscent, ds = mt.fontBoundingBoxDescent, g = [], b0 = el.getBoundingClientRect(), rg = document.createRange(), w = document.createTreeWalker(el, 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 0; i < n.data.length; i++) { if (!n.data[i].trim()) continue; rg.setStart(n, i); rg.setEnd(n, i + 1); const b = rg.getClientRects()[0]; if (!b) continue; const x = b.left - b0.left + 6, y = b.top - b0.top + 6 + (as * b.height) / (as + ds); c.fillText(n.data[i], x, y); g.push([x, b.width, y - as * 0.35]); }
      const px = c.getImageData(0, 0, W, H).data, A = new Uint8Array(W * H); for (let i = 0; i < A.length; i++) A[i] = px[i * 4 + 3];
      const L = traceLoops(A, W, H).map((P) => ({ P: P.map(([x, y]) => new T.Vector2((x + 0.5) / K / M3_U, -(y + 0.5) / K / M3_U)), a: loopArea(P) })).filter((x) => Math.abs(x.a) > 20);
      if (!L.length) return;
      const sg = Math.sign(L.reduce((a, b) => (Math.abs(b.a) > Math.abs(a.a) ? b : a)).a), outs = L.filter((x) => Math.sign(x.a) === sg).map((x) => ({ s: new T.Shape(x.P), P: x.P })), inside = (p, P) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].y > p.y) !== (P[j].y > p.y) && p.x < ((P[j].x - P[i].x) * (p.y - P[i].y)) / (P[j].y - P[i].y) + P[i].x) r = !r; return r; };
      for (const x of L) if (Math.sign(x.a) !== sg) outs.find((o) => inside(x.P[0], o.P))?.s.holes.push(new T.Path(x.P));
      const dep = Math.min(0.24, (parseFloat(cs.fontSize) / M3_U) * 0.42), geo = new T.ExtrudeGeometry(outs.map((o) => o.s), { depth: dep, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.008, bevelOffset: -0.004, bevelSegments: 2, curveSegments: 1 });
      geo.translate(-0.06, 0.06, -dep - 0.018); const p = geo.attributes.position, G = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) * M3_U + 6, y = -p.getY(i) * M3_U + 6; let k = 0, bd = 1e9; g.forEach((q, j) => { const d = Math.max(0, Math.abs(x - q[0] - q[1] / 2) - q[1] / 2) + Math.max(0, Math.abs(y - q[2]) - as * 0.75) * 2; if (d < bd) { bd = d; k = j; } }); G[i * 3] = (g[k][0] + g[k][1] / 2 - 6) / M3_U; G[i * 3 + 1] = -(g[k][2] - 6) / M3_U; G[i * 3 + 2] = k; }
      geo.setAttribute('aG', new T.BufferAttribute(G, 3));
      const o = new T.Mesh(geo, this.hM); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; o.frustumCulled = false; this.scene.add(o); hd = { key, o }; this.heads.set(key, hd);
      if (this.heads.size > 24) { const [k0, h0] = this.heads.entries().next().value; if (![...this.units].some((x) => x.head === h0)) { h0.o.removeFromParent(); h0.o.geometry.dispose(); this.heads.delete(k0); } }
    }
    if (u.head && u.head !== hd) u.head.o.visible = false;
    u.head = hd; hd.o.visible = true; el.classList.add('m3-tx');
  }
  // la petite machine du poste, posée à côté du titre : la même sculpture que dans le menu
  emblem(id) {
    if (this.emb.has(id)) return this.emb.get(id);
    const T = this.T, S = this.mac.stations.find((s) => s.id === id); if (!S) return null;
    const g = S.g.clone(true), kill = []; g.traverse((o) => { if (o.isLight || o.userData.sign || (o.isMesh && o.material.transparent && o.material.isShaderMaterial && id !== 'search')) kill.push(o); }); kill.forEach((o) => o.removeFromParent());
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.setScalar(1); const b = this.mac.geo[id].boundingBox || (this.mac.geo[id].computeBoundingBox(), this.mac.geo[id].boundingBox), c = b.getCenter(new T.Vector3()), k = 1 / Math.max(b.max.y - b.min.y, (b.max.x - b.min.x) * 0.9);
    const o = new T.Group(), i = new T.Group(); g.position.copy(c).multiplyScalar(-1); i.add(g); i.scale.setScalar(k); o.add(i); o.matrixAutoUpdate = false; o.visible = false; this.scene.add(o);
    const e = { o, i }; this.emb.set(id, e); return e;
  }
  cover(k) {  // la pochette : un écran posé dans la carte
    const src = k.el.currentSrc || k.el.src; let c = this.tex.get(k.el);
    if (c?.src === src) return c;
    // même image dans une liste redessinée : on reprend celle qui est déjà chargée, sans clignoter
    if (!c) for (const [e, x] of this.tex) if (x.src === src && x.ok && !e.isConnected) { this.tex.delete(e); this.tex.set(k.el, x); k.el.classList.add('m3-tx'); return x; }
    if (c) { c.o.removeFromParent(); c.o.material.dispose(); c.t?.dispose(); }
    const T = this.T, m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.42 }), o = new T.Mesh(this.plane ||= new T.PlaneGeometry(1, 1), m);
    o.matrixAutoUpdate = false; o.frustumCulled = false; o.visible = false; o.receiveShadow = true; this.scene.add(o); c = { src, o, ok: false }; this.tex.set(k.el, c);
    const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { const t = new T.Texture(im); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; m.map = m.emissiveMap = t; m.needsUpdate = true; c.t = t; c.ok = true; c.ar = im.width / im.height; k.el.classList.add('m3-tx'); m3Wake(300); }; im.src = src;
    if (this.tex.size > 90) for (const [e, x] of this.tex) if (!e.isConnected) { x.o.removeFromParent(); x.o.material.dispose(); x.t?.dispose(); this.tex.delete(e); }
    return c;
  }

  // ---------- changer de page : on garde l'ancienne le temps qu'elle passe derrière les lames
  begin(oldEl) {
    this.endSwap();
    const sy = this.lastY || 0;
    if (!oldEl || m3Still()) { this.dirty = true; return; }
    const us = this.units.filter((u) => u.scope === 'view');
    for (const u of us) { u.old = true; if (!u.fixed) { u.r.y -= sy; for (const k of u.kids) k.r.y -= sy; u.fixed = true; } this.map.delete(u.el); }
    const mn = $('main'), cs = getComputedStyle(mn); oldEl.classList.add('m3-old');
    Object.assign(oldEl.style, { left: `${mn.getBoundingClientRect().left + parseFloat(cs.paddingLeft)}px`, width: `${mn.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`, top: `${(this.viewTop || 0) - sy}px` });
    const u0 = us.find((u) => !u.moved && u.el.isConnected); if (u0) oldEl.style.top = `${(this.viewTop || 0) - sy + u0.r.y - u0.el.getBoundingClientRect().top}px`;
    scrollTo({ top: 0, behavior: 'instant' });
    this.swap = { s: 0, units: us, el: oldEl, dur: 1.05 }; this.dirty = true; document.documentElement.classList.add('m3-lock');
    const w = this.swap; setTimeout(() => { if (this.swap === w) { this.endSwap(); m3Wake(); } }, 2400);  // même si les images s'arrêtent, la page se libère
  }
  endSwap() {
    const w = this.swap; if (!w) return; this.swap = null; w.el.classList.remove('m3-old'); for (const k of ['left', 'width', 'top']) w.el.style[k] = '';
    for (const u of w.units) { this.clean(u); for (const k of u.kids) if (k.img && this.tex.get(k.el)) this.tex.get(k.el).o.visible = false; }
    this.units = this.units.filter((u) => !u.old); this.dirty = true; if (this.q <= 0) document.documentElement.classList.remove('m3-lock');
  }

  // ---------- une image
  frame(dt) {
    const T = this.T, mac = this.mac; this.t += dt;
    if (this.swap) { this.swap.s += dt / this.swap.dur; if (this.swap.s >= 1) this.endSwap(); }
    if (this.dirty) this.measure();
    const W = this.W, H = this.H, sy = this.lastY = scrollY, menu = m3.menu && this.q >= 1, sec = $('#m3'); sec.style.top = `${sy}px`;
    const ease = (k) => 1 - Math.exp(-dt * k), Pz = H / 2 / Math.tan((mac.cam.fov * Math.PI) / 360) / M3_U, P = Pz * M3_U, hw = W / 2 / M3_U, hh = H / 2 / M3_U;
    // l'œil suit la souris : le plan de la page ne bouge pas, tout ce qui est en relief se décale
    const tx = this.mx == null || menu ? 0 : (this.mx / W - 0.5) * 3.4, ty = this.mx == null || menu ? 0 : -(this.myy / H - 0.5) * 2;
    this.ox += (tx - this.ox) * ease(5); this.oy += (ty - this.oy) * ease(5); this.calm = Math.abs(tx - this.ox) + Math.abs(ty - this.oy) < 0.004;
    // vue à travers l'objet, la page est petite : on en montre plus autour, pour qu'elle le remplisse (toujours au pixel près)
    const Z = this.Z = this.q > 0 && !menu ? Math.max(1, Math.min(2.4, 1 / Math.max(0.05, mac.near || 0))) : 1;
    const C = this.cam, n = C.near, ox = this.ox, oy = this.oy; C.position.set(ox, oy, Pz); C.projectionMatrix.makePerspective(((-hw * Z - ox) * n) / Pz, ((hw * Z - ox) * n) / Pz, ((hh * Z - oy) * n) / Pz, ((-hh * Z - oy) * n) / Pz, n, C.far); C.projectionMatrixInverse.copy(C.projectionMatrix).invert(); C.updateMatrixWorld();
    this.key.position.set(-3.6 + ox * 0.8, 5.4 + oy * 0.5, 11); const sh = this.key.shadow.camera; if (sh.right !== hw + 1.4) { sh.left = -hw - 1.4; sh.right = hw + 1.4; sh.top = hh + 1.6; sh.bottom = -hh - 1.6; sh.near = 1; sh.far = 30; sh.updateProjectionMatrix(); }
    this.lamp.position.set(this.mx == null ? -hw * 0.4 : (this.mx - W / 2) / M3_U, this.mx == null ? hh * 0.5 : (H / 2 - this.myy) / M3_U, 2.6); this.lamp.intensity = menu ? 0 : 5;
    const open = $('#drawer').classList.contains('open'); this.dk += ((open ? 1 : 0) - this.dk) * ease(open ? 8 : 11); if (Math.abs((open ? 1 : 0) - this.dk) < 0.004) { if (!open && this.dk) this.dirty = true; this.dk = open ? 1 : 0; }
    this.peek += (this.peekTo - this.peek) * ease(9); if (Math.abs(this.peek - this.peekTo) < 0.003) this.peek = this.peekTo;
    for (const o of [this.box, this.tray, this.slats]) o.count = 0;
    const c1 = this.c1 ||= new T.Color(), c2 = this.c2 ||= new T.Color(), c3 = this.c3 ||= new T.Color(), M = this.M ||= new T.Matrix4(), L = this.L ||= new T.Matrix4(), O = this.O ||= new T.Object3D();
    // pendant le trajet, la page est dans l'objet : ses textes suivent la même réduction (vt : place et taille à l'écran)
    const w0 = this.q > 0 && !menu ? mac.where(m3.at) : null; this.vt = w0 && mac.near > 0 ? { x: w0[0], y: w0[1], s: mac.near } : null;

    // le mur : de vraies lames qui pivotent ; un filet de lumière court dans chaque fente
    this.sU.uScr.value = (sy / M3_U) * 0.9; const sw = this.swap;
    if (this.q < 1) {
      const kz = (Pz - M3_WALL) / Pz, w = W < 700 ? 0.84 : 1.12, half = hw * kz * Z + 1, N = Math.ceil((half * 2) / w), sl = hh * kz * Z + 1.2; c1.set(M3_NIGHT); c2.set(M3_NIGHT); c3.set(M3_LED).multiplyScalar(0.16 + 1.6 * this.peek);
      for (let i = 0; i < N; i++) {
        const x = (i - (N - 1) / 2) * w, u = (x + half) / (half * 2); let a = 0;
        if (sw) a = slatFlip(sw.s, u); a += this.peek * Math.max(0, u * 1.6 - 0.75) * 0.9;
        O.position.set(x, 0, M3_WALL - 0.12); O.rotation.set(0, a, 0); O.updateMatrix(); this.put(this.slats, O.matrix, w / 2 - 0.03, sl, 0.12, 0.05, 0.04, 0, 0, c1, c2, 0.02, 0.56, 1 + ((i * 0.37) % 0.9), 0);
        L.makeTranslation(w / 2 - 0.012, 0, -0.03); M.multiplyMatrices(O.matrix, L); this.put(this.slats, M, 0.012, sl, 0.03, 0.01, 0.005, 0, 0, c3, c3, 0, 1, 0, 0);
      }
    }
    // les objets
    for (const x of this.tex.values()) x.o.visible = false; for (const x of this.emb.values()) x.o.visible = false;
    this.busy = 0; this.fix = [];
    for (const u of this.units) this.unit(u, dt, { W, H, sy, P, Pz, ease, menu, sw });
    for (const o of [this.box, this.tray, this.slats]) { o.instanceMatrix.needsUpdate = true; for (const k of ['iH', 'iC', 'iB', 'iP', 'iM']) o.geometry.attributes[k].needsUpdate = true; o.visible = o.count > 0; }
    this.live = this.busy > 0 || !this.calm || Math.abs(this.peek - this.peekTo) > 0 || (this.dk > 0 && this.dk < 1) || !!sw || (this.q > 0 && this.q < 1);
    return { scene: this.scene, cam: C, machine: menu || this.q > 0, gate: this.q > 0 && !menu, wide: Z, menu };
  }
  unit(u, dt, { W, H, sy, P, Pz, ease, menu, sw }) {
    const T = this.T, r = u.r, y0 = r.y - (u.fixed ? 0 : sy), cx = (r.x + r.w / 2 - W / 2) / M3_U, cy = (H / 2 - y0 - r.h / 2) / M3_U, dr = u.scope === 'drawer';
    const near = (y0 < H + 260 && y0 + r.h > -260) || this.grab?.el === u.el; if (!near && !u.moved) { if (u.head) u.head.o.visible = false; return; }
    // où il est : passage en cours, arrivée, survol, appui
    let p = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, o: 1 }, turn = 0; const ord = Math.min(1, Math.hypot(cx, cy) / (Math.hypot(W, H) / 2 / M3_U));
    if (u.scope === 'view' && this.q > 0) { const k = wave(Math.min(1, this.q / 0.75), 0.1 + ord * 0.6 + u.rnd * 0.3, 0.5); p = risePose(k, u.rnd); turn = k * 2; if (p.z < M3_WALL) p.hide = true; }
    else if (u.scope === 'view' && sw) { const d = (cx * M3_U) / W + 0.5, k = swapTime(sw.s, Math.max(0, Math.min(1, d)), u.old ? -1 : 1); p = swapPose(k, u.old ? -1 : 1, u.rnd); turn = k * 4; if (k >= 1) p.hide = true; }
    else if (this.q > 0 && !dr && !menu) { const e = Math.min(1, this.q / 0.5), k = e * e * (3 - 2 * e), up = u.scope === 'top' ? 1 : u.scope === 'nav' ? -1 : 0; p.y = up * 2.6 * k; p.rx = -up * 1.3 * k; if (!up) { p.x = 2.4 * k; p.ry = 1.2 * k; } p.z = 1.2 * k; p.o = Math.max(0, 1 - 2.2 * k); if (k >= 1) p.hide = true; }
    if (u.wait > 0) { u.wait -= dt; this.busy++; p.o = 0; p.hide = true; } else if (u.born > 0) { u.born = Math.max(0, u.born - dt / 0.62); const e = u.born ** 3; p.z += 5.5 * e; p.y += 1.6 * e; p.rx += -1.5 * e; p.ry += (u.rnd - 0.5) * 1.4 * e; p.o *= Math.min(1, 1.5 - 1.5 * u.born); this.busy++; }
    if (u.fx || u.fy || u.fz) { const k = 1 - ease(9); u.fx *= k; u.fy *= k; u.fz *= k; if (Math.abs(u.fx) + Math.abs(u.fy) + Math.abs(u.fz) < 0.004) u.fx = u.fy = u.fz = 0; p.x += u.fx; p.y += u.fy; p.z += u.fz; this.busy++; }
    if (u.scope === 'pop') { u.in = Math.min(1, (u.in || 0) + dt / 0.26); if (u.in < 1) this.busy++; const e = (1 - u.in) ** 3, z = 1.1, k = (Pz - z) / Pz; p.z = z + 0.5 * e; p.s = k; p.x = cx * k - cx; p.y = cy * k - cy; p.rx -= 1.1 * e; p.o *= Math.min(1, u.in * 2); }
    // la carte tenue à la souris : elle sort du mur et suit la main, les autres lui font de la place
    const g = this.grab?.el === u.el ? this.grab : null;
    if (g) { g.z = (g.z || 0) + (0.95 - (g.z || 0)) * ease(14); const k = (Pz - g.z) / Pz; u.fx = ((g.x - g.dx + r.w / 2 - W / 2) / M3_U) * k - cx; u.fy = ((H / 2 - (g.y - g.dy + r.h / 2)) / M3_U) * k - cy; u.fz = g.z; p.x = u.fx; p.y = u.fy; p.z = u.fz; p.ry += Math.max(-0.3, Math.min(0.3, (g.vx = (g.vx || 0) * 0.86) * 0.012)); this.busy++; }
    const inH = this.hot && u.d && u.el.contains(this.hot), dn = this.down && u.el === this.down, key = u.d?.[4].key, soft = u.el.matches('.card, .pcp, .pc-card, .row-item, .m3-src > button');
    const lt = dn ? (key ? -0.13 : -0.2) : inH && (key || soft) && this.mx != null ? (key ? 0.08 : 0.34) : 0, tx = soft && inH && this.mx != null ? ((this.myy - y0) / r.h - 0.5) * 0.16 : 0, ty = soft && inH && this.mx != null ? ((this.mx - r.x) / r.w - 0.5) * 0.24 : 0, k = ease(dn ? 26 : 13);
    u.l += (lt - u.l) * k; u.tx += (tx - u.tx) * k; u.ty += (ty - u.ty) * k; if (Math.abs(lt - u.l) + Math.abs(tx - u.tx) + Math.abs(ty - u.ty) > 0.003) this.busy++; else { u.l = lt; u.tx = tx; u.ty = ty; }
    p.z += u.l; p.rx += u.tx; p.ry += u.ty;
    if (menu) { u.in = Math.min(1, (u.in || 0) + dt / 0.5); if (u.in < 1) this.busy++; const e = (1 - u.in) ** 3; p.y -= (cy > 0 ? -1 : 1) * 1.6 * e; p.rx += 1.4 * e; p.o = 1 - e; }
    // l'objet dans l'espace
    const O = this.O, M = this.UM ||= new T.Matrix4(), B = this.BM ||= new T.Matrix4(), D = this.DM ||= new T.Matrix4();
    if (dr) { const e = 1 - this.dk, mob = r.w > W * 0.9; if (e > 0) { O.position.set(mob ? 0 : (W / 2) / M3_U, mob ? -(H / 2) / M3_U : 0, 0); O.rotation.set(mob ? 1.75 * e : 0, mob ? 0 : 1.75 * e, 0); O.scale.setScalar(1); O.updateMatrix(); M.copy(O.matrix).multiply(D.makeTranslation(-O.position.x, -O.position.y, 0)); } else M.identity(); p.o = Math.min(1, this.dk * 1.6); }
    else {
      O.position.set(cx + p.x, cy + p.y, p.z); O.rotation.set(p.rx, p.ry, p.rz); O.scale.setScalar(p.s); O.updateMatrix(); M.copy(O.matrix).multiply(D.makeTranslation(-cx, -cy, 0)); O.scale.setScalar(1);
      if (this.dk > 0 && !menu) { B.makeRotationY(0.03 * this.dk); B.setPosition(-0.12 * this.dk, 0, -0.42 * this.dk); M.premultiply(B); }
    }
    this.dom(u, M, p, r, y0, W, H, P);
    if (u.head) { const o = u.head.o; o.visible = near && !p.hide; o.matrix.copy(M).multiply(D.makeTranslation((r.x - W / 2) / M3_U, (H / 2 - y0) / M3_U, 0)); o.matrixWorldNeedsUpdate = true; if (o.visible && !u.old) this.hU.uA.value = turn; this.badge(u, M, p, y0, W, H, turn); }
    if (!u.d || p.hide || !near) return;
    this.solid(u, null, M, { W, H, sy, Pz }, dr ? 40 : 0);
    for (const c of u.kids) {
      if (dr && !c.el.matches('.drawer-head, .drawer-head *')) { const b = (this.dTop = u.r.y + ($('.drawer-head').offsetHeight || 0)); if (c.r.y + c.r.h < b + 4 || c.r.y > H) continue; }
      const h = this.hot && c.el.contains(this.hot), t = this.down && c.el.contains(this.down) ? -0.085 : h && c.d?.[4].key ? 0.05 : 0, on = c.d?.[4].key && c.el.matches('.on, .active, [aria-pressed="true"]') ? -0.07 : 0; c.l += (t + on - c.l) * ease(c.l > t + on ? 26 : 13); if (Math.abs(t + on - c.l) > 0.003) this.busy++;
      if (c.img) { this.plate(c, M, { W, H, sy, Pz }); continue; } this.solid(c, c.up, M, { W, H, sy, Pz }, 0);
    }
    if (g || (u.fixed && !u.old && u.scope !== 'menu')) this.fix.push([u, M.clone(), u.scope === 'pop' ? 2 : dr ? 1 : 0]);
  }
  // un bloc : sa face avant tombe pile sur le rectangle de la page, à la hauteur voulue
  solid(u, up, M, { W, H, sy, Pz }, grow) {
    const d = u.d, r = u.r, o = d[4], tray = d[1] === 'tray', T = this.T, D = this.DM, zf = up ? (up.zf || 0) + Math.max(0.02, d[3] + u.l) : 0; u.zf = tray ? zf - o.d : zf;
    const y0 = r.y - (u.fixed ? 0 : sy), k = (Pz - zf) / Pz, th = up ? Math.max(d[2], d[3] + 0.05) : Math.max(d[2], 0.3), hx = ((r.w / 2) * k) / M3_U, hy = (((r.h + grow) / 2) * k) / M3_U;
    if (hx < 0.02 || hy < 0.01) return;
    D.makeTranslation(((r.x + r.w / 2 - W / 2) * k) / M3_U, ((H / 2 - y0 - (r.h + grow) / 2) * k) / M3_U, zf - th / 2).premultiply(M);
    const b = Math.min(up ? 0.028 : 0.045, hy * 0.6), e = u.el.classList.contains('playing') ? 0.5 : o.key && u.c.r > 0.55 && u.c.b < 0.2 ? 0.12 : 0;
    this.put(tray ? this.tray : u.scope === 'top' ? this.slats : this.box, D, hx, hy, th / 2, (u.rad * k) / M3_U, b, o.rim || 0, o.d ? Math.min(o.d, th * 0.8) : 0, u.c, u.c, o.m || 0, u.off ? 0.8 : o.r, (u.rnd || 0) * 0.9, u.fixed && !u.old ? (u.scope === 'pop' || u.dr === 2 ? -3 : u.scope === 'drawer' || u.dr ? -2 : -1) : e);
  }
  plate(c, M, { W, H, sy, Pz }) {
    const t = this.cover(c); if (!t.ok) return; const r = c.r, y0 = r.y - (c.fixed ? 0 : sy), z = (c.up.zf || 0) + 0.012, k = (Pz - z) / Pz, m = 6, w = r.w - m * 2, h = r.h - m, a = w / h, D = this.DM, tx = t.t;
    if (t.ar > a) { tx.repeat.set(a / t.ar, 1); tx.offset.set((1 - a / t.ar) / 2, 0); } else { tx.repeat.set(1, t.ar / a); tx.offset.set(0, (1 - t.ar / a) / 2); }
    D.makeTranslation(((r.x + r.w / 2 - W / 2) * k) / M3_U, ((H / 2 - y0 - m - h / 2) * k) / M3_U, z); D.scale(this.V3 = (this.V3 || new this.T.Vector3()).set((w * k) / M3_U, (h * k) / M3_U, 1)); t.o.matrix.copy(D).premultiply(M); t.o.matrixWorldNeedsUpdate = true; t.o.visible = true;
  }
  badge(u, M, p, y0, W, H, turn) {
    if (p.hide || u.r.h < 20) return; const id = u.badge, e = this.emblem(id); if (!e) return;
    const hero = u.el.matches('.hero-title'), s = getComputedStyle(u.el), pd = parseFloat(hero ? s.paddingTop : s.paddingLeft); if (pd < 30) return; if (hero && u.r.h < pd) return;
    const z = hero ? pd * 0.9 : pd * 0.86, x = hero ? u.r.x + u.r.w / 2 : u.r.x + pd * 0.45, y = hero ? y0 + pd * 0.45 : y0 + u.r.h / 2, D = this.DM;
    D.makeTranslation((x - W / 2) / M3_U, (H / 2 - y) / M3_U, -0.15); e.o.matrix.copy(M).multiply(D); e.o.matrixWorldNeedsUpdate = true; e.i.scale.setScalar(1); e.i.rotation.set(0.08, 0.42 * Math.sin(this.t * 0.7) + turn * 1.4 + this.ox * 0.12, 0);
    const g = this.mac.geo[id].boundingBox; e.i.scale.setScalar(z / M3_U / Math.max(g.max.y - g.min.y, (g.max.x - g.min.x) * (id === 'sounds' ? 1.06 : 0.9))); e.o.visible = true;
  }
  // la même transformation pour le texte : projection de la caméra écrite en matrice CSS
  dom(u, M, p, r, y0, W, H, P) {
    const s = u.el.style, m = M.elements, V = this.vt, flat = !V && p.o >= 1 && Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14]) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[6]) < 1e-5;
    if (flat) { if (u.moved) { s.transform = s.transformOrigin = s.opacity = ''; u.moved = false; } return; }
    u.moved = true; const face = m[10], op = p.hide ? 0 : p.o * Math.max(0, Math.min(1, (face - 0.12) * 4)) * (V ? Math.max(0, Math.min(1, (V.s - (u.scope === 'view' ? 0.3 : 0.9)) / (u.scope === 'view' ? 0.3 : 0.1))) * (y0 + r.h > H + 4 ? Math.max(0, (V.s - 0.93) / 0.07) : 1) : 1); s.opacity = op < 0.995 ? op.toFixed(3) : '';
    if (u.scope === 'top' && document.body.classList.contains('mobile')) return;  // la barre du bas y est fixée
    const T = this.T, A = this.A ||= new T.Matrix4(), Q = this.Q ||= new T.Matrix4(), ex = this.ox * M3_U, ey = -this.oy * M3_U;
    A.makeTranslation(r.x - W / 2, y0 - H / 2, 0);
    Q.set(m[0], -m[4], m[8], m[12] * M3_U, -m[1], m[5], -m[9], -m[13] * M3_U, m[2], -m[6], m[10], m[14] * M3_U, 0, 0, 0, 1); A.premultiply(Q);
    Q.makeTranslation(-ex, -ey, 0); A.premultiply(Q); Q.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / P, 1); A.premultiply(Q); Q.makeTranslation(W / 2 + ex - r.x, H / 2 + ey - y0, 0); A.premultiply(Q);
    if (V) { Q.set(V.s, 0, 0, V.x - r.x + V.s * (r.x - W / 2), 0, V.s, 0, V.y - y0 + V.s * (y0 - H / 2), 0, 0, 1, 0, 0, 0, 0, 1); A.premultiply(Q); }
    const e = A.elements; e[2] = e[6] = e[14] = 0; e[10] = 1; s.transformOrigin = '0 0'; s.transform = `matrix3d(${Array.from(e, (v) => +v.toFixed(7)).join(',')})`;
  }
  // après l'image : on recopie l'en-tête, la barre du bas, le lecteur et la fiche au-dessus des textes
  after() {
    const cv = this.mac.canvas, w = cv.width, h = cv.height, k = w / this.W, T = this.T, v = this.v ||= new T.Vector3();
    this.over.forEach((c, i) => {
      const L = this.q > 0 && !m3.menu ? [] : this.fix.filter((f) => f[2] === i), el = c.canvas; if (!L.length) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; } else c.clearRect(0, 0, w, h); el.style.display = 'block'; c.save(); c.beginPath();
      for (const [u, M] of L) {
        const r = u.r, t = Math.max(u.d[2], 0.3), P = []; for (const x of [r.x, r.x + r.w]) for (const y of [r.y - (u.fixed ? 0 : this.lastY), r.y - (u.fixed ? 0 : this.lastY) + r.h + (i === 1 ? 40 : 0)]) for (const z of [0, -t]) { v.set((x - this.W / 2) / M3_U, (this.H / 2 - y) / M3_U, z).applyMatrix4(M).project(this.cam); P.push([(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h]); }
        const q = hull(P); q.forEach((a, j) => (j ? c.lineTo(a[0], a[1]) : c.moveTo(a[0], a[1]))); c.closePath();
      }
      c.clip(); c.drawImage(cv, 0, 0); c.restore(); void k;
    });
  }
}
function hull(P) { P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const f = (L) => { const o = []; for (const p of L) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (p[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (p[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(p); } o.pop(); return o; }; return [...f(P), ...f(P.slice().reverse())]; }
