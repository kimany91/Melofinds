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
const M3_SHAPE_V = 'v3';  // à changer quand les formes changent : les anciennes gardées sont oubliées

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
    vec3 a = .5 + .5 * cos(vec3(0., .9, 2.1) + s * 1.7), b = .5 + .5 * cos(vec3(.4, 1.6, 2.9) + s * 2.3);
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
    for (int i = 0; i < 5; i++) { float k = float(i); float y = fract(.86 - k * .19 + uT * .03); vec3 a = .5 + .5 * cos(vec3(0., 2., 4.) + k * 1.4);
      c += a * .8 * bx(u, vec2(.2, y), vec2(.1, .055), .015) + vec3(.75) * bx(u, vec2(.6, y + .02), vec2(.24, .012), .006) + vec3(.25) * bx(u, vec2(.52, y - .022), vec2(.16, .009), .004); }
  }
  vec2 e = smoothstep(0., .05, u) * smoothstep(0., .05, 1. - u);
  float gl = smoothstep(.0, .5, u.y - u.x * .6 - .25) * .04;
  gl_FragColor = vec4((c * e.x * e.y + gl) * (1. + uHot * .7), 1.);
}`;
const M3_SMOKE_VS = `
attribute vec4 aS; uniform float uT, uHot; uniform vec3 uO; varying vec2 vUv; varying float vA, vS; varying vec3 vP;
void main(){
  float age = fract(aS.x + uT * (.055 + .03 * uHot) * (.8 + .4 * aS.y)); vA = age; vS = aS.z; vUv = uv;
  float rise = 6.6 * pow(age, .82);
  vec3 p = uO + vec3(.12 * sin(aS.w * 6.) + 2.6 * pow(age, 1.7) + .45 * sin(uT * .5 + aS.z * 6. + rise) * age, rise, -1.6 * age * age + .4 * cos(uT * .4 + aS.z * 9.) * age);
  vP = p; float a = aS.z * 6.28 + uT * .12 * (aS.y - .5); float sz = (.42 + 2.3 * pow(age, .75)) * (.8 + .4 * aS.w);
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
  vec3 c = mix(vec3(.05, .05, .055), vec3(.34, .31, .28), up * .8 + n * .2);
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
varying vec2 vUv; uniform sampler2D t, tBloom, tAo, tSoft; uniform vec2 uRes, uSoftPx; uniform float uT, uDive, uAo, uSoft; uniform vec3 uDiveCol; uniform vec2 uDiveC;
vec3 aces(vec3 x){ x *= .82; vec3 a = x * (x * 2.51 + .03), b = x * (x * 2.43 + .59) + .14; return clamp(a / b, 0., 1.); }
void main(){
  vec3 c;
  if (uDive > .001) { c = vec3(0.); vec2 d = (uDiveC - vUv) * uDive * .32; float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); for (int i = 0; i < 10; i++) c += texture2D(t, vUv + d * (float(i) + j) / 10.).rgb; c /= 10.; }
  else c = texture2D(t, vUv).rgb;
  if (uAo > .5) { float a = 0.; vec2 px = 2. / uRes; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) a += texture2D(tAo, vUv + (vec2(x, y) - 1.5) * px).r; a /= 16.; float lum = dot(c, vec3(.3, .6, .1)); c *= mix(a, 1., smoothstep(.8, 2.5, lum)); }
  c += texture2D(tBloom, vUv).rgb * .115 * (1. - uSoft * .8);
  if (uSoft > .001) { vec3 s = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture2D(tSoft, vUv + vec2(x, y) * uSoftPx).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); s /= 16.; s = mix(s, vec3(dot(s, vec3(.3, .6, .1))), .15); c = mix(c, min(s, vec3(1.3)), uSoft) * mix(1., .24, uSoft); }
  c += uDiveCol * uDive * uDive * smoothstep(1.1, .0, distance(vUv, uDiveC)) * 1.4;
  vec2 q = vUv - .5; c *= 1. - .85 * smoothstep(.32, .95, length(q * vec2(1.02, .92)));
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
    this.scene.background = new T.Color(0x0b0e10);
    this.scene.fog = new T.FogExp2(0x0b0e10, 0.0165);
    this.cam = new T.PerspectiveCamera(34, 1.6, 0.4, 140);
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
    await Promise.all(jobs.map(async (id) => { geo[id] = await this.sculpt(id, list.find((s) => s.id === id) || (id === 'heart' ? { a: 0xd01634, b: 0xd01634 } : { a: 0x2f8a5e, b: 0x23262b })); progress(++done / (jobs.length + 1)); }));
    m3WorkEnd();
    this.geo = geo;
    this.room();
    this.belt();
    for (const s of list) this.station(s);
    this.pipes();
    this.energy();
    progress(1);
    this.camera(0, true);
    return this;
  }
  // une pièce sculptée → géométrie (gardée dans le navigateur)
  async sculpt(id, st) {
    const T = this.T, h = id === 'heart' || id === 'stamp' ? this.q.h * 0.62 : id === 'search' ? this.q.h * 1.12 : this.q.h;
    const key = `${M3_SHAPE_V}|${id}|${h.toFixed(4)}`;
    let k = await m3Store.get(key);
    if (!k) { k = await m3Work(id, h, st.a, st.b); m3Store.set(key, k); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(k.pos, 3)); g.setAttribute('normal', new T.BufferAttribute(k.nor, 3, true));
    g.setAttribute('color', new T.BufferAttribute(k.col, 3)); g.setAttribute('aMat', new T.BufferAttribute(k.mat, 4, true));
    g.setIndex(new T.BufferAttribute(k.idx, 1)); g.computeBoundingSphere();
    return g;
  }

  // reflets du studio : boîtes à lumière chaudes au plafond, bandes froides sur les côtés
  env() {
    const T = this.T, s = new T.Scene(), g = new T.BoxGeometry(1, 1, 1);
    s.background = new T.Color(0x0a0c0e);
    const add = (x, y, z, sx, sy, sz, c, k) => { const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); s.add(m); };
    add(0, -6, 0, 40, 0.5, 40, 0x1a1512, 1);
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
      dark: new T.MeshStandardMaterial({ color: 0x17191c, roughness: 0.6, metalness: 0.35 }),
      rubber: new T.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.86 }),
      wall: new T.MeshStandardMaterial({ color: 0x1c3a3a, roughness: 0.5, metalness: 0.15, side: T.DoubleSide }),
      cream: new P({ color: 0xe6dac0, roughness: 0.45, ...(this.q.phys ? { clearcoat: 0.6, clearcoatRoughness: 0.2 } : {}) }),
    };
  }
  glow(hex, k = 2) { return new this.T.MeshBasicMaterial({ color: new this.T.Color(hex).multiplyScalar(k) }); }
  lights() {
    const T = this.T, sc = this.scene;
    sc.add(new T.HemisphereLight(0x9db6c4, 0x2a1c10, 0.32));
    const key = this.key = new T.SpotLight(0xffe0b8, 2300, 60, 0.62, 0.75, 2);
    key.position.set(-9, 18, 15); key.target.position.set(0.5, 1.2, -1);
    key.castShadow = true;
    key.shadow.mapSize.set(this.q.shadow, this.q.shadow);
    key.shadow.camera.near = 8; key.shadow.camera.far = 46; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.035; key.shadow.radius = 5;
    sc.add(key, key.target);
    const rim = new T.SpotLight(0x8fc8ff, 900, 50, 0.7, 0.9, 2);
    rim.position.set(13, 13, -11); rim.target.position.set(-1, 2, 0);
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

  // barres de l'égaliseur : des segments lumineux, de l'ambre au rouge en montant
  eqMat() {
    const m = new this.T.MeshBasicMaterial({ color: 0xffffff });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <project_vertex>', '#include <project_vertex>\nvY = (modelMatrix * instanceMatrix * vec4(position, 1.)).y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <opaque_fragment>', 'float sg = fract(vY * 5.2); outgoingLight = mix(vec3(1.9, .62, .08), vec3(2.6, .16, .05), smoothstep(5.8, 7.6, vY)) * (.03 + step(.26, sg)) * diffuseColor.r;\n#include <opaque_fragment>');
    };
    return m;
  }

  // ---------- la salle : sol poli, le corps de la machine en arc de cercle, le pont de lumières
  room() {
    const T = this.T, sc = this.scene, M = this.M;
    const fl = new T.MeshStandardMaterial({ color: 0x23272a, roughness: 0.55, metalness: 0.1 });
    this.reflU = { tR: { value: null }, uTM: { value: new T.Matrix4() }, uRK: { value: this.q.refl ? 1 : 0 } };
    fl.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.reflU);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uTM; varying vec4 vR; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz; vR = uTM * vec4(vW, 1.);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tR; uniform float uRK; varying vec4 vR; varying vec3 vW; ${M3_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float m3a = m3f(vW.xz * .55), m3b = m3f(vW.xz * 3.1 + 4.);
          diffuseColor.rgb *= .72 + .42 * m3a + .18 * m3b;
          vec2 m3g = abs(fract(vW.xz / 4.2 + .5) - .5) * 4.2; diffuseColor.rgb *= .55 + .45 * smoothstep(.012, .04, min(m3g.x, m3g.y));`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(.34 + .5 * m3a, .2, .95);')
        .replace('#include <opaque_fragment>', `
          if (uRK > .5) { vec2 ru = vR.xy / vR.w + (vec2(m3b, m3a) - .5) * .006; float bl = 1.2 + 3.4 * m3a; vec3 rc = vec3(0.);
            for (int i = 0; i < 4; i++) rc += min(texture2D(tR, ru + (vec2(float(i & 1), float(i >> 1)) - .5) * .0016 * bl, bl).rgb, vec3(6.));
            float fr = .07 + .6 * pow(1. - max(0., dot(normalize(vViewPosition), normal)), 3.2); outgoingLight += rc * .25 * fr * (1.25 - m3a * .8); }
          #include <opaque_fragment>`);
    };
    this.floor = this.mesh(new T.CircleGeometry(70, 48).rotateX(-Math.PI / 2), fl, 0, 0, 0, sc, false);
    // le mur de la salle : grands tasseaux de noyer, éclairés d'en bas et par les projecteurs
    const wm = new T.ShaderMaterial({ side: T.BackSide, uniforms: { uB: { value: 0 } }, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec3 vP; uniform float uB; ${M3_NOISE}
      void main(){ float a = atan(vP.x, -vP.z), u = a * 26., f = fract(u), id = floor(u), y = vP.y + 9.;
        float gap = smoothstep(0., .07, f) * smoothstep(1., .8, f), side = smoothstep(.0, .5, f);
        vec3 w = mix(vec3(.15, .078, .036), vec3(.25, .14, .068), m3h(vec2(id, 3.))) * (.7 + .5 * m3f(vec2(u * 3., y * .35 + id * 7.)));
        float up = exp(-max(0., y - 3.6) * .3) * (.55 + .45 * cos(a * 14.)), pool = 0.; vec3 l = vec3(1., .55, .2) * up * (2. + .7 * uB);
        for (int i = 0; i < 5; i++) { float c = (float(i) - 2.) * .4; pool += exp(-pow((a - c) * 8., 2.)) * exp(-pow((y - 9.) * .22, 2.)); }
        l += vec3(1., .8, .55) * pool * .42 + vec3(.1, .13, .16) * exp(-y * .08);
        float panel = smoothstep(.0, .05, abs(y - 10.4) - .05); 
        gl_FragColor = vec4(w * l * gap * (.55 + .45 * side) * mix(.25, 1., panel) * smoothstep(2.1, .8, abs(a)), 1.); }` });
    this.wallM = wm;
    this.mesh(new T.CylinderGeometry(19, 19, 18, 90, 1, true), wm, 0, 9, 0, sc, false).receiveShadow = false;
    // le corps en arc : profil tourné autour du centre
    const prof = [[10.7, 0], [10.7, 0.42], [11.0, 0.55], [11.0, 3.3], [10.72, 3.45], [10.72, 3.95], [11.05, 4.15], [12.6, 4.25], [12.6, 0]].map((p) => new T.Vector2(...p));
    const A = 1.5;
    const body = this.mesh(new T.LatheGeometry(prof, 120, Math.PI - A, 2 * A), M.wall);
    body.geometry.computeVertexNormals();
    const at = (a, r, y) => [Math.sin(a) * r, y, -Math.cos(a) * r, 0, -a];
    const N = 27, angs = Array.from({ length: N + 1 }, (_, i) => -A + (2 * A * i) / N);
    this.inst(this.slab(0.24, 2.95, 0.3, 0.05, 0.03), M.cream, angs.map((a) => at(a, 10.92, 1.93)));
    this.inst(new T.SphereGeometry(0.045, 8, 6), M.brass, angs.flatMap((a) => [0.72, 1.93, 3.14].map((y) => at(a, 10.75, y))), sc, false);
    const rail = (r, y, k, m) => { const g = new T.TorusGeometry(r, k, 10, 120, 2 * A); g.rotateX(Math.PI / 2); g.rotateY(Math.PI / 2 + A + Math.PI / 2 - Math.PI / 2); this.mesh(g, m, 0, y, 0); return g; };
    // (un tore de three part de +x : on le tourne pour qu'il soit centré vers le fond)
    for (const [r, y, k, m] of [[10.62, 3.7, 0.09, M.brass], [10.6, 0.24, 0.07, M.brass], [11.4, 4.7, 0.2, M.steel], [11.95, 5.05, 0.13, M.brass]]) { const g = rail(r, y, k, m); g.computeBoundingSphere(); }
    // le socle commun : tous les postes sont posés dessus, un filet de lumière court sur son bord
    const deck = [[7.6, 0], [7.6, 0.2], [7.68, 0.28], [12.5, 0.28], [12.5, 0]].map((p) => new T.Vector2(...p));
    this.mesh(new T.LatheGeometry(deck, 150, Math.PI - 2.02, 4.04), new T.MeshStandardMaterial({ color: 0x23272b, roughness: 0.42, metalness: 0.5, side: T.DoubleSide }));
    for (const [r, y, k, m] of [[7.56, 0.12, 0.035, this.deckM = this.glow(0xff9a2e, 2)], [7.66, 0.27, 0.045, M.brass]]) { const g = new T.TorusGeometry(r, k, 8, 150, 4.04); g.rotateX(Math.PI / 2); g.rotateY(2.02 + Math.PI / 2); this.mesh(g, m, 0, y, 0, sc, false); }
    // cadrans dans les travées
    const face = this.tex(256, 256, (c) => { c.fillStyle = '#efe6d0'; c.beginPath(); c.arc(128, 128, 128, 0, 7); c.fill(); c.strokeStyle = '#221a12'; for (let i = 0; i <= 24; i++) { const a = 2.35 + (4.71 * i) / 24; c.lineWidth = i % 4 ? 3 : 7; c.beginPath(); c.moveTo(128 + 104 * Math.cos(a), 128 + 104 * Math.sin(a)); c.lineTo(128 + (i % 4 ? 88 : 78) * Math.cos(a), 128 + (i % 4 ? 88 : 78) * Math.sin(a)); c.stroke(); } c.strokeStyle = '#c0341d'; c.lineWidth = 12; c.beginPath(); c.arc(128, 128, 96, 6.1, 7.05); c.stroke(); });
    const bays = angs.slice(0, -1).map((a) => a + A / N);
    const g1 = bays.filter((_, i) => i % 3 === 1);
    this.inst(new T.CylinderGeometry(0.36, 0.36, 0.14, 32).rotateX(Math.PI / 2), M.brass, g1.map((a) => at(a, 10.95, 2.55)));
    this.inst(new T.CircleGeometry(0.31, 32), new T.MeshStandardMaterial({ map: face, roughness: 0.4, emissive: 0xffc070, emissiveMap: face, emissiveIntensity: 0.32 }), g1.map((a) => at(a, 10.87, 2.55)), sc, false);
    this.needles = this.inst(new T.BoxGeometry(0.03, 0.26, 0.02).translate(0, 0.09, 0), M.rubber, g1.map((a) => at(a, 10.85, 2.55)), sc, false);
    this.needleA = g1;
    // grilles d'aération lumineuses
    const g2 = bays.filter((_, i) => i % 3 === 2);
    this.inst(new T.BoxGeometry(0.6, 0.06, 0.05), this.glow(0xff8a2a, 1.5), g2.flatMap((a) => [1.3, 1.5, 1.7].map((y) => at(a, 10.97, y))), sc, false);
    // l'égaliseur géant : des barres tout autour, au-dessus du corps
    const E = this.q.h > 0.08 ? 56 : 84;
    this.eq = this.inst(new T.BoxGeometry(0.2, 1, 0.12).translate(0, 0.5, 0), this.eqMat(), Array.from({ length: E }, (_, i) => at(-1.42 + (2.84 * (i + 0.5)) / E, 11.9, 5.2)), sc, false);
    this.eq.instanceColor = null;
    for (let i = 0; i < E; i++) this.eq.setColorAt(i, new T.Color(1, 1, 1));
    // les deux grandes enceintes derrière la loupe
    this.cones = [];
    for (const s of [-1, 1]) {
      const g = new T.Group(); const a = 0.37 * s; const p = at(a, 10.1, 0); g.position.set(p[0], 0, p[2]); g.rotation.y = -a; sc.add(g);
      this.mesh(this.slab(2.5, 6.4, 1.5, 0.12, 0.12), M.dark, 0, 3.3, 0, g);
      this.mesh(this.slab(2.24, 6.12, 0.1, 0.04, 0.1), M.wall, 0, 3.3, 0.76, g);
      for (const [y, R] of [[1.75, 0.95], [4.0, 0.95], [5.6, 0.42]]) {
        this.mesh(new T.TorusGeometry(R, 0.09, 12, 48), M.brass, 0, y, 0.84, g);
        const pr = [[0, 0.12], [0.24, 0.1], [0.3, 0.02], [0.34, -0.12], [0.8, 0.02], [0.88, 0.1], [0.96, 0.03]].map(([r, z]) => new T.Vector2(r * R, z));
        const c = this.mesh(new T.LatheGeometry(pr, 40).rotateX(Math.PI / 2), M.rubber, 0, y, 0.84, g); this.cones.push(c);
      }
    }
    // pont de lumières et ses projecteurs
    const truss = (r, y, k) => { const g = new T.TorusGeometry(r, k, 8, 90, 2.5); g.rotateX(Math.PI / 2); g.rotateY(Math.PI / 2 + 1.25); return this.mesh(g, M.dark, 0, y, 0); };
    truss(7.4, 11.4, 0.07); truss(7.4, 10.8, 0.07); truss(8.0, 11.1, 0.07);
    this.inst(new T.CylinderGeometry(0.035, 0.035, 0.75, 6), M.dark, Array.from({ length: 60 }, (_, i) => { const a = -1.25 + (2.5 * i) / 59; return [Math.sin(a) * 7.55, 11.1, -Math.cos(a) * 7.55, (i % 2 ? 0.7 : -0.7), -a]; }), sc, false);
    const cone = new T.CylinderGeometry(0.22, 2.1, 9.6, 36, 1, true).translate(0, -4.8, 0);
    this.beams = [];
    [[-1.05, 0xffd9a0], [-0.55, 0xff9a5a], [0.0, 0xffc26a], [0.55, 0x9ff0dc], [1.05, 0xffb0b0]].forEach(([a, c], i) => {
      const g = new T.Group(); g.position.set(Math.sin(a) * 7.4, 10.6, -Math.cos(a) * 7.4); g.rotation.set(0, -a, 0); sc.add(g);
      const hd = new T.Group(); hd.rotation.x = -0.1; g.add(hd);
      this.mesh(new T.CylinderGeometry(0.2, 0.3, 0.62, 20), M.dark, 0, 0, 0, hd, false);
      this.mesh(new T.CircleGeometry(0.24, 20).rotateX(Math.PI / 2), this.glow(c, 6), 0, -0.32, 0, hd, false);
      const m = new T.ShaderMaterial({ vertexShader: M3_BEAM_VS, fragmentShader: M3_BEAM_FS, uniforms: { uCol: { value: new T.Color(c) }, uK: { value: 0.16 } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false });
      const b = this.mesh(cone, m, 0, -0.3, 0, hd, false); b.receiveShadow = false; b.userData.fx = true;
      this.beams.push({ hd, m, i });
    });
    // poussière dans la lumière
    const n = 260, dp = new Float32Array(n * 3); for (let i = 0; i < n; i++) dp.set([(Math.random() - 0.5) * 26, Math.random() * 11, (Math.random() - 0.6) * 20], i * 3);
    const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(dp, 3));
    const dot = this.tex(32, 32, (c) => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); });
    this.dust = new T.Points(dg, new T.PointsMaterial({ map: dot, size: 0.07, color: 0xffd9a8, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false })); this.dust.userData.fx = true; sc.add(this.dust);
  }

  // ---------- le tapis roulant : tes vraies prods passent sous la loupe
  belt() {
    const T = this.T, M = this.M, B = TAPIS, L = B.x1 - B.x0, cx = (B.x0 + B.x1) / 2, sc = this.scene;
    for (const s of [-1, 1]) this.mesh(this.slab(L + 0.5, 0.36, 0.12, 0.04, 0.12), M.brass, cx, B.y - 0.1, B.z + s * (B.w / 2 + 0.09));
    this.mesh(this.slab(L, 0.2, B.w, 0.05, 0.05), M.dark, cx, B.y - 0.18, B.z);
    this.nSl = Math.round(L / 0.24);
    this.slats = this.inst(new T.BoxGeometry(0.2, 0.05, B.w), M.rubber, Array.from({ length: this.nSl }, () => [0, 0, 0]));
    const legs = [B.x0 + 0.5, -3.2, 2.1, B.x1 - 0.7];
    this.inst(this.slab(0.22, 1.0, 0.22, 0.04, 0.03), M.steel, legs.flatMap((x) => [-0.45, 0.45].map((z) => [x, 0.5, B.z + z])));
    this.inst(new T.CylinderGeometry(0.17, 0.17, B.w + 0.36, 20).rotateX(Math.PI / 2), M.steel, [[B.x0, B.y - 0.1, B.z], [B.x1, B.y - 0.1, B.z]]);
    // témoins lumineux qui courent le long du tapis
    this.nLed = 40;
    this.leds = this.inst(new T.BoxGeometry(0.12, 0.05, 0.03), new T.MeshBasicMaterial({ color: 0xffffff }), Array.from({ length: this.nLed }, (_, i) => [B.x0 + (L * (i + 0.5)) / this.nLed, B.y - 0.1, B.z + B.w / 2 + 0.16]), sc, false);
    for (let i = 0; i < this.nLed; i++) this.leds.setColorAt(i, new T.Color(0));
    // les prods
    const g = this.slab(1.6, 0.96, 0.1, 0.03, 0.05), face = new T.PlaneGeometry(1.5, 0.844);
    this.items = Array.from({ length: 6 }, (_, i) => {
      const o = new T.Group(); sc.add(o);
      const p = new T.Group(); o.add(p);
      this.mesh(g, M.cream, 0, 0.48, 0, p);
      const f = this.mesh(face, new T.MeshStandardMaterial({ roughness: 0.35, emissiveIntensity: 0.55 }), 0, 0.49, 0.056, p, false);
      const led = this.mesh(new T.BoxGeometry(1.5, 0.045, 0.03), this.glow(0xffffff, 1), 0, 0.025, 0.06, p, false);
      return { o, p, f, led, x: B.x0 + ((L + 1) * i) / 6, data: null, n: i };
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
    g.position.set(...st.pos); g.rotation.y = machineYaw(st);
    this.scene.add(g);
    const body = new T.Mesh(this.geo[st.id], this.M.sculpt); body.castShadow = body.receiveShadow = true; g.add(body);
    const S = { ...st, g, hot: 0, glowM: [] };
    this.stations.push(S);
    // le panneau : icône et nom en blanc, bien lisibles, dans un cadre qui brille à la couleur du poste
    const [x, y, z, sh, posts] = st.sign, H = 160, glow = `#${st.glow.toString(16).padStart(6, '0')}`;
    const font = '800 92px "Inter", system-ui, sans-serif', mc = document.createElement('canvas').getContext('2d'); mc.font = font;
    const W = Math.ceil(mc.measureText(st.label).width + 208), w = (sh * W) / H;
    const tx = this.tex(W * 2, H * 2, (c) => {
      c.scale(2, 2); c.fillStyle = '#14100d'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.font = font; c.textBaseline = 'middle'; c.fillText(st.label, 152, H / 2 + 5);
      c.translate(38, H / 2 - 46); c.scale(92 / 24, 92 / 24); c.strokeStyle = c.fillStyle = glow; c.lineWidth = 2.3; c.lineCap = c.lineJoin = 'round';
      for (const e of document.querySelectorAll(`#i-${st.icon} > *`)) {
        const at = (n) => Number(e.getAttribute(n)) || 0, p = e.getAttribute('d'), q = p ? new Path2D(p) : new Path2D();
        if (e.tagName === 'circle') q.arc(at('cx'), at('cy'), at('r'), 0, 7);
        if (e.tagName === 'rect') q.roundRect ? q.roundRect(at('x'), at('y'), at('width'), at('height'), at('rx')) : q.rect(at('x'), at('y'), at('width'), at('height'));
        if ((e.getAttribute('fill') || 'black') !== 'none') c.fill(q);
        if (e.getAttribute('stroke')) c.stroke(q);
      }
    });
    const board = new T.Group(); board.position.set(x, y, z); board.rotation.x = y > 2 ? 0.08 : -0.1; g.add(board);
    const fr = this.glow(st.glow, 2); S.glowM.push([fr, new T.Color(st.glow), 1.25]);
    this.mesh(this.slab(w + 0.2, sh + 0.2, 0.12, 0.04, 0.1), fr, 0, 0, -0.07, board);
    this.mesh(this.slab(w + 0.08, sh + 0.08, 0.14, 0.03, 0.08), this.M.rubber, 0, 0, -0.06, board, false);
    const sm = new T.MeshBasicMaterial({ map: tx }); S.glowM.push([sm, new T.Color(1, 1, 1), 1.15]);
    this.mesh(new T.PlaneGeometry(w, sh), sm, 0, 0, 0.018, board, false).receiveShadow = false;
    if (posts) for (const k of [-1, 1]) this.mesh(new T.CylinderGeometry(0.05, 0.05, 1.3, 10), this.M.brass, x + k * w * 0.3, y - sh / 2 - 0.55, z - 0.1, g);
    S.signBox = new T.Box3(new T.Vector3(x - w / 2 - 0.1, y - sh / 2 - 0.1, z - 0.2), new T.Vector3(x + w / 2 + 0.1, y + sh / 2 + 0.1, z + 0.2));
    this[`mk_${st.id}`]?.(S, g);
    g.updateMatrixWorld(true);
    S.inv = g.matrixWorld.clone().invert();
    const [vy, vd] = st.view;
    S.center = new T.Vector3(0, vy, 0).applyMatrix4(g.matrixWorld);
    S.front = new T.Vector3(0, 0, 1).applyQuaternion(g.quaternion);
    S.dist = vd;
    this.geo[st.id].computeBoundingBox();
    S.boxes = st.id === 'search' ? [new T.Box3(new T.Vector3(-3.3, 0, -1.6), new T.Vector3(3.4, 8.3, 1.9)), S.signBox] : [this.geo[st.id].boundingBox.clone().expandByScalar(0.15), S.signBox];
  }
  screen(mode, col, w, h, parent, x, y, z) {
    const T = this.T, m = new T.ShaderMaterial({ vertexShader: M3_VS, fragmentShader: M3_SCREEN_FS, uniforms: { uT: { value: 0 }, uBeat: { value: 0 }, uHot: { value: 0 }, uMode: { value: mode }, uVal: { value: 0 }, uCol: { value: new T.Color(col) } } });
    const o = this.mesh(new T.PlaneGeometry(w, h), m, x, y, z, parent, false); o.receiveShadow = false;
    return m;
  }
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
    g.updateMatrixWorld(true);
    const O = new T.Vector3(0.95, 8.45, -0.35).applyMatrix4(g.matrixWorld), n = this.tier > 1 ? 46 : 30;
    const ig = new T.InstancedBufferGeometry(); const pl = new T.PlaneGeometry(2, 2); ig.index = pl.index; ig.attributes.position = pl.attributes.position; ig.attributes.uv = pl.attributes.uv; ig.instanceCount = n;
    const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([i / n, Math.random(), Math.random(), Math.random()], i * 4); ig.setAttribute('aS', new T.InstancedBufferAttribute(a, 4));
    const mm = new T.ShaderMaterial({ vertexShader: M3_SMOKE_VS, fragmentShader: M3_SMOKE_FS, uniforms: { uT: { value: 0 }, uHot: { value: 0 }, uBeat: { value: 0 }, uO: { value: O } }, transparent: true, depthWrite: false });
    const sk = new T.Mesh(ig, mm); sk.frustumCulled = false; sk.renderOrder = 5; sk.userData.fx = true; this.scene.add(sk);
    const mouth = this.glow(0xff6a1a, 4); this.mesh(new T.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2), mouth, 0.95, 8.33, -0.35, g, false);
    this.ups.push((t, dt, B) => {
      sm.uniforms.uT.value = t; sm.uniforms.uHot.value = S.hot; mm.uniforms.uT.value = t; mm.uniforms.uHot.value = S.hot; mm.uniforms.uBeat.value = B;
      const f = 0.8 + 0.25 * Math.sin(t * 11) * Math.sin(t * 7.3) + 0.5 * B; fl.intensity = 26 * f * (1 + S.hot); mouth.color.setHex(0xff6a1a).multiplyScalar(3 * f);
      reels[0].rotation.z -= dt * (1.1 + 3 * S.hot); reels[1].rotation.z -= dt * (1.5 + 3 * S.hot);
    });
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
    this.ups.push(() => { const p = this.phase / 2; arm.rotation.z = Math.sin(p * Math.PI * 2 + Math.PI / 2) * 0.24; const k = Math.floor(this.phase) % 4; for (let i = 0; i < 4; i++) dots.setColorAt(i, c.setScalar(i === k ? 2.4 : 0.15)); dots.instanceColor.needsUpdate = true; });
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
    const cap = this.glow(0xff3a20, 1.2); this.mesh(new T.CapsuleGeometry(0.4, 0.4, 8, 20), cap, 0, 3.8, -0.1, g, false);
    // la toile de l'anti-pop
    this.mesh(new T.CircleGeometry(0.64, 40), new T.MeshStandardMaterial({ color: 0x101113, transparent: true, opacity: 0.3, roughness: 0.9, side: T.DoubleSide }), 0, 3.72, 1.32, g, false);
    // voyant REC et vumètres
    const red = this.glow(0xff2418, 5); S.glowM.push([red, new T.Color(0xff2015), 4]);
    this.mesh(new T.SphereGeometry(0.13, 20, 14), red, 0.78, 1.32, 0.55, g, false);
    const pl = new T.PointLight(0xff3020, 9, 4, 2); pl.position.set(0.8, 1.7, 1.0); g.add(pl);
    const vm = this.tex(256, 160, (c) => { c.fillStyle = '#f3dca6'; c.fillRect(0, 0, 256, 160); c.strokeStyle = '#2a1a0c'; c.lineWidth = 5; c.beginPath(); c.arc(128, 190, 130, -2.3, -0.85); c.stroke(); c.strokeStyle = '#c62a16'; c.lineWidth = 12; c.beginPath(); c.arc(128, 190, 130, -1.2, -0.85); c.stroke(); c.fillStyle = '#2a1a0c'; c.font = '800 34px sans-serif'; c.textAlign = 'center'; c.fillText('VU', 128, 130); });
    const nd = [-0.42, 0.12].map((x) => { const o = new T.Group(); o.position.set(x, 1.12, 0.62); o.rotation.x = -0.55; g.add(o); this.mesh(this.slab(0.5, 0.34, 0.08, 0.02, 0.03), this.M.brass, 0, 0, 0, o); this.mesh(new T.PlaneGeometry(0.43, 0.27), new T.MeshStandardMaterial({ map: vm, emissive: 0xffc070, emissiveMap: vm, emissiveIntensity: 0.7 }), 0, 0, 0.045, o, false); const n = this.mesh(new T.BoxGeometry(0.012, 0.2, 0.01).translate(0, 0.1, 0), this.M.rubber, 0, -0.11, 0.055, o, false); return n; });
    this.ups.push((t, dt, B) => { const on = 0.35 + 0.65 * (Math.sin(t * 3) > -0.2 ? 1 : 0); pl.intensity = 9 * on; red.color.setHex(0xff2015).multiplyScalar(1 + 4 * on + 3 * S.hot); nd.forEach((n, i) => { n.rotation.z = 0.75 - 1.3 * Math.min(1, B * 0.8 + 0.12 + 0.1 * Math.sin(t * (7 + i * 2))); }); cap.color.setHex(0xff3a20).multiplyScalar(0.5 + 1.6 * B); });
  }
  mk_sounds(S, g) {
    const T = this.T, tn = new T.Group(); tn.position.set(0, 3.62, 0.72); g.add(tn);
    // le grand disque qui tourne derrière la vitre
    const v = this.tex(512, 512, (c) => { c.fillStyle = '#0b0b0d'; c.beginPath(); c.arc(256, 256, 256, 0, 7); c.fill(); for (let r = 92; r < 250; r += 4) { c.strokeStyle = `rgba(255,255,255,${0.05 + 0.09 * ((r * 7) % 5) / 5})`; c.lineWidth = 1.4; c.beginPath(); c.arc(256, 256, r, 0, 7); c.stroke(); } c.fillStyle = '#f5a02c'; c.beginPath(); c.arc(256, 256, 84, 0, 7); c.fill(); c.fillStyle = '#1b1204'; [[-34, 40], [-17, 58], [0, 34], [17, 58], [34, 40]].forEach(([x, b]) => c.fillRect(256 + x - 5, 256 - b / 2, 10, b)); });
    const disc = this.mesh(new T.CylinderGeometry(1.06, 1.06, 0.05, 64).rotateX(Math.PI / 2), this.M.rubber, 0, 0, 0, tn);
    this.mesh(new T.CircleGeometry(1.05, 64), new T.MeshStandardMaterial({ map: v, roughness: 0.32, metalness: 0.2, emissive: 0xffffff, emissiveMap: v, emissiveIntensity: 0.16 }), 0, 0, 0.03, disc);
    const arm = new T.Group(); arm.position.set(0.86, 0.72, 0.14); g.add(arm); arm.position.add(tn.position);
    this.mesh(new T.CylinderGeometry(0.1, 0.12, 0.16, 18).rotateX(Math.PI / 2), this.M.brass, 0, 0, 0, arm); this.mesh(new T.CylinderGeometry(0.026, 0.026, 0.92, 10).translate(0, -0.46, 0), this.M.steel, 0, 0, 0.05, arm); this.mesh(this.slab(0.12, 0.2, 0.07, 0.015, 0.02), this.M.brass, 0, -0.95, 0.04, arm);
    // un disque rangé = un de tes sons (à la couleur de ton projet)
    const N = 34, shelf = this.inst(this.slab(0.05, 0.56, 0.5, 0.01, 0.008), new T.MeshStandardMaterial({ roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.05 }), Array.from({ length: N }, (_, i) => [-1.02 + (i % 17) * 0.1275, i < 17 ? 1.86 : 0.98, 0.72, 0, 0, i % 7 === 3 ? 0.1 : 0]), g);
    this.paintShelf = () => { const c = new T.Color(), L = this.hooks.sounds(), pal = ['#d9902a', '#b93a22', '#eadfc6', '#2c7a72', '#7fb0ff', '#c9485e', '#6fae6a']; for (let i = 0; i < N; i++) shelf.setColorAt(i, L.length ? (i < L.length ? c.set(L[i]) : c.set('#15161a')) : c.set(pal[(i * 5 + (i >> 2)) % 7]).multiplyScalar(0.8)); shelf.instanceColor.needsUpdate = true; };
    this.paintShelf();
    const lt = this.glow(0xffd9a0, 2.4); this.inst(new T.BoxGeometry(2.1, 0.03, 0.03), lt, [[0, 2.2, 0.92], [0, 1.32, 0.92]], g, false);
    const pl = new T.PointLight(0x7fb0ff, 9, 5, 2); pl.position.set(0, 3.4, 1.9); g.add(pl);
    // les colonnes de lumière, avec leurs bulles
    const cm = new T.ShaderMaterial({ vertexShader: M3_VS, fragmentShader: `varying vec2 vUv; uniform float uT, uB; ${M3_NOISE} void main(){ vec3 c = mix(vec3(.12, .28, 1.), vec3(1., .3, .45), smoothstep(0., .5, fract(vUv.y * .5 + uT * .07))); c = mix(c, vec3(1., .62, .16), smoothstep(.5, 1., fract(vUv.y * .5 + uT * .07))); vec2 q = vec2(vUv.x * 9., vUv.y * 13. - uT * 1.1); vec2 i = floor(q), f = fract(q) - .5; float b = smoothstep(.3, .12, length(f + (m3h(i) - .5) * .4)) * step(.55, m3h(i + 3.)); gl_FragColor = vec4(c * (1.1 + .7 * uB) + b * 1.2, 1.); }`, uniforms: { uT: { value: 0 }, uB: { value: 0 } } });
    for (const s of [-1, 1]) this.mesh(new T.CapsuleGeometry(0.13, 2.5, 8, 18), cm, 1.46 * s, 2.02, 0.96, g, false);
    const gl = new T.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.09, roughness: 0.03, envMapIntensity: 2.4, depthWrite: false }); this.mesh(new T.SphereGeometry(2.4, 40, 12, 0, 7, 0, 0.5).rotateX(Math.PI / 2).translate(0, 0, -1.99), gl, 0, 3.62, 0.82, g, false).receiveShadow = false;
    this.ups.push((t, dt, B) => { disc.rotation.z -= dt * (this.hooks.beat().on ? 3.4 : 1.1 + 2 * S.hot); arm.rotation.z = -0.62 - 0.05 * Math.sin(t * 0.4); cm.uniforms.uT.value = t; cm.uniforms.uB.value = B + S.hot; pl.intensity = 7 + 7 * B + 10 * S.hot; });
  }
  mk_pc(S, g) {
    const T = this.T, sm = this.screen(2, 0x5fe0c0, 2.24, 1.56, g, 0, 3.0, 0.865);
    const gl = new T.PointLight(0x5fe0c0, 9, 5, 2); gl.position.set(0, 2.9, 1.8); g.add(gl);
    // piles de caisses de prods
    const cr = this.slab(0.62, 0.42, 0.62, 0.03, 0.03), cols = [0xd9902a, 0xb93a22, 0xeadfc6, 0x2c7a72];
    [[1.95, 0.22, 0.35, 0.1, 0], [1.98, 0.66, 0.32, -0.15, 2], [1.92, 1.1, 0.36, 0.2, 1], [-1.98, 0.22, 0.6, 0.3, 1], [-1.95, 0.66, 0.55, 0.05, 3]].forEach(([x, y, z, r, c]) => { const o = this.mesh(cr, new T.MeshStandardMaterial({ color: cols[c], roughness: 0.55 }), x, y, z, g); o.rotation.y = r; this.mesh(new T.PlaneGeometry(0.4, 0.05), this.M.cream, 0, 0.02, 0.312, o, false); });
    // les touches du socle
    this.inst(this.slab(0.15, 0.12, 0.1, 0.02, 0.02), this.M.cream, Array.from({ length: 14 }, (_, i) => [-0.15 + (i % 7) * 0.2, 1.2 - Math.floor(i / 7) * 0.17, 1.24]), g, false);
    // les disques qui tombent dans l'entonnoir
    const disc = new T.CylinderGeometry(0.3, 0.3, 0.05, 28), ds = [0, 1, 2].map((i) => { const o = this.mesh(disc, i % 2 ? this.M.rubber : this.M.brass, 0, 7, -0.15, g); this.mesh(new T.CylinderGeometry(0.11, 0.11, 0.056, 20), new T.MeshStandardMaterial({ color: cols[i], roughness: 0.5 }), 0, 0, 0, o, false); return o; });
    this.ups.push((t, dt, B) => { sm.uniforms.uT.value = t; sm.uniforms.uHot.value = S.hot; sm.uniforms.uVal.value = this.hooks.progress?.() || 0; gl.intensity = 9 + 10 * S.hot + 5 * B; ds.forEach((o, i) => { const k = (t * 0.33 + i / 3) % 1; o.position.y = 8.6 - 3.7 * k * k; o.position.x = 0.25 * Math.sin(i * 9 + 6 * k); o.rotation.set(k * 5 + i, i, k * 4); o.scale.setScalar(Math.min(1, k * 8, (1 - k) * 8)); }); });
  }
  mk_saved(S, g) {
    const T = this.T, hg = this.geo.heart;
    const hm = this.q.phys ? new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x8a0a1c, emissiveIntensity: 0.4 }) : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: 0x8a0a1c, emissiveIntensity: 0.4 });
    const ht = new T.Mesh(hg, hm); ht.position.set(0, 2.6, 0); ht.castShadow = true; g.add(ht);
    const gl = new T.MeshPhysicalMaterial({ color: 0xffe8ea, transparent: true, opacity: 0.13, roughness: 0.04, metalness: 0, envMapIntensity: 2.2, side: T.DoubleSide, depthWrite: false });
    const tube = this.mesh(new T.CylinderGeometry(1.12, 1.12, 2.85, 56, 1, true), gl, 0, 2.62, 0, g, false); tube.receiveShadow = false;
    const pl = new T.PointLight(0xff3a55, 6, 7, 2); pl.position.set(0, 1.5, 0.3); g.add(pl);
    const bm = new T.MeshBasicMaterial({ color: new T.Color(0xff9aa8).multiplyScalar(1.4), transparent: true, opacity: 0.6 }), bb = this.inst(new T.SphereGeometry(0.05, 10, 8), bm, Array.from({ length: 18 }, () => [0, 0, 0]), g, false), d = new T.Object3D();
    this.ups.push((t, dt, B) => {
      const ph = this.phase % 1, k = 1 + 0.07 * Math.exp(-ph * 7) + 0.045 * Math.exp(-(((ph + 0.72) % 1) * 7)) + 0.05 * S.hot; ht.scale.setScalar(k * 0.93); ht.rotation.y = Math.sin(t * 0.5) * 0.35;
      hm.emissiveIntensity = 0.35 + 7 * (k - 1); pl.intensity = 5 + 70 * (k - 1);
      for (let i = 0; i < 18; i++) { const a = (t * (0.12 + 0.02 * (i % 5)) + i * 0.377) % 1, r = 0.55 + 0.35 * ((i * 0.618) % 1); d.position.set(Math.cos(i * 2.4 + a) * r, 1.35 + 2.6 * a, Math.sin(i * 2.4 + a) * r); d.scale.setScalar((0.5 + (i % 4) * 0.25) * Math.min(1, (1 - a) * 6)); d.updateMatrix(); bb.setMatrixAt(i, d.matrix); }
      bb.instanceMatrix.needsUpdate = true;
    });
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
    this.mesh(new T.CylinderGeometry(0.09, 0.09, 0.2, 20).rotateX(Math.PI / 2), this.M.brass, 0, 3.05, 0.46, g);
    const gs = [[1.75, 1.95, 0.62, 14, 1], [-1.72, 2.05, 0.5, 11, -14 / 11]].map(([x, y, r, n, k]) => { const o = this.mesh(this.gear(r, n), k < 0 ? this.M.steel : this.M.brass, x, y, -0.06, g); return [o, k]; });
    this.ups.push((t, dt) => { const n = new Date(), s = n.getSeconds() + n.getMilliseconds() / 1000, m = n.getMinutes() + s / 60, h = n.getHours() + m / 60; const tk = Math.floor(s) + Math.min(1, (s % 1) * 9); H.rotation.z = -(h / 12) * Math.PI * 2; Mi.rotation.z = -(m / 60) * Math.PI * 2; Se.rotation.z = -(tk / 60) * Math.PI * 2; gs.forEach(([o, k]) => { o.rotation.z += dt * k * (0.35 + 1.6 * S.hot); }); fm.emissiveIntensity = 0.35 + 0.5 * S.hot; });
  }
  mk_verify(S, g) {
    const T = this.T, st = new T.Mesh(this.geo.stamp, this.M.sculpt); st.castShadow = true; g.add(st);
    const sh = new T.Shape(); sh.moveTo(0, 0.5); sh.quadraticCurveTo(0.24, 0.36, 0.46, 0.34); sh.quadraticCurveTo(0.5, -0.28, 0, -0.58); sh.quadraticCurveTo(-0.5, -0.28, -0.46, 0.34); sh.quadraticCurveTo(-0.24, 0.36, 0, 0.5);
    const o = new T.Group(); o.position.set(0, 4.32, -0.72); g.add(o);
    this.mesh(new T.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 16 }), this.M.brass, 0, 0, -0.07, o);
    const en = new T.ShapeGeometry(sh, 16), em = new T.MeshStandardMaterial({ color: 0x1f8a55, roughness: 0.3, emissive: 0x1faa60, emissiveIntensity: 0.5 }); this.mesh(en, em, 0, 0, 0.135, o, false).scale.setScalar(0.88);
    const ck = this.glow(0xaaffd0, 2.6); S.glowM.push([ck, new T.Color(0x7affb8), 2.4]);
    const tick = (x, y, l, r) => { const q = this.mesh(new T.BoxGeometry(0.085, l, 0.04), ck, x, y, 0.17, o, false); q.rotation.z = r; }; tick(-0.13, -0.05, 0.26, 0.75); tick(0.08, 0.03, 0.46, -0.6);
    const pl = new T.PointLight(0x55f0a0, 0, 4, 2); pl.position.set(0, 1.9, 0.3); g.add(pl);
    this.ups.push(() => { let d = 9; for (const it of this.items) { const e = it.x - st.parent.position.x; if (Math.abs(e) < Math.abs(d)) d = e; } const k = Math.max(0, 1 - Math.abs(d) / 0.2); st.position.y = 2.3 - 0.83 * k * k * (3 - 2 * k); pl.intensity = 34 * k * k + 6 * S.hot; em.emissiveIntensity = 0.4 + 1.3 * k + S.hot; });
  }
  mk_phone(S, g) {
    const o = new this.T.Group(); o.position.set(0, 1.95, -0.08); o.rotation.x = -0.14; g.add(o);
    const m = this.screen(3, 0x8fb8ff, 1.3, 2.46, o, 0, 0, 0.165);
    this.ups.push((t) => { m.uniforms.uT.value = t; m.uniforms.uHot.value = S.hot; });
  }
  // tubes de verre : la lumière part de la loupe et va nourrir chaque poste (tout ne fait qu'une machine)
  energy() {
    const T = this.T, fs = 'varying vec2 vUv; varying vec3 vN, vV; uniform vec3 uCol; uniform float uT, uL, uB, uHot; void main(){ float x = vUv.x * uL - uT * (1.6 + 2. * uHot); float p = pow(.5 + .5 * sin(x * 1.9), 12.); float e = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.); vec3 c = uCol * (.16 + p * (1.5 + 1.4 * uB + 2. * uHot)) + vec3(.5) * e; gl_FragColor = vec4(c, 1.); }';
    const vs = 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }';
    const way = { promo: [[-2.6, 0.2, -1.8], [-3.6, 0.16, -3.6], [-5.0, 0.4, -4.9]], train: [[-3.0, 0.2, -0.8], [-5.4, 0.14, -1.0], [-8.2, 0.42, -1.9]], recs: [[-3.0, 0.2, 0.9], [-5.6, 0.14, 1.0], [-7.4, 0.3, 1.5], [-9.2, 0.42, 2.4]],
      sounds: [[2.6, 0.2, -1.8], [3.8, 0.16, -3.3], [5.6, 0.4, -4.5]], saved: [[3.0, 0.2, -0.8], [5.4, 0.14, -1.0], [8.3, 0.42, -1.9]], pc: [[3.0, 0.2, 0.9], [5.6, 0.14, 1.0], [7.4, 0.3, 1.4], [8.5, 0.42, 2.1]], verify: [[2.9, 0.2, 1.2], [3.5, 0.16, 1.9], [3.7, 0.2, 2.2]] };
    for (const S of this.stations) {
      const w = way[S.id]; if (!w) continue;
      const c = new T.CatmullRomCurve3(w.map((p) => new T.Vector3(...p))), L = c.getLength();
      const m = new T.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { uCol: { value: new T.Color(S.glow) }, uT: { value: 0 }, uL: { value: L }, uB: { value: 0 }, uHot: { value: 0 } } });
      this.mesh(new T.TubeGeometry(c, 40, 0.13, 12), m, 0, 0, 0, this.scene, true).receiveShadow = false;
      for (const k of [0.02, 0.36, 0.7, 0.98]) { const p = c.getPointAt(k), t = this.mesh(new T.CylinderGeometry(0.2, 0.2, 0.16, 18), this.M.brass, p.x, p.y, p.z); t.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), c.getTangentAt(k)); }
      this.ups.push((t, dt, B) => { m.uniforms.uT.value = t; m.uniforms.uB.value = B; m.uniforms.uHot.value = S.hot; });
    }
  }
  // tuyaux et câbles : tout est relié au corps de la machine
  pipes() {
    const T = this.T, V = (p) => new T.Vector3(...p);
    const run = (pts, r, m) => { const c = new T.CatmullRomCurve3(pts.map(V), false, 'catmullrom', 0.12); this.mesh(new T.TubeGeometry(c, pts.length * 12, r, 12), m); for (const k of [0.12, 0.88]) { const p = c.getPointAt(k), d = c.getTangentAt(k), t = this.mesh(new T.CylinderGeometry(r * 1.45, r * 1.45, 0.14, 16), this.M.brass, p.x, p.y, p.z); t.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d); } };
    const B = this.M.brass, S = this.M.steel, W = this.M.cream;
    run([[-5.9, 2.4, -7.2], [-6.3, 2.6, -8.2], [-6.5, 2.6, -9.4]], 0.24, S);
    run([[6.9, 2.8, -6.7], [7.1, 2.8, -7.6], [7.2, 2.8, -8.6]], 0.24, S);
    run([[-3.1, 0.35, -0.6], [-3.9, 0.35, -2.4], [-4.0, 0.35, -5], [-3.9, 0.4, -10.2]], 0.2, B);
    run([[3.1, 0.35, -0.6], [3.9, 0.35, -2.4], [4.0, 0.35, -5], [3.9, 0.4, -10.2]], 0.2, B);
    run([[-1.9, 1.2, -1.4], [-2.2, 3.4, -3.4], [-1.4, 6.6, -5.6], [-1.0, 7.0, -9.4]], 0.17, W);
    run([[-9.4, 1.0, -3.5], [-9.7, 1.2, -4.3], [-9.9, 1.6, -4.9]], 0.17, B);
    run([[10.1, 1.0, -2.8], [10.2, 1.2, -3.6], [10.1, 1.6, -4.5]], 0.17, B);
    // d'un poste à l'autre, au-dessus du socle
    run([[-8.9, 1.0, -3.3], [-8.4, 1.0, -4.6], [-7.3, 1.0, -5.6]], 0.2, S);
    run([[8.9, 1.0, -3.2], [8.9, 1.0, -4.4], [8.3, 1.0, -5.0]], 0.2, S);
    run([[-10.4, 0.9, 2.2], [-10.7, 0.9, 0.6], [-10.2, 0.9, -1.4]], 0.2, S);
    run([[10.4, 0.9, 1.7], [10.7, 0.9, 0.4], [10.3, 0.9, -1.4]], 0.2, S);
    // la goulotte au bout du tapis, et le tunnel d'où sortent les prods
    this.mesh(this.slab(0.9, 2.44, 1.7, 0.14, 0.14), this.M.cream, TAPIS.x0 - 0.4, 1.22, TAPIS.z); this.mesh(this.slab(1.0, 0.16, 1.8, 0.04, 0.05), this.M.brass, TAPIS.x0 - 0.4, 2.1, TAPIS.z); this.mesh(this.slab(1.0, 0.3, 1.8, 0.06, 0.05), this.M.dark, TAPIS.x0 - 0.4, 0.15, TAPIS.z);
    this.mesh(this.slab(0.1, 1.3, 1.36, 0.03, 0.03), this.M.rubber, TAPIS.x0 + 0.06, 1.8, TAPIS.z);
    const bn = this.mesh(new T.CylinderGeometry(0.85, 0.7, 0.95, 32, 1, true), new T.MeshStandardMaterial({ color: 0x2c7a72, roughness: 0.45, side: T.DoubleSide }), TAPIS.x1 + 0.75, 0.48, TAPIS.z); bn.castShadow = true;
    this.mesh(new T.TorusGeometry(0.85, 0.06, 10, 40).rotateX(Math.PI / 2), B, TAPIS.x1 + 0.75, 0.96, TAPIS.z);
  }

  // ---------- caméra
  size(w, h, dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr)) {
    const T = this.T, W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    this.vw = w; this.vh = h; this.dpr = dpr;
    if (this.W === W && this.H === H) return;
    this.W = W; this.H = H;
    this.r.setSize(W, H, false);
    this.trash.forEach((x) => x.dispose()); this.trash = [];
    const rt = (a, b, o = {}) => { const t = new T.WebGLRenderTarget(Math.max(2, a | 0), Math.max(2, b | 0), { type: T.HalfFloatType, depthBuffer: false, ...o }); this.trash.push(t); return t; };
    this.rt = rt(W, H, { samples: this.q.samples, depthBuffer: true });
    if (this.q.ao) { this.rt.depthTexture = new T.DepthTexture(W, H, T.UnsignedIntType); this.ao = rt(W / 2, H / 2, { type: T.UnsignedByteType }); }
    if (this.q.refl) { this.refl = rt(W * this.q.refl, H * this.q.refl, { depthBuffer: true, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); this.reflU.tR.value = this.refl.texture; }
    this.dn = []; this.upT = [];
    this.soft = [2, 4, 8].map((k) => rt(W / k, H / k));
    for (let i = 1; i <= 6; i++) { this.dn.push(rt(W / 2 ** i, H / 2 ** i)); if (i < 6) this.upT.push(rt(W / 2 ** i, H / 2 ** i)); }
    this.cam.aspect = w / h;
    // portrait : on est plus près, on voit la loupe et on fait glisser vers les côtés
    const p = this.portrait = w / h < 1.05;
    this.cam.fov = p ? 46 : 34;
    this.base = p ? { d: Math.min(27, 4.6 / (Math.tan((23 * Math.PI) / 180) * (w / h))), y: 6.4, ty: 3.9, sx: 6.8, cx: 3.4 } : { d: Math.max(23.5, 13.2 / (Math.tan((17 * Math.PI) / 180) * (w / h))), y: 6.9, ty: 4.05, sx: 5.2, cx: 6.5 };
    this.cam.updateProjectionMatrix();
  }
  camera(dt, snap) {
    const T = this.T, k = snap ? 1 : 1 - Math.exp(-dt * 6), C = this.cam, b = this.base || { d: 24, y: 7, ty: 4, sx: 5, cx: 5 };
    this.pan += (this.panTo - this.pan) * k; this.lift += (this.liftTo - this.lift) * k; this.zoom += (this.zoomTo - this.zoom) * k;
    this.mx = (this.mx || 0) + (this.px - (this.mx || 0)) * k * 0.5; this.my = (this.my || 0) + (this.py - (this.my || 0)) * k * 0.5;
    const idle = this.hooks.still ? 0 : Math.sin(this.t * 0.17) * 0.35;
    const pos = new T.Vector3(this.pan * b.cx + this.mx * 1.5 + idle, b.y + this.lift * 5 - this.my * 0.9, b.d * this.zoom - 1.2 * Math.abs(this.pan)), tg = new T.Vector3(this.pan * b.sx * 1.35 + this.mx * 0.25, b.ty + (1 - this.zoom) * -0.8, -1.6);
    // e : 0 le menu, 1 dans le poste (la page est ouverte devant). D'une page à l'autre, la caméra voyage.
    const to = this.post(this.at), ks = snap || this.jump ? 1 : 1 - Math.exp(-dt * 4.2);
    this.jump = false; this.sp ||= to.p.clone(); this.st ||= to.t.clone(); this.sp.lerp(to.p, ks); this.st.lerp(to.t, ks);
    this.trip = this.sp.distanceTo(to.p);
    pos.lerp(this.sp, this.e); tg.lerp(this.st, Math.min(1, this.e * 1.8));
    C.position.copy(pos); C.lookAt(tg);
    C.updateMatrixWorld();
  }
  // où se tient la caméra quand la page d'un poste est ouverte
  post(id) {
    const T = this.T, S = this.stations.find((x) => x.id === id) || this.stations[0], hw = Math.tan((this.cam.fov * Math.PI) / 360) * this.cam.aspect;
    if (S.id === 'search') { const c = new T.Vector3(...LOUPE.c), d = 2.75 / Math.min(1, hw * (this.portrait ? 1.25 : 0.98)); return { p: c.clone().add(new T.Vector3(0, -0.02 * d, Math.max(2.4, d))), t: c }; }
    return { p: S.center.clone().addScaledVector(S.front, S.dist * (this.portrait ? 0.95 : 0.7)).add(new T.Vector3(0, 0.35, 0)), t: S.center.clone() };
  }
  // change de poste ; cut : la caméra y est tout de suite (elle est encore loin, dans le menu)
  go(id, cut) { if (this.stations.some((x) => x.id === id)) { this.at = id; if (cut) this.jump = true; } }
  // centre la vue sur un poste (menu du bas, clavier)
  look(id) { const s = this.stations.find((x) => x.id === id); if (s) this.panTo = Math.max(-1, Math.min(1, s.pos[0] / 10.5)); }
  pick(x, y) {
    const T = this.T, rc = this.rc ||= new T.Raycaster(), v = new T.Vector2((x / this.vw) * 2 - 1, 1 - (y / this.vh) * 2);
    rc.setFromCamera(v, this.cam);
    let best = null, bd = 1e9; const hit = new T.Vector3(), ry = new T.Ray();
    const test = (inv, box, mw, out) => { ry.copy(rc.ray).applyMatrix4(inv); if (ry.intersectBox(box, hit)) { const d = hit.applyMatrix4(mw).distanceTo(rc.ray.origin); if (d < bd) { bd = d; best = out; } } };
    for (const s of this.stations) for (const b of s.boxes) test(s.inv, b, s.g.matrixWorld, { station: s });
    const ib = this.itemBox ||= new T.Box3(new T.Vector3(-0.8, 0, -0.08), new T.Vector3(0.8, 0.96, 0.1));
    for (const it of this.items) if (it.data) test(it.p.matrixWorld.clone().invert(), ib, it.p.matrixWorld, { item: it });
    return best;
  }
  where(id) { const s = this.stations.find((x) => x.id === id); if (!s) return null; const v = s.center.clone().project(this.cam); return [(v.x * 0.5 + 0.5) * this.vw, (0.5 - v.y * 0.5) * this.vh]; }

  // ---------- une image
  frame(dt) {
    const T = this.T, t = (this.t += dt), H = this.hooks;
    const { bpm, on } = H.beat();
    this.phase = (this.phase || 0) + (dt * bpm) / 60;
    const pulse = Math.exp(-(this.phase % 1) * 5) * (on ? 1 : 0.32); this.beat = pulse;
    // tapis, prods
    const B = TAPIS, L = B.x1 - B.x0, o = this.tmpO ||= new T.Object3D(), c = this.tmpC ||= new T.Color(), v = B.v * (H.still ? 0 : 1);
    this.beltX = ((this.beltX || 0) + v * dt) % (L / this.nSl);
    for (let i = 0; i < this.nSl; i++) { o.position.set(B.x0 + (i * L) / this.nSl + this.beltX, B.y - 0.03, B.z); o.updateMatrix(); this.slats.setMatrixAt(i, o.matrix); }
    this.slats.instanceMatrix.needsUpdate = true;
    for (const it of this.items) {
      it.x += v * dt;
      if (it.x > B.x1 + 1) { it.x -= L + 1; this.dress(it); }
      const p = tapisPose(it.x), fall = p.drop, seen = it.x > LOUPE.c[0] - 0.2;
      it.o.position.set(it.x, B.y - Math.min(1.6, fall), B.z + 0.34); it.p.rotation.set((-p.a * Math.PI) / 2, 0, -Math.min(1.2, fall * 0.7)); it.o.visible = it.x > B.x0 + 0.1 && fall < 1.5;
      it.p.scale.setScalar(this.hotItem === it ? 1.1 : 1);
      it.led.material.color.copy(seen ? it.col : c.set(0xffffff)).multiplyScalar(seen ? 2.6 + 1.5 * pulse : 0.25);
      it.f.material.emissiveIntensity = 0.42 + 0.5 * Math.max(0, 1 - Math.abs(it.x - LOUPE.c[0]) / 1.3) + (this.hotItem === it ? 0.4 : 0);
    }
    for (let i = 0; i < this.nLed; i++) { const w = Math.max(0, 1 - Math.abs(((i / this.nLed - t * 0.22) % 1 + 1) % 1 - 0.5) * 7); this.leds.setColorAt(i, c.setHex(0xff9a2e).multiplyScalar(0.18 + 3 * w)); }
    this.leds.instanceColor.needsUpdate = true;
    // égaliseur, cadrans, enceintes
    const E = this.eq.count;
    for (let i = 0; i < E; i++) {
      const u = Math.abs(i / (E - 1) - 0.5) * 2, n = 0.5 + 0.5 * Math.sin(i * 1.7 + t * (2.1 + (i % 5) * 0.6)) * Math.sin(i * 0.6 - t * 1.3);
      const hgt = 0.14 + (on ? 3.0 : 1.5) * (0.25 + 0.75 * n) * (0.45 + 0.55 * (1 - u)) * (0.55 + 0.75 * pulse);
      this.eq.getMatrixAt(i, o.matrix); const e = o.matrix.elements; e[4] = 0; e[5] = hgt; e[6] = 0; this.eq.setMatrixAt(i, o.matrix);
      this.eq.setColorAt(i, c.setScalar(0.9 + 0.7 * pulse));
    }
    this.eq.instanceMatrix.needsUpdate = true; this.eq.instanceColor.needsUpdate = true;
    this.needleA.forEach((a, i) => { o.position.set(Math.sin(a) * 10.85, 2.55, -Math.cos(a) * 10.85); o.rotation.set(0, -a, 1.6 - 2.6 * (0.35 + 0.25 * Math.sin(t * 0.7 + i * 2) + 0.35 * pulse), 'YXZ'); o.updateMatrix(); this.needles.setMatrixAt(i, o.matrix); });
    this.needles.instanceMatrix.needsUpdate = true; o.rotation.set(0, 0, 0);
    for (const k of this.cones) k.position.z = 0.84 + 0.07 * pulse * (on ? 1 : 0.4);
    this.beams.forEach(({ hd, m, i }) => { hd.rotation.x = -0.12 + 0.07 * Math.sin(t * 0.4 + i); hd.rotation.z = 0.1 * Math.sin(t * 0.31 + i * 2); m.uniforms.uK.value = 0.12 + 0.14 * pulse; });
    this.wallM.uniforms.uB.value = pulse; this.dust.rotation.y = t * 0.012; this.dust.position.y = 0.4 * Math.sin(t * 0.15);
    this.key.intensity = 2150 + 200 * pulse;
    for (const s of this.stations) { const to = this.hot === s.id || (this.at === s.id && this.e > 0.05) ? 1 : 0; s.hot += (to - s.hot) * (1 - Math.exp(-dt * 10)); for (const [m, col, k] of s.glowM) m.color.copy(col).multiplyScalar(k * (m.map ? 1 + 0.35 * s.hot : 0.8 + 0.25 * pulse + 0.8 * s.hot)); }
    for (const u of this.ups) u(t, dt, pulse);
    this.camera(dt);
    this.draw();
  }
  pass(name, fs, uni, target) {
    const T = this.T, m = this.passes[name] ||= new T.ShaderMaterial({ vertexShader: M3_FULL_VS, fragmentShader: fs, depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.keys(uni).map((k) => [k, { value: null }])) });
    for (const k in uni) m.uniforms[k].value = uni[k];
    this.full.material = m; this.r.setRenderTarget(target); this.r.render(this.full, this.fullCam);
  }
  draw() {
    const T = this.T, r = this.r, C = this.cam;
    if (this.q.refl) {  // le reflet dans le sol : la même scène, vue de dessous
      const V = this.vcam ||= new T.PerspectiveCamera(), d = new T.Vector3(); C.getWorldDirection(d);
      V.position.set(C.position.x, -C.position.y, C.position.z); V.up.set(0, 1, 0).applyQuaternion(C.quaternion); V.up.y *= -1;
      V.lookAt(C.position.x + d.x, -(C.position.y + d.y), C.position.z + d.z); V.projectionMatrix.copy(C.projectionMatrix); V.projectionMatrixInverse.copy(C.projectionMatrixInverse); V.updateMatrixWorld();
      this.reflU.uTM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(V.projectionMatrix).multiply(V.matrixWorldInverse);
      this.floor.visible = false; const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
      r.setRenderTarget(this.refl); r.render(this.scene, V);
      r.shadowMap.autoUpdate = sh; this.floor.visible = true;
    }
    this.nf = (this.nf || 0) + 1;
    r.shadowMap.autoUpdate = this.tier > 1 || this.nf % 2 === 0 || this.nf < 4;
    r.setRenderTarget(this.rt); r.render(this.scene, C);
    const v2 = (a, b) => new T.Vector2(a, b);
    if (this.q.ao) this.pass('ao', M3_AO_FS, { tDepth: this.rt.depthTexture, uPI: C.projectionMatrixInverse, uP: C.projectionMatrix, uRes: v2(this.ao.width, this.ao.height) }, this.ao);
    let src = this.rt;
    this.dn.forEach((d, i) => { this.pass('dn', M3_DOWN_FS, { t: src.texture, uPx: v2(1 / src.width, 1 / src.height), uCut: i ? 0 : 1.05 }, d); src = d; });
    for (let i = this.upT.length - 1; i >= 0; i--) { this.pass('up', M3_UP_FS, { t: this.dn[i].texture, tLow: src.texture, uPx: v2(1 / src.width, 1 / src.height) }, this.upT[i]); src = this.upT[i]; }
    const soft = Math.max(0, Math.min(1, (this.e - 0.5) / 0.42)); let sb = null;
    if (soft > 0) { sb = this.soft; let p = this.rt; for (const x of sb) { this.pass('dn', M3_DOWN_FS, { t: p.texture, uPx: v2(1 / p.width, 1 / p.height), uCut: 0 }, x); p = x; } sb = sb[sb.length - 1]; }
    const D = this.fly > 0.01, w = D ? this.where(this.at) : null, S = this.stations.find((x) => x.id === this.at), cl = (x) => Math.max(0, Math.min(1, x));
    this.pass('out', M3_OUT_FS, { t: this.rt.texture, tBloom: src.texture, tAo: this.q.ao ? this.ao.texture : null, uRes: v2(this.W, this.H), uT: this.t, uAo: this.q.ao ? 1 : 0, uSoft: soft, tSoft: sb?.texture || null, uSoftPx: sb ? v2(1 / sb.width, 1 / sb.height) : v2(0, 0), uDive: D ? this.fly : 0, uDiveCol: new T.Color(S?.glow || 0), uDiveC: w ? v2(cl(w[0] / this.vw), cl(1 - w[1] / this.vh)) : v2(0.5, 0.5) }, null);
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
const m3 = window.mfM3 = { on: false, menu: false, p: 0, how: 'dive', mac: null, wait: null, raf: 0, last: 0, anim: 0, drag: null, near: new Set(), sounds: false, seen: (v) => m3Seen(v) };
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
// tes projets du PC : un disque chacun dans le juke-box, à leur couleur
function m3Sounds() { try { return pcProjects().map((p, i) => (/^#[0-9a-f]{6}$/i.test(p.c) ? p.c : `hsl(${(i * 67) % 360}, 55%, 55%)`)); } catch { return []; } }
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
    h('div', { class: 'm3-wall', id: 'm3Wall', 'aria-hidden': 'true' }),
    h('section', { class: 'm3', id: 'm3', 'aria-label': 'Menu principal', hidden: true }, cv,
      h('div', { class: 'm3-tip', id: 'm3Tip', 'aria-hidden': 'true' }),
      h('div', { class: 'm3-load', id: 'm3Load', role: 'status' }, h('b', {}, 'La machine s’allume…'), h('i', {}, h('u', { id: 'm3Bar' }))),
      h('div', { class: 'm3-top' }, h('div', {}, h('span', { class: 'm3-name' }, 'Melofinds'), h('p', { class: 'm3-hint' }, 'Touche une machine pour l’ouvrir', h('span', { class: 'm3-swipe' }, 'Glisse pour voir les autres'))), h('button', { type: 'button', class: 'm3-key', id: 'm3Off' }, 'Version classique')),
      h('nav', { class: 'm3-dock', id: 'm3Dock', 'aria-label': 'Menu principal' })),
    h('button', { type: 'button', class: 'm3-door', id: 'm3Door', 'aria-label': 'Revenir au menu principal (la machine)', title: 'Revenir au menu' }, h('span', {}, 'Menu')));
  // « Mes sons » dans la barre des pages (seulement en 3D)
  $('#navPc').before(h('button', { class: 'nav-item m3-nav', type: 'button', id: 'm3NavSounds', role: 'tab', 'aria-selected': 'false', onclick: () => m3Page('sounds') }, icon('music'), h('span', {}, 'Mes sons')));
  $('#m3Off').addEventListener('click', () => m3Set(false));
  m3Pointer(cv);
  // la porte sur le côté : on s'en approche, la page s'entrouvre ; on clique ou on tire, on est devant la machine
  const door = $('#m3Door');
  let dwell = 0;
  const peek = (v) => { if (!m3.menu && !m3.drag && !m3.going) { m3.how = 'door'; m3To(v, 260); } };
  door.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse' || m3.menu) return; peek(0.12); dwell = setTimeout(() => m3Open('door'), 620); });
  door.addEventListener('pointerleave', () => { clearTimeout(dwell); if (!m3.menu && !m3.drag) peek(0); });
  door.addEventListener('pointerdown', (e) => { clearTimeout(dwell); m3.drag = { x: e.clientX, moved: false }; try { door.setPointerCapture(e.pointerId); } catch { /* rien */ } });
  door.addEventListener('pointermove', (e) => { const d = m3.drag; if (!d) return; const dx = d.x - e.clientX; if (Math.abs(dx) > 6) d.moved = true; if (d.moved) { cancelAnimationFrame(m3.anim); m3.how = 'door'; m3Turn(Math.max(0, Math.min(1, dx / (innerWidth * 0.8)))); } });
  const up = () => { const d = m3.drag; if (!d) return; m3.drag = null; if (!d.moved) return; m3.skipClick = true; setTimeout(() => { m3.skipClick = false; }, 50); if (m3.p > 0.2) m3Open('door'); else m3To(0, 240); };
  door.addEventListener('pointerup', up); door.addEventListener('pointercancel', up);
  door.addEventListener('click', () => { if (!m3.skipClick) m3Open('door'); });
  // la lampe suit la souris (ou le défilement) : les ombres des cartes bougent avec elle
  addEventListener('pointermove', (e) => { if (m3.on && !m3.menu) { m3.lx = e.clientX; m3.ly = e.clientY; m3Lamp(); } }, { passive: true });
  addEventListener('scroll', () => { if (m3.on && !m3.menu) m3Lamp(); }, { passive: true });
  addEventListener('resize', () => { if (!m3.on) return; if (m3.mac) { m3.mac.size(innerWidth, innerHeight, m3.mac.dpr); m3.mac.jump = true; } m3Turn(m3.p); m3Lamp(); m3Wake(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') m3Wake(); });
  // les cartes : on leur donne de vraies faces dès qu'elles sont à l'écran
  m3.io = new IntersectionObserver((list) => { for (const e of list) { e.target.classList.toggle('m3-near', e.isIntersecting); if (e.isIntersecting) { m3.near.add(e.target); m3Solid(e.target); } else m3.near.delete(e.target); } m3Lamp(); }, { rootMargin: '120px' });
  m3.mo = new MutationObserver((l) => { if (m3.on && l.some((x) => x.addedNodes.length)) m3Cards(); });
}
function m3Solid(card) { if (card.querySelector(':scope > .m3-f')) return; for (const s of ['sh', 't', 'b', 'l', 'r']) card.append(h('i', { class: `m3-f ${s}`, 'aria-hidden': 'true' })); }
function m3Cards() {
  for (const c of m3.near) if (!c.isConnected) { m3.near.delete(c); m3.io.unobserve(c); }
  $$('.grid > .card').forEach((c) => { if (!c.dataset.m3) { c.dataset.m3 = 1; m3.io.observe(c); } });
}
// lumière de la page : position de la lampe → ombres portées et reflets, carte par carte
function m3Lamp() {
  if (m3.lampF) return;
  m3.lampF = requestAnimationFrame(() => {
    m3.lampF = 0;
    if (!m3.on) return;
    const W = innerWidth, H = innerHeight, lx = m3.lx ?? W * 0.3, ly = m3.ly ?? H * 0.1, rs = document.documentElement.style;
    rs.setProperty('--lx', `${lx.toFixed(0)}px`); rs.setProperty('--ly', `${ly.toFixed(0)}px`);
    const boxes = [...m3.near].map((c) => [c, c.getBoundingClientRect()]), grids = $$('.grid').filter((g) => g.offsetParent).map((g) => [g, g.getBoundingClientRect()]);
    for (const [g, b] of grids) g.style.perspectiveOrigin = `${(W / 2 - b.left).toFixed(0)}px ${(H / 2 - b.top).toFixed(0)}px`;
    for (const [c, b] of boxes) {
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2, dx = (cx - lx) / W, dy = (cy - ly) / H, s = c.style;
      s.setProperty('--sx', `${Math.max(-46, Math.min(46, dx * 60)).toFixed(1)}px`); s.setProperty('--sy', `${Math.max(-10, Math.min(56, 16 + dy * 46)).toFixed(1)}px`);
      s.setProperty('--gx', `${(lx - b.left).toFixed(0)}px`); s.setProperty('--gy', `${(ly - b.top).toFixed(0)}px`);
      const over = m3.lx != null && lx > b.left && lx < b.right && ly > b.top && ly < b.bottom;
      s.setProperty('--ry', `${over ? (((lx - b.left) / b.width - 0.5) * 9).toFixed(2) : 0}deg`); s.setProperty('--rx', `${over ? (((ly - b.top) / b.height - 0.5) * -7).toFixed(2) : 0}deg`);
    }
  });
}

// place la page et la caméra entre les deux états
function m3Turn(p) {
  m3.p = p;
  const W = innerWidth, H = innerHeight, root = document.documentElement, L = pageLeaf(p >= 1 ? 0 : p, m3.how);
  root.classList.toggle('m3-lock', p > 0);
  document.body.classList.toggle('m3-menu', p >= 1);
  for (const el of [$('main'), $('header.top')]) {
    el.style.transform = ''; el.style.opacity = '';
    if (!L.t) { el.style.transformOrigin = ''; continue; }
    const b = el.getBoundingClientRect();
    el.style.transformOrigin = `${(m3.how === 'door' ? 0 : W / 2) - b.left}px ${H / 2 - b.top}px`;
    el.style.transform = L.t; el.style.opacity = L.o.toFixed(3);
  }
  if (m3.mac) m3.mac.e = 1 - p;
  m3Wake();
}
function m3To(p, ms, done) {
  cancelAnimationFrame(m3.anim);
  if (m3Still() || !m3.mac || Math.abs(m3.p - p) < 0.001) { m3Turn(p); done?.(); return; }
  const a = m3.p, t0 = performance.now(), full = Math.abs(p - a) > 0.6;
  const step = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0) / ms)), e = full ? (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2) : 1 - (1 - k) ** 3;
    if (m3.mac) m3.mac.fly = full ? Math.sin(Math.PI * k) * 0.55 : 0;
    m3Turn(k >= 1 ? p : a + (p - a) * e);
    if (k < 1) m3.anim = requestAnimationFrame(step); else done?.();
  };
  m3.anim = requestAnimationFrame(step);
}
// allume et sculpte la machine (une fois)
function m3Warm() {
  if (m3.wait) return m3.wait;
  const mac = new M3Machine($('#m3Canvas'), {
    beat: m3Beat, sounds: m3Sounds, still: m3Still(), fixed: local.get('m3Fixed', false),
    progress: () => { const v = Number(pc?.cur?.pct); return v > 0 ? v / 100 : 0; },
    lost: () => { m3.mac = null; m3.wait = null; $('#m3').classList.remove('ready'); const c = Object.assign(document.createElement('canvas'), { id: 'm3Canvas' }); $('#m3Canvas').replaceWith(c); m3Pointer(c); if (m3.menu) m3Land(); },
  });
  m3.wait = mac.init((k) => { $('#m3Bar').style.width = `${Math.round(k * 100)}%`; }).then(() => {
    mac.size(innerWidth, innerHeight); mac.setProds(m3Prods());
    m3.mac = mac; mac.e = 1 - m3.p; mac.go(m3.at || 'search', true); mac.camera(0, true);
    $('#m3Load').hidden = true; $('#m3').classList.add('ready');
    m3Dock(); m3Wake(2500);
    return mac;
  }).catch((e) => {
    console.error(e); m3.wait = null;
    toast(/WebGL|context/i.test(String(e?.message || e)) ? 'Ce navigateur ne sait pas afficher la 3D : le menu du haut reste là' : 'La machine n’a pas pu se charger : vérifie ta connexion');
    if (m3.menu) m3Land();
  });
  return m3.wait;
}
// le menu du bas : les mêmes postes, en touches (téléphone, clavier, lecteur d'écran)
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
  const live = m3.p > 0 || t < m3.until || M.trip > 0.02;
  if (!live && (M.tier < 2 || m3Still() || $('#view-promo').classList.contains('active'))) return;
  if (live || t - m3.last > 85) { const ms = m3.last ? t - m3.last : 16; m3.last = t; M.frame(Math.min(live ? 0.05 : 0.1, ms / 1000)); if (m3.p === 1 && ms < 400) M.adapt(ms); }
  m3.raf = requestAnimationFrame(m3Loop);
}
// ---------- aller et venir
// devant la machine (menu principal)
function m3Open(how = 'dive') {
  if (!m3.on || m3.menu || m3.going) return;
  m3.menu = true; m3.how = how;
  m3Warm();
  if (m3.mac) { m3.mac.hot = null; m3.mac.setProds(m3Prods()); m3.mac.paintShelf?.(); m3Dock(); }
  m3To(1, how === 'door' ? 460 : 560, () => { if (document.activeElement?.closest?.('main, header')) document.activeElement.blur(); });
}
// la page s'ouvre devant le poste où est la caméra
function m3Land(ms = 600, done) { m3.menu = false; m3.how = 'dive'; m3.going = true; m3To(0, ms, () => { m3.going = false; m3Lamp(); done?.(); }); }
// un poste de la machine : la caméra plonge dedans, le sous-menu s'ouvre
function m3Go(id) {
  if (m3.going || !m3.menu) return;
  haptic();
  m3.at = id; m3.mac?.go(id, true); m3.hold = true;
  if (id === 'verify') m3Land(600, openVerify); else { m3Page(id); m3Land(); }
  m3.hold = false;
}
function m3Page(id) { m3.sounds = id === 'sounds'; showView(id === 'sounds' ? 'pc' : id); m3.sounds = false; }
// appelé par showView à chaque changement de page
function m3Seen(view) {
  if (!m3.on) return;
  const snd = view === 'pc' && m3.sounds, v = $('#view-pc');
  if (view === 'pc') { v.classList.toggle('m3-sounds', snd); v.classList.toggle('m3-file', !snd); if (snd) m3SoundsHead(); }
  const nav = $('#m3NavSounds'); nav.classList.toggle('active', snd); nav.setAttribute('aria-selected', String(snd)); if (snd) { $('#navPc').classList.remove('active'); $('#navPc').setAttribute('aria-selected', 'false'); }
  m3.at = snd ? 'sounds' : view;
  if (m3.hold) return;
  m3.mac?.go(m3.at, m3.menu); m3Wake();
  if (m3.menu) m3Land();
}
// « Mes sons » : tout ce qui s'écoute, au même endroit
function m3SoundsHead() {
  const n = m3Sounds().length, go = (ic, t, s, run) => h('button', { type: 'button', onclick: run }, icon(ic), h('b', {}, t), h('span', {}, s));
  const beats = state.beats?.length || 0, recs = h('span', {}, 'Tes voix enregistrées');
  $('#m3SoundsHead').replaceChildren(h('h2', {}, 'Mes sons'), h('p', {}, n ? 'Tes projets sont juste en dessous. Tes prises et tes prods gardées sont ici :' : 'Tout ce que tu peux écouter, au même endroit.'),
    h('div', { class: 'm3-src' },
      n ? null : go('pc', 'Projets de mon PC', pc.info ? 'La liste arrive quand le PC est allumé' : 'Relie ton PC pour les voir ici', () => openPcSetup()),
      h('button', { type: 'button', onclick: () => showView('recs') }, icon('mic'), h('b', {}, 'Mes prises de voix'), recs),
      go('heart', 'Mes prods gardées', beats ? `${beats} prod${beats > 1 ? 's' : ''}` : 'Touche le cœur d’une prod', () => showView('saved')),
      $('#navPhone').hidden ? null : go('phone', 'Sur mon téléphone', 'Écoutables sans internet', () => showView('phone'))));
  recStore.all().then((r) => { if (r.length) recs.textContent = `${r.length} prise${r.length > 1 ? 's' : ''}`; }).catch(() => { /* pas de prises */ });
}

function m3Pointer(cv) {
  let d = null, pinch = 0; const pts = new Map(), tip = () => $('#m3Tip');
  const hover = (x, y) => { const M = m3.mac; if (!M || !m3.menu) return; const k = M.pick(x, y), t = tip(); M.hot = k?.station?.id || null; M.hotItem = k?.item || null; cv.style.cursor = k ? 'pointer' : 'grab'; const s = k?.item ? displayTitle(k.item.data.title) : k?.station ? k.station.hint : ''; t.textContent = s; t.classList.toggle('on', Boolean(s)); if (s) t.style.transform = `translate(${Math.max(8, Math.min(innerWidth - 270, x + 16))}px, ${Math.min(innerHeight - 60, y + 20)}px)`; };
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
    if (k?.item) k.item.data.open(); else if (k?.station) m3Go(k.station.id);
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { const M = m3.mac; if (!M) return; e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) M.panTo = Math.max(-1, Math.min(1, M.panTo + e.deltaX / 900)); else M.zoomTo = Math.max(0.5, Math.min(1.15, M.zoomTo * Math.exp(e.deltaY / 1400))); }, { passive: false });
}

function m3Set(on, start) {
  m3Dom();
  m3.on = on;
  local.set('mode3d', on);
  document.documentElement.classList.toggle('m3-on', on);
  document.body.classList.toggle('m3-ui', on);
  $('#m3').hidden = !on;
  const b = $('#m3Btn'); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Revenir à la version classique' : 'Passer Melofinds en 3D';
  const view = $('.view.active')?.id.slice(5) || 'search';
  if (on) {
    m3.mo.observe($('main'), { childList: true, subtree: true }); m3Cards(); m3Lamp();
    m3Seen(view); m3Warm();
    if (start !== 'page') { m3.menu = true; m3Turn(1); }
  } else {
    m3.menu = false; m3.going = false; m3.near.clear(); cancelAnimationFrame(m3.anim); m3Turn(0);
    m3.mo.disconnect(); m3.io.disconnect();
    $$('.m3-f').forEach((x) => x.remove());
    $$('.card[data-m3]').forEach((c) => { delete c.dataset.m3; c.classList.remove('m3-near'); for (const k of ['--sx', '--sy', '--gx', '--gy', '--rx', '--ry']) c.style.removeProperty(k); });
    $$('.grid').forEach((g) => { g.style.perspectiveOrigin = ''; });
    $('#view-pc').classList.remove('m3-sounds', 'm3-file');
    $$('.nav-item[data-view]').forEach((n) => { const a = n.dataset.view === view; n.classList.toggle('active', a); n.setAttribute('aria-selected', String(a)); });
    scrollTo(0, 0);
  }
}
// le bouton « 3D » de l'en-tête, et le mode retenu d'une fois sur l'autre
function m3Init() {
  const b = h('button', { type: 'button', class: 'verify-btn m3-btn', id: 'm3Btn', 'aria-pressed': 'false', title: 'Passer Melofinds en 3D', onclick: () => m3Set(!m3.on) }, h('b', {}, '3D'));
  ($('#pcHead') || $('#openVerify')).before(b);
  $('#brand').addEventListener('click', () => m3Open());
  if (local.get('mode3d', false)) m3Set(true, location.hash.slice(1) || mfStartQ ? 'page' : 'boot');
}
