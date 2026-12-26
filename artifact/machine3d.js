// ===== Mode 3D : la machine géante (menu principal) et l'interface en volume (sous-menus).
// Inséré dans app.js à la construction, après studio3d.js et special3d.js (w3Three, w3SpSculpt…).
// En option : rien n'est chargé ni changé tant que le mode n'est pas allumé (bouton « 3D »).
// Formes et places des postes : src/core/machine.js. Style : artifact/mode3d.css.

// ---------- niveaux de qualité (baissés tout seuls si l'appareil rame)
const M3_TIERS = [
  { h: 0.085, shadow: 1024, refl: 0, ao: false, dpr: 1, samples: 2, phys: false },
  { h: 0.07, shadow: 1024, refl: 0.35, ao: false, dpr: 1.5, samples: 4, phys: false },
  { h: 0.052, shadow: 2048, refl: 0.5, ao: true, dpr: 1.75, samples: 4, phys: true },
];
const M3_METAL = { l: MACHINE_MAT.l[0], s: MACHINE_MAT.s[0] };
const M3_SHAPE_V = 'v6';  // à changer quand les formes changent : les anciennes gardées sont oubliées

const M3_NOISE = `
float m3h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float m3n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(m3h(i), m3h(i+vec2(1,0)), f.x), mix(m3h(i+vec2(0,1)), m3h(i+vec2(1,1)), f.x), f.y); }
float m3f(vec2 p){ return m3n(p)*.55 + m3n(p*2.1+7.3)*.28 + m3n(p*4.3+1.7)*.17; }
`;
const M3_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const M3_FULL_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// le verre de la loupe : la pochette de la prod qui passe dessous, grossie, et une onde qui bat
const M3_LENS_FS = `
varying vec2 vUv; uniform float uT, uBeat, uHot, uMix, uHasA, uHasB; uniform sampler2D tA, tB; ${M3_NOISE}
vec3 cover(sampler2D t, vec2 q){ return texture2D(t, clamp(q * vec2(.36, .62) + .5, 0., 1.)).rgb; }
void main(){
  vec2 q = vUv * 2. - 1.; float r = length(q); if (r > 1.) discard;
  float a = atan(q.y, q.x);
  vec2 z = q * (.62 + .38 * r * r);
  vec3 idle = mix(vec3(.05,.022,.006), vec3(.42,.17,.03), smoothstep(1., .1, r) * (.45 + .55 * m3f(q * 2.4 + uT * .15)));
  vec3 A = uHasA > .5 ? cover(tA, z) : idle, B = uHasB > .5 ? cover(tB, z) : idle;
  vec3 c = mix(A, B, uMix); c = pow(c, vec3(2.0)) * .95 + idle * .22;
  float w = .5 + .5 * sin(a * 9. + uT * 1.7) * sin(a * 5. - uT * 2.3);
  float R = .8 + .07 * w * (.4 + uBeat);
  float ln = smoothstep(.016, .0, abs(r - R)) + .3 * smoothstep(.07, .0, abs(r - R));
  float tick = step(.5, fract(a / 6.28318 * 72.)) * smoothstep(.012, .0, abs(r - .93));
  float sweep = pow(fract((a + 3.14159) / 6.28318 - uT * .12), 9.) * smoothstep(1., .2, r);
  c += vec3(1.9, .86, .22) * (ln * (.8 + uBeat) + tick * .5 + sweep * .16) * (1. + uHot * .8);
  c += vec3(1.5, .7, .2) * pow(r, 9.) * (.7 + uHot);
  float hl = smoothstep(.12, 0., abs(length(q - vec2(.16, -.2)) - 1.02)) * smoothstep(-.1, .75, dot(normalize(q), normalize(vec2(-.6, .8))));
  c += vec3(1., .96, .9) * hl * .55;
  gl_FragColor = vec4(c, .97);
}`;
// les écrans des postes : 1 pub verticale avec paroles, 2 téléchargement, 3 liste du téléphone
const M3_SCREEN_FS = `
varying vec2 vUv; uniform float uT, uBeat, uHot, uMode, uVal; uniform vec3 uCol; ${M3_NOISE}
float bx(vec2 p, vec2 c, vec2 h, float r){ vec2 d = abs(p - c) - h + r; return smoothstep(.006, -.006, length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r); }
void main(){
  vec2 u = vUv; vec3 c = vec3(0.);
  if (uMode < 1.5) {
    float s = floor(uT * .4), f = fract(uT * .4);
    vec3 a = mix(vec3(1., .5, .14), vec3(.16, .26, .42), .5 + .5 * cos(s * 1.7)), b = mix(vec3(.12, .2, .33), vec3(1., .72, .4), .5 + .5 * cos(s * 2.3));
    c = mix(a, b, u.y + .25 * sin(u.x * 3. + uT)) * (.25 + .3 * m3f(u * vec2(3., 5.) + uT * .2));
    vec2 p = u - vec2(.5, .42); float hd = smoothstep(.02, 0., length(p * vec2(1., 1.7) - vec2(0., .27)) - .12) + smoothstep(.02, 0., length(p * vec2(1., .9) + vec2(0., .22)) - .29);
    c *= 1. - .85 * min(1., hd);
    for (int i = 0; i < 3; i++) { float k = float(i); float on = step(k * .28, f); c += on * vec3(1.6) * bx(u, vec2(.5, .36 - k * .085), vec2(.2 + .16 * m3h(vec2(s, k)), .026), .012); }
    c += vec3(2., .5, .15) * bx(u, vec2(.5 * f, .035), vec2(.5 * f, .012), .004);
  } else if (uMode < 2.5) {
    c = uCol * .05 + uCol * .05 * m3n(u * vec2(2., 90.) + uT);
    c += uCol * .5 * bx(u, vec2(.5, .3), vec2(.4, .07), .02) * (1. - bx(u, vec2(.5, .3), vec2(.392, .056), .015));
    float pr = uVal > 0. ? uVal : fract(uT * .13); c += uCol * 1.7 * bx(u, vec2(.12 + .38 * pr, .3), vec2(.38 * pr, .042), .01) * step(.12, fract(u.x * 18.));
    float y = fract(uT * .55); vec2 p = u - vec2(.5, .74 - .08 * y);
    float ar = max(smoothstep(.01, 0., abs(p.x) - .035) * step(-.04, p.y) * step(p.y, .12), smoothstep(.008, 0., abs(p.x) - (.1 + p.y + .02)) * step(-.12, p.y) * step(p.y, -.02));
    c += uCol * 1.8 * ar;
    c += uCol * 1.1 * bx(u, vec2(.5, .47), vec2(.16, .012), .004);
    c *= .82 + .18 * sin(u.y * 260.);
  } else {
    c = vec3(.012, .02, .05) + vec3(.02,.03,.08) * u.y;
    for (int i = 0; i < 5; i++) { float k = float(i); float y = fract(.86 - k * .19 + uT * .03); vec3 a = mix(vec3(1., .55, .18), vec3(.8, .72, .58), fract(k * .4));
      c += a * .8 * bx(u, vec2(.2, y), vec2(.1, .055), .015) + vec3(.75) * bx(u, vec2(.6, y + .02), vec2(.24, .012), .006) + vec3(.25) * bx(u, vec2(.52, y - .022), vec2(.16, .009), .004); }
  }
  vec2 e = smoothstep(0., .05, u) * smoothstep(0., .05, 1. - u);
  float gl = smoothstep(.0, .5, u.y - u.x * .6 - .25) * .04;
  gl_FragColor = vec4((c * e.x * e.y + gl) * (1. + uHot * .7), 1.);
}`;
// la porte : la surface de chaque objet par laquelle on entre (le verre de la loupe, l'écran de Promo, le cœur…).
// Elle s'allume, puis on y voit la vraie page, en 3D ; à la fin du trajet elle remplit l'écran au pixel près.
const M3_GATE_VS = 'varying vec2 vL; void main(){ vL = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const M3_GATE_FS = `
varying vec2 vL; uniform sampler2D tP; uniform vec2 uH; uniform float uE, uZ;
void main(){
  vec2 u = vL / (2. * uH * uZ) + .5, o = max(abs(u - .5) - .5, 0.); vec3 c = texture2D(tP, clamp(u, .002, .998)).rgb;
  c = mix(c, vec3(.012, .026, .05), smoothstep(0., .015, max(o.x, o.y)));
  float in1 = smoothstep(.1, .3, uE), pg = smoothstep(.26, .56, uE); vec2 q = vL / length(uH);
  c = mix(vec3(2.1, 1.05, .34) * (.35 + .9 * exp(-dot(q, q) * 2.2)), c, pg);
  gl_FragColor = vec4(c, in1);
}`;
// le grand écran de « Mes sons » : la fiche du son, son onde qui avance, et le suivant qui pousse
const M3_TV_FS = `
varying vec2 vUv; uniform sampler2D tA, tB; uniform float uMix, uT, uK, uBeat, uHot, uSA, uSB; ${M3_NOISE}
vec3 one(sampler2D t, vec2 u, float seed, float k){
  vec3 c = texture2D(t, u).rgb; float n = 64., x = (u.x - .055) / .89, i = floor(x * n), f = fract(x * n);
  float a = .16 + .84 * pow(m3n(vec2(i * .33, seed)), 1.4) * (.55 + .45 * m3h(vec2(i, seed))); a *= .8 + .2 * sin(uT * 5. + i) * (.5 + uBeat);
  float b = step(0., x) * step(x, 1.) * smoothstep(.1, .2, f) * smoothstep(.9, .8, f) * smoothstep(.012, 0., abs(u.y - .19) - .125 * a);
  return mix(c, i / n < k ? vec3(1.9, .82, .16) : vec3(.5, .53, .58), b);
}
void main(){
  float x = vUv.x + uMix * 1.04; vec3 c = x < 1. ? one(tA, vec2(x, vUv.y), uSA, uK) : x > 1.04 ? one(tB, vec2(x - 1.04, vUv.y), uSB, 0.) : vec3(.01);
  c *= .92 + .08 * sin(vUv.y * 700.); vec2 e = smoothstep(0., .012, vUv) * smoothstep(0., .012, 1. - vUv);
  gl_FragColor = vec4(c * e.x * e.y * (1.05 + .4 * uHot), 1.);
}`;
const M3_SMOKE_VS = `
attribute vec4 aS; uniform float uT, uHot, uZ; uniform vec3 uO; varying vec2 vUv; varying float vA, vS; varying vec3 vP;
void main(){
  float age = fract(aS.x + uT * (.055 + .03 * uHot) * (.8 + .4 * aS.y)); vA = age; vS = aS.z; vUv = uv;
  float rise = 6.6 * pow(age, .82);
  vec3 p = uO + uZ * vec3(.12 * sin(aS.w * 6.) + 2.6 * pow(age, 1.7) + .45 * sin(uT * .5 + aS.z * 6. + rise) * age, rise, -1.6 * age * age + .4 * cos(uT * .4 + aS.z * 9.) * age);
  vP = p; float a = aS.z * 6.28 + uT * .12 * (aS.y - .5); float sz = (.42 + 2.3 * pow(age, .75)) * (.8 + .4 * aS.w) * uZ;
  vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * sz;
  vec4 mv = viewMatrix * vec4(p, 1.); mv.xy += q; gl_Position = projectionMatrix * mv;
}`;
const M3_SMOKE_FS = `
varying vec2 vUv; varying float vA, vS; varying vec3 vP; uniform float uT, uHot, uBeat; ${M3_NOISE}
void main(){
  vec2 q = vUv * 2. - 1.; float r = length(q);
  float n = m3f(q * 1.7 + vS * 40. + vec2(0., -uT * .12)); float d = smoothstep(1., .15, r + (n - .5) * 1.1);
  float a = d * smoothstep(0., .06, vA) * pow(1. - vA, 1.4) * .5;
  float up = smoothstep(-.8, .9, q.y + (n - .5));
  vec3 c = mix(vec3(.05, .05, .055), vec3(.36, .37, .4), up * .8 + n * .2);
  c += vec3(1.7, .52, .12) * pow(1. - vA, 9.) * (1.1 + uBeat + uHot) * (1. - up * .5);
  gl_FragColor = vec4(c, a);
}`;
// faisceau de projecteur : visible dans la poussière, transparent sur ses bords
const M3_BEAM_VS = 'varying float vL; varying vec3 vN, vV; void main(){ vL = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }';
const M3_BEAM_FS = 'varying float vL; varying vec3 vN, vV; uniform vec3 uCol; uniform float uK; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.6); gl_FragColor = vec4(uCol * uK * e * pow(vL, 2.2), 1.); }';

const M3_AO_FS = `
varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uPI; uniform mat4 uP; uniform vec2 uRes;
vec3 vp(vec2 u){ vec4 p = uPI * vec4(vec3(u, texture2D(tDepth, u).x) * 2. - 1., 1.); return p.xyz / p.w; }
void main(){
  vec3 p = vp(vUv); if (p.z < -80.) { gl_FragColor = vec4(1.); return; }
  vec2 e = 1. / uRes; vec3 r = vp(vUv + vec2(e.x, 0.)) - p, l = p - vp(vUv - vec2(e.x, 0.)), t = vp(vUv + vec2(0., e.y)) - p, b = p - vp(vUv - vec2(0., e.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float rnd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float R = 1.1, rs = min(.12, R * uP[1][1] * .5 / -p.z), occ = 0.;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + rnd) * 2.39996, k = sqrt((float(i) + rnd) / 12.) * rs;
    vec3 v = vp(vUv + vec2(cos(a) * k * uRes.y / uRes.x, sin(a) * k)) - p; float vv = dot(v, v);
    occ += max(0., dot(v, n) - .03) / (vv + .06) * smoothstep(R * R * 1.6, 0., vv);
  }
  gl_FragColor = vec4(vec3(clamp(1. - occ * .17, 0., 1.)), 1.);
}`;
const M3_DOWN_FS = `
varying vec2 vUv; uniform sampler2D t; uniform vec2 uPx; uniform float uCut;
void main(){ vec3 c = vec3(0.); float w = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float k = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); vec3 s = min(texture2D(t, vUv + vec2(x, y) * uPx).rgb, vec3(24.)); float m = max(s.r, max(s.g, s.b)); s *= uCut > 0. ? smoothstep(uCut, uCut * 2.2, m) : 1.; k /= 1. + (uCut > 0. ? m * .4 : 0.); c += s * k; w += k; }
  gl_FragColor = vec4(c / w, 1.); }`;
const M3_UP_FS = `
varying vec2 vUv; uniform sampler2D t, tLow; uniform vec2 uPx;
void main(){ vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tLow, vUv + vec2(x, y) * uPx).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
  gl_FragColor = vec4(texture2D(t, vUv).rgb + c / 16. * .92, 1.); }`;
const M3_OUT_FS = `
varying vec2 vUv; uniform sampler2D t, tBloom, tAo; uniform vec2 uRes; uniform float uT, uDive, uAo, uVig; uniform vec3 uDiveCol; uniform vec2 uDiveC;
vec3 aces(vec3 x){ x *= .82; vec3 a = x * (x * 2.51 + .03), b = x * (x * 2.43 + .59) + .14; return clamp(a / b, 0., 1.); }
void main(){
  vec3 c;
  if (uDive > .001) { c = vec3(0.); vec2 d = (uDiveC - vUv) * uDive * .32; float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); for (int i = 0; i < 10; i++) c += texture2D(t, vUv + d * (float(i) + j) / 10.).rgb; c /= 10.; }
  else c = texture2D(t, vUv).rgb;
  if (uAo > .5) { float a = 0.; vec2 px = 2. / uRes; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) a += texture2D(tAo, vUv + (vec2(x, y) - 1.5) * px).r; a /= 16.; float lum = dot(c, vec3(.3, .6, .1)); c *= mix(a, 1., smoothstep(.8, 2.5, lum)); }
  c += texture2D(tBloom, vUv).rgb * .115;
  c += uDiveCol * uDive * uDive * smoothstep(1.1, .0, distance(vUv, uDiveC)) * 1.4;
  vec2 q = vUv - .5; c *= 1. - uVig * smoothstep(.32, .95, length(q * vec2(1.02, .92)));
  c = aces(c);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (fract(sin(dot(gl_FragCoord.xy + fract(uT) * 91., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022;
  gl_FragColor = vec4(c, 1.);
}`;

// ---------- formes gardées d'une fois sur l'autre (sculpter prend quelques secondes la première fois)
const m3Store = {
  db: null,
  open() { return this.db ||= new Promise((ok) => { try { const r = indexedDB.open('melofinds-3d', 1); r.onupgradeneeded = () => r.result.createObjectStore('g'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null); } catch { ok(null); } }); },
  async get(k) { const db = await this.open(); if (!db) return null; return new Promise((ok) => { try { const q = db.transaction('g').objectStore('g').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch { ok(null); } }); },
  async set(k, v) {
    const db = await this.open(); if (!db) return;
    try { const s = db.transaction('g', 'readwrite').objectStore('g'); s.put(v, k); const q = s.getAllKeys(); q.onsuccess = () => { for (const o of q.result) if (!String(o).startsWith(M3_SHAPE_V)) s.delete(o); }; } catch { /* plein ou privé : on recalculera */ }
  },
};

// les pièces sont sculptées à côté (workers, plusieurs à la fois) : la page ne se fige pas. Le worker
// reprend le moteur tel qu'il est dans la page (<script id="mfCore">). Interdit ici ? On sculpte sur place.
const m3W = { list: null, wait: [], busy: 0 };
function m3Work(id, h, a, b) {
  if (!m3W.list) {
    m3W.list = [];
    try {
      const url = URL.createObjectURL(new Blob([$('#mfCore').textContent, '\nonmessage = (e) => { const [id, h, a, b] = e.data; const r = machineSculpt(id, h, a, b); postMessage(r, [r.pos.buffer, r.nor.buffer, r.col.buffer, r.mat.buffer, r.idx.buffer]); };'], { type: 'text/javascript' }));
      for (let i = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)); i > 0; i--) m3W.list.push(new Worker(url));
    } catch { m3W.list = []; }
  }
  const here = () => new Promise((ok) => setTimeout(() => ok(machineSculpt(id, h, a, b)), 0));
  if (!m3W.list.length) return here();
  return new Promise((ok) => { m3W.wait.push({ msg: [id, h, a, b], ok, here }); m3WorkNext(); });
}
function m3WorkNext() {
  for (const w of m3W.list) {
    if (w.job || !m3W.wait.length) continue;
    const j = w.job = m3W.wait.shift();
    w.onmessage = (e) => { w.job = null; j.ok(e.data); m3WorkNext(); };
    w.onerror = () => { m3W.list = m3W.list.filter((x) => x !== w); j.here().then(j.ok); if (m3W.list.length) m3WorkNext(); else m3W.wait.splice(0).forEach((q) => q.here().then(q.ok)); };
    w.postMessage(j.msg);
  }
}
function m3WorkEnd() { (m3W.list || []).forEach((w) => w.terminate()); m3W.list = null; }

class M3Machine {
  constructor(canvas, hooks) { this.canvas = canvas; this.hooks = hooks; this.ups = []; this.stations = []; this.t = 0; this.pan = 0; this.panTo = 0; this.lift = 0; this.liftTo = 0; this.zoom = 1; this.zoomTo = 1; this.px = 0; this.py = 0; this.hot = null; this.e = 0; this.at = 'search'; this.fly = 0; this.beat = 0; this.ms = []; this.trash = []; }

  async init(progress) {
    const T = this.T = await w3Three();
    const small = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
    this.tier = local.get('m3Tier', null) ?? (small || (navigator.hardwareConcurrency || 8) <= 4 ? 1 : 2);
    this.q = { ...M3_TIERS[this.tier] };
    const r = this.r = new T.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    r.setPixelRatio(1);
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.hooks.lost?.(); });
    this.scene = new T.Scene();
    this.scene.background = new T.Color(0x0a131e);
    this.scene.fog = new T.FogExp2(0x0a131e, 0.0165);
    this.cam = new T.PerspectiveCamera(34, 1.6, 0.12, 140);
    this.full = new T.Mesh(new T.PlaneGeometry(2, 2));
    this.full.frustumCulled = false;
    this.fullCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.passes = {};
    try { await Promise.race([Promise.all([document.fonts.load('800 92px "Inter"')]), new Promise((ok) => setTimeout(ok, 1500))]); } catch { /* police de secours */ }
    this.env();
    this.mats();
    this.lights();
    const list = MACHINE_STATIONS.filter((s) => !s.need || ($(s.need) && !$(s.need).hidden));
    const jobs = [...list.map((s) => s.id), ...(list.some((s) => s.id === 'saved') ? ['heart'] : []), ...(list.some((s) => s.id === 'verify') ? ['stamp'] : [])];
    const geo = {}; let done = 0;
    await Promise.all(jobs.map(async (id) => { geo[id] = await this.sculpt(id, list.find((s) => s.id === id) || (id === 'heart' ? { a: 0xd9482a, b: 0xd9482a } : { a: MACHINE_PAL.ivory, b: MACHINE_PAL.night })); progress(++done / (jobs.length + 1)); }));
    m3WorkEnd();
    this.geo = geo;
    this.room();
    this.belt();
    for (const s of list) this.station(s);
    progress(1);
    this.camera(0, true);
    return this;
  }
  // des postes arrivés après coup (le logiciel PC vient de se relier à la page) : sculptés et posés à leur place
  sync() {
    return (this.syncing = (this.syncing || Promise.resolve()).then(async () => {
      const add = MACHINE_STATIONS.filter((s) => (!s.need || ($(s.need) && !$(s.need).hidden)) && !this.stations.some((x) => x.id === s.id)); if (!add.length || this.lost) return;
      const geo = await Promise.all(add.map((s) => this.sculpt(s.id, s))); m3WorkEnd();
      add.forEach((s, i) => { this.geo[s.id] = geo[i]; this.station(s); });
      const o = (s) => MACHINE_STATIONS.findIndex((x) => x.id === s.id); this.stations.sort((a, b) => o(a) - o(b));
      this.layout(this.portrait); this.W = 0; m3Size(); m3Dock(); m3Paint(); m3Wake(1500);
    }));
  }
  // une pièce sculptée → géométrie (gardée dans le navigateur)
  async sculpt(id, st) {
    const T = this.T, h = id === 'heart' || id === 'stamp' ? this.q.h * 0.62 : id === 'search' ? this.q.h * 1.12 : this.q.h;
    const key = `${M3_SHAPE_V}|${id}|${h.toFixed(4)}`;
    let k = await m3Store.get(key);
    if (!k) { k = await m3Work(id, h, st.a ?? MACHINE_PAL.ivory, st.b ?? MACHINE_PAL.night); m3Store.set(key, k); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(k.pos, 3)); g.setAttribute('normal', new T.BufferAttribute(k.nor, 3, true));
    g.setAttribute('color', new T.BufferAttribute(k.col, 3)); g.setAttribute('aMat', new T.BufferAttribute(k.mat, 4, true));
    g.setIndex(new T.BufferAttribute(k.idx, 1)); g.computeBoundingSphere();
    return g;
  }

  // reflets du studio : boîtes à lumière chaudes au plafond, bandes froides sur les côtés
  env() {
    const T = this.T, s = new T.Scene(), g = new T.BoxGeometry(1, 1, 1);
    s.background = new T.Color(0x0a1018);
    const add = (x, y, z, sx, sy, sz, c, k) => { const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); s.add(m); };
    add(0, -6, 0, 40, 0.5, 40, 0x131a24, 1);
    add(-6, 11, 4, 7, 0.3, 3, 0xffdcae, 14); add(6, 11, 4, 7, 0.3, 3, 0xffe9cc, 11); add(0, 11, -6, 14, 0.3, 1.5, 0xffc98a, 8);
    add(-14, 3, 2, 0.3, 9, 1.4, 0x9fd4ff, 5); add(14, 3, 2, 0.3, 9, 1.4, 0x9fd4ff, 4);
    add(0, 3, 15, 12, 1.2, 0.3, 0xffe2bd, 3); add(-9, 1, 13, 2, 5, 0.3, 0xffa54a, 3);
    const p = new T.PMREMGenerator(this.r);
    this.scene.environment = p.fromScene(s, 0.03).texture;
    this.scene.environmentIntensity = 0.62;
    p.dispose(); g.dispose();
  }
  mats() {
    const T = this.T, P = this.q.phys ? T.MeshPhysicalMaterial : T.MeshStandardMaterial;
    // une seule matière pour toute la carrosserie : métal, rugosité et vernis sont donnés sommet par sommet
    const sculpt = new P({ vertexColors: true, roughness: 1, metalness: 1, ...(this.q.phys ? { clearcoat: 0.85, clearcoatRoughness: 0.16 } : {}) });
    sculpt.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aMat; varying vec3 vMt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMt = aMat.xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMt;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMt.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMt.x;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vMt.z;\n#endif');
    };
    this.M = {
      sculpt,
      brass: new T.MeshStandardMaterial({ color: M3_METAL.l, metalness: 1, roughness: 0.27 }),
      steel: new T.MeshStandardMaterial({ color: M3_METAL.s, metalness: 1, roughness: 0.36 }),
      dark: new T.MeshStandardMaterial({ color: 0x131c27, roughness: 0.6, metalness: 0.35 }),
      rubber: new T.MeshStandardMaterial({ color: 0x0d141c, roughness: 0.86 }),
      wall: new T.MeshStandardMaterial({ color: 0x1c2b3e, roughness: 0.5, metalness: 0.15, side: T.DoubleSide }),
      lac: new P({ color: 0x1b2e47, roughness: 0.66, metalness: 0, ...(this.q.phys ? { clearcoat: 0.25, clearcoatRoughness: 0.35 } : {}) }),
      cream: new P({ color: 0xeadfc8, roughness: 0.45, ...(this.q.phys ? { clearcoat: 0.6, clearcoatRoughness: 0.2 } : {}) }),
    };
  }
  glow(hex, k = 2) { return new this.T.MeshBasicMaterial({ color: new this.T.Color(hex).multiplyScalar(k) }); }
  lights() {
    const T = this.T, sc = this.scene;
    sc.add(new T.HemisphereLight(0xc3d3e8, 0x2a3140, 0.75));
    const key = this.key = new T.SpotLight(0xfff0dc, 5600, 90, 0.66, 0.7, 2);
    // placée par layout()
    key.castShadow = true;
    key.shadow.mapSize.set(this.q.shadow, this.q.shadow);
    key.shadow.camera.near = 8; key.shadow.camera.far = 60; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.035; key.shadow.radius = 5;
    sc.add(key, key.target);
    const rim = this.rim = new T.SpotLight(0x9cc4ff, 1100, 70, 0.8, 0.9, 2);
    sc.add(rim, rim.target);
    const lens = this.lensL = new T.SpotLight(0xffa53a, 260, 12, 0.5, 0.7, 2);
    lens.position.set(LOUPE.c[0], LOUPE.c[1], 0.7); lens.target.position.set(LOUPE.c[0], 1.5, TAPIS.z);
    sc.add(lens, lens.target);
  }
  mesh(g, m, x = 0, y = 0, z = 0, parent = this.scene, shadow = true) { const o = new this.T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; }
  // boîte aux arêtes adoucies (biseau)
  slab(w, h, d, b = 0.05, r = 0.06) {
    const T = this.T, s = new T.Shape(), x = w / 2 - b, y = h / 2 - b;
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
    const g = new T.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * b), bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 4 });
    g.translate(0, 0, -d / 2 + b);
    return g;
  }
  inst(g, m, list, parent = this.scene, shadow = true) {
    const T = this.T, o = new T.InstancedMesh(g, m, list.length), d = new T.Object3D();
    list.forEach((p, i) => { d.position.set(p[0], p[1], p[2]); d.rotation.set(p[3] || 0, p[4] || 0, p[5] || 0, 'YXZ'); d.scale.set(p[6] ?? 1, p[7] ?? 1, p[8] ?? 1); d.updateMatrix(); o.setMatrixAt(i, d.matrix); });
    o.castShadow = shadow; o.receiveShadow = true; o.frustumCulled = false;
    parent.add(o);
    return o;
  }
  tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new this.T.CanvasTexture(c); t.colorSpace = this.T.SRGBColorSpace; t.anisotropy = 8; return t; }

  // ---------- la salle : sol poli, le corps de la machine en arc de cercle, le pont de lumières
  room() {
    const T = this.T, sc = this.scene, M = this.M;
    const fl = new T.MeshStandardMaterial({ color: 0x18222e, roughness: 0.5, metalness: 0.15 });
    this.reflU = { tR: { value: null }, uTM: { value: new T.Matrix4() }, uRK: { value: this.q.refl ? 1 : 0 } };
    fl.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.reflU);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uTM; varying vec4 vR; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz; vR = uTM * vec4(vW, 1.);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tR; uniform float uRK; varying vec4 vR; varying vec3 vW; ${M3_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float m3a = m3f(vW.xz * .55), m3b = m3f(vW.xz * 3.1 + 4.);
          diffuseColor.rgb *= .72 + .42 * m3a + .18 * m3b;
          `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(.34 + .5 * m3a, .2, .95);')
        .replace('#include <opaque_fragment>', `
          if (uRK > .5) { vec2 ru = vR.xy / vR.w + (vec2(m3b, m3a) - .5) * .006; float bl = 1.2 + 3.4 * m3a; vec3 rc = vec3(0.);
            for (int i = 0; i < 4; i++) rc += min(texture2D(tR, ru + (vec2(float(i & 1), float(i >> 1)) - .5) * .0016 * bl, bl).rgb, vec3(6.));
            float fr = .07 + .6 * pow(1. - max(0., dot(normalize(vViewPosition), normal)), 3.2); outgoingLight += rc * .25 * fr * (1.25 - m3a * .8); }
          #include <opaque_fragment>`);
    };
    this.floor = this.mesh(new T.CircleGeometry(70, 48).rotateX(-Math.PI / 2), fl, 0, 0, 0, sc, false);
    // le fond : un grand dégradé nuit, et un soleil d'ambre juste derrière la loupe
    const wm = this.wallM = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { uB: { value: 0 } }, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 vP; uniform float uB;
      void main(){ vec2 q = vec2(atan(vP.x, -vP.z) * 24., vP.y - 6.); float r = length(q * vec2(.8, 1.));
        vec3 c = mix(vec3(.007, .014, .026), vec3(.02, .042, .078), exp(-r * r * .0032)); c += vec3(1., .5, .16) * (.34 + .1 * uB) * exp(-r * r * .05); gl_FragColor = vec4(c, 1.); }` });
    const sky = this.mesh(new T.CylinderGeometry(24, 24, 90, 72, 1, true), wm, 0, 0, 0, sc, false); sky.receiveShadow = false; sky.renderOrder = -1;
    // les rayons autour de la loupe : une lame de laiton, une lame de nuit
    const ray = (n, r0, r1, w, off, m, z) => this.inst(this.slab(w, r1 - r0, 0.16, 0.03, 0.04).translate(0, (r0 + r1) / 2, 0), m, Array.from({ length: n }, (_, i) => [LOUPE.c[0], LOUPE.c[1], z, 0, 0, ((i + off) / n) * Math.PI * 2]), sc);
    ray(30, 2.7, 4.85, 0.13, 0, this.M.brass, -1.9); ray(30, 2.7, 4.3, 0.42, 0.5, this.M.lac, -2.0);
    this.sunM = this.glow(0xffa53a, 1.2); this.mesh(new T.TorusGeometry(3.05, 0.05, 8, 120), this.sunM, LOUPE.c[0], LOUPE.c[1], -1.7, sc, false);
    this.edgeM = this.glow(0xffa53a, 1.6);
    // la lumière de fond d'une niche : douce, plus forte au milieu
    this.nicheT = this.tex(128, 128, (c) => { c.fillStyle = '#1c1c1c'; c.fillRect(0, 0, 128, 128); const g = c.createRadialGradient(64, 78, 4, 64, 70, 78); g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#777'); g.addColorStop(1, 'rgba(20,20,20,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
    // poussière dans la lumière
    const n = 160, dp = new Float32Array(n * 3); for (let i = 0; i < n; i++) dp.set([(Math.random() - 0.5) * 9, Math.random() * 11, Math.random() * 6 - 1], i * 3);
    const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(dp, 3));
    const dot = this.tex(32, 32, (c) => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); });
    this.dust = new T.Points(dg, new T.PointsMaterial({ map: dot, size: 0.06, color: 0xffd9a8, transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false })); this.dust.userData.fx = true; sc.add(this.dust);
  }

  // ---------- le meuble : construit selon l'écran (large ou téléphone), et chaque poste posé dans sa niche
  layout(portrait) {
    const T = this.T, M = this.M, K = MEUBLE, L = this.lay = machineLayout(this.stations.map((s) => s.id), portrait), dz = K.front - K.back, zc = (K.front + K.back) / 2, sc = this.scene;
    if (this.cab) { this.cab.removeFromParent(); this.cab.traverse((o) => { o.geometry?.dispose(); if (o.userData.own) o.material.dispose(); }); }
    const C = this.cab = new T.Group(); sc.add(C);
    const box = (x0, x1, y0, y1, z0, z1, m, b = 0.05) => this.mesh(this.slab(x1 - x0, y1 - y0, z1 - z0, Math.min(b, (z1 - z0) / 3, (y1 - y0) / 3, (x1 - x0) / 3), 0.04), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, C);
    const line = (x0, x1, y, z, m, t = 0.035) => this.mesh(new T.BoxGeometry(x1 - x0, t, t), m, (x0 + x1) / 2, y, z, C, false);
    // le devant de la loupe : le nom du poste sur la même ligne que les autres
    box(-K.bay + 0.03, K.bay - 0.03, 0, K.shelf, K.front - 0.34, K.front, M.lac); line(-K.bay + 0.1, K.bay - 0.1, K.shelf + 0.01, K.front - 0.03, M.brass, 0.05);
    const put = (S, x, y, w) => { S.board.position.set(x, y + K.shelf / 2, K.front + 0.012); };
    for (const S of this.stations) {
      if (S.id === 'search') { put(S, 0, 0); S.boxes = [new T.Box3(new T.Vector3(-K.bay, 0, -2), new T.Vector3(K.bay, 9.6, 2.6)), new T.Box3(new T.Vector3(-K.bay, 0, 2.6), new T.Vector3(K.bay, K.shelf, K.front))]; S.center.set(...LOUPE.c); continue; }
      const c = L.cells.find((q) => q.id === S.id), a = c.x - c.w / 2, b = c.x + c.w / 2, y = c.y + K.shelf, top = c.y + L.row, k = Math.min((L.row - K.shelf - 0.3) / S.tall, (c.w - 0.55) / S.wide, 1.12);
      S.g.position.set(c.x, y + (S.dy || 0) * k, zc + 0.35); S.g.scale.setScalar(k); S.board.scale.setScalar(Math.min(1, (c.w - 0.4) / S.signW)); S.g.updateMatrixWorld(true);
      box(a + 0.02, b - 0.02, c.y, y, K.back, K.front, M.lac);
      line(a + 0.09, b - 0.09, y + 0.012, K.front - 0.03, M.brass, 0.05);
      // le fond éclairé, et la réglette au plafond de la niche
      const m = new T.MeshStandardMaterial({ color: 0x1a2839, roughness: 0.75, emissive: 0xffa347, emissiveMap: this.nicheT, emissiveIntensity: 0.62 }), bk = this.mesh(new T.PlaneGeometry(c.w, top - y), m, c.x, (y + top) / 2, K.back + 0.02, C, false); bk.userData.own = true; S.back = m;
      if (top < (portrait ? 1 : 2 * L.row - 0.1)) line(a + 0.35, b - 0.35, top - 0.03, K.front - 0.5, this.edgeM);
      for (const x of [a, b]) { const out = Math.abs(x - L.x0) < 0.01 || Math.abs(x - L.x1) < 0.01 || Math.abs(Math.abs(x) - K.bay) < 0.01; box(x - (out ? 0.13 : 0.06), x + (out ? 0.13 : 0.06), c.y, top, K.back, K.front + (out ? 0.05 : -0.02), M.lac, 0.03); if (out) this.mesh(new T.BoxGeometry(0.05, top - c.y - 0.02, 0.03), M.brass, x, (c.y + top) / 2, K.front + 0.06, C, false); }
      box(a, b, c.y, top, K.back - 0.2, K.back, M.lac, 0.03);
      if (!portrait && top > 2 * L.row - 0.1) line(a, b, top + 0.02, K.back - 0.08, M.brass, 0.09);
      put(S, c.x, c.y); S.boxes = [new T.Box3(new T.Vector3(a, c.y, K.back), new T.Vector3(b, top, K.front))]; S.center.set(c.x, y + (L.row - K.shelf) * 0.47, zc);
      S.place?.(k);
    }
    // téléphone : deux colonnes tiennent le tapis, avec un filet de lumière
    this.vu = [];
    if (portrait) for (const s of [-1, 1]) { const x = s * (K.bay + L.x1) / 2, w = L.x1 - K.bay; box(x - w / 2, x + w / 2, 0, 5.6, K.back, K.front, M.lac, 0.1); this.mesh(this.slab(w + 0.1, 0.14, dz + 0.1, 0.04, 0.05), M.brass, x, 5.62, zc, C); const v = this.mesh(new T.BoxGeometry(0.1, 1, 0.04).translate(0, 0.5, 0), this.edgeM, x, 1.3, K.front + 0.01, C, false); this.vu.push(v); }
    this.floor.position.y = L.y0; C.updateMatrixWorld(true);
    const cy = (L.y0 + L.y1) / 2; this.key.position.set(-7, cy + 9, 34); this.key.target.position.set(0, cy - 0.5, 1); this.key.angle = portrait ? 0.56 : 0.5; this.rim.position.set(16, cy + 12, -12); this.rim.target.position.set(0, cy, 2);
    for (const l of [this.key, this.rim]) { l.updateMatrixWorld(); l.target.updateMatrixWorld(); }
  }

  // ---------- le tapis roulant : tes vraies prods passent sous la loupe
  belt() {
    const T = this.T, M = this.M, B = TAPIS, L = B.x1 - B.x0, cx = (B.x0 + B.x1) / 2, sc = this.scene;
    for (const s of [-1, 1]) this.mesh(this.slab(L, 0.22, 0.1, 0.04, 0.06), M.brass, cx, B.y - 0.1, B.z + s * (B.w / 2 + 0.09));
    this.mesh(this.slab(L, 0.2, B.w, 0.05, 0.05), M.dark, cx, B.y - 0.18, B.z);
    this.nSl = Math.round(L / 0.24);
    this.slats = this.inst(new T.BoxGeometry(0.2, 0.05, B.w), M.rubber, Array.from({ length: this.nSl }, () => [0, 0, 0]));
    // témoins lumineux qui courent le long du tapis
    this.nLed = 40;
    this.leds = this.inst(new T.BoxGeometry(0.12, 0.05, 0.03), new T.MeshBasicMaterial({ color: 0xffffff }), Array.from({ length: this.nLed }, (_, i) => [B.x0 + (L * (i + 0.5)) / this.nLed, B.y - 0.1, B.z + B.w / 2 + 0.16]), sc, false);
    for (let i = 0; i < this.nLed; i++) this.leds.setColorAt(i, new T.Color(0));
    // les prods
    const g = this.slab(1.6, 0.96, 0.1, 0.03, 0.05), face = new T.PlaneGeometry(1.5, 0.844);
    // les pochettes entrent et sortent par une fente dans les côtés : coupées net au ras du mur
    this.r.localClippingEnabled = true; const cp = [new T.Plane(new T.Vector3(1, 0, 0), MEUBLE.bay - 0.12), new T.Plane(new T.Vector3(-1, 0, 0), MEUBLE.bay - 0.12)], cm = M.cream.clone(); cm.clippingPlanes = cp; cm.clipShadows = true;
    this.items = Array.from({ length: 5 }, (_, i) => {
      const o = new T.Group(); sc.add(o);
      const p = new T.Group(); o.add(p);
      this.mesh(g, cm, 0, 0.48, 0, p);
      const f = this.mesh(face, new T.MeshStandardMaterial({ roughness: 0.35, emissiveIntensity: 0.55, clippingPlanes: cp }), 0, 0.49, 0.056, p, false);
      const lm = this.glow(0xffffff, 1); lm.clippingPlanes = cp; const led = this.mesh(new T.BoxGeometry(1.5, 0.045, 0.03), lm, 0, 0.025, 0.06, p, false);
      return { o, p, f, led, x: B.x0 - 0.9 + ((L + 1.8) * i) / 5, data: null, n: i };
    });
    this.prods = []; this.next = 0; this.covers = new Map();
  }
  // liste de prods : { id, title, cat, color, img, open }
  setProds(list) {
    this.prods = list;
    this.next = 0;
    for (const it of this.items) this.dress(it);
  }
  dress(it) {
    const T = this.T, d = this.prods.length ? this.prods[this.next++ % this.prods.length] : null;
    it.data = d;
    const col = d?.color || '#f2a33a', key = d ? d.id : `vide${it.n}`;
    let t = this.covers.get(key);
    if (!t) {
      t = this.tex(480, 270, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, w, h); const hue = (it.n * 47 + 18) % 360; g.addColorStop(0, `hsl(${hue} 45% 34%)`); g.addColorStop(1, `hsl(${(hue + 50) % 360} 55% 14%)`); c.fillStyle = g; c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 40; i++) { const a = 14 + 78 * Math.abs(Math.sin(i * 0.7 + it.n) * Math.sin(i * 0.23)); c.fillRect(20 + i * 11, h / 2 - a / 2, 6, a); }
      });
      this.covers.set(key, t);
      if (d?.img) { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { t.dispose(); t.image = im; t.needsUpdate = true; }; im.src = d.img; }
    }
    const m = it.f.material; m.map = t; m.emissiveMap = t; m.emissive.set(0xffffff); m.needsUpdate = true;
    it.col = new T.Color(col);
  }

  // ---------- les postes : la carrosserie sculptée + ce qui bouge
  station(st) {
    const T = this.T, g = new T.Group();
    this.scene.add(g);
    const body = new T.Mesh(this.geo[st.id], this.M.sculpt); body.castShadow = body.receiveShadow = true; g.add(body);
    const S = { ...st, glow: MACHINE_PAL.amber, g, hot: 0, glowM: [], boxes: [], center: new T.Vector3() };
    this.stations.push(S);
    // son nom, écrit sur la tablette juste dessous : icône ambre, lettres ivoire, partout pareil
    const sh = st.id === 'search' ? 0.98 : 0.84, H = 160, glow = '#ffb04a';
    const font = '800 92px "Inter", system-ui, sans-serif', mc = document.createElement('canvas').getContext('2d'); mc.font = font;
    const W = Math.ceil(mc.measureText(st.label).width + 208), w = (sh * W) / H;
    const tx = this.tex(W * 2, H * 2, (c) => {
      c.scale(2, 2); c.fillStyle = '#fbf3e2'; c.font = font; c.textBaseline = 'middle'; c.fillText(st.label, 152, H / 2 + 5);
      c.translate(38, H / 2 - 46); c.scale(92 / 24, 92 / 24); c.strokeStyle = c.fillStyle = glow; c.lineWidth = 2.3; c.lineCap = c.lineJoin = 'round';
      for (const e of document.querySelectorAll(`#i-${st.icon} > *`)) {
        const at = (n) => Number(e.getAttribute(n)) || 0, p = e.getAttribute('d'), q = p ? new Path2D(p) : new Path2D();
        if (e.tagName === 'circle') q.arc(at('cx'), at('cy'), at('r'), 0, 7);
        if (e.tagName === 'rect') q.roundRect ? q.roundRect(at('x'), at('y'), at('width'), at('height'), at('rx')) : q.rect(at('x'), at('y'), at('width'), at('height'));
        if ((e.getAttribute('fill') || 'black') !== 'none') c.fill(q);
        if (e.getAttribute('stroke')) c.stroke(q);
      }
    });
    S.signW = w; const board = S.board = new T.Group(), sm = new T.MeshBasicMaterial({ map: tx, transparent: true }); this.scene.add(board); S.glowM.push([sm, new T.Color(1, 1, 1), 1.1]);
    this.mesh(new T.PlaneGeometry(w, sh), sm, 0, 0, 0, board, false).receiveShadow = false;
    this[`mk_${st.id}`]?.(S, g);
    this.geo[st.id].computeBoundingBox();
  }
  screen(mode, col, w, h, parent, x, y, z) {
    const T = this.T, m = new T.ShaderMaterial({ vertexShader: M3_VS, fragmentShader: M3_SCREEN_FS, uniforms: { uT: { value: 0 }, uBeat: { value: 0 }, uHot: { value: 0 }, uMode: { value: mode }, uVal: { value: 0 }, uCol: { value: new T.Color(col) } } });
    const o = this.mesh(new T.PlaneGeometry(w, h), m, x, y, z, parent, false); o.receiveShadow = false;
    return m;
  }
  // fit(a) : demi-hauteur du plus grand écran de proportions a qui tient dans la porte
  gate(S, geo, x, y, z, fit, parent = S.g, tilt = 0) {
    const T = this.T, m = new T.ShaderMaterial({ vertexShader: M3_GATE_VS, fragmentShader: M3_GATE_FS, transparent: true, fog: false, uniforms: { tP: { value: null }, uH: { value: new T.Vector2(1, 1) }, uE: { value: 0 }, uZ: { value: 1 } } });
    const o = this.mesh(geo, m, x, y, z, parent, false); o.rotation.x = tilt; o.receiveShadow = false; o.visible = false; o.userData.sign = true; o.renderOrder = 6; S.gate = { o, m, fit };
  }
  // de 0 (dans le menu) à 1 (on est entré) pour un poste
  into(S) { return this.at === S.id ? this.e : 0; }
  // ce qui passe devant la porte s'efface juste avant qu'on la franchisse
  clear(S) { const k = Math.max(0, Math.min(1, (this.into(S) - 0.62) / 0.22)); return Math.max(0.001, 1 - k * k * (3 - 2 * k)); }
  mk_search(S, g) {
    const T = this.T, q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(...LOUPE_B[0]), new T.Vector3(...LOUPE_B[2]), new T.Vector3(...LOUPE_B[1])));
    const L = new T.Group(); L.position.set(...LOUPE.c); L.quaternion.copy(q); g.add(L);
    const m = this.lensM = new T.ShaderMaterial({ vertexShader: M3_VS, fragmentShader: M3_LENS_FS, transparent: true, side: T.DoubleSide, uniforms: { uT: { value: 0 }, uBeat: { value: 0 }, uHot: { value: 0 }, uMix: { value: 0 }, uHasA: { value: 0 }, uHasB: { value: 0 }, tA: { value: null }, tB: { value: null } } });
    const l = this.mesh(new T.PlaneGeometry(2 * LOUPE.R, 2 * LOUPE.R), m, 0, 0, 0.02, L, false); l.receiveShadow = false;
    // l'anneau de lumière
    const rm = this.glow(0xffa53a, 5); S.glowM.push([rm, new T.Color(0xff9a2e), 4.6]);
    this.mesh(new T.TorusGeometry(LOUPE.R + 0.14, 0.045, 10, 120), rm, 0, 0, 0.32, L, false);
    this.mesh(new T.TorusGeometry(LOUPE.R + 0.14, 0.03, 8, 120), rm, 0, 0, -0.32, L, false);
    // rivets de la monture
    this.inst(new T.SphereGeometry(0.075, 10, 8), this.M.brass, Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2; return [Math.cos(a) * (LOUPE.R + 0.37), Math.sin(a) * (LOUPE.R + 0.37), 0]; }), L, false);
    // rayon qui descend sur le tapis
    const b0 = new T.Vector3(LOUPE.c[0], LOUPE.c[1] - 1.4, 0.75), b1 = new T.Vector3(LOUPE.c[0], TAPIS.y, TAPIS.z);
    const bm = new T.ShaderMaterial({ vertexShader: M3_BEAM_VS, fragmentShader: M3_BEAM_FS, uniforms: { uCol: { value: new T.Color(0xffa53a) }, uK: { value: 0.5 } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    const len = b0.distanceTo(b1), beam = this.mesh(new T.CylinderGeometry(0.95, 0.5, len, 40, 1, true).translate(0, -len / 2, 0), bm, b0.x, b0.y, b0.z, g, false);
    beam.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), b1.clone().sub(b0).normalize()); beam.receiveShadow = false; beam.userData.fx = true;
    // le pupitre : boutons et vumètres
    const kn = []; for (let i = 0; i < 7; i++) kn.push([-1.2 + i * 0.4, 1.25, 1.94, Math.PI / 2]);
    this.inst(new T.CylinderGeometry(0.1, 0.13, 0.16, 20), this.M.brass, kn, g);
    const lm = this.glow(0xff7a2a, 2.5); this.inst(new T.SphereGeometry(0.05, 10, 8), lm, kn.map(([x]) => [x, 0.98, 1.9]), g, false);
    this.ups.push((t, dt, B) => {
      m.uniforms.uT.value = t; m.uniforms.uBeat.value = B; m.uniforms.uHot.value = S.hot; bm.uniforms.uK.value = 0.42 + 0.3 * B + 0.4 * S.hot;
      this.lensL.intensity = 220 + 190 * B + 220 * S.hot;
      lm.color.setHex(0xff7a2a).multiplyScalar(1.2 + 3 * B);
      // la prod juste sous la loupe
      let best = null, bd = 1.35; for (const it of this.items) { const d = Math.abs(it.x - LOUPE.c[0]); if (d < bd) { bd = d; best = it; } }
      const u = m.uniforms;
      if (best && best.f.material.map !== this.lensT && !this.lensFade) { this.lensT = best.f.material.map; u.tB.value = this.lensT; u.uHasB.value = 1; u.uMix.value = 0; this.lensFade = true; }
      if (this.lensFade) { u.uMix.value = Math.min(1, u.uMix.value + dt * 2.4); if (u.uMix.value >= 1) { u.tA.value = u.tB.value; u.uHasA.value = u.uHasB.value; u.uMix.value = 0; this.lensFade = false; } }
    });
    this.gate(S, new T.CircleGeometry(LOUPE.R - 0.02, 72), 0, 0, 0.05, (a) => (LOUPE.R - 0.05) / Math.hypot(1, a), L);
  }
  mk_promo(S, g) {
    const T = this.T, sm = this.screen(1, 0xffffff, 0.94, 1.66, g, 0.62, 1.36, 1.165);
    const fire = this.glow(0xff5a14, 4); S.glowM.push([fire, new T.Color(0xff5212), 3.4]);
    this.mesh(new T.CircleGeometry(0.34, 32), fire, -0.78, 1.0, 0.94, g, false);
    this.inst(new T.CylinderGeometry(0.028, 0.028, 0.74, 8), this.M.dark, [-0.24, -0.12, 0, 0.12, 0.24].map((x) => [-0.78 + x, 1.0, 1.15]), g, false);
    const fl = new T.PointLight(0xff6a24, 26, 7, 2); fl.position.set(-0.78, 1.1, 1.9); g.add(fl);
    // deux bobines de film sur le flanc de la chaudière
    const reel = new T.Shape(); reel.absarc(0, 0, 0.62, 0, Math.PI * 2); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, p = new T.Path(); p.absarc(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.14, 0, Math.PI * 2, true); reel.holes.push(p); }
    const rg = new T.ExtrudeGeometry(reel, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 28 });
    const reels = [[-0.62, 0.62], [0.42, 0.5]].map(([x, s]) => { const o = new T.Group(); o.position.set(x, 4.75, 0.1); o.scale.setScalar(s / 0.62); g.add(o); this.mesh(rg, this.M.steel, 0, 0, 0.16, o); this.mesh(rg, this.M.steel, 0, 0, -0.16, o); this.mesh(new T.CylinderGeometry(0.44, 0.44, 0.26, 32).rotateX(Math.PI / 2), this.M.rubber, 0, 0, 0.02, o); this.mesh(new T.CylinderGeometry(0.1, 0.1, 0.56, 16).rotateX(Math.PI / 2), this.M.brass, 0, 0, 0.02, o); return o; });
    reels.forEach((o) => this.mesh(new T.CylinderGeometry(0.07, 0.1, 1.5, 10), this.M.brass, o.position.x, 3.95, 0.1, g));
    // la fumée de la cheminée
    const O = new T.Vector3(), Z = { value: 1 }; S.place = (k) => { O.set(0.95, 6.65, -0.35).applyMatrix4(g.matrixWorld); Z.value = this.lay.portrait ? 0.3 : 0.5 * k / 0.7; }; const n = this.tier > 1 ? 46 : 30;
    const ig = new T.InstancedBufferGeometry(); const pl = new T.PlaneGeometry(2, 2); ig.index = pl.index; ig.attributes.position = pl.attributes.position; ig.attributes.uv = pl.attributes.uv; ig.instanceCount = n;
    const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([i / n, Math.random(), Math.random(), Math.random()], i * 4); ig.setAttribute('aS', new T.InstancedBufferAttribute(a, 4));
    const mm = new T.ShaderMaterial({ vertexShader: M3_SMOKE_VS, fragmentShader: M3_SMOKE_FS, uniforms: { uT: { value: 0 }, uHot: { value: 0 }, uBeat: { value: 0 }, uO: { value: O }, uZ: Z }, transparent: true, depthWrite: false });
    const sk = new T.Mesh(ig, mm); sk.frustumCulled = false; sk.renderOrder = 5; sk.userData.fx = true; this.scene.add(sk);
    const mouth = this.glow(0xff6a1a, 4); this.mesh(new T.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2), mouth, 0.95, 6.53, -0.35, g, false);
    this.ups.push((t, dt, B) => {
      sm.uniforms.uT.value = t; sm.uniforms.uHot.value = S.hot; mm.uniforms.uT.value = t; mm.uniforms.uHot.value = S.hot; mm.uniforms.uBeat.value = B;
      const f = (0.8 + 0.25 * Math.sin(t * 11) * Math.sin(t * 7.3) + 0.5 * B) * (1 - 0.8 * this.into(S)); fl.intensity = 26 * f * (1 + S.hot); mouth.color.setHex(0xff6a1a).multiplyScalar(3 * f);
      const w = 3 * S.hot + 16 * this.into(S); reels[0].rotation.z -= dt * (1.1 + w); reels[1].rotation.z -= dt * (1.5 + w);
    });
    this.gate(S, new T.PlaneGeometry(0.94, 1.66), 0.62, 1.36, 1.175, (a) => Math.min(0.82, 0.46 / a));
  }
  mk_train(S, g) {
    const T = this.T, arm = new T.Group(); arm.position.set(0, 1.5, 0.42); g.add(arm);
    this.mesh(new T.CylinderGeometry(0.035, 0.045, 3.1, 12).translate(0, 1.55, 0), this.M.brass, 0, 0, 0, arm);
    const w = new T.Shape(); w.moveTo(-0.3, 0.24); w.lineTo(0.3, 0.24); w.lineTo(0.19, -0.26); w.lineTo(-0.19, -0.26);
    this.mesh(new T.ExtrudeGeometry(w, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), this.M.steel, 0, 2.15, -0.07, arm);
    const tip = this.glow(0xffc252, 4); S.glowM.push([tip, new T.Color(0xffb03a), 3.4]); this.mesh(new T.SphereGeometry(0.1, 16, 12), tip, 0, 3.12, 0, arm, false);
    const sc = this.tex(256, 1024, (c, W, H) => { c.fillStyle = '#efe4c8'; c.fillRect(0, 0, W, H); c.fillStyle = '#23180e'; c.textAlign = 'center'; c.font = '700 44px "Inter", sans-serif'; for (let i = 0; i <= 28; i++) { const y = 60 + i * 32; c.fillRect(i % 4 ? 88 : 58, y, i % 4 ? 80 : 140, i % 4 ? 3 : 6); if (i % 4 === 0) c.fillText(String(180 - i * 4), W / 2, y - 12); } });
    this.mesh(new T.PlaneGeometry(0.52, 2.7), new T.MeshStandardMaterial({ map: sc, roughness: 0.6, emissive: 0xffc070, emissiveMap: sc, emissiveIntensity: 0.22 }), 0, 3.0, 0.24, g, false);
    const ln = this.glow(0xffc252, 2), dots = this.inst(new T.SphereGeometry(0.06, 10, 8), ln, [-0.75, -0.25, 0.25, 0.75].map((x) => [x, 1.0, 1.1]), g, false); for (let i = 0; i < 4; i++) dots.setColorAt(i, new T.Color(1, 1, 1));
    const c = new T.Color();
    this.ups.push(() => { const p = this.phase / 2; arm.scale.setScalar(this.clear(S)); arm.rotation.z = Math.sin(p * Math.PI * 2 + Math.PI / 2 + 9 * this.into(S)) * (0.24 + 0.2 * Math.sin(Math.PI * this.into(S))); const k = Math.floor(this.phase) % 4; for (let i = 0; i < 4; i++) dots.setColorAt(i, c.setScalar(i === k ? 2.4 : 0.15)); dots.instanceColor.needsUpdate = true; });
    const wn = new T.Shape(); wn.moveTo(-0.82, -1.6); wn.lineTo(0.82, -1.6); wn.lineTo(0.3, 1.6); wn.lineTo(-0.3, 1.6);
    this.gate(S, new T.ShapeGeometry(wn).translate(0, 0.7, 0), 0, 2.25, 0.46, (a) => 0.98 / (a + 0.17) * 0.6, S.g, -0.124);
  }
  mk_recs(S, g) {
    const T = this.T;
    // la tête grillagée
    const mesh = this.tex(256, 256, (c) => { c.fillStyle = '#0c0d0f'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#e8edf2'; c.lineWidth = 5; for (let i = -256; i < 512; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.stroke(); c.beginPath(); c.moveTo(i + 256, 0); c.lineTo(i, 256); c.stroke(); } });
    mesh.wrapS = mesh.wrapT = T.RepeatWrapping; mesh.repeat.set(5, 2);
    const hm = new T.MeshStandardMaterial({ map: mesh, metalness: 0.9, roughness: 0.35, bumpMap: mesh, bumpScale: 1.6 });
    this.mesh(new T.CapsuleGeometry(0.72, 0.62, 12, 40), hm, 0, 3.78, -0.1, g);
    this.inst(new T.TorusGeometry(0.735, 0.035, 8, 48).rotateX(Math.PI / 2), this.M.brass, [[0, 3.6, -0.1], [0, 4.1, -0.1]], g);
    this.mesh(new T.BoxGeometry(0.07, 1.5, 0.06), this.M.brass, 0, 3.95, 0.64, g);
    const cap = this.glow(0xff6a2a, 1.2); this.mesh(new T.CapsuleGeometry(0.4, 0.4, 8, 20), cap, 0, 3.8, -0.1, g, false);
    // la toile de l'anti-pop
    this.mesh(new T.CircleGeometry(0.64, 40), new T.MeshStandardMaterial({ color: 0x101113, transparent: true, opacity: 0.3, roughness: 0.9, side: T.DoubleSide, depthWrite: false }), 0, 3.72, 1.32, g, false);
    // voyant REC et vumètres
    const red = this.glow(0xff5a24, 5); S.glowM.push([red, new T.Color(0xff5420), 4]);
    this.mesh(new T.SphereGeometry(0.13, 20, 14), red, 0.78, 1.32, 0.55, g, false);
    const pl = new T.PointLight(0xff6a30, 9, 4, 2); pl.position.set(0.8, 1.7, 1.0); g.add(pl);
    const vm = this.tex(256, 160, (c) => { c.fillStyle = '#f3dca6'; c.fillRect(0, 0, 256, 160); c.strokeStyle = '#2a1a0c'; c.lineWidth = 5; c.beginPath(); c.arc(128, 190, 130, -2.3, -0.85); c.stroke(); c.strokeStyle = '#c62a16'; c.lineWidth = 12; c.beginPath(); c.arc(128, 190, 130, -1.2, -0.85); c.stroke(); c.fillStyle = '#2a1a0c'; c.font = '800 34px sans-serif'; c.textAlign = 'center'; c.fillText('VU', 128, 130); });
    const nd = [-0.42, 0.12].map((x) => { const o = new T.Group(); o.position.set(x, 1.12, 0.62); o.rotation.x = -0.55; g.add(o); this.mesh(this.slab(0.5, 0.34, 0.08, 0.02, 0.03), this.M.brass, 0, 0, 0, o); this.mesh(new T.PlaneGeometry(0.43, 0.27), new T.MeshStandardMaterial({ map: vm, emissive: 0xffc070, emissiveMap: vm, emissiveIntensity: 0.7 }), 0, 0, 0.045, o, false); const n = this.mesh(new T.BoxGeometry(0.012, 0.2, 0.01).translate(0, 0.1, 0), this.M.rubber, 0, -0.11, 0.055, o, false); return n; });
    this.ups.push((t, dt, B) => { const on = 0.35 + 0.65 * (Math.sin(t * 3) > -0.2 ? 1 : 0); pl.intensity = 9 * on; red.color.setHex(0xff5420).multiplyScalar(1 + 4 * on + 3 * S.hot); nd.forEach((n, i) => { n.rotation.z = 0.75 - 1.3 * Math.min(1, B * 0.8 + 0.12 + 0.1 * Math.sin(t * (7 + i * 2))); }); cap.color.setHex(0xff6a2a).multiplyScalar(0.5 + 1.6 * B + 6 * this.into(S)); });
    this.gate(S, new T.CircleGeometry(0.68, 56), 0, 3.78, 0.7, (a) => 0.66 / Math.hypot(1, a));
  }
  mk_sounds(S, g) {
    const T = this.T, W = 1024, H = 474, tx = [0, 1].map(() => this.tex(W, H, () => {}));
    const m = new T.ShaderMaterial({ vertexShader: M3_VS, fragmentShader: M3_TV_FS, uniforms: { tA: { value: tx[0] }, tB: { value: tx[1] }, uMix: { value: 0 }, uT: { value: 0 }, uK: { value: 0 }, uBeat: { value: 0 }, uHot: { value: 0 }, uSA: { value: 0 }, uSB: { value: 1 } } });
    this.mesh(new T.PlaneGeometry(6.38, 2.96), m, 0, 2.12, 0.39, g, false).receiveShadow = false;
    const pl = new T.PointLight(0xffb45a, 14, 7, 2); pl.position.set(0, 2.3, 2.2); g.add(pl);
    const draw = (t, d) => {
      const c = t.image.getContext('2d'), F = '"Inter", system-ui, sans-serif'; c.textBaseline = 'alphabetic';
      const bg = c.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#16283d'); bg.addColorStop(1, '#0a1420'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
      const rr = (x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); };
      c.fillStyle = d.c || '#f5a02c'; rr(56, 52, 168, 168, 26); c.fillStyle = 'rgba(255,255,255,.95)'; c.font = `800 96px ${F}`; c.textAlign = 'center'; c.fillText(d.ic || '♪', 140, 170); c.textAlign = 'left';
      let y = 88; if (d.tag) { c.font = `800 30px ${F}`; const w = c.measureText(d.tag).width; c.fillStyle = '#ffa53a'; rr(262, 48, w + 36, 48, 12); c.fillStyle = '#1a1206'; c.fillText(d.tag, 280, 83); y = 170; } else y = 138;
      let z = 78; do { c.font = `800 ${z}px ${F}`; z -= 4; } while (z > 40 && c.measureText(d.t).width > W - 320);
      let txt = d.t; while (txt.length > 3 && c.measureText(txt).width > W - 312) txt = `${txt.slice(0, -2).trimEnd()}…`;
      c.fillStyle = '#fff8ea'; c.fillText(txt, 262, y); c.font = `600 34px ${F}`; c.fillStyle = '#c4cfda'; c.fillText(d.sub || '', 262, y + 54); t.needsUpdate = true;
    };
    // le premier est ton son en cours ; ensuite ils défilent, et la boucle ne s'arrête jamais
    let L = [], n = 0, at = 0, first = ''; const U = m.uniforms, stay = 5.2, slide = 0.8;
    const load = (k) => { draw(U.tA.value, L[k % L.length]); draw(U.tB.value, L[(k + 1) % L.length]); U.uSA.value = (k % L.length) * 7.3 + 1; U.uSB.value = ((k + 1) % L.length) * 7.3 + 1; };
    const fresh = this.fresh = () => { L = this.hooks.screen(); const f = L.map((d) => d.t + d.sub).join('|'); if (f !== first) { first = f; n = 0; at = 0; load(0); } };
    fresh();
    this.ups.push((t, dt, B) => {
      const go = this.into(S); if (go <= 0) at += this.hooks.still ? 0 : dt;
      if (at >= stay + slide) { at = 0; n = (n + 1) % L.length; load(n); fresh(); }
      const q = Math.max(0, (at - stay) / slide); U.uMix.value = q * q * (3 - 2 * q); U.uK.value = Math.min(1, at / stay); U.uT.value = t; U.uBeat.value = B; U.uHot.value = S.hot; pl.intensity = (12 + 6 * B + 14 * S.hot) * (1 - 0.85 * this.into(S));
    });
    this.gate(S, new T.PlaneGeometry(6.38, 2.96), 0, 2.12, 0.41, (a) => Math.min(1.46, 3.16 / a));
  }
  mk_pc(S, g) {
    const T = this.T, sm = this.screen(2, 0xffb45a, 2.24, 1.56, g, 0, 3.0, 0.865);
    const gl = new T.PointLight(0xffb45a, 9, 5, 2); gl.position.set(0, 2.9, 1.8); g.add(gl);
    const cols = [0xd9902a, 0xeadfc8, 0xc9762f];
    // les touches du socle
    this.inst(this.slab(0.15, 0.12, 0.1, 0.02, 0.02), this.M.cream, Array.from({ length: 14 }, (_, i) => [-0.15 + (i % 7) * 0.2, 1.2 - Math.floor(i / 7) * 0.17, 1.24]), g, false);
    // les disques qui tombent dans l'entonnoir
    const disc = new T.CylinderGeometry(0.3, 0.3, 0.05, 28), ds = [0, 1, 2].map((i) => { const o = this.mesh(disc, i % 2 ? this.M.rubber : this.M.brass, 0, 7, -0.15, g); this.mesh(new T.CylinderGeometry(0.11, 0.11, 0.056, 20), new T.MeshStandardMaterial({ color: cols[i], roughness: 0.5 }), 0, 0, 0, o, false); return o; });
    this.ups.push((t, dt, B) => { sm.uniforms.uT.value = t; sm.uniforms.uHot.value = S.hot; sm.uniforms.uVal.value = this.into(S) > 0 ? Math.min(1, 0.02 + this.into(S) * 3) : this.hooks.progress?.() || 0; gl.intensity = (9 + 10 * S.hot + 5 * B) * (1 - 0.85 * this.into(S)); ds.forEach((o, i) => { const k = (t * 0.33 + i / 3) % 1; o.position.y = 5.75 - 0.95 * k * k; o.position.x = 0.25 * Math.sin(i * 9 + 6 * k); o.rotation.set(k * 5 + i, i, k * 4); o.scale.setScalar(Math.min(1, k * 8, (1 - k) * 8)); }); });
    this.gate(S, new T.PlaneGeometry(2.24, 1.56), 0, 3.0, 0.88, (a) => Math.min(0.76, 1.1 / a));
  }
  mk_saved(S, g) {
    const T = this.T, hg = this.geo.heart;
    const hm = this.q.phys ? new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x7a1f08, emissiveIntensity: 0.4 }) : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: 0x7a1f08, emissiveIntensity: 0.4 });
    const ht = new T.Mesh(hg, hm); ht.position.set(0, 2.6, 0); ht.castShadow = true; g.add(ht);
    const gl = new T.MeshPhysicalMaterial({ color: 0xfff0dc, transparent: true, opacity: 0.13, roughness: 0.04, metalness: 0, envMapIntensity: 2.2, side: T.DoubleSide, depthWrite: false });
    const tube = this.mesh(new T.CylinderGeometry(1.12, 1.12, 2.85, 56, 1, true), gl, 0, 2.62, 0, g, false); tube.receiveShadow = false;
    const pl = new T.PointLight(0xff7a3a, 6, 7, 2); pl.position.set(0, 1.5, 0.3); g.add(pl);
    const bm = new T.MeshBasicMaterial({ color: new T.Color(0xffcc9a).multiplyScalar(1.4), transparent: true, opacity: 0.6 }), bb = this.inst(new T.SphereGeometry(0.05, 10, 8), bm, Array.from({ length: 18 }, () => [0, 0, 0]), g, false), d = new T.Object3D();
    this.ups.push((t, dt, B) => {
      const ph = this.phase % 1, k = 1 + 0.07 * Math.exp(-ph * 7) + 0.045 * Math.exp(-(((ph + 0.72) % 1) * 7)) + 0.05 * S.hot + 0.12 * Math.sin(Math.PI * Math.min(1, this.into(S) * 2.2)); ht.scale.setScalar(k * 0.93); ht.rotation.y = Math.sin(t * 0.5) * 0.35 * (1 - Math.min(1, this.into(S) * 4));
      hm.emissiveIntensity = 0.35 + 7 * (k - 1); pl.intensity = 5 + 70 * (k - 1);
      for (let i = 0; i < 18; i++) { const a = (t * (0.12 + 0.02 * (i % 5)) + i * 0.377) % 1, r = 0.55 + 0.35 * ((i * 0.618) % 1); d.position.set(Math.cos(i * 2.4 + a) * r, 1.35 + 2.6 * a, Math.sin(i * 2.4 + a) * r); d.scale.setScalar((0.5 + (i % 4) * 0.25) * Math.min(1, (1 - a) * 6)); d.updateMatrix(); bb.setMatrixAt(i, d.matrix); }
      bb.instanceMatrix.needsUpdate = true;
    });
    const hs = new T.Shape(); hs.moveTo(0, -0.84); hs.bezierCurveTo(-0.5, -0.42, -1.02, -0.06, -1.0, 0.4); hs.bezierCurveTo(-0.96, 1.0, -0.2, 1.06, 0, 0.6); hs.bezierCurveTo(0.2, 1.06, 0.96, 1.0, 1.0, 0.4); hs.bezierCurveTo(1.02, -0.06, 0.5, -0.42, 0, -0.84);
    this.gate(S, new T.ShapeGeometry(hs, 24).translate(0, -0.14, 0), 0, 2.74, 0.62, (a) => 0.6 / Math.hypot(1, a));
  }
  gear(r, n, d = 0.12) {
    const T = this.T, s = new T.Shape(); const P = 4 * n; for (let i = 0; i < P; i++) { const a = (i / P) * Math.PI * 2, R = i % 4 < 2 ? r : r * 0.84; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R, Math.sin(a) * R); }
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, p = new T.Path(); p.absarc(Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48, r * 0.18, 0, 7, true); s.holes.push(p); }
    return new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1, curveSegments: 16 });
  }
  mk_history(S, g) {
    const T = this.T, F = this.tex(1024, 1024, (c) => { const R = 512; c.fillStyle = '#f4ead2'; c.beginPath(); c.arc(R, R, R, 0, 7); c.fill(); c.translate(R, R); c.fillStyle = '#1f1710'; for (let i = 0; i < 60; i++) { c.save(); c.rotate((i / 60) * Math.PI * 2); c.fillRect(i % 5 ? -3 : -9, -486, i % 5 ? 6 : 18, i % 5 ? 28 : 62); c.restore(); } c.font = '800 128px "Inter", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI * 2; c.fillText(String(i), Math.sin(a) * 338, -Math.cos(a) * 338 + 8); } });
    const fm = new T.MeshStandardMaterial({ map: F, roughness: 0.5, emissive: 0xffdca0, emissiveMap: F, emissiveIntensity: 0.35 });
    this.mesh(new T.CircleGeometry(1.33, 64), fm, 0, 3.05, 0.335, g, false);
    const hand = (w, l, m, z) => this.mesh(this.slab(w, l, 0.04, 0.012, 0.01).translate(0, l / 2 - 0.16, 0), m, 0, 3.05, z, g);
    const rd = this.glow(0xff4a24, 1.6), H = hand(0.13, 0.86, this.M.rubber, 0.4), Mi = hand(0.09, 1.22, this.M.rubber, 0.45), Se = hand(0.035, 1.3, rd, 0.5);
    const hub = this.mesh(new T.CylinderGeometry(0.09, 0.09, 0.2, 20).rotateX(Math.PI / 2), this.M.brass, 0, 3.05, 0.46, g);
    const gs = [[1.75, 1.95, 0.62, 14, 1], [-1.72, 2.05, 0.5, 11, -14 / 11]].map(([x, y, r, n, k]) => { const o = this.mesh(this.gear(r, n), k < 0 ? this.M.steel : this.M.brass, x, y, -0.06, g); return [o, k]; });
    this.ups.push((t, dt) => { const n = new Date(), s = n.getSeconds() + n.getMilliseconds() / 1000, m = n.getMinutes() + s / 60, h = n.getHours() + m / 60; const tk = Math.floor(s) + Math.min(1, (s % 1) * 9); const bk = this.into(S) * Math.PI * 2; H.rotation.z = -(h / 12) * Math.PI * 2 + bk; Mi.rotation.z = -(m / 60) * Math.PI * 2 + bk * 6; for (const x of [H, Mi, Se, hub]) x.scale.setScalar(this.clear(S)); Se.rotation.z = -(tk / 60) * Math.PI * 2; gs.forEach(([o, k]) => { o.rotation.z += dt * k * (0.35 + 1.6 * S.hot); }); fm.emissiveIntensity = 0.35 + 0.5 * S.hot; });
    this.gate(S, new T.CircleGeometry(1.31, 64), 0, 3.05, 0.36, (a) => 1.28 / Math.hypot(1, a));
  }
  mk_verify(S, g) {
    const T = this.T, st = new T.Mesh(this.geo.stamp, this.M.sculpt); st.castShadow = true; g.add(st);
    const sh = new T.Shape(); sh.moveTo(0, 0.5); sh.quadraticCurveTo(0.24, 0.36, 0.46, 0.34); sh.quadraticCurveTo(0.5, -0.28, 0, -0.58); sh.quadraticCurveTo(-0.5, -0.28, -0.46, 0.34); sh.quadraticCurveTo(-0.24, 0.36, 0, 0.5);
    const o = new T.Group(); o.position.set(0, 4.32, -0.72); g.add(o);
    this.mesh(new T.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 16 }), this.M.brass, 0, 0, -0.07, o);
    const en = new T.ShapeGeometry(sh, 16), em = new T.MeshStandardMaterial({ color: 0x1c2b3e, roughness: 0.3, emissive: 0x23384f, emissiveIntensity: 0.5 }); this.mesh(en, em, 0, 0, 0.135, o, false).scale.setScalar(0.88);
    const ck = this.glow(0xffd9a0, 2.6); S.glowM.push([ck, new T.Color(0xffc070), 2.4]);
    const tick = (x, y, l, r) => { const q = this.mesh(new T.BoxGeometry(0.085, l, 0.04), ck, x, y, 0.17, o, false); q.rotation.z = r; }; tick(-0.13, -0.05, 0.26, 0.75); tick(0.08, 0.03, 0.46, -0.6);
    const pl = new T.PointLight(0xffb45a, 0, 4, 2); pl.position.set(0, 1.9, 0.3); g.add(pl);
    this.mesh(this.slab(1.5, 0.2, 1.1, 0.05, 0.05), this.M.brass, 0, 1.22, 0, g); this.mesh(this.slab(1.2, 0.9, 0.85, 0.06, 0.06), this.M.lac, 0, 0.62, 0, g); this.mesh(this.slab(1.05, 0.07, 0.7, 0.02, 0.03), this.M.cream, 0, 1.36, 0, g);
    this.ups.push(() => { const go = this.into(S), k = go > 0 ? Math.max(0, 1 - Math.abs(go - 0.12) / 0.12) : Math.max(0, 1 - Math.abs(((this.phase / 4) % 1) - 0.5) / 0.09); st.position.y = 2.3 - 0.83 * k * k * (3 - 2 * k); pl.intensity = 34 * k * k + 6 * S.hot; em.emissiveIntensity = 0.4 + 1.3 * k + S.hot; });
    const gs = new T.ShapeGeometry(sh, 16); gs.scale(0.88, 0.88, 1); this.gate(S, gs, 0, 0, 0.24, (a) => 0.34 / Math.hypot(1, a), o);
  }
  mk_phone(S, g) {
    const o = new this.T.Group(); o.position.set(0, 1.95, -0.08); o.rotation.x = -0.14; g.add(o);
    const m = this.screen(3, 0xffb45a, 1.3, 2.46, o, 0, 0, 0.165);
    this.ups.push((t) => { m.uniforms.uT.value = t; m.uniforms.uHot.value = S.hot; });
    this.gate(S, new T.PlaneGeometry(1.3, 2.46), 0, 0, 0.175, (a) => Math.min(1.2, 0.64 / a), o);
  }
  // FLmake : le séquenceur défile sur l'écran, les curseurs de la console suivent le rythme
  mk_flmake(S, g) {
    const T = this.T, W = 1024, H = 318, cols = ['#ffa53a', '#8fb8e8', '#f2e6cf', '#d9682a'], hit = (r, i) => ((i * (r + 3) + r * 5) % (r + 4)) < 2;
    const tx = this.tex(W, H, (c) => { c.fillStyle = '#0c1724'; c.fillRect(0, 0, W, H); for (let r = 0; r < 4; r++) { c.fillStyle = '#24384f'; c.fillRect(24, 28 + r * 68, 150, 48); c.fillStyle = cols[r]; c.fillRect(24, 28 + r * 68, 10, 48); for (let i = 0; i < 16; i++) { c.fillStyle = hit(r, i) ? cols[r] : (i >> 2) % 2 ? '#1b2c40' : '#22364d'; c.fillRect(196 + i * 50, 28 + r * 68, 40, 48); } } });
    const m = new T.MeshBasicMaterial({ map: tx, color: 0xffffff }); this.mesh(new T.PlaneGeometry(5.66, 1.75), m, 0, 2.5, -0.555, g, false).receiveShadow = false;
    const hd = this.glow(0xffc070, 2.6), bar = this.mesh(new T.BoxGeometry(0.035, 1.66, 0.02), hd, 0, 2.5, -0.53, g, false);
    const pl = new T.PointLight(0xffb45a, 8, 6, 2); pl.position.set(0, 2.5, 1.2); g.add(pl);
    const d = new T.Object3D(), n = 13, x = (i) => -2.64 + i * 0.44, up = new T.Group(); up.position.set(0, 1.31, 0.3); up.rotation.x = 0.2; g.add(up);
    this.inst(this.slab(0.05, 0.03, 1.2, 0.008, 0.01), this.M.rubber, Array.from({ length: n }, (_, i) => [x(i), 0, 0]), up, false);
    const fd = this.inst(this.slab(0.24, 0.13, 0.17, 0.03, 0.03), this.M.cream, Array.from({ length: n }, (_, i) => [x(i), 0.08, 0]), up);
    this.inst(new T.CylinderGeometry(0.085, 0.1, 0.12, 18), this.M.brass, Array.from({ length: n }, (_, i) => [x(i), 0.06, -0.72]), up);
    this.ups.push((t, dt, B) => {
      const k = (this.phase % 4) / 4; bar.position.x = (196 / W - 0.5 + k * ((16 * 50) / W)) * 5.66; bar.visible = this.into(S) < 0.6;
      for (let i = 0; i < n; i++) { d.position.set(x(i), 0.08, 0.32 - 0.62 * (0.5 + 0.5 * Math.sin(i * 1.9 + t * 0.35)) - 0.1 * B * (i % 3)); d.updateMatrix(); fd.setMatrixAt(i, d.matrix); } fd.instanceMatrix.needsUpdate = true;
      m.color.setScalar(1.1 + 0.25 * B + 0.5 * S.hot); pl.intensity = (7 + 5 * B + 9 * S.hot) * (1 - 0.85 * this.into(S));
    });
    this.gate(S, new T.PlaneGeometry(5.66, 1.75), 0, 2.5, -0.5, (a) => Math.min(0.86, 2.8 / a));
  }
  // Réglages : trois roues dentées qui s'entraînent ; on entre par le moyeu de la grande
  mk_settings(S, g) {
    const T = this.T, gs = [[0, 2.2, 1.24, 20, 1], [-1.93, 1.62, 0.78, 13, -20 / 13], [1.93, 2.78, 0.78, 13, -20 / 13], [-2.2, 3.1, 0.44, 8, 20 / 8], [2.2, 1.3, 0.44, 8, 20 / 8]].map(([x, y, r, n, k]) => [this.mesh(this.gear(r, n, 0.2), k < 0 ? this.M.steel : this.M.brass, x, y, k === 1 ? 0.02 : 0.0, g), k]);
    const hub = this.glow(0xffb04a, 1.6); S.glowM.push([hub, new T.Color(0xffb04a), 1.6]); this.mesh(new T.CylinderGeometry(0.3, 0.3, 0.1, 40).rotateX(Math.PI / 2), hub, 0, 2.2, 0.26, g, false); this.mesh(new T.TorusGeometry(0.33, 0.05, 10, 48), this.M.brass, 0, 2.2, 0.28, g);
    this.inst(new T.SphereGeometry(0.07, 14, 10), this.glow(0xffc070, 2.4), [-0.9, -0.45, 0, 0.45, 0.9].map((x) => [x, 0.62, 0.92]), g, false);
    const lv = [-2, 2].map((x) => { const o = new T.Group(); o.position.set(x, 0.8, 0.45); g.add(o); this.mesh(new T.CylinderGeometry(0.045, 0.045, 0.6, 10).translate(0, 0.3, 0), this.M.steel, 0, 0, 0, o); this.mesh(new T.SphereGeometry(0.12, 18, 12), this.M.cream, 0, 0.62, 0, o); return o; });
    const pl = new T.PointLight(0xffb45a, 6, 6, 2); pl.position.set(0, 2.2, 1.7); g.add(pl);
    let a = 0; this.ups.push((t, dt) => { const go = this.into(S); a += dt * (this.hooks.still ? 0 : 0.35 + 1.5 * S.hot) ; for (const [o, k] of gs) o.rotation.z = (a + go * 2.4) * k; lv.forEach((o, i) => { o.rotation.x = Math.sin(t * 0.7 + i * 2) * 0.35 - go * 0.8; }); pl.intensity = (6 + 10 * S.hot) * (1 - 0.85 * go); });
    this.gate(S, new T.CircleGeometry(0.3, 48), 0, 2.2, 0.33, (r) => 0.29 / Math.hypot(1, r));
  }
  // Appareils : le PC au milieu ; des points de lumière vont et viennent entre lui et les téléphones
  mk_devices(S, g) {
    const T = this.T, ms = [], sc = this.tex(512, 330, (c, W, H) => { c.fillStyle = '#0d1826'; c.fillRect(0, 0, W, H); c.strokeStyle = '#ffa53a'; c.lineWidth = 15; c.lineCap = 'round'; for (let i = 1; i < 4; i++) { c.beginPath(); c.arc(W / 2, 236, i * 52, -Math.PI * 0.78, -Math.PI * 0.22); c.stroke(); } c.fillStyle = '#fff4dc'; c.beginPath(); c.arc(W / 2, 236, 17, 0, 7); c.fill(); });
    const mm = new T.MeshBasicMaterial({ map: sc }); this.mesh(new T.PlaneGeometry(2.86, 1.78), mm, 0, 2.35, 0.13, g, false).receiveShadow = false;
    for (const s of [-1, 1]) { const o = new T.Group(); o.position.set(2.55 * s, 1.85, 0.05); o.rotation.x = -0.12; g.add(o); ms.push(this.screen(3, 0xffb45a, 1.0, 2.02, o, 0, 0, 0.23)); }
    const n = 14, bm = this.glow(0xffc070, 2.6), bb = this.inst(new T.SphereGeometry(0.05, 10, 8), bm, Array.from({ length: n }, () => [0, 0, 0]), g, false), d = new T.Object3D();
    const pl = new T.PointLight(0xffb45a, 7, 6, 2); pl.position.set(0, 2.4, 1.6); g.add(pl);
    this.ups.push((t, dt, B) => {
      const go = this.into(S); ms.forEach((m, i) => { m.uniforms.uT.value = t + i * 3; m.uniforms.uHot.value = S.hot; }); mm.color.setScalar(1.05 + 0.25 * B + 0.5 * S.hot);
      for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, k = (t * (0.22 + 0.2 * S.hot) + i / n) % 1; d.position.set(s * (2.2 - 1.2 * k), 3.05 + 0.75 * Math.sin(Math.PI * k), 0.15); d.scale.setScalar(Math.sin(Math.PI * k) * (1 - Math.min(1, go * 4)) + 0.001); d.updateMatrix(); bb.setMatrixAt(i, d.matrix); }
      bb.instanceMatrix.needsUpdate = true; pl.intensity = (7 + 10 * S.hot) * (1 - 0.85 * go);
    });
    this.gate(S, new T.PlaneGeometry(2.86, 1.78), 0, 2.35, 0.15, (a) => Math.min(0.87, 1.41 / a));
  }
  // ---------- caméra
  size(w, h, dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr)) {
    const T = this.T, W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    this.vw = w; this.vh = h; this.dpr = dpr;
    if (this.W === W && this.H === H) return;
    this.W = W; this.H = H;
    this.r.setSize(W, H, false);
    this.trash.forEach((x) => x.dispose()); this.trash = []; this.pgRT = null;
    const rt = (a, b, o = {}) => { const t = new T.WebGLRenderTarget(Math.max(2, a | 0), Math.max(2, b | 0), { type: T.HalfFloatType, depthBuffer: false, ...o }); this.trash.push(t); return t; };
    this.rt = rt(W, H, { samples: this.q.samples, depthBuffer: true });
    if (this.q.ao) { this.rt.depthTexture = new T.DepthTexture(W, H, T.UnsignedIntType); this.ao = rt(W / 2, H / 2, { type: T.UnsignedByteType }); }
    if (this.q.refl) { this.refl = rt(W * this.q.refl, H * this.q.refl, { depthBuffer: true, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); this.reflU.tR.value = this.refl.texture; }
    this.dn = []; this.upT = [];
    for (let i = 1; i <= 6; i++) { this.dn.push(rt(W / 2 ** i, H / 2 ** i)); if (i < 6) this.upT.push(rt(W / 2 ** i, H / 2 ** i)); }
    this.cam.aspect = w / h;
    const p = this.portrait = w / h < 1.05; if (this.lay?.portrait !== p) this.layout(p);
    this.cam.fov = p ? 28 : 30;
    const L = this.lay, t = Math.tan((this.cam.fov * Math.PI) / 360), hd = (p ? 74 : 40) / h, bot = L.y0 - (p ? 0.35 : 0.9), D = Math.max((L.x1 + (p ? 0.3 : 0.9)) / (t * (w / h)), (L.y1 - bot) / 2 / (t * (1 - hd)));
    this.base = { z: MEUBLE.front + D, y: (L.y1 + bot) / 2 + t * D * hd };
    this.cam.updateProjectionMatrix();
  }
  camera(dt, snap) {
    const T = this.T, k = snap ? 1 : 1 - Math.exp(-dt * 6), C = this.cam, b = this.base || { z: 34, y: 5 };
    this.pan += (this.panTo - this.pan) * k; this.lift += (this.liftTo - this.lift) * k; this.zoom += (this.zoomTo - this.zoom) * k;
    this.mx = (this.mx || 0) + (this.px - (this.mx || 0)) * k * 0.5; this.my = (this.my || 0) + (this.py - (this.my || 0)) * k * 0.5;
    const idle = this.hooks.still ? 0 : Math.sin(this.t * 0.17) * 0.35;
    const F = MEUBLE.front, pos = new T.Vector3(this.pan * 9 + this.mx * 2.2 + idle * 1.6, b.y + 1.4 + this.lift * 7 - this.my * 1.2, F + (b.z - F) * this.zoom), tg = new T.Vector3(0, b.y, F);
    // e : 0 le menu, 1 on est entré dans l'objet : la caméra finit pile en face de sa porte
    const G = this.door(this.at), a = Math.max(0, Math.min(1, this.e)); if (a > 0) {
      const v = pos.clone().sub(G.c), d0 = v.length(), q = a * a * (3 - 2 * a), d = plunge(d0, G.d, a);
      v.divideScalar(d0).lerp(G.n, q).normalize(); pos.copy(G.c).addScaledVector(v, d); const w = Math.min(1, a * 1.7); tg.lerp(G.c, w * w * (3 - 2 * w)); this.near = G.d / d;
    } else this.near = 0;
    C.position.copy(pos); C.lookAt(tg);
    C.updateMatrixWorld();
  }
  // la porte d'un poste : son centre, vers où elle regarde, et la distance où elle remplit tout l'écran
  door(id) {
    const T = this.T, S = this.stations.find((x) => x.id === id) || this.stations[0], { o, m, fit } = S.gate, D = this.doorV ||= { c: new T.Vector3(), n: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3() };
    o.updateWorldMatrix(true, false); o.matrixWorld.decompose(D.c, D.q, D.s); D.n.set(0, 0, 1).applyQuaternion(D.q);
    const h = fit(this.cam.aspect); m.uniforms.uH.value.set(h * this.cam.aspect, h); D.d = (h * D.s.x) / Math.tan((this.cam.fov * Math.PI) / 360); D.S = S; return D;
  }
  // change de poste
  go(id) { if (this.stations.some((x) => x.id === id)) this.at = id; }
  // centre la vue sur un poste (menu du bas, clavier)
  look(id) { const s = this.stations.find((x) => x.id === id); if (s) this.panTo = Math.max(-1, Math.min(1, s.center.x / 22)); }
  pick(x, y) {
    const T = this.T, rc = this.rc ||= new T.Raycaster(), v = new T.Vector2((x / this.vw) * 2 - 1, 1 - (y / this.vh) * 2);
    rc.setFromCamera(v, this.cam);
    let best = null, bd = 1e9; const hit = new T.Vector3(), ry = new T.Ray();
    const test = (inv, box, mw, out) => { ry.copy(rc.ray).applyMatrix4(inv); if (ry.intersectBox(box, hit)) { const d = hit.applyMatrix4(mw).distanceTo(rc.ray.origin); if (d < bd) { bd = d; best = out; } } }, I = new T.Matrix4();
    for (const s of this.stations) for (const b of s.boxes) test(I, b, I, { station: s });
    const ib = this.itemBox ||= new T.Box3(new T.Vector3(-0.8, 0, -0.08), new T.Vector3(0.8, 0.96, 0.1));
    for (const it of this.items) if (it.data) test(it.p.matrixWorld.clone().invert(), ib, it.p.matrixWorld, { item: it });
    return best;
  }
  where(id) { const s = this.stations.find((x) => x.id === id); if (!s) return null; const v = this.door(id).c.clone().project(this.cam); return [(v.x * 0.5 + 0.5) * this.vw, (0.5 - v.y * 0.5) * this.vh]; }

  // ---------- une image
  // pg : la page en 3D (artifact/pages3d.js) ; quand le mur est fermé, on ne calcule que lui
  frame(dt, pg) {
    const T = this.T, t = (this.t += dt), H = this.hooks;
    const { bpm, on } = H.beat();
    this.phase = (this.phase || 0) + (dt * bpm) / 60;
    const pulse = Math.exp(-(this.phase % 1) * 5) * (on ? 1 : 0.32); this.beat = pulse;
    if (pg && !pg.machine) { this.draw(pg); return; }
    // tapis, prods
    const B = TAPIS, L = B.x1 - B.x0, o = this.tmpO ||= new T.Object3D(), c = this.tmpC ||= new T.Color(), v = B.v * (H.still ? 0 : 1);
    this.beltX = ((this.beltX || 0) + v * dt) % (L / this.nSl);
    for (let i = 0; i < this.nSl; i++) { o.position.set(B.x0 + (i * L) / this.nSl + this.beltX, B.y - 0.03, B.z); o.updateMatrix(); this.slats.setMatrixAt(i, o.matrix); }
    this.slats.instanceMatrix.needsUpdate = true;
    for (const it of this.items) {
      it.x += v * dt;
      if (it.x > B.x1 + 0.9) { it.x -= L + 1.8; this.dress(it); }
      const seen = it.x > LOUPE.c[0] - 0.2; it.o.position.set(it.x, B.y, B.z + 0.34); it.p.rotation.x = -0.42;
      it.p.scale.setScalar(this.hotItem === it ? 1.1 : 1);
      it.led.material.color.copy(seen ? it.col : c.set(0xffffff)).multiplyScalar(seen ? 2.6 + 1.5 * pulse : 0.25);
      it.f.material.emissiveIntensity = 0.42 + 0.5 * Math.max(0, 1 - Math.abs(it.x - LOUPE.c[0]) / 1.3) + (this.hotItem === it ? 0.4 : 0);
    }
    for (let i = 0; i < this.nLed; i++) { const w = Math.max(0, 1 - Math.abs(((i / this.nLed - t * 0.22) % 1 + 1) % 1 - 0.5) * 7); this.leds.setColorAt(i, c.setHex(0xff9a2e).multiplyScalar(0.18 + 3 * w)); }
    this.leds.instanceColor.needsUpdate = true;
    this.key.intensity = 5600 * (1 - 0.6 * Math.min(1, this.e * 1.6));
    this.edgeM.color.setHex(0xffa53a).multiplyScalar(1.3 + 1.3 * pulse); this.sunM.color.setHex(0xff9a2e).multiplyScalar(0.9 + 1.5 * pulse);
    this.vu.forEach((v, i) => { v.scale.y = 0.6 + 3.1 * Math.min(1, pulse * 0.75 + 0.2 + 0.12 * Math.sin(t * (3 + i))); });
    this.wallM.uniforms.uB.value = pulse; this.dust.rotation.y = t * 0.012; this.dust.position.y = 0.4 * Math.sin(t * 0.15);
    
    for (const s of this.stations) { const to = this.hot === s.id || (this.at === s.id && this.e > 0.05) ? 1 : 0; s.hot += (to - s.hot) * (1 - Math.exp(-dt * 10)); if (s.back) s.back.emissiveIntensity = 0.62 + 1.1 * s.hot + 0.05 * pulse; for (const [m, col, k] of s.glowM) m.color.copy(col).multiplyScalar(k * (m.map ? 1 + 0.35 * s.hot : 0.8 + 0.25 * pulse + 0.8 * s.hot)); }
    for (const u of this.ups) u(t, dt, pulse);
    this.camera(dt);
    this.draw(pg);
  }
  pass(name, fs, uni, target) {
    const T = this.T, m = this.passes[name] ||= new T.ShaderMaterial({ vertexShader: M3_FULL_VS, fragmentShader: fs, depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.keys(uni).map((k) => [k, { value: null }])) });
    for (const k in uni) m.uniforms[k].value = uni[k];
    this.full.material = m; this.r.setRenderTarget(target); this.r.render(this.full, this.fullCam);
  }
  draw(pg) {
    const T = this.T, r = this.r, on = !pg || pg.machine; let C = this.cam;
    const G = pg && pg.gate ? this.door(this.at).S.gate : null; for (const s of this.stations) s.gate.o.visible = s.gate === G;
    if (G) {
      if (!this.pgRT) { this.pgRT = new T.WebGLRenderTarget(this.W, this.H, { type: T.HalfFloatType, samples: this.q.samples }); this.trash.push(this.pgRT); }
      G.m.uniforms.tP.value = this.pgRT.texture; G.m.uniforms.uE.value = this.e; G.m.uniforms.uZ.value = pg.wide; r.shadowMap.autoUpdate = true; r.setClearColor(0x04070c, 1); r.setRenderTarget(this.pgRT); r.render(pg.scene, pg.cam); pg = { ...pg, scene: null };
    }
    if (this.q.refl && on) {  // le reflet dans le sol : la même scène, vue de dessous
      const V = this.vcam ||= new T.PerspectiveCamera(), d = new T.Vector3(); C.getWorldDirection(d);
      const F = 2 * this.floor.position.y; V.position.set(C.position.x, F - C.position.y, C.position.z); V.up.set(0, 1, 0).applyQuaternion(C.quaternion); V.up.y *= -1;
      V.lookAt(C.position.x + d.x, F - (C.position.y + d.y), C.position.z + d.z); V.projectionMatrix.copy(C.projectionMatrix); V.projectionMatrixInverse.copy(C.projectionMatrixInverse); V.updateMatrixWorld();
      this.reflU.uTM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(V.projectionMatrix).multiply(V.matrixWorldInverse);
      this.floor.visible = false; const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
      r.setRenderTarget(this.refl); r.render(this.scene, V);
      r.shadowMap.autoUpdate = sh; this.floor.visible = true;
    }
    this.nf = (this.nf || 0) + 1;
    const v2 = (a, b) => new T.Vector2(a, b), ao = () => { if (this.q.ao) this.pass('ao', M3_AO_FS, { tDepth: this.rt.depthTexture, uPI: C.projectionMatrixInverse, uP: C.projectionMatrix, uRes: v2(this.ao.width, this.ao.height) }, this.ao); };
    r.setRenderTarget(this.rt);
    if (on) { r.shadowMap.autoUpdate = this.tier > 1 || this.nf % 2 === 0 || this.nf < 4; r.render(this.scene, C); } else { r.setClearColor(0x04070c, 1); r.clear(); }
    if (pg && pg.scene) { if (pg.menu) ao(); r.shadowMap.autoUpdate = true; r.setRenderTarget(this.rt); r.autoClear = false; r.clearDepth(); r.render(pg.scene, pg.cam); r.autoClear = true; if (!pg.menu) { C = pg.cam; ao(); } } else ao();
    let src = this.rt;
    this.dn.forEach((d, i) => { this.pass('dn', M3_DOWN_FS, { t: src.texture, uPx: v2(1 / src.width, 1 / src.height), uCut: i ? 0 : 1.05 }, d); src = d; });
    for (let i = this.upT.length - 1; i >= 0; i--) { this.pass('up', M3_UP_FS, { t: this.dn[i].texture, tLow: src.texture, uPx: v2(1 / src.width, 1 / src.height) }, this.upT[i]); src = this.upT[i]; }
    const D = this.fly > 0.01, w = D ? this.where(this.at) : null, cl = (x) => Math.max(0, Math.min(1, x));
    this.pass('out', M3_OUT_FS, { t: this.rt.texture, tBloom: src.texture, tAo: this.q.ao ? this.ao.texture : null, uRes: v2(this.W, this.H), uT: this.t, uAo: this.q.ao ? 1 : 0, uVig: G ? 0.85 - 0.45 * this.e : pg && !pg.menu ? 0.4 : 0.85, uDive: D ? this.fly : 0, uDiveCol: new T.Color(MACHINE_PAL.amber), uDiveC: w ? v2(cl(w[0] / this.vw), cl(1 - w[1] / this.vh)) : v2(0.5, 0.5) }, null);
  }
  // l'appareil rame : on baisse la résolution, puis les effets
  adapt(ms) {
    if (this.hooks.fixed) return;
    this.ms.push(ms);
    if (this.ms.length < 45) return;
    const m = this.ms.sort((a, b) => a - b)[22]; this.ms = [];
    if (m > 25 && this.dpr > 0.7) { this.size(this.vw, this.vh, Math.max(0.7, this.dpr * 0.8)); return; }
    if (m > 30 && this.tier > 0) { this.tier--; local.set('m3Tier', this.tier); const o = this.q; this.q = { ...M3_TIERS[this.tier], h: o.h, phys: o.phys, dpr: 1 }; this.reflU.uRK.value = this.q.refl ? 1 : 0; this.key.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.key.shadow.map?.dispose(); this.key.shadow.map = null; this.W = 0; this.size(this.vw, this.vh, this.dpr); }
  }
}

// ---------------------------------------------------------------------------
// L'interface en volume. La machine est le menu principal ; elle reste derrière chaque page :
// ouvrir un sous-menu = la caméra entre dans le poste, changer de page = elle va d'un poste à l'autre.
// p : 0 la page est ouverte, 1 on est devant la machine.
const m3 = window.mfM3 = { on: false, menu: false, p: 0, pg: null, mac: null, wait: null, raf: 0, last: 0, anim: 0, drag: null, sounds: false, seen: (v) => m3Seen(v) };
const mfStartQ = Boolean(new URLSearchParams(location.search).get('q'));  // lu avant que la recherche ne nettoie l'adresse
const m3Still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const M3_COL = { ffp: '#43e09a', upto: '#ffc83a', fnp: '#5fa8ff', paid: '#ff4a4a', unknown: '#9aa0aa' };

// tes prods (dernière recherche, puis favoris) : elles défilent sur le tapis, sous la loupe
function m3Prods() {
  const out = [], seen = new Set();
  const add = (item, r) => { const v = ytIdOf(item); if (!v || seen.has(v) || out.length >= 18) return; seen.add(v); out.push({ id: v, title: item.title, color: M3_COL[r?.license?.category] || M3_COL.unknown, img: `https://i.ytimg.com/vi/${v}/mqdefault.jpg`, open: () => openBeat(item) }); };
  try { for (const it of session?.items?.values?.() || []) add(it, analyzed(it, session.plan)); } catch { /* pas encore de recherche */ }
  try { for (const b of state.beats || []) { const it = b.item || b; add(it, analyzed(it)); } } catch { /* pas de favoris */ }
  const rank = (d) => (d.color === M3_COL.ffp ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b)).slice(0, 12);
}
// ce que montre le grand écran : ton son en cours (le dernier modifié sur le PC), puis les autres, du plus récent au plus ancien
function m3Screen() {
  try { const ps = pcProjects().filter((p) => p.t).sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, 12); if (ps.length) return ps.map((p, i) => ({ t: pcName(p.t), c: p.c, ic: p.ic, tag: i ? '' : 'En ce moment', sub: [p.d ? fmtAgo(p.d * 1000) : '', p.b ? `${Math.round(p.b)} BPM` : '', p.k || ''].filter(Boolean).join('  ·  ') })); } catch { /* pas de PC relié */ }
  try { const L = (state.beats || []).map((b) => b.item || b).slice(0, 12); if (L.length) return L.map((b) => ({ t: displayTitle(b.title), ic: '♥', c: '#d9482a', tag: '', sub: 'Prod gardée' })); } catch { /* pas de favoris */ }
  return [{ t: 'Tes sons s’affichent ici', tag: '', sub: 'Relie ton PC, ou garde une prod avec le cœur' }];
}
const m3Sounds = () => { try { return pcProjects(); } catch { return []; } };
function m3Beat() {
  const on = Boolean(player.item) && isPlaying();
  let bpm = 0;
  if (on) { if (m3.bpmFor !== player.vid) { m3.bpmFor = player.vid; try { m3.bpm = Number(analyzed(player.item)?.bpm) || 0; } catch { m3.bpm = 0; } } bpm = m3.bpm; }
  return { on, bpm: bpm >= 50 && bpm <= 220 ? (bpm > 125 ? bpm / 2 : bpm) : 76 };
}

function m3Dom() {
  if ($('#m3')) return;
  const cv = h('canvas', { id: 'm3Canvas', 'aria-hidden': 'true' });
  document.body.append(
    h('section', { class: 'm3', id: 'm3', 'aria-label': 'Menu principal', hidden: true }, cv,
      h('div', { class: 'm3-tip', id: 'm3Tip', 'aria-hidden': 'true' }),
      h('div', { class: 'm3-load', id: 'm3Load', role: 'status' }, h('b', {}, 'La machine s’allume…'), h('i', {}, h('u', { id: 'm3Bar' }))),
      h('div', { class: 'm3-top' }, h('div', {}, h('span', { class: 'm3-name' }, 'Melofinds'), h('p', { class: 'm3-hint' }, 'Choisis où tu veux aller')), h('button', { type: 'button', class: 'm3-key', id: 'm3Gear', title: 'Paramètres' }, 'Paramètres')),
      h('nav', { class: 'm3-dock', id: 'm3Dock', 'aria-label': 'Menu principal' })),
    h('button', { type: 'button', class: 'm3-door', id: 'm3Door', 'aria-label': 'Revenir au menu principal (la machine)', title: 'Revenir au menu' }, h('span', {}, 'Menu')));
  // « Mes sons » dans la barre des pages (seulement en 3D)
  $('#navPc').before(h('button', { class: 'nav-item m3-nav', type: 'button', id: 'm3NavSounds', role: 'tab', 'aria-selected': 'false', onclick: () => m3Page('sounds') }, icon('music'), h('span', {}, 'Mes sons')));
  $('#m3Gear').addEventListener('click', openSettings);
  m3Pointer(cv);
  // la porte sur le côté : on s'en approche, les lames du mur s'entrouvrent sur la machine ; on clique, ou on tire
  const door = $('#m3Door'), peek = (v) => { if (m3.pg) { m3.pg.peekTo = v; m3Wake(); } };
  door.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') peek(1); });
  door.addEventListener('pointerleave', () => peek(0));
  door.addEventListener('pointerdown', (e) => { m3.drag = e.clientX; });
  door.addEventListener('pointermove', (e) => { if (m3.drag != null && m3.drag - e.clientX > 40) { m3.drag = null; m3Open(); } });
  door.addEventListener('pointerup', () => { m3.drag = null; }); door.addEventListener('pointercancel', () => { m3.drag = null; });
  door.addEventListener('click', () => m3Open());
  addEventListener('resize', () => { if (!m3.on) return; if (m3.mac) { m3Size(); m3.pg.dirty = true; } m3Wake(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') m3Wake(); });
}
function m3Size() { m3.mac.size($('#m3').clientWidth || innerWidth, innerHeight, m3.mac.dpr); $('#m3').style.height = `${innerHeight}px`; }

// place la page et la caméra entre les deux états (q : 0 la page, 1 la machine)
function m3Turn(p) {
  m3.p = p;
  document.documentElement.classList.toggle('m3-lock', p > 0 || Boolean(m3.pg?.swap));
  document.documentElement.classList.toggle('m3-hold', p > 0);  // la page n'écoute pas la souris tant qu'on est devant la machine
  document.body.classList.toggle('m3-menu', p >= 1);
  if (m3.pg) { if ((m3.pg.q >= 1) !== (p >= 1) || p <= 0) m3.pg.dirty = true; m3.pg.q = p; }
  if (m3.mac) { const e = Math.max(0, Math.min(1, 1 - p)); m3.mac.e = e * e * e * (e * (6 * e - 15) + 10); }
  m3Wake();
}
function m3To(p, ms, done) {
  cancelAnimationFrame(m3.anim); clearTimeout(m3.late);
  if (m3Still() || !m3.mac || Math.abs(m3.p - p) < 0.001) { m3Turn(p); done?.(); return; }
  const a = m3.p; let k = 0, t0 = 0;
  // le temps avance au plus de 50 ms par image : sur un appareil lent, le passage ralentit mais ne saute rien
  const step = (t) => {
    k = Math.min(1, k + Math.min(50, t0 ? t - t0 : 16) / ms); t0 = t;
    if (m3.mac) m3.mac.fly = Math.sin(Math.PI * k) * 0.1;
    m3Turn(k >= 1 ? p : a + (p - a) * k);
    if (k < 1) m3.anim = requestAnimationFrame(step); else { clearTimeout(m3.late); done?.(); }
  };
  m3.anim = requestAnimationFrame(step);
  // PC qui rame, fenêtre cachée : le trajet finit quand même, la page n'est jamais bloquée
  m3.late = setTimeout(() => { cancelAnimationFrame(m3.anim); if (m3.mac) m3.mac.fly = 0; m3Turn(p); done?.(); }, ms + 1500);
}
// allume et sculpte la machine (une fois)
function m3Warm() {
  if (m3.wait) return m3.wait;
  const mac = new M3Machine($('#m3Canvas'), {
    beat: m3Beat, screen: m3Screen, still: m3Still(), fixed: local.get('m3Fixed', false),
    progress: () => { const v = Number(pc?.cur?.pct); return v > 0 ? v / 100 : 0; },
    lost: () => { m3.pg?.listen(false); m3.mac = null; m3.pg = null; m3.wait = null; $('#m3').classList.remove('ready'); document.documentElement.classList.remove('m3-gl'); $$('.m3-over').forEach((x) => x.remove()); const c = Object.assign(document.createElement('canvas'), { id: 'm3Canvas' }); $('#m3Canvas').replaceWith(c); m3Pointer(c); if (m3.menu) m3Land(); },
  });
  m3.wait = mac.init((k) => { $('#m3Bar').style.width = `${Math.round(k * 100)}%`; }).then(() => {
    m3.mac = mac; m3Size(); mac.setProds(m3Prods()); mac.sync().catch(() => { /* la machine garde ses postes */ });
    mac.e = 1 - m3.p; mac.go(m3.at || 'search'); mac.camera(0, true);
    m3.pg = new M3Pages(mac); $('#m3Load').hidden = true; $('#m3').classList.add('ready');
    if (!m3.on) return mac;  // coupé pendant le chargement : prête pour la prochaine fois
    document.documentElement.classList.add('m3-gl'); m3Dock(); m3Paint(); m3.pg.listen(true);
    if (!m3.menu) { m3Turn(0.999); m3Land(900); } else m3Turn(1);
    m3Wake(2500);
    return mac;
  }).catch((e) => {
    console.error(e); m3.wait = null;
    if (/WebGL|context/i.test(String(e?.message || e))) { m3Set(false); toast('Cet appareil ne sait pas afficher la 3D : Melofinds reste en 2D'); return; }
    toast('La machine n’a pas pu se charger : vérifie ta connexion');
    if (m3.menu) m3Land();
  });
  return m3.wait;
}
// les mêmes postes pour le clavier et les lecteurs d'écran (invisible : tout se lit déjà sur le meuble)
function m3Dock() {
  const cnt = { saved: $('#savedDot'), pc: $('#pcNavDot') };
  $('#m3Dock').replaceChildren(...m3.mac.stations.map((s) => {
    const d = cnt[s.id], n = d && !d.hidden ? d.textContent : '';
    return h('button', { type: 'button', class: 'm3-key', 'data-id': s.id, title: s.hint, style: `--k:#${s.glow.toString(16).padStart(6, '0')}`, onclick: () => m3Go(s.id),
      onpointerenter: (e) => { if (e.pointerType === 'mouse' && m3.mac) m3.mac.hot = s.id; }, onpointerleave: () => { if (m3.mac) m3.mac.hot = null; },
      onfocus: (e) => { if (m3.mac && e.currentTarget.matches(':focus-visible')) { m3.mac.hot = s.id; m3.mac.look(s.id); } }, onblur: () => { if (m3.mac) m3.mac.hot = null; } }, icon(s.icon), h('span', {}, s.label), n ? h('em', {}, n) : null);
  }));
}
// ---------- rendu : à fond devant la machine et pendant les trajets ; derrière une page, au ralenti
// (gros appareil) ou à l'arrêt sur image (téléphone), pour ne pas user la batterie
function m3Wake(ms = 1300) { m3.until = Math.max(m3.until || 0, performance.now() + ms); m3Run(); }
function m3Run() { if (!m3.raf && m3.on && m3.mac && document.visibilityState === 'visible') { m3.last = 0; m3.raf = requestAnimationFrame(m3Loop); } }
function m3Loop(t) {
  m3.raf = 0;
  const M = m3.mac;
  if (!m3.on || !M || M.lost || document.visibilityState !== 'visible' || document.body.classList.contains('tr-on') || $('#w3Studio')) return;
  const live = m3.p > 0 || t < m3.until;
  if (!live && (M.tier < 2 || m3Still())) return;
  if (live || t - m3.last > 40) {
    const ms = m3.last ? t - m3.last : 16, dt = Math.min(0.05, ms / 1000); m3.last = t;
    const pg = m3.pg.frame(dt);
    M.frame(dt, pg); m3.pg.after();
    if (m3.pg.live) m3.until = Math.max(m3.until, t + 200);
    if (ms < 400 && live) M.adapt(ms);
  }
  m3.raf = requestAnimationFrame(m3Loop);
}
// ---------- aller et venir
// devant la machine (menu principal)
function m3Open() {
  if (!m3.on || m3.menu || m3.going) return;
  sfxPlay('menu', { big: true });
  m3.menu = true; m3.pg?.endSwap(); if (m3.pg) m3.pg.peekTo = 0;
  if ($('#drawer').classList.contains('open')) closeDrawer();
  m3Warm();
  if (m3.mac) { m3.mac.hot = null; m3.mac.go(m3.at || 'search'); m3.mac.setProds(m3Prods()); m3.mac.fresh?.(); m3Dock(); }
  m3To(1, 1150, () => { if (document.activeElement?.closest?.('main, header')) document.activeElement.blur(); });
}
// la page sort de la machine, devant le poste où plonge la caméra
function m3Land(ms = 1300, done) { m3.menu = false; m3.going = true; m3To(0, ms, () => { m3.going = false; done?.(); m3Type(); }); }
// arrivé sur Rechercher avec une souris : on peut écrire tout de suite
function m3Type() {
  const a = document.activeElement;
  if (m3.at === 'search' && matchMedia('(hover: hover) and (pointer: fine)').matches && !$('#drawer').classList.contains('open') && (!a || a === document.body || a.closest('#m3'))) promptEl.focus({ preventScroll: true });
}
function m3Paint() { if (m3.pg) m3.pg.dirty = true; }
// un poste de la machine : la caméra plonge dedans, le sous-menu s'ouvre
function m3Go(id) {
  if (m3.going || !m3.menu) return;
  haptic();
  sfxEnter(id);
  m3.at = id; m3.mac?.go(id); m3Paint(); m3.hold = true;
  if (id === 'verify') m3Land(1300, openVerify); else { m3Page(id); m3Land(); }
  m3.hold = false;
}
function m3Page(id) { m3.sounds = id === 'sounds'; showView(id === 'sounds' ? 'pc' : id); m3.sounds = false; }
// appelé par showView à chaque changement de page
function m3Seen(view) {
  if (!m3.on) return;
  const snd = view === 'pc' && m3.sounds, v = $('#view-pc');
  if (view === 'pc') { v.classList.toggle('m3-sounds', snd); v.classList.toggle('m3-file', !snd); if (snd) m3SoundsHead(); }
  const nav = $('#m3NavSounds'); nav.classList.toggle('active', snd); nav.setAttribute('aria-selected', String(snd)); if (snd) { $('#navPc').classList.remove('active'); $('#navPc').setAttribute('aria-selected', 'false'); }
  const was = m3.view, at = m3.at;
  m3.view = $(`#view-${view}`); m3.at = snd ? 'sounds' : view;
  if (m3.hold) { m3Paint(); return; }
  if (m3.menu) { sfxEnter(m3.at); m3.mac?.go(m3.at); m3Paint(); m3Land(); return; }
  if (m3.pg && m3.p <= 0 && at !== m3.at) { sfxPlay('swap', { big: true }); if ($('#drawer').classList.contains('open')) closeDrawer(); m3.mac.go(m3.at); m3.pg.begin(was && was !== m3.view ? was : null); }
  else { m3.mac?.go(m3.at); m3Paint(); }
  m3Wake();
}
// « Mes sons » : tout ce qui s'écoute, au même endroit
function m3SoundsHead() {
  const n = m3Sounds().length, go = (ic, t, s, run) => h('button', { type: 'button', onclick: run }, icon(ic), h('b', {}, t), h('span', {}, s));
  const beats = state.beats?.length || 0, recs = h('span', {}, 'Tes voix enregistrées');
  $('#m3SoundsHead').replaceChildren(h('h2', {}, 'Mes sons'), h('p', {}, n ? 'Tes projets sont juste en dessous. Tes prises et tes prods gardées sont ici :' : 'Tout ce que tu peux écouter, au même endroit.'),
    h('div', { class: 'm3-src' },
      n || pcApp() ? null : go('pc', 'Projets de mon PC', pc.info ? 'La liste arrive quand le PC est allumé' : 'Relie ton PC pour les voir ici', () => openPcSetup()),
      h('button', { type: 'button', onclick: () => showView('recs') }, icon('mic'), h('b', {}, 'Mes prises de voix'), recs),
      go('heart', 'Mes prods gardées', beats ? `${beats} prod${beats > 1 ? 's' : ''}` : 'Touche le cœur d’une prod', () => showView('saved')),
      $('#navPhone').hidden ? null : go('phone', 'Sur mon téléphone', 'Écoutables sans internet', () => showView('phone'))));
  recStore.all().then((r) => { if (r.length) recs.textContent = `${r.length} prise${r.length > 1 ? 's' : ''}`; }).catch(() => { /* pas de prises */ });
}

function m3Pointer(cv) {
  let d = null, pinch = 0; const pts = new Map(), tip = () => $('#m3Tip');
  const hover = (x, y) => { const M = m3.mac; if (!M || !m3.menu) return; const k = M.pick(x, y), t = tip(); const was = M.hot, wasItem = M.hotItem; M.hot = k?.station?.id || null; M.hotItem = k?.item || null; if (M.hotItem) { if (M.hotItem !== wasItem) sfxStation('search', x / innerWidth); } else if (M.hot && M.hot !== was && !wasItem) sfxStation(M.hot, x / innerWidth); cv.style.cursor = k ? 'pointer' : 'grab'; const s = k?.item ? displayTitle(k.item.data.title) : k?.station ? k.station.hint : ''; t.textContent = s; t.classList.toggle('on', Boolean(s)); };
  const calm = () => { if (m3.mac) { m3.mac.hot = null; m3.mac.hotItem = null; } tip().classList.remove('on'); };
  cv.addEventListener('pointermove', (e) => {
    const M = m3.mac; if (!M || m3.p < 1) return;
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], q = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) M.zoomTo = Math.max(0.5, Math.min(1.15, (M.zoomTo * pinch) / q)); pinch = q; if (d) d.moved = true; return; }
    if (d) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 7) { if (!d.moved) calm(); d.moved = true; } if (d.moved) { M.panTo = Math.max(-1, Math.min(1, M.panTo - (dx / innerWidth) * (M.portrait ? 1.7 : 1.2))); M.liftTo = Math.max(-0.75, Math.min(1.1, M.liftTo + (dy / innerHeight) * 1.6)); } d.x = e.clientX; d.y = e.clientY; }
    else if (e.pointerType === 'mouse') { M.px = (e.clientX / innerWidth) * 2 - 1; M.py = (e.clientY / innerHeight) * 2 - 1; hover(e.clientX, e.clientY); }
  });
  cv.addEventListener('pointerleave', () => { if (!d) calm(); });
  cv.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; d = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false }; try { cv.setPointerCapture(e.pointerId); } catch { /* rien */ } if (e.pointerType !== 'mouse') hover(e.clientX, e.clientY); });
  const up = (e) => {
    pts.delete(e.pointerId); pinch = 0; const was = d; if (!pts.size) d = null;
    const M = m3.mac, k = was && M && !was.moved && e.type === 'pointerup' && m3.p === 1 ? M.pick(e.clientX, e.clientY) : null;
    calm();
    if (k?.station) k.station.sfxX = e.clientX / innerWidth;
    if (k?.item) k.item.data.open(); else if (k?.station) m3Go(k.station.id);
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { const M = m3.mac; if (!M) return; e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) M.panTo = Math.max(-1, Math.min(1, M.panTo + e.deltaX / 900)); else M.zoomTo = Math.max(0.5, Math.min(1.15, M.zoomTo * Math.exp(e.deltaY / 1400))); }, { passive: false });
}

function m3Set(on, start) {
  m3Dom();
  m3.on = on;
  local.set('mode3d', on);
  if (!start) pcApp()?.call('app.set', { k: 'mode3d', v: on }).catch(() => { /* le logiciel relit le réglage tout seul */ });
  if (!on && $('.view.active')?.id && APP_VIEWS.includes($('.view.active').id.slice(5))) showView('search');  // pages de la machine seulement
  document.documentElement.classList.toggle('m3-on', on);
  document.body.classList.toggle('m3-ui', on);
  $('#m3').hidden = !on;
  const view = $('.view.active')?.id.slice(5) || 'search';
  if (on) {
    if (start !== 'page') { m3.menu = true; m3.hold = true; }
    m3Seen(view); m3.hold = false;
    if (m3.pg) { document.documentElement.classList.add('m3-gl'); m3Size(); m3Dock(); m3.pg.listen(true); m3Paint(); }
    if (m3.menu) m3Turn(1);
    m3Warm(); if (sfxOn()) sfxLoad();
  } else {
    m3.menu = false; m3.going = false; cancelAnimationFrame(m3.anim); clearTimeout(m3.late); m3.pg?.listen(false); m3Turn(0); document.documentElement.classList.remove('m3-gl', 'm3-lock', 'm3-hold');
    $('#view-pc').classList.remove('m3-sounds', 'm3-file');
    $$('.nav-item[data-view]').forEach((n) => { const a = n.dataset.view === view; n.classList.toggle('active', a); n.setAttribute('aria-selected', String(a)); });
    scrollTo(0, 0);
  }
}
// le programme PC (Réglages → « Activer le mode 3D ») lit et change ce réglage par ici
window.mfMode3d = (v) => {
  if (typeof v === 'boolean' && v !== m3.on) { if ($('#drawer').classList.contains('open')) closeDrawer(); m3Set(v); }
  return m3.on;
};
// 2D de base ; le mode 3D s'active dans les Paramètres (openSettings) et reste retenu
function m3Init() {
  $('#brand').addEventListener('click', () => { m3.pg?.endSwap(); m3Open(); });
  if (local.get('mode3d', false)) m3Set(true, location.hash.slice(1) || mfStartQ ? 'page' : 'boot');
}
