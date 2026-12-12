
// ===== Scènes spéciales du studio 3D (rendu Three.js). Le scénario (instants, plans caméra, trajets,
// obstacles) est dans src/core/special3d.js ; ici les modèles (tout est procédural, rien n'est chargé)
// et l'animation image par image. Chaque image ne dépend que de t : on peut avancer, reculer, filmer.
const W3SP_Z3 = [0, 0, 0];
const w3SpC01 = (x) => Math.max(0, Math.min(1, x));
const w3SpEase = (x) => { x = w3SpC01(x); return x * x * (3 - 2 * x); };
const w3SpOut = (x) => 1 - (1 - w3SpC01(x)) ** 3;
const w3SpBack = (x) => { x = w3SpC01(x); const c = 1.9; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const w3SpSnap = (s) => (s <= 0 ? 0 : 1 - Math.exp(-5 * s) * Math.cos(9 * s));  // geste sec qui rebondit un peu

// ---------- ciel : dégradé haut / horizon / bas (le vide), soleil, nuages qui défilent
function w3SpSky(T, o) {
  const u = { uTop: { value: new T.Color(o.top) }, uHor: { value: new T.Color(o.hor) }, uBot: { value: new T.Color(o.bot) }, uSun: { value: new T.Vector3(...o.sun).normalize() },
    uSunC: { value: new T.Color(o.sunC) }, uCl: { value: o.cl || 0 }, uClC: { value: new T.Color(o.clC ?? 0xffffff) }, uT: { value: 0 } };
  const mat = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop, uHor, uBot, uSun, uSunC, uClC; uniform float uCl, uT; varying vec3 vD;
${W3_NOISE_GLSL}
void main(){
  vec3 d = normalize(vD); float y = d.y;
  vec3 c = y > 0.0 ? mix(uHor, uTop, pow(clamp(y, 0.0, 1.0), 0.5)) : mix(uHor, uBot, pow(clamp(-y, 0.0, 1.0), 0.42));
  float s = max(dot(d, uSun), 0.0);
  c += uSunC * (pow(s, 1400.0) * 40.0 + pow(s, 80.0) * 0.7 + pow(s, 7.0) * 0.28);
  if (uCl > 0.0) {
    vec2 q = d.xz / (abs(y) + 0.16) * 1.4 + vec2(uT * 0.006, uT * 0.002);
    float n = w3vn(q) * 0.55 + w3vn(q * 2.7 + 3.1) * 0.3 + w3vn(q * 7.3 + 1.7) * 0.15;
    float m = smoothstep(0.5, 0.78, n) * uCl * smoothstep(0.015, 0.2, abs(y));
    c = mix(c, uClC * (0.7 + 0.6 * pow(s, 3.0)) + uSunC * 0.25 * pow(s, 10.0), m * 0.85);
  }
  gl_FragColor = vec4(c, 1.0);
}` });
  const m = new T.Mesh(new T.SphereGeometry(o.r || 1500, 40, 24), mat);
  m.renderOrder = -1;
  m.frustumCulled = false;
  return m;
}
// reflets du ciel sur le métal et la lumière d'ambiance (carte d'environnement calculée une fois)
function w3SpEnv(T, r, sc, o) {
  const pm = new T.PMREMGenerator(r);
  const es = new T.Scene();
  const sky = w3SpSky(T, { ...o, r: 40 });
  es.add(sky);
  const tex = pm.fromScene(es, 0.035, 0.1, 100).texture;
  sky.geometry.dispose(); sky.material.dispose(); pm.dispose();
  sc.environment = tex;
  return tex;
}
function w3SpLights(T, sc, o) {
  const hemi = new T.HemisphereLight(o.sky, o.gnd, o.hemi);
  const sun = new T.DirectionalLight(o.sunC, o.sunI);
  sun.castShadow = true;
  const S = o.shadow || 12;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 220 });
  sun.shadow.mapSize.set(o.map || 1024, o.map || 1024);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sc.add(hemi, sun, sun.target);
  const dir = new T.Vector3(...o.sun).normalize();
  return { hemi, sun, follow(x, y, z) { sun.target.position.set(x, y, z); sun.position.set(x + dir.x * 80, y + dir.y * 80, z + dir.z * 80); } };
}
// nuages en volume : des billboards doux (toujours face à la caméra)
function w3SpClouds(T, list, col, shade, op = 0.85) {
  const geo = new T.PlaneGeometry(1, 1);
  const mat = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uC: { value: new T.Color(col) }, uS: { value: new T.Color(shade) }, uA: { value: op } },
    vertexShader: `varying vec2 vUv; varying float vSd; varying float vZ;
void main(){ vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float s = length(instanceMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(c, 1.0); mv.xy += position.xy * s; vZ = -mv.z; gl_Position = projectionMatrix * mv; vUv = uv; vSd = fract(c.x * 0.137 + c.y * 0.071 + c.z * 0.093) * 40.0; }`,
    fragmentShader: `uniform vec3 uC, uS; uniform float uA; varying vec2 vUv; varying float vSd; varying float vZ;
${W3_NOISE_GLSL}
void main(){ vec2 p = vUv - 0.5; float d = length(p) * 2.0;
  float n = w3vn(vUv * 3.2 + vSd) * 0.6 + w3vn(vUv * 7.5 + vSd * 1.7) * 0.4;
  float a = smoothstep(1.0, 0.25, d + (n - 0.5) * 0.8) * uA * smoothstep(1.5, 9.0, vZ);
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uS, uC, clamp(vUv.y * 0.8 + n * 0.4, 0.0, 1.0)), a); }` });
  const m = new T.InstancedMesh(geo, mat, list.length);
  const M = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), s = new T.Vector3();
  list.forEach((o, i) => m.setMatrixAt(i, M.compose(v.set(o.x, o.y, o.z), q, s.set(o.s, o.s, o.s))));
  m.frustumCulled = false;
  return m;
}
// étincelles / braises / poussière de vie : particules qui ne dépendent que du temps (aP0 + v·s + gravité)
function w3SpSparks(T, list, add = true, soft = false) {
  const n = list.length, P = new Float32Array(n * 3), V = new Float32Array(n * 3), TB = new Float32Array(n), LF = new Float32Array(n), SZ = new Float32Array(n), C = new Float32Array(n * 3), G = new Float32Array(n);
  const c = new T.Color();
  list.forEach((o, i) => { P.set(o.p, i * 3); V.set(o.v, i * 3); TB[i] = o.t; LF[i] = o.life; SZ[i] = o.size; G[i] = o.g ?? 9.8; c.set(o.c); C.set([c.r * (o.k || 1), c.g * (o.k || 1), c.b * (o.k || 1)], i * 3); });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('aV', new T.BufferAttribute(V, 3)); g.setAttribute('aTb', new T.BufferAttribute(TB, 1));
  g.setAttribute('aLife', new T.BufferAttribute(LF, 1)); g.setAttribute('aSize', new T.BufferAttribute(SZ, 1)); g.setAttribute('aCol', new T.BufferAttribute(C, 3)); g.setAttribute('aG', new T.BufferAttribute(G, 1));
  const mat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending, uniforms: { uT: { value: 0 }, uScale: { value: 400 }, uDrop: { value: 0 } },
    vertexShader: `attribute vec3 aV, aCol; attribute float aTb, aLife, aSize, aG; uniform float uT, uScale; varying vec3 vC; varying float vA;
void main(){ float s = uT - aTb; vC = aCol; vA = 0.0;
  if (s < 0.0 || s > aLife) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float dr = 1.6; vec3 p = position + aV * (1.0 - exp(-dr * s)) / dr; p.y -= 0.5 * aG * s * s * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  float k = 1.0 - s / aLife; vA = k * k${soft ? ' * smoothstep(0.8, 4.0, -mv.z) * min(1.0, s * 6.0)' : ''}; gl_PointSize = clamp(uScale * aSize / max(0.05, -mv.z), 1.5, ${soft ? '90.0' : '64.0'}); }`,
    fragmentShader: soft ? 'varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float a = vA * 0.2 * exp(-d * d * 2.5); gl_FragColor = vec4(vC, a); }'
      : `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vC * vA * (1.0 - d * d), ${add ? '1.0' : 'vA * (1.0 - d * d)'}); }` });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false;
  return pts;
}

// ---------- le corps articulé : des articulations (Group) qu'on pose avec des angles
const W3SP_JOINTS = ['spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
function w3SpRig(T, build) {
  const J = {};
  const root = new T.Group();
  J.hips = root;
  const add = (name, parent, x, y, z) => { const o = new T.Group(); o.position.set(x, y, z); parent.add(o); J[name] = o; return o; };
  add('spine', root, 0, 0.06, 0); add('chest', J.spine, 0, 0.27, 0); add('neck', J.chest, 0, 0.25, 0); add('head', J.neck, 0, 0.08, 0);
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    add(`arm${k}`, J.chest, 0.19 * s, 0.2, 0); add(`fore${k}`, J[`arm${k}`], 0, -0.3, 0); add(`hand${k}`, J[`fore${k}`], 0, -0.26, 0);
    add(`leg${k}`, root, 0.1 * s, -0.04, 0); add(`shin${k}`, J[`leg${k}`], 0, -0.45, 0); add(`foot${k}`, J[`shin${k}`], 0, -0.45, 0);
  }
  build(J);
  return { root, J };
}
function w3SpPose(rig, P) {
  rig.root.position.set(P.x || 0, P.y, P.z || 0);
  rig.root.rotation.set(P.rx || 0, P.ry || 0, P.rz || 0, 'YXZ');
  for (const n of W3SP_JOINTS) { const r = P[n] || W3SP_Z3; rig.J[n].rotation.set(r[0], r[1], r[2]); }
}
function w3SpMix(a, b, t) {
  const o = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] ?? (Array.isArray(b[k]) ? W3SP_Z3 : 0), y = b[k] ?? (Array.isArray(a[k]) ? W3SP_Z3 : 0);
    o[k] = Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * t) : x + (y - x) * t;
  }
  return o;
}
const w3SpMesh = (T, geo, mat, parent, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
  const o = new T.Mesh(geo, mat);
  o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz);
  o.castShadow = true; o.receiveShadow = true;
  parent.add(o);
  return o;
};
// ---------- personnages sculptés (src/core/sculpt.js) : un seul maillage lisse par partie, articulé
// par les os du corps (pas d'assemblage de boules). Calculés une fois, gardés pour les scènes suivantes.
const W3SP_CACHE = new Map();
const W3SP_BONES = ['hips', ...W3SP_JOINTS];
// os parent, et rayon du mélange de la peau autour de chaque articulation
const W3SP_PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR',
  legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR' };
const W3SP_BLEND = { spine: 0.2, chest: 0.2, neck: 0.07, head: 0.06, armL: 0.075, foreL: 0.055, handL: 0.035, armR: 0.075, foreR: 0.055, handR: 0.035,
  legL: 0.1, shinL: 0.065, footL: 0.05, legR: 0.1, shinR: 0.065, footR: 0.05 };
// maillage sculpté : couleur(c, forme, x, y, z) par sommet (× creux), classe(forme) → groupe de matière
function w3SpSculpt(T, prims, h, paint, cls, aoStep = 0.012, keep = false) {
  const f = spField(prims);
  const [lo, hi] = spBounds(prims, 2.5 * h);
  const m = spMesh(f, lo, hi, h);
  const { N, AO } = spShade(f, m.pos, h, aoStep);
  const n = m.pos.length / 3, C = new Float32Array(n * 3), near = new Array(n), c = new T.Color();
  for (let v = 0; v < n; v++) {
    const x = m.pos[v * 3], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2];
    const p = f.nearest(x, y, z);
    near[v] = p;
    paint(c, p, x, y, z);
    const a = AO[v];
    C[v * 3] = c.r * a; C[v * 3 + 1] = c.g * a; C[v * 3 + 2] = c.b * a;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(N, 3));
  g.setAttribute('color', new T.BufferAttribute(C, 3));
  // triangles rangés par matière (peau, tissu, chaussures…)
  const groups = [];
  for (let t = 0; t < m.idx.length; t += 3) { const k = cls ? cls(near[m.idx[t]]) : 0; (groups[k] ||= []).push(m.idx[t], m.idx[t + 1], m.idx[t + 2]); }
  const idx = new Uint32Array(m.idx.length);
  let o = 0;
  groups.forEach((list, k) => { if (!list?.length) return; idx.set(list, o); g.addGroup(o, list.length, k); o += list.length; });
  g.setIndex(new T.BufferAttribute(idx, 1));
  if (keep) g.userData.near = near;  // pour les poids de peau
  return g;
}
function w3SpSkinGeo(T, g, segs) {
  const near = g.userData.near;
  const { SI, SW } = spSkin(g.attributes.position.array, (v) => near[v].bone, segs, W3SP_PARENT, W3SP_BLEND, W3SP_BONES);
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(SW, 4));
  delete g.userData.near;
  return g;
}
const W3SP_BIND = { y: 0, armL: [0, 0, 0.8], armR: [0, 0, -0.8], legL: [0, 0, 0.04], legR: [0, 0, -0.04] };
function w3SpBindRig(T) {
  const rig = w3SpRig(T, () => {});
  w3SpPose(rig, W3SP_BIND);
  rig.root.updateMatrixWorld(true);
  const v = new T.Vector3();
  rig.L = (j, x = 0, y = 0, z = 0) => rig.J[j].localToWorld(v.set(x, y, z)).toArray();
  rig.B = (j) => { const e = rig.J[j].matrixWorld.elements; return [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]]; };
  rig.segs = Object.fromEntries(W3SP_BONES.map((b) => [b, rig.L(b)]));  // articulations (début de chaque os)
  return rig;
}

// le perso, version simple : une silhouette de jeune homme sans visage particulier (tête lisse, sans yeux,
// nez, bouche ni oreilles), cheveux courts, pull noir uni, jean, baskets blanches
const W3SP_YOUNG_COL = { skin: 0xd6a68c, lips: 0xc58a7d, hair: 0x2a1c14, top: 0x17181b, camo: 0x3b3e44, camo2: 0x26282c, pants: 0x2b3446, sock: 0xe2e2e0, shoe: 0xebe8e1, sole: 0xf4f2ec };
function w3SpYoungGeo(T, rig, o = {}) {
  const { L, B } = rig;
  const H = (x, y, z) => L('head', x, y, z);
  const top = { tag: 'top' };
  const jean = { tag: 'pants' };
  // --- le corps (pull, jean, baskets)
  const body = [
    spEll(L('hips', 0, -0.03, 0), [0.165, 0.12, 0.115], { ...jean, bone: 'hips' }),
    ...[-1, 1].map((s) => spEll(L('hips', 0.065 * s, -0.085, -0.04), [0.085, 0.09, 0.078], { ...jean, bone: 'hips', k: 0.04 })),
    spEll(L('spine', 0, 0.05, 0), [0.156, 0.1, 0.106], { ...top, bone: 'spine', k: 0.06 }),
    spEll(L('spine', 0, 0.17, 0.003), [0.158, 0.11, 0.108], { ...top, bone: 'spine', k: 0.06 }),
    spEll(L('chest', 0, 0.02, 0.004), [0.164, 0.12, 0.112], { ...top, bone: 'chest', k: 0.06 }),
    spEll(L('chest', 0, 0.12, 0.006), [0.17, 0.1, 0.114], { ...top, bone: 'chest', k: 0.06 }),
    spEll(L('chest', 0, 0.15, 0.024), [0.15, 0.07, 0.094], { ...top, bone: 'chest', k: 0.05 }),
    spEll(L('chest', 0, 0.16, -0.03), [0.15, 0.08, 0.08], { ...top, bone: 'chest', k: 0.05 }),
    ...[-1, 1].map((s) => spCone(L('chest', 0.035 * s, 0.235, -0.012), L('chest', 0.165 * s, 0.195, -0.006), 0.052, 0.056, { ...top, bone: 'chest', k: 0.05 })),
    spTorus(L('chest', 0, 0.236, 0.006), 0.064, 0.012, { tag: 'top', bone: 'chest', k: 0.012 }),  // col en maille côtelée
    spCone(L('chest', 0, 0.18, -0.004), L('head', 0, 0.0, -0.006), 0.046, 0.044, { tag: 'top', bone: 'neck', k: 0.02 }),
  ];
  for (const k of ['L', 'R']) {
    body.push(
      spEll(L(`arm${k}`, 0, -0.03, 0), [0.058, 0.07, 0.062], { ...top, bone: `arm${k}`, k: 0.04 }),
      spCone(L(`arm${k}`, 0, -0.03, 0), L(`fore${k}`), 0.059, 0.049, { ...top, bone: `arm${k}`, k: 0.03 }),
      spEll(L(`fore${k}`, 0, 0, -0.004), [0.048, 0.05, 0.048], { ...top, bone: `fore${k}`, k: 0.02 }),
      spCone(L(`fore${k}`), L(`hand${k}`, 0, 0.03, 0), 0.048, 0.041, { ...top, bone: `fore${k}`, k: 0.02 }),
      spTorus(L(`hand${k}`, 0, 0.032, 0), 0.036, 0.009, { tag: 'top', bone: `fore${k}`, k: 0.008 }, B(`fore${k}`)),
      spCone(L(`leg${k}`), L(`shin${k}`), 0.09, 0.062, { ...jean, bone: `leg${k}`, k: 0.04 }),
      spEll(L(`shin${k}`, 0, 0, 0.008), [0.058, 0.06, 0.058], { ...jean, bone: `shin${k}`, k: 0.02 }),
      spCone(L(`shin${k}`), L(`foot${k}`, 0, 0.075, 0), 0.058, 0.052, { ...jean, bone: `shin${k}`, k: 0.02 }),
      spTorus(L(`foot${k}`, 0, 0.07, 0.002), 0.048, 0.013, { tag: 'pants', bone: `shin${k}`, k: 0.012 }, B(`shin${k}`)),  // bas du jean qui tombe
      spCone(L(`foot${k}`, 0, 0.07, 0), L(`foot${k}`, 0, 0, 0), 0.036, 0.034, { tag: 'sock', bone: `foot${k}`, k: 0.01 }),
    );
    const fy = L(`foot${k}`)[1];
    const up = spEll(L(`foot${k}`, 0, -0.014, 0.046), [0.048, 0.043, 0.127], { tag: 'shoe', bone: `foot${k}`, k: 0.015 }, B(`foot${k}`));
    up.cut = (x, y) => fy - 0.046 - y;
    body.push(up,
      spEll(L(`foot${k}`, 0, 0.02, -0.025), [0.045, 0.032, 0.052], { tag: 'shoe', bone: `foot${k}`, k: 0.012 }, B(`foot${k}`)),
      spBox(L(`foot${k}`, 0, -0.047, 0.047), [0.038, 0.01, 0.112], 0.009, { tag: 'sole', bone: `foot${k}`, k: 0.006 }, B(`foot${k}`)));
  }
  // --- la tête (plus fine) : visage, oreilles, cheveux
  const hairCut = (x, y, z) => {
    const p = [x - H(0, 0, 0)[0], y - H(0, 0, 0)[1], z - H(0, 0, 0)[2]];
    return 0.045 + 0.105 * w3SpEase((p[2] + 0.05) / 0.13) - p[1];  // nuque → front : cheveux courts, sans frange
  };
  hairCut.k = 0.008;
  const hair = spEll(H(0, 0.122, -0.004), [0.087, 0.108, 0.103], { tag: 'hair', bone: 'head', k: 0.004 });
  hair.cut = hairCut;
  // capuche (« Les yeux ») : une coque de pull autour de la tête, ouverte devant, qui tombe dans le cou
  const hood = [];
  if (o.hood) {
    const h0 = H(0, 0, 0);
    const shell = spEll(H(0, 0.112, -0.012), [0.104, 0.128, 0.122], { tag: 'top', bone: 'head', k: 0.01 });
    shell.cut = (x, y, z) => { const lx = x - h0[0], ly = y - h0[1] - 0.085, lz = z - h0[2]; return lz < 0.035 ? -1 : 0.03 * (1 - (lx / 0.06) ** 2 - (ly / 0.078) ** 2); };
    shell.cut.k = 0.01;
    hood.push(shell, spCone(L('chest', 0, 0.15, -0.02), H(0, 0.06, -0.035), 0.075, 0.085, { tag: 'top', bone: 'neck', k: 0.03 }));
  }
  const head = [
    spCone(L('chest', 0, 0.17, -0.004), H(0, 0.04, -0.006), 0.05, 0.049, { tag: o.hood ? 'top' : 'skin', bone: 'neck', k: 0.02 }),
    spEll(H(0, 0.115, -0.006), [0.079, 0.1, 0.095], { tag: 'skin', bone: 'head', k: 0.03 }),
    spEll(H(0, 0.068, 0.03), [0.064, 0.064, 0.068], { tag: 'skin', bone: 'head', k: 0.045 }),
    spEll(H(0, 0.028, 0.04), [0.042, 0.026, 0.042], { tag: 'skin', bone: 'head', k: 0.035 }),
    ...(o.hood ? hood : [hair]),
  ];
  // --- les mains (plus fines)
  const hands = [];
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    const hb = B(`hand${k}`), P = (x, y, z) => L(`hand${k}`, x, y, z), o = { tag: 'skin', bone: `hand${k}` };
    hands.push(spCone(P(0, 0.05, 0), P(0, -0.02, 0), 0.024, 0.027, { ...o, k: 0.01 }),
      spBox(P(0, -0.062, 0.002), [0.007, 0.038, 0.031], 0.0135, { ...o, k: 0.014 }, hb));
    hands.push(spBox(P(-s * 0.006, -0.118, 0.002), [0.006, 0.026, 0.03], 0.0115, { ...o, k: 0.012 }, spBasis(rig.L(`hand${k}`, -s * 0.5, -1, 0).map((v, i) => v - rig.L(`hand${k}`)[i]), [hb[2][0], hb[2][1], hb[2][2]])));
    hands.push(spCone(P(-s * 0.004, -0.04, 0.028), P(-s * 0.016, -0.09, 0.043), 0.012, 0.01, { ...o, k: 0.012 }));
  }
  // --- couleurs
  const C = Object.fromEntries(Object.entries({ ...W3SP_YOUNG_COL, ...(o.hood ? { top: 0x45474e, pants: 0x262a33 } : {}) }).map(([k, v]) => [k, new T.Color(v)]));
  const tmp = new T.Color();
  const h0 = H(0, 0, 0);
  const paint = (c, p, x, y, z) => {
    const tag = p?.tag || 'skin';
    if (tag === 'top') c.copy(C.top);  // pull noir uni
    else if (tag === 'brow') c.copy(C.hair);
    else if (tag === 'mouth') c.copy(C.lips).multiplyScalar(0.55);
    else if (C[tag]) c.copy(C[tag]);
    else c.setRGB(0.6, 0.6, 0.6);
  };
  const cls = (p) => ({ skin: 0, lips: 0, hair: 1, brow: 1, mouth: 0, top: 2, pants: 2, sock: 2, shoe: 3, sole: 3 }[p?.tag] ?? 0);
  return {
    body: w3SpSkinGeo(T, w3SpSculpt(T, body, 0.0095, paint, cls, 0.025, true), rig.segs),
    head: w3SpSkinGeo(T, w3SpSculpt(T, head, 0.0036, paint, cls, 0.012, true), rig.segs),
    hands: w3SpSkinGeo(T, w3SpSculpt(T, hands, 0.0034, paint, cls, 0.008, true), rig.segs),
  };
}
function w3SpYoung(T, o = {}) {
  const rig = w3SpBindRig(T);
  const key = o.hood ? 'young-hood' : 'young';
  let geo = W3SP_CACHE.get(key);
  if (!geo) { geo = w3SpYoungGeo(T, rig, o); W3SP_CACHE.set(key, geo); }  // calculé une fois
  const mats = [new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.52, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new T.Color(0xffd0b8) }),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.97, sheen: 0.8, sheenRoughness: 0.9, sheenColor: new T.Color(0x6a6c72) }),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })];
  const skel = new T.Skeleton(W3SP_BONES.map((b) => rig.J[b]));
  for (const g of [geo.body, geo.head, geo.hands]) {
    const sm = new T.SkinnedMesh(g, mats);
    sm.frustumCulled = false; sm.castShadow = true; sm.receiveShadow = true;
    rig.root.add(sm);
    sm.bind(skel, new T.Matrix4());
  }
  w3SpPose(rig, { y: 0 });
  return rig;
}
// menottes aux poignets, aux chevilles, au cou et à la taille
function w3SpCuffs(T, rig) {
  const iron = new T.MeshStandardMaterial({ color: 0x4a4b50, metalness: 0.92, roughness: 0.32 });
  const ring = (r, tb) => new T.TorusGeometry(r, tb, 8, 18);
  const m = (...a) => w3SpMesh(T, ...a);
  for (const k of ['L', 'R']) {
    m(ring(0.06, 0.016), iron, rig.J[`fore${k}`], 0, -0.22, 0, 1, 1, 1, Math.PI / 2);
    m(ring(0.076, 0.018), iron, rig.J[`shin${k}`], 0, -0.375, 0, 1, 1, 1, Math.PI / 2);
  }
  m(ring(0.072, 0.019), iron, rig.J.neck, 0, 0.03, 0, 1, 1, 1, Math.PI / 2);
  m(ring(0.195, 0.022), iron, rig.J.hips, 0, 0.05, 0, 1, 0.8, 1, Math.PI / 2);
}
// le squelette (style simple, lisse) : chaque os est sculpté d'un seul tenant (crâne aux grandes orbites,
// côtes arrondies, bassin, os des membres aux bouts arrondis), couleur au choix
function w3SpSkelParts(T) {
  const V = (x, y, z) => [x, y, z];
  const paint = (c, p, x, y, z) => { c.setRGB(0.93, 0.9, 0.84).multiplyScalar(0.9 + 0.14 * spNoise3(x * 30, y * 30, z * 30)); };
  const part = (prims, h) => w3SpSculpt(T, prims, h, paint, null, h * 4);
  const out = {};
  // crâne
  out.head = part([
    spEll(V(0, 0.12, -0.01), [0.075, 0.09, 0.088], { k: 0.03 }),
    spEll(V(0, 0.07, 0.035), [0.058, 0.055, 0.058], { k: 0.03 }),
    spEll(V(0, 0.036, 0.05), [0.042, 0.02, 0.04], { k: 0.02 }),
    spEll(V(0, 0.014, 0.048), [0.04, 0.017, 0.04], { k: 0.012 }),
    spEll(V(0, 0.006, 0.072), [0.02, 0.014, 0.014], { k: 0.014 }),
    ...[-1, 1].map((s) => spEll(V(0.03 * s, 0.088, 0.082), [0.021, 0.023, 0.022], { sub: true, k: 0.008 })),
    spEll(V(0, 0.058, 0.093), [0.009, 0.014, 0.014], { sub: true, k: 0.006 }),
    spCone(V(-0.032, 0.026, 0.09), V(0.032, 0.026, 0.09), 0.0032, 0.0032, { sub: true, k: 0.003 }),
  ], 0.003);
  // cage thoracique
  const rib = [spChain([0, 0.06, 0.12, 0.18, 0.25].map((y) => V(0, y, -0.05)), [0.019, 0.02, 0.02, 0.02, 0.018], { k: 0.01 })].flat();
  for (let i = 0; i < 7; i++) rib.push(spEll(V(0, 0.02 + i * 0.035, -0.052), [0.022, 0.012, 0.02], { k: 0.006 }));
  for (let i = 0; i < 6; i++) {
    const y0 = 0.215 - i * 0.034, a = 0.1 + 0.05 * Math.sin((Math.PI * (i + 1.4)) / 7), b = 0.08, end = i < 4 ? 0.94 : 0.8;
    for (const s of [-1, 1]) {
      const pts = [], rad = [];
      for (let q = 0; q <= 6; q++) { const u = (q / 6) * end; pts.push(V(s * a * Math.sin(Math.PI * u), y0 - 0.075 * u * u + 0.012 * Math.sin(Math.PI * u), 0.015 - b * Math.cos(Math.PI * u))); rad.push(0.0085); }
      rib.push(...spChain(pts, rad, { k: 0.008, kc: 0.006 }));
    }
  }
  rib.push(spEll(V(0, 0.13, 0.092), [0.017, 0.07, 0.011], { k: 0.012 }));
  for (const s of [-1, 1]) rib.push(...spChain([V(0.02 * s, 0.215, 0.088), V(0.09 * s, 0.226, 0.068), V(0.17 * s, 0.218, 0)], [0.009, 0.0085, 0.009], { k: 0.01 }));
  out.chest = part(rib, 0.004);
  // colonne (bas du dos) et cou
  const verts = (n, h, z, r) => [spCone(V(0, 0, z), V(0, h, z), r * 0.55, r * 0.55, { k: 0.01 }), ...Array.from({ length: n }, (_, i) => spEll(V(0, ((i + 0.5) * h) / n, z), [r, r * 0.62, r * 0.9], { k: 0.006 }))];
  out.spine = part(verts(5, 0.27, -0.035, 0.026), 0.004);
  out.neck = part(verts(3, 0.08, -0.01, 0.019), 0.0035);
  // bassin
  const pel = [spCone(V(0, 0.07, -0.055), V(0, -0.04, -0.05), 0.03, 0.012, { k: 0.02 })];
  for (const s of [-1, 1]) {
    pel.push(spEll(V(0.075 * s, 0.035, -0.005), [0.058, 0.055, 0.016], { k: 0.025 }, spBasis([0, 1, 0], [0.55 * s, 0, 1])),
      spEll(V(0.095 * s, -0.035, 0.005), [0.028, 0.026, 0.028], { k: 0.02 }),
      ...spChain([V(0.09 * s, -0.045, 0.01), V(0.05 * s, -0.078, 0.05), V(0, -0.078, 0.06)], [0.012, 0.011, 0.012], { k: 0.012 }),
      spCone(V(0.08 * s, -0.045, -0.01), V(0.065 * s, -0.1, -0.02), 0.013, 0.014, { k: 0.012 }));
  }
  out.hips = part(pel, 0.004);
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    out[`arm${k}`] = part([spEll(V(0, -0.005, -0.005), [0.024, 0.024, 0.024]), spCone(V(0, -0.02, 0), V(0, -0.27, 0), 0.0115, 0.0105, { k: 0.015 }), spEll(V(0, -0.285, 0), [0.024, 0.013, 0.015], { k: 0.012 })], 0.003);
    out[`fore${k}`] = part([spEll(V(0, 0.004, -0.012), [0.013, 0.014, 0.013]), ...[-1, 1].flatMap((q) => [spCone(V(0.011 * q, 0, -0.004), V(0.011 * q, -0.252, 0), 0.0092, 0.0072, { k: 0.012 }), spEll(V(0.011 * q, -0.255, 0), [0.012, 0.01, 0.012], { k: 0.01 })])], 0.003);
    const hd = [spEll(V(0, -0.024, 0), [0.012, 0.018, 0.022], { k: 0.01 })];
    [-0.018, -0.006, 0.006, 0.018].forEach((z, i) => { const len = [0.11, 0.122, 0.118, 0.1][i]; hd.push(...spChain([V(0, -0.04, z * 0.7), V(-s * 0.004, -0.04 - len * 0.5, z), V(-s * 0.012, -0.04 - len * 0.8, z), V(-s * 0.02, -0.04 - len, z)], [0.006, 0.0052, 0.0048, 0.0042], { k: 0.008, kc: 0.004 })); });
    hd.push(...spChain([V(0, -0.03, 0.02), V(-s * 0.01, -0.065, 0.038), V(-s * 0.016, -0.095, 0.042)], [0.0065, 0.0058, 0.005], { k: 0.008 }));
    out[`hand${k}`] = part(hd, 0.0026);
    out[`leg${k}`] = part([spEll(V(0, 0, 0), [0.024, 0.024, 0.024]), spCone(V(0, 0, 0), V(0.03 * s, -0.045, 0), 0.016, 0.016, { k: 0.012 }), spEll(V(0.045 * s, -0.035, 0), [0.02, 0.024, 0.02], { k: 0.012 }),
      spCone(V(0.03 * s, -0.05, 0), V(0, -0.42, 0.008), 0.014, 0.0125, { k: 0.02 }), spEll(V(0, -0.437, 0.002), [0.04, 0.02, 0.03], { k: 0.018 })], 0.0035);
    out[`shin${k}`] = part([spEll(V(0, -0.012, 0), [0.037, 0.014, 0.028]), spCone(V(0, -0.02, 0), V(0, -0.43, 0), 0.015, 0.011, { k: 0.018 }), spEll(V(0, -0.44, 0), [0.022, 0.012, 0.02], { k: 0.01 }),
      spCone(V(0.028 * s, -0.03, -0.008), V(0.022 * s, -0.445, -0.004), 0.0068, 0.006, { k: 0.008 }), spEll(V(0.022 * s, -0.448, -0.004), [0.009, 0.012, 0.009], { k: 0.006 })], 0.0035);
    const ft = [spEll(V(0, -0.02, 0), [0.018, 0.015, 0.02]), spEll(V(0, -0.04, -0.035), [0.02, 0.022, 0.03], { k: 0.015 }), spEll(V(0, -0.032, 0.03), [0.028, 0.016, 0.03], { k: 0.015 })];
    [-0.024, -0.012, 0, 0.012, 0.024].forEach((x) => ft.push(...spChain([V(x * 0.8, -0.035, 0.045), V(x * 1.15, -0.052, 0.112), V(x * 1.22, -0.056, 0.148)], [0.0058, 0.0052, 0.0046], { k: 0.008, kc: 0.004 })));
    out[`foot${k}`] = part(ft, 0.003);
  }
  return out;
}
function w3SpSkeleton(T, color, glow) {
  let parts = W3SP_CACHE.get('skel');
  if (!parts) { parts = w3SpSkelParts(T); W3SP_CACHE.set('skel', parts); }
  const bone = new T.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, vertexColors: true });
  const eye = new T.MeshBasicMaterial({ color });
  const rig = w3SpRig(T, (J) => {
    for (const [name, g] of Object.entries(parts)) w3SpMesh(T, g, bone, J[name], 0, 0, 0);
    if (glow > 0.02) for (const s of [-1, 1]) { const e = new T.Mesh(new T.SphereGeometry(0.0075, 10, 8), eye); e.position.set(0.03 * s, 0.087, 0.074); e.userData.eye = true; J.head.add(e); }
  });
  rig.bone = bone; rig.eye = eye;
  return rig;
}

// ---------- maillon de chaîne
function w3SpLinkGeo(T, s = 1) {
  const g = new T.TorusGeometry(0.055 * s, 0.017 * s, 8, 14);
  g.scale(1, 1.55, 1);
  return g;
}

// ================= 1. L'enchaîné
const W3SP_KNEEL = { y: 0.55, spine: [0.3, 0, 0], chest: [0.1, 0, 0], neck: [0.22, 0, 0], head: [0.38, 0, 0],
  armL: [0, -0.22, 1.66], foreL: [-0.12, 0, 0.08], handL: [0, 0, 0.2], armR: [0, 0.22, -1.66], foreR: [-0.12, 0, -0.08], handR: [0, 0, -0.2],
  legL: [0, 0, 0.05], shinL: [1.57, 0, 0], footL: [1.35, 0, 0], legR: [0, 0, -0.05], shinR: [1.57, 0, 0], footR: [1.35, 0, 0] };
const W3SP_FREE = { armL: [0.12, 0, 0.2], foreL: [-0.4, 0, 0], armR: [0.12, 0, -0.2], foreR: [-0.4, 0, 0] };
const W3SP_HALF = { y: 0.56, spine: [0.2, 0, 0], chest: [0.05, 0, 0], neck: [0.05, 0, 0], head: [-0.05, 0, 0],
  armL: [-0.15, 0, 0.18], foreL: [-0.35, 0, 0], armR: [-0.75, 0, -0.1], foreR: [-0.95, 0, 0],
  legL: [0, 0, 0.05], shinL: [1.57, 0, 0], footL: [1.35, 0, 0], legR: [-1.5, 0, -0.08], shinR: [1.5, 0, 0], footR: [0, 0, 0] };
const W3SP_STAND = { y: 1.0, spine: [-0.05, 0, 0], chest: [-0.03, 0, 0], neck: [0, 0, 0], head: [-0.14, 0, 0],
  armL: [0, 0, 0.2], foreL: [-0.25, 0, 0], handL: [0, 0, 0], armR: [0, 0, -0.2], foreR: [-0.25, 0, 0], handR: [0, 0, 0] };
const W3SP_BLAST = { ...W3SP_STAND, spine: [-0.16, 0, 0], chest: [-0.1, 0, 0], head: [-0.42, 0, 0], armL: [0.15, 0, 1.15], foreL: [-0.1, 0, 0], armR: [0.15, 0, -1.15], foreR: [-0.1, 0, 0] };
const W3SP_FALL = { y: 1.0, spine: [-0.3, 0, 0], chest: [-0.12, 0, 0], neck: [-0.1, 0, 0], head: [-0.35, 0, 0], armL: [0, 0, 2.3], foreL: [-0.35, 0, 0], armR: [0, 0, -2.3], foreR: [-0.35, 0, 0],
  legL: [-0.45, 0, 0.15], shinL: [0.8, 0, 0], legR: [0.15, 0, -0.1], shinR: [0.45, 0, 0] };

function w3SpChaines(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 3 + 11);
  // « Nouveau monde » : une autre heure (coucher, nuit bleue, aube froide)
  const SKYS = [{ top: 0x1d3156, hor: 0xf08a5a, bot: 0x5f78a8, sun: [-0.55, 0.13, -0.8], sunC: 0xffb37a, cl: 0.55, clC: 0xf4c9b4, fog: 0xc9a59a, lc: 0xffc08c, cc: 0xf7c4ae, cs: 0x56608e },
    { top: 0x050b1e, hor: 0x2c4a82, bot: 0x1a2748, sun: [0.5, 0.35, -0.75], sunC: 0xa8c4ff, cl: 0.4, clC: 0x5a6a92, fog: 0x2a3858, lc: 0xb0c8ff, cc: 0x8fa2cc, cs: 0x1c2440 },
    { top: 0x5a7ab0, hor: 0xf2d2c0, bot: 0x9fb2cc, sun: [0.7, 0.1, -0.6], sunC: 0xffe0c8, cl: 0.6, clC: 0xffffff, fog: 0xd8d0d0, lc: 0xffe6d0, cc: 0xffffff, cs: 0x8a96b0 }];
  const SKY = SKYS[cfg.seed === 1 ? 0 : cfg.seed % SKYS.length];
  const sky = w3SpSky(T, SKY);
  sc.add(sky);
  S.envTex = w3SpEnv(T, S.r, sc, SKY);
  sc.fog = new T.Fog(SKY.fog, 40, 420);
  const L = w3SpLights(T, sc, { sky: 0x9fb2d6, gnd: 0x3b3036, hemi: 0.55, sunC: SKY.lc, sunI: SKY === SKYS[1] ? 1.6 : 2.6, sun: [SKY.sun[0], 0.42, SKY.sun[2]], shadow: 9, map: S.opts.shadowSize || 1024 });
  const rim = new T.DirectionalLight(0x8fb4ff, 0.9);
  rim.position.set(6, 5, 8); sc.add(rim);
  // l'homme
  const man = w3SpYoung(T);
  w3SpCuffs(T, man);
  sc.add(man.root);
  w3SpPose(man, W3SP_KNEEL);
  man.root.updateMatrixWorld(true);
  const wp = (j, x, y, z) => man.J[j].localToWorld(new T.Vector3(x, y, z)).toArray();
  const B = { mainG: wp('foreL', 0, -0.22, 0), mainD: wp('foreR', 0, -0.22, 0), piedG: wp('shinL', 0, -0.38, -0.02), piedD: wp('shinR', 0, -0.38, -0.02), cou: wp('neck', 0, 0.03, -0.07), taille: wp('hips', 0, 0.05, -0.15) };
  const plan = w3dSpecialPlan('chaines', dur, cfg.seed, cfg.camera.seed, { b: B });
  const tl = plan.tl;
  // le sol : une plateforme de pierre suspendue dans le ciel, découpée en éclats qui s'emboîtent
  const RINGS = [0, 1.35, 2.8, 4.3, 5.9, 7.3], SECT = [4, 9, 13, 17, 21];
  const rj = (i, a) => (i === 0 || i === RINGS.length - 1 ? RINGS[i] : RINGS[i] + 0.16 * Math.sin(a * (3 + i * 2) + i * 1.3) + 0.08 * Math.sin(a * 11 + i));
  const stoneMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  const shards = [];
  const col = new T.Color();
  for (let i = 0; i < SECT.length; i++) {
    const n = SECT[i], off = rnd() * 6.28;
    const bnd = Array.from({ length: n + 1 }, (_, k) => off + (k / n) * Math.PI * 2 + (k % n ? (rnd() - 0.5) * (1.2 / n) : 0));
    bnd[n] = bnd[0] + Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a0 = bnd[k], a1 = bnd[k + 1], m = 5;
      const pts = [];
      for (let q = 0; q <= m; q++) { const a = a0 + ((a1 - a0) * q) / m; const r = rj(i + 1, a); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      if (i === 0) pts.push([0, 0]);
      else for (let q = m; q >= 0; q--) { const a = a0 + ((a1 - a0) * q) / m; const r = rj(i, a); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const gap = 0.03;
      const shp = new T.Shape(pts.map(([x, z]) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1; return new T.Vector2(x - (dx / d) * gap, z - (dz / d) * gap); }));
      const rm = Math.hypot(cx, cz);
      const depth = 0.6 + (7.3 - rm) * 0.62 + rnd() * 0.5;
      const g = new T.ExtrudeGeometry(shp, { depth, bevelEnabled: false, curveSegments: 1 });
      g.rotateX(Math.PI / 2);
      const p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const y = p.getY(v);
        if (y < -0.02) { const f = 0.55 + 0.35 * (1 + y / depth); p.setX(v, cx + (p.getX(v) - cx) * f); p.setZ(v, cz + (p.getZ(v) - cz) * f); p.setY(v, y * (0.9 + 0.2 * w3N3(p.getX(v), 0, p.getZ(v), 3))); }
      }
      g.computeVertexNormals();
      const cc = new Float32Array(p.count * 3);
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v), y = p.getY(v), z = p.getZ(v), r = Math.hypot(x, z), ny = g.attributes.normal.getY(v);
        let c;
        if (ny > 0.9 && y > -0.01) {
          const ringLine = Math.min(Math.abs(r - 2.05), Math.abs(r - 5.05), Math.abs(r - 6.9));
          const n2 = w3N3(x * 1.7, 0, z * 1.7, 5);
          c = w3Mix([0.5, 0.47, 0.44], [0.36, 0.34, 0.33], n2);
          if (ringLine < 0.05) c = c.map((u) => u * 0.45);
          const rune = Math.abs(Math.sin(Math.atan2(z, x) * 24)) < 0.06 && r > 5.1 && r < 6.8;
          if (rune) c = c.map((u) => u * 0.55);
        } else c = w3Mix([0.27, 0.23, 0.2], [0.17, 0.14, 0.13], w3N3(x * 0.8, y * 0.8, z * 0.8, 2)).map((u) => u * (0.75 + 0.25 * w3C01(1 + y / 6)));
        col.setRGB(c[0], c[1], c[2], T.SRGBColorSpace);
        cc.set([col.r, col.g, col.b], v * 3);
      }
      g.setAttribute('color', new T.BufferAttribute(cc, 3));
      g.translate(-cx, 0, -cz);
      const mesh = new T.Mesh(g, stoneMat);
      mesh.position.set(cx, 0, cz);
      mesh.castShadow = mesh.receiveShadow = true;
      sc.add(mesh);
      const rad = rm > 0.01 ? [cx / rm, cz / rm] : [1, 0];
      const ax = new T.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      shards.push({ mesh, x: cx, z: cz, rad, vr: i === 0 ? 5 + rnd() * 3 : 6 + rnd() * 9, vy: i === 0 ? 0.5 + rnd() : 1.5 + rnd() * 5, kf: i === 0 ? 1.2 + rnd() * 0.15 : rnd() < 0.5 ? 0.72 + rnd() * 0.12 : 1.15 + rnd() * 0.2, ax, w: 0.4 + rnd() * 2.2 });
    }
  }
  // fissures qui brûlent sous le sol avant l'explosion
  const glowMat = new T.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const glow = new T.Mesh(new T.CircleGeometry(7.2, 48), glowMat);
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.1;
  sc.add(glow);
  // poteaux de pierre avec un anneau de fer : les chaînes de l'ancre y restent accrochées
  const linkGeo = w3SpLinkGeo(T);
  const iron = new T.MeshStandardMaterial({ color: 0x52535a, metalness: 0.92, roughness: 0.3 });
  const pillarMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const pillars = plan.chains.map((c) => {
    const grp = new T.Group();
    const bx = Math.sin(c.a) * (W3D_PILLAR_R + 0.42), bz = Math.cos(c.a) * (W3D_PILLAR_R + 0.42);
    grp.position.set(bx, 0, bz);
    const h = Math.max(c.A[1] + 0.8, 3.4 + rnd() * 1.6);
    const pg = w3Merge(T, [[w3At(new T.BoxGeometry(0.95, 0.3, 0.95), 0, 0.15, 0), w3Stone(0x6b6259, 1)], [w3At(new T.CylinderGeometry(0.3, 0.36, h, 10), 0, h / 2 + 0.1, 0), w3Stone(0x7a7066, 2)],
      [w3At(new T.BoxGeometry(0.82, 0.24, 0.82), 0, h + 0.2, 0), w3Stone(0x6b6259, 3)]]);
    const pm = new T.Mesh(pg, pillarMat);
    pm.castShadow = pm.receiveShadow = true;
    grp.add(pm);
    const ring = new T.Mesh(new T.TorusGeometry(0.1, 0.025, 8, 16), iron);
    ring.position.set(c.A[0] - bx, c.A[1], c.A[2] - bz);
    ring.lookAt(new T.Vector3(0, c.A[1], 0).sub(grp.position).add(ring.position));
    grp.add(ring);
    sc.add(grp);
    return { grp, bx, bz, rad: [Math.sin(c.a), Math.cos(c.a)], h };
  });
  // les chaînes : maillons sur la chaînette, moitié côté poteau (accrochée au poteau) et moitié côté corps
  const pitch = 0.14, up = new T.Vector3(0, 1, 0);
  const qa = new T.Quaternion(), qb = new T.Quaternion(), qt = new T.Quaternion(), M = new T.Matrix4(), V = new T.Vector3(), SC = new T.Vector3(1, 1, 1), tw = new T.Quaternion();
  const linkQ = (dir, k) => { const q = new T.Quaternion().setFromUnitVectors(up, dir.clone().normalize()); return q.multiply(tw.setFromAxisAngle(up, (k % 2) * Math.PI / 2 + 0.3)); };
  const chains = plan.chains.map((c, ci) => {
    const P = pillars[ci];
    const A = new T.Vector3(...c.A), Bv = new T.Vector3(...c.B);
    const n = Math.max(8, Math.round(A.distanceTo(Bv) / pitch)), kb = Math.max(2, Math.min(n - 2, Math.round(c.f * n)));
    const at = (s) => A.clone().lerp(Bv, s).add(new T.Vector3(0, -Math.sin(Math.PI * s) * c.sag, 0));
    const hor = new T.Vector3(A.x - Bv.x, 0, A.z - Bv.z).normalize();
    const out = new T.Vector3(P.rad[0], 0, P.rad[1]);
    const links = [];
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n, p = at(s), d = at(Math.min(1, s + 0.01)).sub(at(Math.max(0, s - 0.01)));
      const q0 = linkQ(d, k);
      let hp, hq;
      if (k < kb) {  // côté poteau : pend de l'anneau, le surplus se couche au sol vers l'extérieur
        const y = A.y - (k + 0.5) * pitch;
        if (y > 0.05) { hp = new T.Vector3(A.x, y, A.z); hq = linkQ(new T.Vector3(0, -1, 0), k); } else { hp = new T.Vector3(A.x + out.x * (0.05 - y), 0.05, A.z + out.z * (0.05 - y)); hq = linkQ(out, k); }
      } else {  // côté corps : tombe au sol en ligne depuis la menotte
        const j = n - 1 - k;
        hp = new T.Vector3(Bv.x + hor.x * (j + 0.5) * pitch * 0.92, 0.045, Bv.z + hor.z * (j + 0.5) * pitch * 0.92);
        hq = linkQ(hor, k);
      }
      links.push({ p, q0, hp, hq, k });
    }
    const anc = new T.InstancedMesh(linkGeo, iron, kb), body = new T.InstancedMesh(linkGeo, iron, n - kb);
    anc.castShadow = body.castShadow = true;
    anc.frustumCulled = body.frustumCulled = false;
    P.grp.add(anc); sc.add(body);
    return { c, links, kb, n, anc, body, P };
  });
  // étincelles à chaque chaîne qui casse, braises et poussière à l'explosion
  const sp = [];
  for (const c of plan.chains) for (let k = 0; k < 46; k++) {
    const a = rnd() * 6.28, e = rnd() * 1.4 - 0.3, v = 2 + rnd() * 5;
    sp.push({ p: c.P, v: [Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v + 1, Math.sin(a) * Math.cos(e) * v], t: c.tb + rnd() * 0.05, life: 0.3 + rnd() * 0.5, size: 0.005 + rnd() * 0.005, c: rnd() < 0.3 ? 0xffd890 : 0xff8a2a, k: 5 });
  }
  for (let k = 0; k < 700; k++) {
    const a = rnd() * 6.28, r = rnd() * 7, v = 3 + rnd() * 12;
    sp.push({ p: [Math.cos(a) * r, 0, Math.sin(a) * r], v: [Math.cos(a) * v * 0.7, 2 + rnd() * 10, Math.sin(a) * v * 0.7], t: tl.blast + rnd() * 0.25, life: 0.8 + rnd() * 2.2, size: 0.008 + rnd() * 0.014, c: [0xff7a2a, 0xffb040, 0xff4a1a, 0xffe0a0][k % 4], k: 4, g: 3 });
  }
  const sparks = w3SpSparks(T, sp);
  sc.add(sparks);
  // nuages : la mer de nuages sous la plateforme et tout le long de la chute
  const cl = [];
  const depth = w3dFall(dur - tl.blast + 1) + 120;
  for (let y = -14; y > -depth; y -= 3.2) for (let k = 0; k < 3; k++) {
    const a = rnd() * 6.28, r = 9 + rnd() * 70;
    cl.push({ x: Math.cos(a) * r, y: y - rnd() * 3, z: Math.sin(a) * r, s: 10 + rnd() * 26 });
  }
  for (let k = 0; k < 80; k++) { const a = rnd() * 6.28, r = 60 + rnd() * 500; cl.push({ x: Math.cos(a) * r, y: -40 - rnd() * 60, z: Math.sin(a) * r, s: 60 + rnd() * 140 }); }
  sc.add(w3SpClouds(T, cl, SKY.cc, SKY.cs, 0.6));
  // oiseaux qui passent à côté pendant la chute
  const birds = w3SpBirds(T, plan.birds.reduce((s, b) => s + b.n * 2, 0));
  sc.add(birds.grp);
  const flock = [];
  for (const b of plan.birds) for (let k = 0; k < b.n * 2; k++) flock.push({ ...b, dx: (rnd() - 0.5) * 7, dy: (rnd() - 0.5) * 3, dz: (k % 3 === 0 ? 1.2 : -1.5) - rnd() * 4, sp: 7 + rnd() * 4, ph: rnd() * 6.28 });
  const tmpQ = new T.Quaternion(), ax = new T.Vector3();
  return {
    plan,
    update(t, kick, cam) {
      const drop = w3dChainDrop(plan, t), sb = t - tl.blast;
      sky.position.copy(cam.position);
      sky.material.uniforms.uT.value = t;
      sparks.material.uniforms.uT.value = t;
      // l'homme
      let P;
      if (t < tl.rise) {
        P = { ...W3SP_KNEEL };
        for (const ch of plan.chains) {
          const w = w3SpSnap(t - ch.tb);
          if (ch.at === 'mainG') { P.armL = W3SP_KNEEL.armL.map((v, i) => v + (W3SP_FREE.armL[i] - v) * w); P.foreL = W3SP_KNEEL.foreL.map((v, i) => v + (W3SP_FREE.foreL[i] - v) * w); }
          if (ch.at === 'mainD') { P.armR = W3SP_KNEEL.armR.map((v, i) => v + (W3SP_FREE.armR[i] - v) * w); P.foreR = W3SP_KNEEL.foreR.map((v, i) => v + (W3SP_FREE.foreR[i] - v) * w); }
          const jolt = t > ch.tb ? Math.exp(-(t - ch.tb) * 6) * Math.sin((t - ch.tb) * 18) * 0.12 : 0;
          P.head = [P.head[0] - jolt, P.head[1] + jolt * 0.5, 0];
          P.spine = [P.spine[0] - jolt * 0.4, 0, 0];
        }
        P.spine = [P.spine[0] + Math.sin(t * 1.7) * 0.025, 0, 0];
      } else {
        const free = { ...W3SP_KNEEL, ...W3SP_FREE };
        if (t < tl.half) P = w3SpMix(free, W3SP_HALF, w3SpEase((t - tl.rise) / (tl.half - tl.rise)));
        else if (t < tl.stand) P = w3SpMix(W3SP_HALF, W3SP_STAND, w3SpEase((t - tl.half) / (tl.stand - tl.half)));
        else if (t < tl.blast) P = w3SpMix(W3SP_STAND, W3SP_BLAST, w3SpOut((t - tl.stand) / (tl.blast - tl.stand)));
        else {
          P = w3SpMix(W3SP_BLAST, W3SP_FALL, w3SpEase(sb / 1.2));
          const fl = Math.sin(t * 5.3) * 0.15;
          P.armL = [P.armL[0] + fl, 0, P.armL[2]]; P.armR = [P.armR[0] - fl, 0, P.armR[2]];
          P.rx = -Math.max(0, sb) * 0.28; P.rz = Math.sin(sb * 0.6) * 0.15;
        }
      }
      P.y -= drop;
      w3SpPose(man, P);
      // les éclats du sol
      const crack = w3SpC01((t - tl.crack) / (tl.blast - tl.crack));
      glowMat.opacity = t < tl.blast ? crack * (0.7 + 0.3 * Math.sin(t * 30)) : 0;
      glowMat.color.setRGB(3 + crack * 6, 0.9 + crack * 1.4, 0.2);
      for (const s of shards) {
        if (sb <= 0) {
          const sh = crack * 0.015 * Math.sin(t * 47 + s.x * 3);
          s.mesh.position.set(s.x, sh, s.z); s.mesh.quaternion.identity();
          continue;
        }
        const h = s.vr * (1 - Math.exp(-0.7 * sb)) / 0.7;
        s.mesh.position.set(s.x + s.rad[0] * h, s.vy * sb * Math.exp(-0.8 * sb) - w3dFall(sb) * s.kf, s.z + s.rad[1] * h);
        s.mesh.quaternion.setFromAxisAngle(s.ax, s.w * sb);
      }
      for (const p of pillars) {
        if (sb <= 0) { p.grp.position.set(p.bx, 0, p.bz); p.grp.quaternion.identity(); continue; }
        const h = 2.2 * (1 - Math.exp(-1.2 * sb)) / 1.2;
        p.grp.position.set(p.bx + p.rad[0] * h, 1.5 * sb * Math.exp(-0.8 * sb) - w3dFall(sb) * 0.97, p.bz + p.rad[1] * h);
        ax.set(p.rad[1], 0, -p.rad[0]);
        p.grp.quaternion.setFromAxisAngle(ax, Math.min(1.6, 0.5 * sb + 0.35 * sb * sb));
      }
      // les chaînes
      for (const ch of chains) {
        const s = t - ch.c.tb;
        const sw = s > 0 ? Math.min(1.25, 1 - Math.exp(-3 * s) * Math.cos(6.5 * s)) : 0, fall = s > 0 ? Math.min(1, (s / 0.45) ** 2) : 0;
        const bounce = s > 0.45 ? 0.05 * Math.exp(-(s - 0.45) * 7) * Math.abs(Math.sin((s - 0.45) * 22)) : 0;
        for (const L of ch.links) {
          const anc = L.k < ch.kb, w = anc ? sw : fall;
          V.copy(L.p).lerp(L.hp, w);
          if (!anc) V.y += bounce;
          qt.copy(L.q0).slerp(L.hq, Math.min(1, w));
          if (anc) { V.x -= ch.P.bx; V.z -= ch.P.bz; ch.anc.setMatrixAt(L.k, M.compose(V, qt, SC)); } else {
            if (sb > 0) {
              const r = Math.hypot(V.x, V.z) || 1, h = 3 * (1 - Math.exp(-1.2 * sb)) / 1.2;
              V.x += (V.x / r) * h; V.z += (V.z / r) * h; V.y += 2.5 * sb * Math.exp(-0.8 * sb) - w3dFall(sb) * (0.95 + (L.k % 7) * 0.012);
              qt.multiply(tmpQ.setFromAxisAngle(up, sb * 2));
            }
            ch.body.setMatrixAt(L.k - ch.kb, M.compose(V, qt, SC));
          }
        }
        ch.anc.instanceMatrix.needsUpdate = true; ch.body.instanceMatrix.needsUpdate = true;
      }
      // oiseaux : ils plongent un peu moins vite que lui, ils remontent le long du cadre
      let bi = 0;
      for (const f of flock) {
        const s = t - f.t;
        const yb = 1.2 + f.y + f.dy - w3dChainDrop(plan, f.t) - (drop - w3dChainDrop(plan, f.t)) * 0.8;
        birds.set(bi++, Math.abs(s) < 4 ? [f.dx + f.side * f.sp * s, yb, f.dz] : null, f.side > 0 ? Math.PI / 2 : -Math.PI / 2, t * 11 + f.ph, -0.5);
      }
      birds.done();
      L.follow(0, Math.min(0, -drop), 0);
      const flash = sb > 0 && sb < 1.2 ? Math.exp(-sb * 3.5) * 1.4 : plan.chains.reduce((m, c) => Math.max(m, t > c.tb && t < c.tb + 0.25 ? (1 - (t - c.tb) / 0.25) * 0.35 : 0), 0);
      const shake = (sb > 0 && sb < 1.5 ? Math.exp(-sb * 2.2) * 0.35 : 0) + plan.chains.reduce((m, c) => Math.max(m, t > c.tb && t < c.tb + 0.4 ? (1 - (t - c.tb) / 0.4) * 0.07 : 0), 0) + crack * 0.02;
      return { flash, shake };
    },
  };
}
// oiseaux : corps + deux ailes qui battent (silhouettes sombres)
function w3SpBirds(T, n) {
  const mat = new T.MeshStandardMaterial({ color: 0x17171b, roughness: 0.8, side: T.DoubleSide });
  const body = new T.CapsuleGeometry(0.06, 0.25, 3, 6); body.rotateX(Math.PI / 2);
  const wing = (s) => { const sh = new T.Shape([new T.Vector2(0, 0.08), new T.Vector2(0.28 * s, 0.03), new T.Vector2(0.55 * s, -0.08), new T.Vector2(0.24 * s, -0.06), new T.Vector2(0, -0.08)]); const g = new T.ShapeGeometry(sh); g.rotateX(Math.PI / 2); return g; };
  const grp = new T.Group();
  const B = new T.InstancedMesh(body, mat, n), WL = new T.InstancedMesh(wing(1), mat, n), WR = new T.InstancedMesh(wing(-1), mat, n);
  for (const m of [B, WL, WR]) { m.frustumCulled = false; grp.add(m); }
  const M = new T.Matrix4(), W = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s = new T.Vector3(1, 1, 1), Z = new T.Matrix4().makeScale(0, 0, 0);
  return {
    grp,
    set(i, p, yaw, ph, pitch = 0, sc = 1) {
      if (!p) { B.setMatrixAt(i, Z); WL.setMatrixAt(i, Z); WR.setMatrixAt(i, Z); return; }
      e.set(pitch * 0.15, yaw, 0, 'YXZ'); q.setFromEuler(e);
      M.compose(v.set(...p), q, s.set(sc, sc, sc));
      B.setMatrixAt(i, M);
      const f = Math.sin(ph) * 0.9;
      WL.setMatrixAt(i, W.multiplyMatrices(M, new T.Matrix4().makeRotationZ(f)));
      WR.setMatrixAt(i, W.multiplyMatrices(M, new T.Matrix4().makeRotationZ(-f)));
    },
    done() { for (const m of [B, WL, WR]) m.instanceMatrix.needsUpdate = true; },
  };
}

// ---------- sol qui reçoit un motif calculé dans le shader (fonction GLSL « w3spGround(vec3 p, inout vec3 c) »)
function w3SpGroundMat(T, glsl, uniforms = {}, o = {}) {
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: o.rough ?? 0.95 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `varying vec3 vSpW;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vSpW;\n${Object.keys(uniforms).map((k) => `uniform ${typeof uniforms[k].value === 'number' ? 'float' : uniforms[k].value.isColor ? 'vec3' : uniforms[k].value.isVector2 ? 'vec2' : 'vec3'} ${k};`).join('\n')}
${W3_NOISE_GLSL}
${glsl}
${sh.fragmentShader}`.replace('#include <color_fragment>', '#include <color_fragment>\n{ vec3 gc = diffuseColor.rgb; vec3 ge = vec3(0.0); w3spGround(vSpW, gc, ge); diffuseColor.rgb = gc; vSpE = ge; }')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vSpE;')
      .replace('void main() {', 'vec3 vSpE;\nvoid main() {');
  };
  return mat;
}
// texture d'aile de papillon : nervures et bord sombres, points blancs (teintée par la couleur de chaque papillon)
function w3SpWingTex(T) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
  const gr = g.createRadialGradient(0, 64, 10, 0, 64, 130);
  gr.addColorStop(0, '#5a5a5a'); gr.addColorStop(0.25, '#fff'); gr.addColorStop(0.78, '#e8e8e8'); gr.addColorStop(0.9, '#111'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 2.2;
  for (let k = 0; k < 7; k++) { const a = -1.2 + k * 0.4; g.beginPath(); g.moveTo(0, 64); g.quadraticCurveTo(50 * Math.cos(a), 64 + 50 * Math.sin(a), 128 * Math.cos(a), 64 + 128 * Math.sin(a)); g.stroke(); }
  g.fillStyle = '#fff';
  for (let k = 0; k < 9; k++) { const a = -1.1 + k * 0.28; g.beginPath(); g.arc(104 * Math.cos(a), 64 + 104 * Math.sin(a), 3.2, 0, 6.3); g.fill(); }
  const tx = new T.CanvasTexture(cv);
  tx.colorSpace = T.SRGBColorSpace;
  return tx;
}
function w3SpButterflies(T, n) {
  const tex = w3SpWingTex(T);
  const mat = new T.MeshStandardMaterial({ map: tex, side: T.DoubleSide, roughness: 0.6, transparent: false, alphaTest: 0.5 });
  const wing = (s) => {
    const pts = [[0, 0.025], [0.04, 0.075], [0.095, 0.072], [0.112, 0.03], [0.075, -0.005], [0.085, -0.045], [0.05, -0.072], [0.018, -0.05], [0, -0.02]];
    const g = new T.ShapeGeometry(new T.Shape(pts.map(([x, y]) => new T.Vector2(x * s, y))));
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, Math.abs(p.getX(i)) / 0.12, (p.getY(i) + 0.08) / 0.16);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const body = new T.CapsuleGeometry(0.008, 0.07, 3, 6); body.rotateX(Math.PI / 2);
  const grp = new T.Group();
  const B = new T.InstancedMesh(body, new T.MeshStandardMaterial({ color: 0x15120f, roughness: 0.7 }), n), WL = new T.InstancedMesh(wing(1), mat, n), WR = new T.InstancedMesh(wing(-1), mat, n);
  for (const m of [B, WL, WR]) { m.frustumCulled = false; grp.add(m); }
  const M = new T.Matrix4(), W = new T.Matrix4(), R = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s = new T.Vector3(), Z = new T.Matrix4().makeScale(0, 0, 0), c = new T.Color();
  return {
    grp,
    color(i, hex) { c.set(hex); WL.setColorAt(i, c); WR.setColorAt(i, c); },
    set(i, p, yaw, flap, pitch, sc) {
      if (!p) { B.setMatrixAt(i, Z); WL.setMatrixAt(i, Z); WR.setMatrixAt(i, Z); return; }
      e.set(pitch, yaw, 0, 'YXZ'); q.setFromEuler(e);
      M.compose(v.set(...p), q, s.set(sc, sc, sc));
      B.setMatrixAt(i, M);
      WL.setMatrixAt(i, W.multiplyMatrices(M, R.makeRotationZ(flap)));
      WR.setMatrixAt(i, W.multiplyMatrices(M, R.makeRotationZ(-flap)));
    },
    done() { for (const m of [B, WL, WR]) m.instanceMatrix.needsUpdate = true; if (WL.instanceColor) WL.instanceColor.needsUpdate = WR.instanceColor.needsUpdate = true; },
  };
}
// pétales : des milliers de petites lamelles calculées dans le shader (vol, tournoiement, chute, posées au sol)
function w3SpPetals(T, list) {
  const pg = new T.CircleGeometry(0.026, 9);
  pg.scale(1, 1.45, 1);
  const pp = pg.attributes.position;
  for (let i = 0; i < pp.count; i++) pp.setZ(i, (pp.getX(i) ** 2 + pp.getY(i) ** 2 * 0.3) * 9);
  const g = new T.InstancedBufferGeometry();
  g.index = pg.index; g.setAttribute('position', pp);
  const n = list.length, P0 = new Float32Array(n * 3), V = new Float32Array(n * 3), TB = new Float32Array(n), SD = new Float32Array(n), C = new Float32Array(n * 3);
  const c = new T.Color();
  list.forEach((o, i) => { P0.set(o.p, i * 3); V.set(o.v, i * 3); TB[i] = o.t; SD[i] = o.sd; c.set(o.c); C.set([c.r, c.g, c.b], i * 3); });
  g.setAttribute('aP0', new T.InstancedBufferAttribute(P0, 3)); g.setAttribute('aV', new T.InstancedBufferAttribute(V, 3)); g.setAttribute('aTb', new T.InstancedBufferAttribute(TB, 1));
  g.setAttribute('aSd', new T.InstancedBufferAttribute(SD, 1)); g.setAttribute('aCol', new T.InstancedBufferAttribute(C, 3));
  g.instanceCount = n;
  const mat = new T.ShaderMaterial({ side: T.DoubleSide, fog: true, uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uT: { value: 0 }, uL: { value: new T.Vector3(0.15, 0.5, -1).normalize() } }]),
    vertexShader: `attribute vec3 aP0, aV, aCol; attribute float aTb, aSd; uniform float uT; uniform vec3 uL; varying vec3 vC; varying float vL;
#include <fog_pars_vertex>
mat3 rotA(vec3 a, float t){ float c = cos(t), s = sin(t), k = 1.0 - c; return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
void main(){
  float s = uT - aTb;
  vC = aCol; vL = 1.0;
  if (s < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float dr = 1.7;
  vec3 p = aP0 + aV * (1.0 - exp(-dr * s)) / dr;
  float m = min(s, 1.2);
  p.y -= 0.5 * s; p.x += sin(s * 1.9 + aSd * 6.28) * 0.4 * m; p.z += cos(s * 1.6 + aSd * 9.1) * 0.4 * m;
  float land = (aP0.y + aV.y / dr) / 0.5 + 0.3;
  float ss = min(s, land);
  vec3 ax = normalize(vec3(sin(aSd * 13.0), cos(aSd * 7.0) + 0.2, sin(aSd * 3.0 + 1.0)));
  mat3 R = rotA(ax, ss * (5.0 + aSd * 6.0) + aSd * 30.0);
  if (p.y < 0.03) { p.y = 0.03; R = rotA(vec3(1.0, 0.0, 0.0), 1.5708) * rotA(vec3(0.0, 0.0, 1.0), aSd * 40.0); }
  vec3 wp = p + R * position;
  vL = 0.5 + 0.7 * abs(dot(R * vec3(0.0, 0.0, 1.0), uL));
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `varying vec3 vC; varying float vL;
#include <common>
#include <fog_pars_fragment>
void main(){ gl_FragColor = vec4(vC * vL, 1.0);
#include <fog_fragment>
}` });
  const m = new T.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

// ================= 2. Champ de fleurs
function w3SpFleurs(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 5 + 3);
  const plan = w3dSpecialPlan('fleurs', dur, cfg.seed, cfg.camera.seed);
  const SKYS = [{ top: 0x34599a, hor: 0xffbf86, bot: 0xf0b888, sun: [0.12, 0.09, -1], sunC: 0xffb866, cl: 0.45, clC: 0xffdcc0, fog: 0xf0c39c, lc: 0xffc488 },
    { top: 0x2f6fd0, hor: 0xcfe4f6, bot: 0xcfe4f6, sun: [0.4, 0.55, -0.7], sunC: 0xfff2dc, cl: 0.4, clC: 0xffffff, fog: 0xcfe0ee, lc: 0xfff0dc },
    { top: 0x6a6ab8, hor: 0xffc2d6, bot: 0xf4c0d0, sun: [-0.3, 0.12, -1], sunC: 0xffc8e0, cl: 0.55, clC: 0xfff0f6, fog: 0xf2c8d6, lc: 0xffd4e4 }];
  const SKY = SKYS[cfg.seed === 1 ? 0 : cfg.seed % SKYS.length];
  const sky = w3SpSky(T, SKY);
  sc.add(sky);
  S.envTex = w3SpEnv(T, S.r, sc, SKY);
  sc.fog = new T.Fog(SKY.fog, 25, 240);
  const L = w3SpLights(T, sc, { sky: 0xbcd0ff, gnd: 0x4c5a2a, hemi: 0.75, sunC: SKY.lc, sunI: 2.4, sun: [SKY.sun[0], 0.35, SKY.sun[2]], shadow: 6, map: 1024 });
  L.sun.castShadow = false;
  const zA = 12, zB = -plan.L - 60;
  const ground = new T.Mesh(new T.PlaneGeometry(700, zA - zB + 600), w3SpGroundMat(T, `void w3spGround(vec3 p, inout vec3 c, inout vec3 e){
    vec2 q = p.xz; float n = w3vn(q * 0.12) * 0.6 + w3vn(q * 0.55) * 0.4;
    vec3 g = mix(vec3(0.05, 0.13, 0.03), vec3(0.13, 0.24, 0.05), n);
    float far = smoothstep(14.0, 40.0, abs(p.x));
    g *= 0.8 + 0.4 * w3vn(q * 4.0);
    g = mix(g, vec3(0.62, 0.05, 0.08), step(0.72, w3vn(q * 7.0)) * far);
    g = mix(g, vec3(0.8, 0.75, 0.78), step(0.76, w3vn(q * 6.3 + 7.0)) * far);
    g = mix(g, vec3(0.85, 0.55, 0.05), step(0.8, w3vn(q * 6.6 + 3.0)) * far);
    g = mix(g, vec3(0.35, 0.2, 0.6), step(0.82, w3vn(q * 7.3 + 11.0)) * far);
    c = g; }`));
  ground.rotation.x = -Math.PI / 2; ground.position.z = (zA + zB) / 2; ground.receiveShadow = true;
  sc.add(ground);
  // collines au loin et quelques arbres
  const hillMat = new T.MeshStandardMaterial({ color: 0x3f5a2a, roughness: 1 });
  for (let k = 0; k < 26; k++) {
    const a = rnd() * 6.28, r = 170 + rnd() * 160, s = 40 + rnd() * 70;
    const h = new T.Mesh(new T.SphereGeometry(1, 16, 8), hillMat);
    h.scale.set(s, s * (0.18 + rnd() * 0.2), s * 0.8); h.position.set(Math.cos(a) * r, -s * 0.05, plan.keys[0].v[2] - plan.L * 0.5 + Math.sin(a) * r);
    sc.add(h);
  }
  const treeMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const tg = [w3TreeGeo(T, 'chene', 1), w3TreeGeo(T, 'cerisier', 2), w3TreeGeo(T, 'bouleau', 3)];
  for (let k = 0; k < 40; k++) {
    const side = rnd() < 0.5 ? -1 : 1, x = side * (26 + rnd() * 60), z = zA - rnd() * (zA - zB);
    const m = new T.Mesh(tg[k % 3], treeMat); m.position.set(x, 0, z); m.rotation.y = rnd() * 6.28; m.scale.setScalar(1.2 + rnd() * 1.2);
    sc.add(m);
  }
  // les fleurs
  const TYPES = [['coquelicot', [0xd81e2a, 0xe8352e, 0xc4141f], 3], ['marguerite', [0xffffff, 0xfff6ea], 2.5], ['tulipe', [0xf25a8a, 0xf2c23a, 0xe8304a, 0xff8ab0], 2], ['lavande', [0x8a6ad8, 0x7a5ac8], 1.5], ['rose', [0xd0183c, 0xf4a0b8, 0xffd0dc], 1]];
  const wsum = TYPES.reduce((s, t) => s + t[2], 0);
  const len = zA - zB;
  const dNear = Math.min(4.5, 9000 / (8 * len)), dFar = Math.min(1.2, 5500 / (32 * len));
  const fl = [];
  const addF = (x, z, near) => {
    let r = rnd() * wsum, ti = 0;
    while (r > TYPES[ti][2]) { r -= TYPES[ti][2]; ti++; }
    const s = 0.5 + rnd() * 0.32;
    fl.push({ x, z, s, ti, c: TYPES[ti][1][Math.floor(rnd() * TYPES[ti][1].length)], ry: rnd() * 6.28, near, tb: Infinity, hy: s * 1.0 });
  };
  for (let k = 0, n = Math.round(dNear * 8 * len); k < n; k++) addF((rnd() * 2 - 1) * 4, zA - rnd() * len, true);
  for (let k = 0, n = Math.round(dFar * 32 * len); k < n; k++) { const x = (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 16); addF(x, zA - rnd() * len, false); }
  // qui éclate quand : la caméra passe au ras, ou l'onde
  const grid = new Map(), key = (i, j) => `${i},${j}`;
  fl.forEach((f, i) => { const k = key(Math.floor(f.x), Math.floor(f.z)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  for (let t = -1; t <= dur; t += 1 / 24) {
    const c = w3dSpecialCam(plan, t);
    if (c.y > 2.3) continue;
    for (let i = Math.floor(c.x) - 2; i <= Math.floor(c.x) + 2; i++) for (let j = Math.floor(c.z) - 2; j <= Math.floor(c.z) + 2; j++) for (const fi of grid.get(key(i, j)) || []) {
      const f = fl[fi];
      if (f.tb < Infinity) continue;
      if (Math.hypot(f.x - c.x, f.hy - c.y, f.z - c.z) < 1.85) { f.tb = t - 0.04 - rnd() * 0.06; f.cam = [c.lx - c.x, c.ly - c.y, c.lz - c.z]; }
    }
  }
  const W = plan.wave;
  for (const f of fl) { const d = Math.hypot(f.x - W.x, f.z - W.z); if (d < 75) { const tw = W.t + d / W.v + rnd() * 0.2; if (tw < f.tb) { f.tb = tw; f.cam = null; f.wd = d; } } }
  const stemGeo = w3Stem(T);
  const fmat = () => { const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: T.DoubleSide }); m.userData = { wind: 0.09, windBase: 0.1, inst: true }; w3Fx(m, 'aucun', S.U); return m; };
  const stemMat = fmat();
  const stems = new T.InstancedMesh(stemGeo, stemMat, fl.length);
  const heads = TYPES.map(([type]) => ({ geo: w3FlowerHead(T, type), list: [] }));
  fl.forEach((f, i) => { f.i = i; f.hi = heads[f.ti].list.length; heads[f.ti].list.push(f); });
  const M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s3 = new T.Vector3(), col = new T.Color(), Z = new T.Matrix4().makeScale(0, 0, 0);
  const base = (f, k = 1) => { e.set((rnd() - 0.5) * 0.12, f.ry, (rnd() - 0.5) * 0.12); q.setFromEuler(e); return M.compose(v.set(f.x, 0, f.z), q, s3.set(f.s * k, f.s * k, f.s * k)); };
  fl.forEach((f) => { stems.setMatrixAt(f.i, base(f)); f.m = M.clone(); });
  const hm = heads.map((h) => {
    const m = new T.InstancedMesh(h.geo, fmat(), Math.max(1, h.list.length));
    h.list.forEach((f) => { m.setMatrixAt(f.hi, f.m); m.setColorAt(f.hi, col.set(f.c)); });
    m.count = h.list.length;
    sc.add(m);
    return m;
  });
  sc.add(stems);
  // pétales et papillons
  const pet = [];
  for (const f of fl) {
    if (f.tb === Infinity) continue;
    const n = f.near ? 6 : 3;
    const hc = [f.x, f.hy, f.z];
    for (let k = 0; k < n && pet.length < 60000; k++) {
      const a = rnd() * 6.28, sp = 1 + rnd() * 2.6;
      let vx = Math.cos(a) * sp, vy = 1.2 + rnd() * 2.6, vz = Math.sin(a) * sp;
      if (f.cam) { const l = Math.hypot(...f.cam) || 1; vx += (f.cam[0] / l) * 2.2; vz += (f.cam[2] / l) * 2.2; vy += 0.6; } else { const d = f.wd || 1; vx += ((f.x - W.x) / d) * 2.5; vz += ((f.z - W.z) / d) * 2.5; vy += 1.2; }
      pet.push({ p: hc, v: [vx, vy, vz], t: f.tb, sd: rnd(), c: f.c });
    }
  }
  const petals = w3SpPetals(T, pet);
  sc.add(petals);
  const burst = fl.filter((f) => f.tb < Infinity).sort((a, b) => a.tb - b.tb);
  const NB = 170;
  const bf = w3SpButterflies(T, NB);
  sc.add(bf.grp);
  const BCOL = [0x2f7fff, 0xff8a1a, 0xffd21a, 0xf4f4f4, 0xff6ab0, 0x42e0ff, 0xb070ff];
  const flies = [];
  for (let k = 0; k < NB; k++) {
    const pre = k < 26;
    const f = pre ? null : burst[Math.floor(rnd() * burst.length)];
    const c0 = w3dSpecialCam(plan, 0);
    const o = f ? [f.x, f.hy + 0.04, f.z] : [c0.x + (rnd() - 0.5) * 8, 0.6 + rnd() * 1.5, c0.z - 2 - rnd() * 12];
    const t0 = f ? f.tb + 0.05 + rnd() * 0.2 : -2 - rnd() * 3;
    const a = rnd() * 6.28, el = 0.12 + rnd() * 0.6;
    flies.push({ o, t0, dir: [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)], sp: 1.8 + rnd() * 2.6, wa: 0.25 + rnd() * 0.5, wf: 1.4 + rnd() * 1.8, ph: rnd() * 6.28, sc: 2.6 + rnd() * 1.4 });
    bf.color(k, BCOL[k % BCOL.length]);
  }
  const state = new Int8Array(fl.length);
  return {
    plan,
    update(t, kick, cam) {
      sky.position.copy(cam.position);
      sky.material.uniforms.uT.value = t;
      petals.material.uniforms.uT.value = t;
      // fleurs qui éclatent : un petit gonflement puis plus rien (la tige reste)
      const dirty = new Set();
      for (const f of fl) {
        const s = t - f.tb, st = s < 0 ? 0 : s < 0.09 ? 1 : 2;
        if (st === state[f.i] && st !== 1) continue;
        state[f.i] = st;
        const m = hm[f.ti];
        if (st === 0) { m.setMatrixAt(f.hi, f.m); stems.setMatrixAt(f.i, f.m); }
        else if (st === 2) { m.setMatrixAt(f.hi, Z); stems.setMatrixAt(f.i, Z); }
        else { const k = 1 + s * 3.5; M.copy(f.m); M.scale(s3.set(k, k, k)); m.setMatrixAt(f.hi, M); M.copy(f.m); M.scale(s3.set(1, 1 - s * 8, 1)); stems.setMatrixAt(f.i, M); }
        dirty.add(m); dirty.add(stems);
      }
      for (const m of dirty) m.instanceMatrix.needsUpdate = true;
      // papillons
      flies.forEach((b, i) => {
        const s = t - b.t0;
        if (s < 0) { bf.set(i, b.o, b.ph, 0.5 + 0.35 * Math.sin(t * 2.2 + b.ph), 0, b.sc); return; }
        const d = b.sp * (s - 0.25 * (1 - Math.exp(-4 * s)));
        const px = -b.dir[2], pz = b.dir[0], w = Math.sin(s * b.wf + b.ph) * b.wa;
        const p = [b.o[0] + b.dir[0] * d + px * w, b.o[1] + b.dir[1] * d * 0.6 + 0.5 * (1 - Math.exp(-3 * s)) + Math.sin(s * b.wf * 1.3) * 0.25, b.o[2] + b.dir[2] * d + pz * w];
        bf.set(i, p, Math.atan2(b.dir[0], b.dir[2]) + Math.cos(s * b.wf + b.ph) * 0.4, 0.25 + Math.sin(s * 23 + b.ph) * 1.05, -0.3, b.sc);
      });
      bf.done();
      L.follow(cam.position.x, 0, cam.position.z - 6);
      const wv = t - plan.wave.t;
      return { flash: wv > 0 && wv < 0.8 ? (1 - wv / 0.8) * 0.25 : 0, shake: wv > 0 && wv < 1 ? (1 - wv) * 0.06 : 0 };
    },
  };
}

// ================= 3. Prison géante
function w3SpPrison(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 7 + 1);
  const plan = w3dSpecialPlan('prison', dur, cfg.seed, cfg.camera.seed);
  const P = W3D_PRISON, W = P.W, H = P.H, TI = P.tier, WK = P.walk;
  const zA = 34, zB = -plan.len - 10;
  sc.background = new T.Color(0x24333a);
  sc.fog = new T.Fog(0x24333a, 4, 95);
  const SKY = { top: 0x0d1820, hor: 0x1b2a32, bot: 0x050708, sun: [0.2, 1, 0.1], sunC: 0x8fb8d0 };
  S.envTex = w3SpEnv(T, S.r, sc, SKY);
  const L = w3SpLights(T, sc, { sky: 0x9ab8c8, gnd: 0x2a2622, hemi: 1.3, sunC: 0xbcd8ff, sunI: 3.2, sun: [0.25, 1, 0.18], shadow: 24, map: S.opts.shadowSize || 1024 });
  const fill = new T.DirectionalLight(0xffc890, 0.8);
  fill.position.set(-0.6, 0.3, 1); sc.add(fill);
  const nT = Math.floor(H / TI);
  const BL = 36;
  const conc = (hex, sd) => w3Stone(hex, sd, 6);  // béton (assombri en bas, taché)
  const sMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  // le bâtiment, par blocs (chaque bloc est caché quand il est hors du cadre)
  for (let z0 = zA; z0 > zB; z0 -= BL) {
    const parts = [], zc = z0 - BL / 2;
    const box = (x, y, z, w, h, d, c) => parts.push([w3At(new T.BoxGeometry(w, h, d), x, y, z), c]);
    box(0, -0.25, zc, 2 * W + 8, 0.5, BL, conc(0x55595a, 1));
    box(0, H + 0.6, zc, 2 * W + 8, 1.2, BL, conc(0x3a3e40, 2));
    for (const s of [-1, 1]) {
      box(s * (W + 3.4), H / 2, zc, 0.4, H, BL, conc(0x62676a, 3));
      for (let i = 1; i < nT; i++) {
        const y = i * TI;
        box(s * (W - WK + (WK + 3.2) / 2), y - 0.18, zc, WK + 3.2, 0.36, BL, conc(0x6e7375, 4));
        box(s * (W - WK + 0.05), y + 1.05, zc, 0.07, 0.07, BL, 0x2a2c2e);
        box(s * (W - WK + 0.05), y + 0.55, zc, 0.05, 0.05, BL, 0x2a2c2e);
        for (let z = z0 - 0.9; z > z0 - BL; z -= 1.8) box(s * (W - WK + 0.05), y + 0.53, z, 0.06, 1.06, 0.06, 0x2a2c2e);
      }
      for (let i = 0; i < nT; i++) {
        const y = i * TI;
        box(s * W, y + TI - 0.42, zc, 0.3, 0.5, BL, conc(0x585d60, 5));
        for (let z = z0; z > z0 - BL; z -= 3.6) box(s * (W + 1.6), y + TI / 2, z, 3.2, TI, 0.28, conc(0x5a5f66, 6));
      }
    }
    for (let z = z0 - 6; z > z0 - BL; z -= 12) box(0, H, z, 3, 0.1, 5, 0x9fc8e8);
    const m = new T.Mesh(w3Merge(T, parts), sMat);
    m.castShadow = m.receiveShadow = true;
    sc.add(m);
  }
  // barreaux des cellules (fins, nombreux) et grilles en travers du hall (épaisses, avec la fente)
  const barMat = new T.MeshStandardMaterial({ color: 0x3b3e42, metalness: 0.85, roughness: 0.4 });
  const cell = [];
  for (const s of [-1, 1]) for (let i = 0; i < nT; i++) for (let z = zA; z > zB; z -= 0.45) if (Math.abs(((z - zA) % 3.6 + 3.6) % 3.6) > 0.3) cell.push([s * W, i * TI + (TI - 0.7) / 2, z, TI - 0.7]);
  const barGeo = new T.CylinderGeometry(0.035, 0.035, 1, 6);
  const cb = new T.InstancedMesh(barGeo, barMat, cell.length);
  const M = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), s3 = new T.Vector3(), col = new T.Color();
  cell.forEach(([x, y, z, h], i) => cb.setMatrixAt(i, M.compose(v.set(x, y, z), q.identity(), s3.set(1, h, 1))));
  cb.receiveShadow = true;
  sc.add(cb);
  const gb = [], gparts = [];
  const lim = W - WK;
  for (const g of plan.gates) {
    for (let x = -lim + 0.3; x < lim; x += 0.55) if (Math.abs(x - g.gx) > g.gw) gb.push([x, g.z]);
    for (const y of g.bands) gparts.push([w3At(new T.BoxGeometry(2 * lim, 0.22, 0.14), 0, y, g.z), 0x2c2f33]);
    gparts.push([w3At(new T.BoxGeometry(0.5, H, 0.5), -lim, H / 2, g.z), 0x2c2f33], [w3At(new T.BoxGeometry(0.5, H, 0.5), lim, H / 2, g.z), 0x2c2f33]);
    for (const sx of [-1, 1]) gparts.push([w3At(new T.BoxGeometry(0.16, H, 0.16), g.gx + sx * (g.gw + 0.05), H / 2, g.z), 0x5a3a22]);
  }
  const gbm = new T.InstancedMesh(new T.CylinderGeometry(0.06, 0.06, H, 7), barMat, Math.max(1, gb.length));
  gb.forEach(([x, z], i) => gbm.setMatrixAt(i, M.compose(v.set(x, H / 2, z), q.identity(), s3.set(1, 1, 1))));
  gbm.castShadow = gbm.receiveShadow = true;
  sc.add(gbm);
  // poutres d'acier
  for (const b of plan.beams) {
    gparts.push([w3At(new T.BoxGeometry(2 * W + 6, 0.08, 0.45), 0, b.y + 0.3, b.z), 0x3a3530], [w3At(new T.BoxGeometry(2 * W + 6, 0.08, 0.45), 0, b.y - 0.3, b.z), 0x3a3530], [w3At(new T.BoxGeometry(2 * W + 6, 0.6, 0.06), 0, b.y, b.z), 0x332e2a]);
  }
  const gm = new T.Mesh(w3Merge(T, gparts), new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.5 }));
  gm.castShadow = gm.receiveShadow = true;
  sc.add(gm);
  // les chaînes qui pendent : se balancent un peu (dans le shader)
  const LS = 2.4, pitch = 0.14 * LS;
  const lk = [];
  for (const c of plan.chains) for (let y = H - pitch / 2, k = 0; y > c.y0; y -= pitch, k++) lk.push([c.x, y, c.z, k]);
  const chainMat = new T.MeshStandardMaterial({ color: 0x45464b, metalness: 0.9, roughness: 0.35 });
  const uSw = { uT: S.U.uT, uH: { value: H } };
  chainMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uSw);
    sh.vertexShader = `uniform float uT, uH;\n${sh.vertexShader}`.replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
{ float hang = max(0.0, uH - mvPosition.y); float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.37;
  mvPosition.x += sin(uT * 0.7 + ph) * hang * 0.006; mvPosition.z += cos(uT * 0.55 + ph * 1.3) * hang * 0.004; }
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`);
  };
  const ch = new T.InstancedMesh(w3SpLinkGeo(T, LS), chainMat, Math.max(1, lk.length));
  const up = new T.Vector3(0, 1, 0);
  lk.forEach(([x, y, z, k], i) => { q.setFromAxisAngle(up, (k % 2) * Math.PI / 2 + x); ch.setMatrixAt(i, M.compose(v.set(x, y, z), q, s3.set(1, 1, 1))); });
  ch.castShadow = true;
  sc.add(ch);
  // lumières : cellules allumées, lampes des coursives (certaines rouges qui clignotent sur les kicks), puits de lumière
  const lit = [], lamps = [], alarm = [];
  for (const s of [-1, 1]) for (let i = 0; i < nT; i++) for (let z = zA - 1.8; z > zB; z -= 3.6) if (rnd() < 0.16) lit.push([s * (W + 3.15), i * TI + 2.6, z, rnd() < 0.7 ? 0xffb070 : 0x9fd8ff]);
  for (const s of [-1, 1]) for (let i = 1; i < nT; i++) for (let z = zA - rnd() * 9; z > zB; z -= 7 + rnd() * 6) (rnd() < 0.12 ? alarm : lamps).push([s * (W - WK + 0.1), i * TI + 1.25, z]);
  const glow = (list, mat, size) => {
    const m = new T.InstancedMesh(new T.BoxGeometry(size[0], size[1], size[2]), mat, Math.max(1, list.length));
    list.forEach((o, i) => { m.setMatrixAt(i, M.compose(v.set(o[0], o[1], o[2]), q.identity(), s3.set(1, 1, 1))); if (o[3] != null) m.setColorAt(i, col.set(o[3]).multiplyScalar(3)); });
    sc.add(m);
    return m;
  };
  glow(lit, new T.MeshBasicMaterial({ color: 0xffffff }), [0.1, 0.5, 1.4]);
  const lampMat = new T.MeshBasicMaterial({ color: new T.Color(0xffd8a0).multiplyScalar(3) });
  const alarmMat = new T.MeshBasicMaterial({ color: 0xff2020 });
  glow(lamps, lampMat, [0.18, 0.18, 0.18]);
  glow(alarm, alarmMat, [0.22, 0.22, 0.22]);
  const shaftMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { uT: S.U.uT, uK: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
    fragmentShader: `uniform float uT, uK; varying vec2 vUv; varying vec3 vW;
${W3_NOISE_GLSL}
void main(){ float n = w3vn(vec2(vW.x * 0.4 + uT * 0.15, vW.y * 0.08 - uT * 0.1)) * 0.6 + 0.4;
  float a = pow(vUv.y, 1.6) * 0.12 * n * (0.85 + uK * 0.4) * (1.0 - abs(vUv.x - 0.5) * 1.6);
  gl_FragColor = vec4(vec3(0.55, 0.75, 0.95) * a, 1.0); }` });
  const shaftGeo = new T.CylinderGeometry(1.3, 4.2, H - 1, 20, 1, true);
  for (let z = zA - 6; z > zB; z -= 12) { const m = new T.Mesh(shaftGeo, shaftMat); m.position.set(0, H / 2, z); m.rotation.z = (rnd() - 0.5) * 0.25; sc.add(m); }
  // projecteurs qui balaient le hall
  const beamMat = shaftMat.clone();
  beamMat.uniforms = { uT: S.U.uT, uK: { value: 0 } };
  const beams = plan.lights.map((o) => {
    const g = new T.Group(); g.position.set(o.x > 0 ? lim : -lim, H - 3, o.z);
    const m = new T.Mesh(new T.CylinderGeometry(0.3, 5.5, 44, 18, 1, true), beamMat); m.position.y = -22; g.add(m);
    sc.add(g);
    return { g, o };
  });
  // poussière dans l'air
  const dust = [];
  for (let z = zA; z > zB; z -= 0.12) { const [px, py] = w3dPrisonAt(plan, z); dust.push({ p: [px + (rnd() - 0.5) * 18, py + (rnd() - 0.5) * 14, z], v: [0, 0, 0], t: -1, life: 1e6, size: 0.003 + rnd() * 0.004, c: 0x9fb8c8, k: 0.4, g: 0 }); }
  const dp = w3SpSparks(T, dust);
  sc.add(dp);
  return {
    plan,
    update(t, kick, cam) {
      dp.material.uniforms.uT.value = 0;
      shaftMat.uniforms.uK.value = kick; beamMat.uniforms.uK.value = kick;
      alarmMat.color.setRGB(0.6 + kick * 9 + (Math.sin(t * 6) > 0.6 ? 3 : 0), 0.06, 0.04);
      for (const b of beams) { b.g.rotation.set(Math.sin(t * 0.5 + b.o.ph) * 0.6, 0, (b.o.x > 0 ? 1 : -1) * (0.55 + Math.sin(t * 0.37 + b.o.ph) * 0.35)); }
      L.follow(cam.position.x, cam.position.y - 6, cam.position.z - 14);
      return { flash: 0, shake: 0 };
    },
  };
}

// ================= 4. Le squelette
function w3SpSquelette(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 11 + 7);
  const plan = w3dSpecialPlan('squelette', dur, cfg.seed, cfg.camera.seed);
  const SKYS = [{ top: 0x2b3038, hor: 0xc08a5c, bot: 0x6a5a4c, sun: [-0.35, 0.12, -1], sunC: 0xffa860, cl: 0.75, clC: 0x8a8580, fog: 0x7b6c5e, lc: 0xffb070 },
    { top: 0x14181c, hor: 0x4e5a52, bot: 0x2a2e2a, sun: [0.3, 0.2, -1], sunC: 0xc8ffd0, cl: 0.9, clC: 0x3e4640, fog: 0x3c443e, lc: 0xd0ffd8 },
    { top: 0x3a2a3a, hor: 0xd8665a, bot: 0x5a3a3a, sun: [-0.2, 0.06, -1], sunC: 0xff7a50, cl: 0.7, clC: 0x7a5050, fog: 0x7a4a44, lc: 0xff9a70 }];
  const SKY = SKYS[cfg.seed === 1 ? 0 : cfg.seed % SKYS.length];
  const sky = w3SpSky(T, SKY);
  sc.add(sky);
  S.envTex = w3SpEnv(T, S.r, sc, SKY);
  sc.fog = new T.Fog(SKY.fog, 12, 110);
  const L = w3SpLights(T, sc, { sky: 0xb0b8c8, gnd: 0x3a3026, hemi: 0.55, sunC: SKY.lc, sunI: 2.5, sun: [SKY.sun[0], 0.35, SKY.sun[2]], shadow: 9, map: S.opts.shadowSize || 1024 });
  const zEnd = w3dSkelAt(plan, dur + 1).z;
  const zA = 30, zB = zEnd - 70;
  const LIFE = W3D_LIFE, B = plan.burst;
  const uni = { uZs: { value: 0 }, uA: { value: plan.A }, uK: { value: plan.k }, uPh: { value: plan.ph }, uB: { value: new T.Vector3(B.x, B.z, 0) }, uE: { value: new T.Color(0x9cff6a) } };
  const gmat = w3SpGroundMat(T, `void w3spGround(vec3 p, inout vec3 c, inout vec3 e){
    vec2 q = p.xz; float n = w3vn(q * 0.18) * 0.5 + w3vn(q * 0.9) * 0.3 + w3vn(q * 3.7) * 0.2;
    vec3 dead = mix(vec3(0.11, 0.095, 0.085), vec3(0.2, 0.17, 0.14), n);
    dead = mix(dead, vec3(0.05, 0.045, 0.04), smoothstep(0.62, 0.7, w3vn(q * 0.5 + 9.0)) * 0.7);
    float xc = uA * sin(uK * p.z + uPh);
    float behind = p.z - uZs;
    float en = w3vn(q * 0.9 + 4.0) * 0.6 + w3vn(q * 2.6) * 0.4;
    float w = min(${LIFE.max.toFixed(2)}, ${LIFE.w0.toFixed(2)} + max(behind, 0.0) * ${LIFE.grow.toFixed(2)}) + (en - 0.5) * 1.8;
    float tr = behind > 0.0 ? smoothstep(w, w - 1.3, abs(p.x - xc)) * smoothstep(0.0, 0.8, behind) : 0.0;
    float br = smoothstep(uB.z + (en - 0.5) * 2.5, uB.z - 2.2 + (en - 0.5) * 2.5, distance(q, uB.xy));
    float life = max(tr, br);
    vec3 alive = mix(vec3(0.06, 0.16, 0.035), vec3(0.16, 0.3, 0.06), n);
    alive = mix(alive, vec3(0.3, 0.36, 0.08), smoothstep(0.7, 0.8, w3vn(q * 2.1)) * 0.6);
    c = mix(dead, alive, life);
    float edge = life * (1.0 - life) * 4.0;
    e = uE * edge * 0.07;
  }`, uni);
  const gw = 140, gl = zA - zB;
  const ggeo = new T.PlaneGeometry(gw, gl, 140, Math.min(800, Math.ceil(gl / 1.2)));
  ggeo.rotateX(-Math.PI / 2);
  const hgt = (x, z) => w3dSkelGround(plan, x, z);  // même sol que celui que la caméra évite
  const gp = ggeo.attributes.position;
  for (let i = 0; i < gp.count; i++) { const x = gp.getX(i), z = gp.getZ(i) + (zA + zB) / 2; gp.setY(i, hgt(x, z)); }
  ggeo.computeVertexNormals();
  const ground = new T.Mesh(ggeo, gmat);
  ground.position.z = (zA + zB) / 2; ground.receiveShadow = true;
  sc.add(ground);
  // les tas d'os : crânes, os longs, côtes
  const deadMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  let pile = W3SP_CACHE.get('pile');
  if (!pile) {  // crâne et os sculptés, en plus simple (il y en a des centaines)
    const paint = (c, p, x, y, z) => { c.setRGB(0.86, 0.82, 0.73).multiplyScalar(0.88 + 0.16 * spNoise3(x * 25, y * 25, z * 25)); };
    pile = {
      skull: w3SpSculpt(T, [spEll([0, 0.12, -0.01], [0.075, 0.09, 0.088], { k: 0.03 }), spEll([0, 0.06, 0.035], [0.058, 0.06, 0.058], { k: 0.03 }), spEll([0, 0.022, 0.05], [0.042, 0.024, 0.04], { k: 0.02 }),
        ...[-1, 1].map((s) => spEll([0.03 * s, 0.088, 0.082], [0.022, 0.024, 0.024], { sub: true, k: 0.01 })), spEll([0, 0.055, 0.093], [0.01, 0.015, 0.016], { sub: true, k: 0.008 })], 0.0065, paint, null, 0.025),
      bone: w3SpSculpt(T, [spCone([-0.18, 0, 0], [0.18, 0, 0], 0.017, 0.017), ...[-1, 1].flatMap((s) => [spEll([0.2 * s, 0, 0.018], [0.03, 0.026, 0.026], { k: 0.02 }), spEll([0.2 * s, 0, -0.018], [0.03, 0.026, 0.026], { k: 0.02 })])], 0.0065, paint, null, 0.02),
    };
    W3SP_CACHE.set('pile', pile);
  }
  const skullG = pile.skull, boneG = pile.bone;
  const ribG = (() => { const g = new T.TorusGeometry(0.16, 0.012, 4, 10, Math.PI * 0.9); return w3Merge(T, [[g, 0xcfc5ad]]); })();
  const items = [[], [], []];
  const len = zA - zB;
  const nPiles = Math.min(260, Math.round(len * 2.2));
  for (let k = 0; k < nPiles; k++) {
    const z = zA - rnd() * len, xc = w3dSkelPathX(plan, z);
    const onPath = rnd() < 0.35;
    const x = onPath ? xc + (rnd() - 0.5) * 1.6 : xc + (rnd() < 0.5 ? -1 : 1) * (1 + rnd() * 26);
    const R = onPath ? 0.5 + rnd() * 0.5 : 0.6 + rnd() * 1.6, n = Math.round(R * R * (onPath ? 14 : 22));
    for (let j = 0; j < n; j++) {
      const a = rnd() * 6.28, r = Math.sqrt(rnd()) * R, bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r;
      const y = hgt(bx, bz) + (1 - (r / R) ** 2) * R * (onPath ? 0.25 : 0.6) * rnd();
      const kind = rnd() < 0.24 ? 0 : rnd() < 0.75 ? 1 : 2;
      items[kind].push({ x: bx, y, z: bz, rx: rnd() * 6.28, ry: rnd() * 6.28, rz: rnd() * 6.28, s: 0.8 + rnd() * 0.5 });
    }
  }
  const M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s3 = new T.Vector3(), col = new T.Color();
  const bones = [skullG, boneG, ribG].map((g, k) => {
    const list = items[k];
    const m = new T.InstancedMesh(g, deadMat, Math.max(1, list.length));
    list.forEach((o, i) => { e.set(k === 0 ? (rnd() - 0.5) * 0.8 : o.rx, o.ry, k === 0 ? (rnd() - 0.5) * 0.8 : o.rz); q.setFromEuler(e); m.setMatrixAt(i, M.compose(v.set(o.x, o.y, o.z), q, s3.set(o.s, o.s, o.s))); m.setColorAt(i, col.setRGB(1, 1, 1)); o.tl = w3dSkelLife(plan, o.x, o.z); o.st = -1; });
    m.castShadow = m.receiveShadow = true;
    sc.add(m);
    return { m, list };
  });
  const camPts = [];
  for (let t = -0.5; t <= dur + 0.5; t += 0.1) camPts.push(w3dSpecialCam(plan, t));
  const clear = (x, z, r, hmax) => camPts.every((c) => c.y > hmax || Math.hypot(c.x - x, c.z - z) > r);
  // arbres morts au loin
  const treeMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const deadT = w3TreeGeo(T, 'mort', 1);
  for (let k = 0; k < 50; k++) { const z = zA - rnd() * len, x = w3dSkelPathX(plan, z) + (rnd() < 0.5 ? -1 : 1) * (9 + rnd() * 45); if (!clear(x, z, 3, 8)) continue; const m = new T.Mesh(deadT, treeMat); m.position.set(x, hgt(x, z), z); m.rotation.y = rnd() * 6.28; m.scale.setScalar(0.8 + rnd() * 0.8); m.castShadow = true; sc.add(m); }
  // la vie qui repousse : herbe, fleurs, jeunes arbres (chacun pousse à l'instant où sa place reprend vie)
  const grow = [];
  const addG = (x, z, kind) => { const tl = w3dSkelLife(plan, x, z); if (tl < dur + 1) grow.push({ x, z, y: hgt(x, z), kind, tl, s: kind ? 0.7 + rnd() * 0.5 : 0.32 + rnd() * 0.3, ry: rnd() * 6.28, c: null }); };
  const zs0 = w3dSkelAt(plan, -plan.pre).z;
  for (let k = 0, n = Math.min(9000, Math.round((zs0 - zEnd) * 160)); k < n; k++) {
    const z = zs0 - rnd() * (zs0 - zEnd), x = w3dSkelPathX(plan, z) + (rnd() * 2 - 1) * LIFE.max;
    addG(x, z, rnd() < 0.8 ? 0 : 1);
  }
  for (let k = 0; k < 2600; k++) { const a = rnd() * 6.28, r = Math.sqrt(rnd()) * B.max; addG(B.x + Math.cos(a) * r, B.z + Math.sin(a) * r, rnd() < 0.78 ? 0 : 1); }
  const FT = [['coquelicot', [0xd8202a, 0xe8352e]], ['marguerite', [0xffffff]], ['lavande', [0x8a6ad8]], ['tulipe', [0xf2c23a, 0xf25a8a]]];
  const gm = (wind) => { const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: T.DoubleSide }); m.userData = { wind, windBase: 0.1, inst: true }; w3Fx(m, 'aucun', S.U); return m; };
  const grassMat = gm(0.12), flMat = gm(0.09);
  const grassL = grow.filter((g) => g.kind === 0), flL = grow.filter((g) => g.kind === 1);
  flL.forEach((f) => { f.ti = Math.floor(rnd() * FT.length); f.c = FT[f.ti][1][Math.floor(rnd() * FT[f.ti][1].length)]; });
  const grass = new T.InstancedMesh(w3Grass(T, 3), grassMat, Math.max(1, grassL.length));
  grass.receiveShadow = true;
  const stems = new T.InstancedMesh(w3Stem(T), flMat, Math.max(1, flL.length));
  const fh = FT.map(([type]) => { const list = flL.filter((f) => FT[f.ti][0] === type); const m = new T.InstancedMesh(w3FlowerHead(T, type), flMat, Math.max(1, list.length)); list.forEach((f, i) => { f.hi = i; m.setColorAt(i, col.set(f.c)); }); m.count = list.length; sc.add(m); return m; });
  sc.add(grass, stems);
  const saplings = [];
  const tgs = [w3TreeGeo(T, 'chene', 2), w3TreeGeo(T, 'cerisier', 1), w3TreeGeo(T, 'bouleau', 4)];
  for (let z = zs0 - 3; z > zEnd; z -= 3 + rnd() * 5) {
    const side = rnd() < 0.5 ? -1 : 1, x = w3dSkelPathX(plan, z) + side * (2.8 + rnd() * 2.6), tl = w3dSkelLife(plan, x, z);
    if (tl > dur + 1 || !clear(x, z, 3.2, 7)) continue;
    const m = new T.Mesh(tgs[saplings.length % 3], treeMat); m.position.set(x, hgt(x, z), z); m.rotation.y = rnd() * 6.28; m.castShadow = true; sc.add(m);
    saplings.push({ m, tl, s: 0.45 + rnd() * 0.35 });
  }
  // le squelette
  const sk = w3SpSkeleton(T, new T.Color(cfg.skel.color), cfg.skel.glow);
  sc.add(sk.root);
  // poussière de vie sous ses pas
  const motes = [];
  for (let t = -plan.pre; t < dur + 1; t += 0.33) {
    const p = w3dSkelAt(plan, t);
    for (let k = 0; k < 9; k++) motes.push({ p: [p.x + (rnd() - 0.5) * 0.6, hgt(p.x, p.z) + 0.05, p.z + (rnd() - 0.5) * 0.6], v: [(rnd() - 0.5) * 0.6, 0.5 + rnd() * 1.2, (rnd() - 0.5) * 0.6], t: t + rnd() * 0.2, life: 1.2 + rnd() * 1.4, size: 0.005 + rnd() * 0.005, c: rnd() < 0.5 ? 0xb8ff7a : 0xffe08a, k: 2.5, g: -0.6 });
  }
  for (let k = 0; k < 500; k++) { const a = rnd() * 6.28, sp = 2 + rnd() * 6; motes.push({ p: [B.x, 0.2, B.z], v: [Math.cos(a) * sp, 0.5 + rnd() * 2.5, Math.sin(a) * sp], t: B.t + rnd() * 0.3, life: 1.5 + rnd() * 2, size: 0.007 + rnd() * 0.008, c: rnd() < 0.5 ? 0xb8ff7a : 0xffe08a, k: 3, g: -0.4 }); }
  const mp = w3SpSparks(T, motes);
  sc.add(mp);
  const Z = new T.Matrix4().makeScale(0, 0, 0);
  const growK = (s, d = 0.9) => (s <= 0 ? 0 : w3SpBack(s / d));
  const setSkel = (c) => {
    const cc = new T.Color(c.color);
    sk.bone.color.copy(cc);
    sk.bone.emissive.copy(cc).multiplyScalar(c.glow * 0.12);
    sk.eye.color.copy(cc).lerp(new T.Color(0x8cff5a), 0.65).multiplyScalar(0.5 + c.glow * 5);
    uni.uE.value.copy(cc).lerp(new T.Color(0x9cff6a), 0.6);
  };
  setSkel(cfg.skel);
  return {
    plan,
    setSkel,
    update(t, kick, cam) {
      sky.position.copy(cam.position);
      sky.material.uniforms.uT.value = t;
      mp.material.uniforms.uT.value = t;
      const w = w3dSkelAt(plan, t);
      uni.uZs.value = w.z;
      uni.uB.value.z = w3dLifeR(plan, t);
      // la marche
      const ph = (w.dist / W3D_SKEL_STRIDE) * Math.PI * 2;
      const P = { y: 0.985 + 0.025 * Math.cos(2 * ph) + hgt(w.x, w.z), x: w.x, z: w.z, ry: Math.PI + w.head, rz: Math.sin(ph) * 0.03, spine: [0.06, Math.sin(ph) * 0.08, 0], chest: [0.02, Math.sin(ph) * 0.05, 0], neck: [0, 0, 0], head: [-0.05 + Math.sin(2 * ph) * 0.03, -Math.sin(ph) * 0.06, 0] };
      for (const [k, o] of [['L', 0], ['R', Math.PI]]) {
        const a = ph + o, th = -0.45 * Math.sin(a), kn = 0.08 + 0.85 * Math.max(0, Math.cos(a)) ** 1.5;
        P[`leg${k}`] = [th, 0, 0]; P[`shin${k}`] = [kn, 0, 0]; P[`foot${k}`] = [-(th + kn) * 0.9, 0, 0];
        P[`arm${k}`] = [0.38 * Math.sin(a), 0, (k === 'L' ? 1 : -1) * 0.12]; P[`fore${k}`] = [-0.3 - 0.25 * Math.max(0, Math.sin(a)), 0, 0];
      }
      if (w.act > 0) {  // il lève la main droite : la vie jaillit
        const A = w3SpEase(w.act);
        P.armR = P.armR.map((x, i) => x + ([-0.35, 0, -2.55][i] - x) * A); P.foreR = P.foreR.map((x, i) => x + ([-0.15, 0, 0][i] - x) * A);
        P.head = P.head.map((x, i) => x + ([-0.38, 0.15, 0][i] - x) * A); P.spine = P.spine.map((x, i) => x + ([-0.1, 0, 0][i] - x) * A);
      }
      w3SpPose(sk, P);
      // la vie qui pousse
      let gi = 0;
      for (const g of grassL) { const k = growK(t - g.tl) * g.s; grass.setMatrixAt(gi++, k > 0.01 ? M.compose(v.set(g.x, g.y, g.z), q.setFromAxisAngle(s3.set(0, 1, 0), g.ry), s3.set(k, k, k)) : Z); }
      grass.instanceMatrix.needsUpdate = true;
      flL.forEach((f, i) => {
        const k = growK(t - f.tl - 0.3, 1.1) * f.s * 0.6;
        const m = k > 0.01 ? M.compose(v.set(f.x, f.y, f.z), q.setFromAxisAngle(s3.set(0, 1, 0), f.ry), s3.set(k, k, k)) : Z;
        stems.setMatrixAt(i, m); fh[f.ti].setMatrixAt(f.hi, m);
      });
      stems.instanceMatrix.needsUpdate = true;
      for (const m of fh) m.instanceMatrix.needsUpdate = true;
      for (const s of saplings) { const k = growK(t - s.tl - 0.4, 3.2) * s.s; s.m.visible = k > 0.01; s.m.scale.setScalar(Math.max(0.001, k)); }
      for (const b of bones) {  // les os rattrapés par la vie prennent de la mousse
        let dirty = false;
        b.list.forEach((o, i) => {
          const st = t < o.tl ? 0 : Math.min(10, Math.floor((t - o.tl) * 6));
          if (st === o.st) return;
          o.st = st; dirty = true;
          const k = st / 10;
          b.m.setColorAt(i, col.setRGB(1 - 0.3 * k, 1 - 0.1 * k, 1 - 0.4 * k));
        });
        if (dirty) b.m.instanceColor.needsUpdate = true;
      }
      L.follow(w.x, 0, w.z);
      const bt = t - plan.burst.t;
      return { flash: bt > 0 && bt < 0.7 ? (1 - bt / 0.7) * 0.3 : 0, shake: bt > 0 && bt < 0.8 ? (1 - bt / 0.8) * 0.08 : 0 };
    },
  };
}

// ================= 5. Le naufrage
// bruit stable même loin de l'origine (le hachage sin() habituel fait des pavés à grande distance)
const W3SP_NV = `float w3nh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float w3nv(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(w3nh(i), w3nh(i + vec2(1.0, 0.0)), f.x), mix(w3nh(i + vec2(0.0, 1.0)), w3nh(i + vec2(1.0, 1.0)), f.x), f.y); }`;
// coque en deux moitiés (cassure dentelée au milieu) : sections le long de z, profil de la proue à la poupe
const W3SP_SHIP_COL = { hull: 0x3b2616, low: 0x3a1a12, band: 0x9a7a3a, deck: 0x6b4a2c, sail: 0xe6dac0, mast: 0x4a3020, rope: 0x2a1e14 };
function w3SpHullW(z) { const B = W3D_SHIP.B / 2; return z < -2 ? B * Math.max(0.03, 1 - ((-2 - z) / 6.05) ** 1.8) : z > 4 ? B * (1 - 0.25 * ((z - 4) / 4) ** 2) : B; }
function w3SpDeckY(z) { return 2.0 + 0.6 * (z / 8) ** 2 + (z > 5 ? (0.6 * (z - 5)) / 3 : 0); }
function w3SpKeelY(z) { return -1.6 * (1 - (z / 8.6) ** 4); }
function w3SpBreakZ(v) { return 0.25 * Math.sin(v * 7.3 + 1) + 0.18 * Math.sin(v * 13.1); }
function w3SpHullGeo(T, half) {
  const NR = 22, NS = 30, pos = [], col = [], idx = [], c = new T.Color();
  const ring = (z, v) => { const th = Math.abs(v) * Math.PI / 2, w = w3SpHullW(z), yd = w3SpDeckY(z) + 0.55, yk = w3SpKeelY(z); return [Math.sign(v) * w * Math.cos(th) ** 0.45, yd + (yk - yd) * (1 - Math.cos(th)), z]; };
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= NR; j++) {
    const v = -1 + (2 * j) / NR, zb = w3SpBreakZ(v), s = i / NS;
    const z = half < 0 ? -8 + (zb + 8) * s : zb + (8 - zb) * s;
    const p = ring(z, v);
    pos.push(...p);
    const y = p[1];
    if (y < 0.35) c.set(W3SP_SHIP_COL.low); else if (y > 1.25 && y < 1.5) c.set(W3SP_SHIP_COL.band); else c.set(W3SP_SHIP_COL.hull);
    c.multiplyScalar(0.8 + 0.3 * spNoise3(z * 0.5, Math.floor(y * 4) * 3.1, 0) + (Math.abs((y * 4) % 1) < 0.08 ? -0.25 : 0));
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  if (half > 0) {  // le tableau arrière (poupe plate)
    const c0 = pos.length / 3; const z = 8;
    pos.push(0, w3SpDeckY(z), z); col.push(0.2, 0.13, 0.08);
    const base = NS * (NR + 1);
    for (let j = 0; j < NR; j++) idx.push(c0, base + j, base + j + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function w3SpDeckGeo(T, half) {
  const NX = 8, NS = 24, pos = [], col = [], idx = [], c = new T.Color();
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= NX; j++) {
    const v = -1 + (2 * j) / NX, zb = w3SpBreakZ(v), s = i / NS;
    const z = half < 0 ? -7.7 + (zb + 7.7) * s : zb + (7.9 - zb) * s;
    const w = w3SpHullW(z) * 0.97;
    pos.push(v * w, w3SpDeckY(z), z);
    c.set(W3SP_SHIP_COL.deck).multiplyScalar(0.75 + 0.35 * spNoise3(Math.floor(v * w * 3.3) * 5.1, z * 0.3, 1));
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NX; j++) { const a = i * (NX + 1) + j, b = a + NX + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// un cylindre entre deux points
function w3SpRod(T, a, b, r, mat) {
  const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const m = new T.Mesh(new T.CylinderGeometry(r, r, L, 6, 1), mat);
  m.position.copy(A).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  return m;
}
// voile carrée gonflée par le vent (vers -z), qui claque dans la tempête (uniform uFl)
function w3SpSailGeo(T, w, h) {
  const g = new T.PlaneGeometry(w, h, 12, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (w / 2), v = p.getY(i) / (h / 2); p.setZ(i, -0.9 * (1 - u * u) * (1 - 0.6 * v * v) - 0.25 * (1 - u * u)); }
  g.computeVertexNormals();
  return g;
}
function w3SpSailMat(T, U, fl) {
  const m = new T.MeshStandardMaterial({ color: W3SP_SHIP_COL.sail, roughness: 0.92, side: T.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uT; sh.uniforms.uFl = fl;
    sh.vertexShader = `uniform float uT; uniform float uFl;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.z += uFl * (sin(position.x * 1.7 + uT * 7.0) * 0.5 + sin(position.y * 2.3 - uT * 9.0) * 0.35) * 0.18;`);
  };
  return m;
}
function w3SpShip(T, U) {
  const C = W3SP_SHIP_COL;
  const wood = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: T.DoubleSide });
  const mastM = new T.MeshStandardMaterial({ color: C.mast, roughness: 0.8 });
  const ropeM = new T.MeshStandardMaterial({ color: C.rope, roughness: 0.9 });
  const fl = { value: 0 };
  const sailM = w3SpSailMat(T, U, fl);
  const root = new T.Group(), bow = new T.Group(), stern = new T.Group();
  root.add(bow, stern);
  for (const [g, s] of [[bow, -1], [stern, 1]]) {
    const hull = new T.Mesh(w3SpHullGeo(T, s), wood); hull.castShadow = true; hull.receiveShadow = true;
    const deck = new T.Mesh(w3SpDeckGeo(T, s), wood); deck.receiveShadow = true;
    g.add(hull, deck);
  }
  // la cabine de la poupe, fenêtres allumées, la lanterne
  const cab = new T.Mesh(new T.BoxGeometry(3.2, 1.4, 2.2), new T.MeshStandardMaterial({ color: 0x4b3220, roughness: 0.8 }));
  cab.position.set(0, w3SpDeckY(6.4) + 0.7, 6.4); cab.castShadow = true; stern.add(cab);
  const winM = new T.MeshStandardMaterial({ color: 0x2a1a08, emissive: 0xffa040, emissiveIntensity: 1.6 });
  for (const x of [-0.9, 0, 0.9]) { const wdw = new T.Mesh(new T.BoxGeometry(0.42, 0.34, 0.05), winM); wdw.position.set(x, w3SpDeckY(6.4) + 0.75, 5.28); stern.add(wdw); }
  for (const x of [-0.7, 0.7]) { const wdw = new T.Mesh(new T.BoxGeometry(0.4, 0.4, 0.05), winM); wdw.position.set(x, 1.3, 8.03); stern.add(wdw); }
  const lampM = new T.MeshStandardMaterial({ color: 0x331a00, emissive: 0xffb050, emissiveIntensity: 3 });
  const lamp = new T.Mesh(new T.SphereGeometry(0.18, 10, 8), lampM); lamp.position.set(0, w3SpDeckY(8) + 1.4, 7.9); stern.add(lamp);
  stern.add(w3SpRod(T, [0, w3SpDeckY(8) + 0.4, 7.9], [0, w3SpDeckY(8) + 1.25, 7.9], 0.04, mastM));
  const lampL = new T.PointLight(0xffa850, 5, 22, 1.6); lampL.position.copy(lamp.position); stern.add(lampL);
  // le beaupré et les mâts
  bow.add(w3SpRod(T, [0, 2.7, -7.4], [0, 3.8, -11.2], 0.14, mastM));
  const [mm, fm] = W3D_SHIP.mast;
  const brk = 8.5;
  stern.add(w3SpRod(T, [0, 1.8, mm[2]], [0, brk + 0.05, mm[2]], 0.24, mastM));
  const top = new T.Group(); top.position.set(0, brk, mm[2]); stern.add(top);
  top.add(w3SpRod(T, [0, 0, 0], [0, mm[1] - brk, 0], 0.18, mastM));
  bow.add(w3SpRod(T, [0, 1.8, fm[2]], [0, fm[1], fm[2]], 0.22, mastM));
  const yard = (g, y, w, z = 0) => g.add(w3SpRod(T, [-w / 2, y, z], [w / 2, y, z], 0.08, mastM));
  const sail = (g, y0, y1, w, z = 0) => { const s = new T.Mesh(w3SpSailGeo(T, w, y0 - y1), sailM); s.position.set(0, (y0 + y1) / 2, z - 0.15); s.castShadow = true; g.add(s); };
  yard(stern, 7.8, 7.6, mm[2]); sail(stern, 7.6, 3.3, 7, mm[2]);
  yard(top, 12.6 - brk, 5.6); sail(top, 12.4 - brk, 8.9 - brk, 5.2);
  yard(bow, 6.8, 6.8, fm[2]); sail(bow, 6.6, 3.1, 6.3, fm[2]);
  yard(bow, 10.3, 5, fm[2]); sail(bow, 10.1, 7.1, 4.6, fm[2]);
  // le foc (triangle) et les haubans
  const jg = new T.BufferGeometry(); jg.setAttribute('position', new T.Float32BufferAttribute([0, 3.9, -11, 0, fm[1] - 0.6, fm[2] - 0.2, 0, 3.4, fm[2] - 0.6], 3)); jg.computeVertexNormals();
  const jib = new T.Mesh(jg, sailM); bow.add(jib);
  for (const s of [-1, 1]) for (const dz of [-0.9, 0.9]) {
    bow.add(w3SpRod(T, [0, fm[1] - 0.3, fm[2]], [s * w3SpHullW(fm[2] + dz) * 0.98, w3SpDeckY(fm[2] + dz) + 0.55, fm[2] + dz], 0.025, ropeM));
    stern.add(w3SpRod(T, [0, brk, mm[2]], [s * w3SpHullW(mm[2] + dz) * 0.98, w3SpDeckY(mm[2] + dz) + 0.55, mm[2] + dz], 0.025, ropeM));
  }
  bow.add(w3SpRod(T, [0, fm[1], fm[2]], [0, 3.8, -11.2], 0.025, ropeM));
  // le pavillon
  const flagG = new T.PlaneGeometry(1.2, 0.7, 6, 2); flagG.translate(0.6, 0, 0);
  const flag = new T.Mesh(flagG, w3SpSailMat(T, U, { value: 1.2 })); flag.material.color.set(0x8a1a1a); flag.position.set(0, mm[1] - brk - 0.2, 0); flag.rotation.y = Math.PI / 2; top.add(flag);
  return { root, bow, stern, top, fl, lampL, lampM, winM };
}
// rocher : un bloc anguleux qui sort de l'eau, et sa base qui descend jusqu'au fond
function w3SpRockGeo(T, r, h, sd) {
  const g = new T.IcosahedronGeometry(1, 3), p = g.attributes.position, v = new T.Vector3();
  const top = h + 0.2, bot = -3.5;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = spFbm(v.x * 1.4 + sd, v.y * 1.4, v.z * 1.4 - sd, 3);
    const k = 0.62 + 0.8 * n + 0.22 * spNoise3(v.x * 5 + sd, v.y * 9, v.z * 5) + 0.1 * (spNoise3(v.x * 2.3, v.y * 14, v.z * 2.3) > 0.55 ? 1 : 0);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x * r, ((v.y + 1) / 2) * (top - bot) + bot, v.z * r);
  }
  const base = new T.CylinderGeometry(r * 0.95, r * 1.3, 31, 12, 6);
  const bp = base.attributes.position;
  for (let i = 0; i < bp.count; i++) { v.fromBufferAttribute(bp, i); const k = 0.8 + 0.45 * spNoise3(v.x * 0.6 + sd, v.y * 0.3, v.z * 0.6); bp.setXYZ(i, v.x * k, v.y - 18.5, v.z * k); }
  const out = [g, base].map((q) => (q.index ? q.toNonIndexed() : q));
  const pos = [...out[0].attributes.position.array, ...out[1].attributes.position.array];
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const col = new Float32Array(pos.length), c = new T.Color();
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1];
    c.setRGB(0.11, 0.105, 0.1).multiplyScalar(0.7 + 0.6 * spNoise3(pos[i] * 1.3, y * 2.6, pos[i + 2] * 1.3));
    if (y < 0.7 && y > -0.6) c.multiplyScalar(0.55);  // la ligne d'eau, mouillée
    if (y < -0.6) c.lerp(new T.Color(0x1d3a34), 0.5);  // sous l'eau : algues
    if (y > h - 0.5) c.lerp(new T.Color(0x55544e), 0.25);
    col.set([c.r, c.g, c.b], i);
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  return geo;
}
// éclair : une ligne brisée avec des branches (unité : de y = 1 en haut à y = 0 en bas)
function w3SpBoltGeo(T, sd, rs = 1) {
  const rnd = w3dRng(sd * 31 + 7), paths = [];
  const main = []; let x = 0, z = 0;
  for (let i = 0; i <= 40; i++) { const y = 1 - i / 40; main.push(new T.Vector3(x, y, z)); x += (rnd() - 0.5) * 0.075; z += (rnd() - 0.5) * 0.075; }
  main[main.length - 1].set(0, 0, 0);
  paths.push(main);
  for (let b = 0; b < 4; b++) {
    const s = 4 + Math.floor(rnd() * 24), br = [main[s].clone()]; let p = main[s].clone(); const dx = (rnd() - 0.5) * 0.08, dz = (rnd() - 0.5) * 0.08;
    for (let i = 0; i < 6 + rnd() * 6; i++) { p = p.clone().add(new T.Vector3(dx + (rnd() - 0.5) * 0.05, -0.035, dz + (rnd() - 0.5) * 0.05)); br.push(p); }
    paths.push(br);
  }
  const mk = (r) => {
    const gs = paths.map((pts, i) => { const cp = new T.CurvePath(); for (let k = 1; k < pts.length; k++) cp.add(new T.LineCurve3(pts[k - 1], pts[k])); const tg = new T.TubeGeometry(cp, pts.length * 2, r * (i ? 0.55 : 1), 5, false); return tg.index ? tg.toNonIndexed() : tg; });
    const pos = gs.flatMap((g) => [...g.attributes.position.array]);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); return g;
  };
  return { core: mk(0.0028 * rs), glow: mk(0.012 * rs) };
}
// sirène sculptée (nage vers -z, la queue derrière) : peau, cheveux, queue à écailles, nageoire
function w3SpMermaidGeo(T) {
  if (W3SP_CACHE.has('mermaid')) return W3SP_CACHE.get('mermaid');
  const V = (x, y, z) => [x, y, z];
  const P = [
    spEll(V(0, 0.06, -1.0), [0.1, 0.12, 0.11], { tag: 0 }),
    spCone(V(0, 0.03, -0.93), V(0, 0.01, -0.8), 0.045, 0.05, { tag: 0, k: 0.03 }),
    spEll(V(0, 0, -0.62), [0.16, 0.095, 0.2], { tag: 0, k: 0.06 }),
    spEll(V(0, 0, -0.36), [0.12, 0.08, 0.16], { tag: 0, k: 0.06 }),
    ...[-1, 1].flatMap((s) => [...spChain([V(s * 0.15, 0.01, -0.74), V(s * 0.21, -0.03, -0.5), V(s * 0.17, -0.05, -0.28)], [0.042, 0.034, 0.028], { tag: 0, k: 0.03 }),
      spEll(V(s * 0.16, -0.055, -0.22), [0.03, 0.016, 0.046], { tag: 0, k: 0.02 })]),
    spEll(V(0, 0.13, -0.92), [0.125, 0.075, 0.2], { tag: 1, k: 0.03 }),
    spCone(V(0, 0.12, -0.85), V(0, 0.09, -0.36), 0.085, 0.03, { tag: 1, k: 0.03 }),
    spEll(V(0, 0, -0.15), [0.15, 0.095, 0.17], { tag: 2, k: 0.07 }),
    ...spChain([V(0, 0, -0.15), V(0, 0.005, 0.2), V(0, 0.01, 0.55), V(0, 0, 0.88), V(0, -0.005, 1.12)], [0.14, 0.12, 0.09, 0.06, 0.035], { tag: 2, k: 0.05, kc: 0.03 }),
    ...[-1, 1].map((s) => spEll(V(s * 0.17, 0, 1.27), [0.23, 0.02, 0.13], { tag: 3, k: 0.04 }, spBasis([0, 1, 0], [s * 0.6, 0, 1]))),
  ];
  const cols = [new T.Color(0xe2b49c), new T.Color(0x6a1e24), new T.Color(0x1f8f8a), new T.Color(0x7fd6cf)], purple = new T.Color(0x5b3a9a);
  const paint = (c, p, x, y, z) => {
    c.copy(cols[p.tag]);
    if (p.tag === 2) { c.lerp(purple, w3SpC01((z + 0.1) / 1.2)); c.multiplyScalar(0.8 + 0.35 * spNoise3(x * 55, y * 55, z * 55)); }
    if (p.tag === 3) c.lerp(purple, 0.35).multiplyScalar(0.9 + 0.2 * Math.abs(Math.sin(Math.atan2(z - 1.15, x) * 9)));
  };
  const g = w3SpSculpt(T, P, 0.022, paint, (p) => p.tag, 0.05);
  W3SP_CACHE.set('mermaid', g);
  return g;
}
// la queue ondule (battement vertical), plus fort vers la nageoire ; la phase dépend de la position de chaque sirène
function w3SpSwim(mat, U, amp = 0.12) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uT;
    sh.vertexShader = `uniform float uT;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float ph = modelMatrix[3].x * 0.37 + modelMatrix[3].z * 0.23; float k = smoothstep(-0.25, 1.35, position.z);
        transformed.y += ${amp.toFixed(3)} * k * k * sin(position.z * 2.6 - uT * 5.5 + ph) - 0.03 * k * sin(uT * 5.5 + ph); }`);
  };
  return mat;
}
function w3SpNaufrage(S, cfg, dur) {
  const T = S.T, sc = S.scene, U = S.U, rnd = w3dRng(cfg.seed * 37 + 3);
  const plan = w3dSpecialPlan('naufrage', dur, cfg.seed, cfg.camera.seed);
  const CALM = { top: 0x2b4a78, hor: 0xf0a46c, bot: 0x0b2030, sun: [0.45, 0.07, -1], sunC: 0xffb070, cl: 0.4, clC: 0xffd2b0 };
  const STORM = { top: 0x0c1218, hor: 0x2a3640, bot: 0x081016, sunC: 0x2a3440, cl: 0.95, clC: 0x3a4650 };
  const sky = w3SpSky(T, CALM);
  sc.add(sky);
  S.envTex = w3SpEnv(T, S.r, sc, { ...CALM, top: 0x1c2a3a, hor: 0x7a6a66 });
  const fogA = new T.Fog(0xb08a7a, 40, 420), fogU = new T.FogExp2(0x0a4d5c, 0.062);
  sc.fog = fogA;
  const L = w3SpLights(T, sc, { sky: 0xb8c8ff, gnd: 0x1a2a30, hemi: 0.9, sunC: 0xffc89a, sunI: 2.2, sun: [CALM.sun[0], 0.3, CALM.sun[2]], shadow: 16, map: 1024 });
  const cA = (a, b, k) => new T.Color(a).lerp(new T.Color(b), k);
  // ----- la mer
  const seaU = { uT: U.uT, uSeaA: { value: 0.2 }, uGiant: { value: new T.Vector3(0, 0, 0) }, uVort: { value: new T.Vector4(plan.vortex.x, plan.vortex.z, 0, plan.vortex.r) },
    uDeep: { value: new T.Color(0x06222c) }, uSkyT: { value: new T.Color(CALM.top) }, uSkyH: { value: new T.Color(CALM.hor) }, uSunD: { value: new T.Vector3(...CALM.sun).normalize() },
    uSunC: { value: new T.Color(CALM.sunC) }, uFogC: { value: new T.Color(0xb08a7a) }, uFogN: { value: 40 }, uFogF: { value: 420 }, uUnder: { value: 0 }, uStorm: { value: 0 },
    uRk: { value: Array.from({ length: 16 }, (_, i) => { const r = plan.rocks[i]; return r ? new T.Vector4(r.x, r.z, r.r, 1) : new T.Vector4(1e5, 1e5, 0, 0); }) },
    uWreck: { value: new T.Vector3(plan.wreck[0], plan.wreck[1], 0) }, uFlash: { value: 0 } };
  const NG = 300, R = 900, sg = new T.PlaneGeometry(2, 2, NG, NG);
  sg.rotateX(-Math.PI / 2);
  { const p = sg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setXYZ(i, R * x * (0.12 + 0.88 * x * x), 0, R * z * (0.12 + 0.88 * z * z)); } }
  const seaMat = new T.ShaderMaterial({ uniforms: seaU, side: T.DoubleSide, fog: false,
    vertexShader: `${w3dSeaGLSL(plan)}
uniform float uT; varying vec3 vW;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); w.y = w3seaH(w.xz, uT); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${w3dSeaGLSL(plan)}
${W3SP_NV}
uniform float uT, uFogN, uFogF, uUnder, uStorm, uFlash; uniform vec3 uDeep, uSkyT, uSkyH, uSunD, uSunC, uFogC, uWreck; uniform vec4 uRk[16]; varying vec3 vW;
void main(){
  float e = 0.18; vec2 p = vW.xz;
  float h0 = w3seaH(p, uT), hx = w3seaH(p + vec2(e, 0.0), uT), hz = w3seaH(p + vec2(0.0, e), uT);
  vec3 N = normalize(vec3(h0 - hx, e, h0 - hz)), N0 = N;
  // clapot et gouttes de pluie : petit relief en plus
  vec2 q = p * 1.7 + vec2(uT * 0.6, uT * 0.4);
  N = normalize(N + vec3(w3nv(q) - 0.5, 0.0, w3nv(q + 7.3) - 0.5) * (0.18 + 0.5 * uStorm));
  vec3 V = normalize(cameraPosition - vW); float d = length(cameraPosition - vW);
  vec3 c;
  if (gl_FrontFacing && uUnder < 0.5) {
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 Rf = reflect(-V, N);
    vec3 skyc = mix(uSkyH, uSkyT, pow(clamp(Rf.y, 0.0, 1.0), 0.5));
    vec3 deep = uDeep * (0.7 + 0.6 * clamp(h0 * 0.25 + 0.4, 0.0, 1.0)) + vec3(0.0, 0.05, 0.045) * clamp(h0 - 0.5, 0.0, 5.0) * 0.12;
    c = mix(deep, skyc, F) + uSunC * pow(max(dot(Rf, uSunD), 0.0), 260.0) * 3.0 * (1.0 - uStorm * 0.8);
    // écume : crêtes, vague géante, autour des rochers, de l'épave et du tourbillon
    vec2 wq = p * 0.33 + vec2(w3nv(p * 0.21 + uT * 0.05), w3nv(p * 0.19 - 4.0)) * 2.2;
    mat2 r1 = mat2(0.8, -0.6, 0.6, 0.8), r2 = mat2(0.28, 0.96, -0.96, 0.28);
    float n = w3nv(wq + uT * 0.15) * 0.45 + w3nv(r1 * p * 1.13 - uT * 0.4) * 0.3 + w3nv(r2 * p * 2.9 + uT * 0.2) * 0.15 + w3nv(r1 * r2 * p * 6.1) * 0.1;
    float foam = smoothstep(0.12, 0.4, 1.0 - N0.y) * smoothstep(0.42, 0.85, n) * (0.25 + 0.75 * uStorm);
    float dg = p.y - uGiant.x; foam += uGiant.y > 0.3 ? smoothstep(4.0, 0.0, abs(dg - 1.2)) * smoothstep(0.3, 0.85, n) * 0.85 : 0.0;
    for (int i = 0; i < 16; i++) { vec4 r = uRk[i]; float dr = length(p - r.xy) - r.z; foam += smoothstep(1.8, 0.05, dr) * smoothstep(0.42, 0.75, n + 0.2 * sin(dr * 4.0 - uT * 4.0)) * 0.8 * r.w; }
    foam += uWreck.z * smoothstep(9.0, 2.0, length(p - uWreck.xy - vec2(0.0, 2.0))) * smoothstep(0.3, 0.75, n);
    vec2 vq = p - uVort.xy; float vr = length(vq), va = atan(vq.y, vq.x), vk = uVort.z / 5.0;
    float spi = va * 3.0 + log(max(vr, 0.4)) * 4.5 - uT * 2.6;
    foam += vk * 0.3 * smoothstep(uVort.w * 2.0, uVort.w * 0.5, vr) * smoothstep(0.58, 0.98, w3nv(vec2(spi * 1.6, vr * 0.9 + uT * 0.3)) * 0.7 + w3nv(vec2(spi * 4.1, vr * 2.3)) * 0.3) * smoothstep(0.2, 1.2, vr);
    c *= 1.0 - 0.55 * vk * exp(-vr * vr / (uVort.w * uVort.w * 0.35));
    c = mix(c, vec3(0.86, 0.9, 0.92) * (0.55 + 0.45 * (1.0 - uStorm * 0.6)), clamp(foam, 0.0, 1.0));
    c *= 1.0 + uFlash * 1.5;
    c = mix(c, uFogC, smoothstep(uFogN, uFogF, d));
  } else {
    // vue de dessous : la surface brille (fenêtre de Snell), plus sombre en biais
    float k = pow(max(dot(-N, V), 0.0), 2.0);
    c = mix(vec3(0.03, 0.22, 0.26), vec3(0.55, 0.85, 0.88), k) * (0.6 + 0.6 * w3nv(p * 0.8 + uT * 0.4));
    c = mix(c, vec3(0.04, 0.3, 0.36), 1.0 - exp(-d * 0.05));
  }
  gl_FragColor = vec4(c, 1.0);
}` });
  const sea = new T.Mesh(sg, seaMat);
  sea.frustumCulled = false;
  sc.add(sea);
  // ----- le fond (sous l'eau) avec des reflets qui dansent
  const bedU = { uT: U.uT };
  const bed = new T.Mesh(new T.PlaneGeometry(420, 420, 1, 1), w3SpGroundMat(T, `${W3SP_NV}
void w3spGround(vec3 p, inout vec3 c, inout vec3 e){
    float n = w3nv(p.xz * 0.15) * 0.6 + w3nv(p.xz * 0.9) * 0.4;
    c = mix(vec3(0.36, 0.33, 0.26), vec3(0.5, 0.46, 0.36), n);
    vec2 q = p.xz * 0.35; float ca = abs(sin(q.x + sin(q.y * 1.3 + uT * 0.9) * 1.6 + uT * 0.7)) * abs(sin(q.y + sin(q.x * 1.1 - uT * 0.8) * 1.6));
    e = vec3(0.35, 0.7, 0.7) * pow(1.0 - ca, 6.0) * 0.5; }`, bedU));
  bed.rotation.x = -Math.PI / 2; bed.position.y = W3D_SEA_BED; bed.visible = false;
  sc.add(bed);
  // ----- le bateau
  const ship = w3SpShip(T, U);
  sc.add(ship.root);
  // ----- les rochers
  const rockM = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05, flatShading: true });
  for (const [i, r] of plan.rocks.entries()) { const m = new T.Mesh(w3SpRockGeo(T, r.r, r.h, i * 7.3 + cfg.seed), rockM); m.position.set(r.x, 0, r.z); m.rotation.y = rnd() * 6.28; m.castShadow = true; m.receiveShadow = true; sc.add(m); }
  // ----- éclairs
  const boltG = [0, 1, 2, 3].map((k) => w3SpBoltGeo(T, k + cfg.seed * 4));
  const boltM = new T.MeshBasicMaterial({ color: 0xe4ecff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false });
  const glowM = new T.MeshBasicMaterial({ color: 0x7f9cff, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false, fog: false });
  const mastG = w3SpBoltGeo(T, 9 + cfg.seed, 0.4);  // celui du mât passe près de la caméra : plus fin
  const bolts = plan.bolts.map((b) => {
    const bg = b.mast ? mastG : boltG[b.sd];
    const g = new T.Group(); g.add(new T.Mesh(bg.core, boltM), new T.Mesh(bg.glow, glowM));
    g.visible = false; g.frustumCulled = false; sc.add(g);
    if (!b.mast) { g.position.set(b.x, 0, b.z); g.scale.setScalar(150); g.rotation.y = rnd() * 6.28; }
    return { b, g };
  });
  const boltL = new T.PointLight(0xc8d8ff, 0, 160, 1.2); sc.add(boltL);
  // ----- pluie : des traits autour de la caméra
  const NRn = 11000, rp = new Float32Array(NRn * 6), re = new Float32Array(NRn * 2);
  for (let i = 0; i < NRn; i++) { const x = (rnd() - 0.5) * 70, y = (rnd() - 0.5) * 40, z = (rnd() - 0.5) * 70; rp.set([x, y, z, x, y, z], i * 6); re[i * 2 + 1] = 1; }
  const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.BufferAttribute(rp, 3)); rg.setAttribute('aEnd', new T.BufferAttribute(re, 1));
  const rainU = { uT: U.uT, uCam: { value: new T.Vector3() }, uOn: { value: 0 } };
  const rain = new T.LineSegments(rg, new T.ShaderMaterial({ uniforms: rainU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute float aEnd; uniform float uT; uniform vec3 uCam; varying float vA;
void main(){ vec3 vel = vec3(-6.0, -24.0, 9.0); vec3 box = vec3(70.0, 40.0, 70.0);
  vec3 p = mod(position + vel * uT - uCam + box * 0.5, box) - box * 0.5 + uCam; p -= vel * 0.03 * aEnd;
  vA = 1.0 - smoothstep(10.0, 35.0, length(p - uCam)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: 'uniform float uOn; varying float vA; void main(){ gl_FragColor = vec4(0.72, 0.78, 0.84, 0.3 * uOn * vA); }' }));
  rain.frustumCulled = false;
  sc.add(rain);
  // ----- embruns, éclats, étincelles (tout calculé à l'avance)
  const spray = [], fire = [];
  const W = (c, k) => ({ c, k });
  const g0 = w3dGiant(plan, plan.tW);
  for (let i = 0; i < 1400; i++) {  // la crête de la vague géante qui déferle
    const te = plan.tW - 3 + rnd() * 6, g = w3dGiant(plan, te);
    if (g.h < 1.5) continue;
    spray.push({ p: [g0.x + (rnd() - 0.5) * 80, g.h * (0.85 + rnd() * 0.15), g.z + 1 + rnd()], v: [(rnd() - 0.5) * 2, 3 + rnd() * 5, 8 + rnd() * 6], t: te, life: 1.2 + rnd() * 0.9, size: 0.8 + rnd() * 1.0, g: 5, ...W(0xe8eef2, 0.9) });
  }
  for (let te = 0.24 * dur; te < plan.tC; te += 0.14) {  // la proue qui frappe les vagues
    const sh = w3dShipAt(plan, te);
    if (sh.pitch > -0.05) continue;
    for (let k = 0; k < 14; k++) { const s = rnd() < 0.5 ? -1 : 1; spray.push({ p: [sh.x + s * 0.8, w3dSeaH(plan, sh.x, sh.z - 7.5, te) + 0.3, sh.z - 7.4], v: [s * (2 + rnd() * 3), 3 + rnd() * 4, -1 - rnd() * 3], t: te, life: 0.9 + rnd() * 0.6, size: 0.55 + rnd() * 0.55, g: 7, ...W(0xe0e8ee, 0.85) }); }
  }
  const shC = w3dShipAt(plan, plan.tC);
  for (let k = 0; k < 600; k++) spray.push({ p: [shC.x + (rnd() - 0.5) * 3, 0.5 + rnd(), shC.z - 8.5], v: [(rnd() - 0.5) * 9, 4 + rnd() * 8, (rnd() - 0.5) * 6], t: plan.tC + rnd() * 0.25, life: 1 + rnd(), size: 0.75 + rnd() * 0.9, g: 8, ...W(0xe8eef2, 0.9) });
  for (let k = 0; k < 400; k++) spray.push({ p: [shC.x + (rnd() - 0.5) * 4, 1 + rnd() * 1.5, shC.z + (rnd() - 0.5)], v: [(rnd() - 0.5) * 7, 3 + rnd() * 6, (rnd() - 0.5) * 7], t: plan.tB + rnd() * 0.3, life: 1 + rnd(), size: 0.55 + rnd() * 0.7, g: 8, ...W(rnd() < 0.4 ? 0x6a4a2c : 0xe0e6ea, 0.9) });
  for (const e of plan.tails) for (const s of [0.22, 0.8]) for (let k = 0; k < 70; k++) {
    const a = rnd() * 6.28;
    spray.push({ p: [e.x + Math.sin(e.head) * -s * 1.2, 0.1, e.z + Math.cos(e.head) * -s * 1.2], v: [Math.cos(a) * (1 + rnd() * 2.5), 2.5 + rnd() * 4, Math.sin(a) * (1 + rnd() * 2.5)], t: e.t + s * e.len, life: 0.8 + rnd() * 0.6, size: 0.4 + rnd() * 0.4, g: 9, ...W(0xe6eef2, 0.9) });
  }
  const sprayP = w3SpSparks(T, spray, false, true);  // embruns : une brume douce, pas des billes
  sc.add(sprayP);
  for (let k = 0; k < 260; k++) fire.push({ p: [0, 0, 0], v: [(rnd() - 0.5) * 9, rnd() * 7, (rnd() - 0.5) * 9], t: plan.tL + rnd() * 0.15, life: 0.6 + rnd() * 0.9, size: 0.12 + rnd() * 0.18, g: 9, c: rnd() < 0.5 ? 0xfff0c0 : 0xffa040, k: 1.6 });
  for (let k = 0; k < 260; k++) fire.push({ p: [0, 0, 0], v: [(rnd() - 0.5) * 1.5, 1 + rnd() * 2, (rnd() - 0.5) * 1.5], t: plan.tL + 0.2 + rnd() * 4, life: 0.8 + rnd(), size: 0.1 + rnd() * 0.14, g: -1, c: 0xff7a20, k: 1.4 });
  const fireP = w3SpSparks(T, fire, true);
  sc.add(fireP);
  // les planches de l'épave
  const NP = 46, planks = new T.InstancedMesh(new T.BoxGeometry(0.26, 0.07, 1.5), new T.MeshStandardMaterial({ color: 0x5a3c22, roughness: 0.8 }), NP);
  const pl8 = Array.from({ length: NP }, () => ({ p: [shC.x + (rnd() - 0.5) * 3, 1.2 + rnd() * 1.5, shC.z + (rnd() - 0.5) * 2], v: [(rnd() - 0.5) * 8, 3 + rnd() * 5, (rnd() - 0.5) * 8], t: plan.tB + rnd() * 0.4, sp: [(rnd() - 0.5) * 6, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6], dr: [(rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6] }));
  sc.add(planks);
  // ----- sirènes : les queues qui sortent de l'eau, les silhouettes sous l'eau
  const mg = w3SpMermaidGeo(T);
  const tailMats = [new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2, iridescence: 0.8, iridescenceIOR: 1.5, clearcoat: 0.6 }),
    new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1, iridescence: 0.6, side: T.DoubleSide })];
  tailMats.forEach((m) => w3SpSwim(m, U, 0.08));
  const tails = plan.tails.map((e) => {
    const piv = new T.Group(), m = new T.Mesh(mg, tailMats);
    m.position.z = 0.3; m.scale.setScalar(e.sc * 1.85); m.castShadow = true;
    piv.add(m); piv.visible = false; sc.add(piv);
    return { e, piv };
  });
  const silM = w3SpSwim(new T.MeshBasicMaterial({ color: 0x021216 }), U, 0.14);
  const under = new T.Group(); under.visible = false; sc.add(under);
  const sils = plan.mermaids.map((o) => { const m = new T.Mesh(mg, silM); m.scale.setScalar(o.sc * 1.3); under.add(m); return { o, m }; });
  // le tourbillon : un entonnoir de remous, des bulles qui tournent, des rayons de lumière
  const V = plan.vortex;
  const funU = { uT: U.uT, uA: { value: 0 } };
  const fun = new T.Mesh(new T.CylinderGeometry(7, 1.3, 30, 48, 30, true), new T.ShaderMaterial({ uniforms: funU, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false,
    vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `${W3_NOISE_GLSL}
uniform float uT, uA; varying vec2 vUv; varying float vD;
void main(){ float s = w3vn(vec2(vUv.x * 26.0 - uT * 3.2 + vUv.y * 9.0, vUv.y * 10.0 - uT * 0.6)); float a = smoothstep(0.55, 0.95, s) * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
  a *= uA * 0.35 * smoothstep(0.3, 2.5, vD); gl_FragColor = vec4(vec3(0.7, 0.95, 1.0) * a, a); }` }));
  fun.position.set(V.x, -15.6, V.z);
  under.add(fun);
  const NB = 2600, bp = new Float32Array(NB * 3), bpar = new Float32Array(NB * 4);
  for (let i = 0; i < NB; i++) { bpar.set([0.8 + rnd() * 6.5, rnd() * 6.28, rnd() * 30, 0.6 + rnd() * 1.4], i * 4); }
  const bgm = new T.BufferGeometry(); bgm.setAttribute('position', new T.BufferAttribute(bp, 3)); bgm.setAttribute('aP', new T.BufferAttribute(bpar, 4));
  const bubU = { uT: U.uT, uC: { value: new T.Vector3(V.x, 0, V.z) }, uScale: { value: 400 } };
  const bubbles = new T.Points(bgm, new T.ShaderMaterial({ uniforms: bubU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    vertexShader: `attribute vec4 aP; uniform float uT, uScale; uniform vec3 uC; varying float vA;
void main(){ float y = -30.0 + mod(aP.z + uT * aP.w * 2.2, 30.0); float r = aP.x * (0.35 + 0.65 * (y + 30.0) / 30.0); float a = aP.y + uT * 2.4 / max(r, 0.6);
  vec3 p = uC + vec3(cos(a) * r, y, sin(a) * r); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  vA = smoothstep(-30.0, -26.0, y) * smoothstep(-0.5, -3.0, y); gl_PointSize = clamp(uScale * 0.05 / max(0.1, -mv.z), 1.0, 22.0); }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float ring = smoothstep(0.6, 0.95, d) * (1.0 - smoothstep(0.95, 1.0, d)) + 0.25 * (1.0 - d); gl_FragColor = vec4(vec3(0.8, 0.97, 1.0) * ring * vA, ring * vA); }' }));
  bubbles.frustumCulled = false;
  under.add(bubbles);
  const NM = 1600, mp = new Float32Array(NM * 3);
  for (let i = 0; i < NM; i++) mp.set([(rnd() - 0.5) * 30, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30], i * 3);
  const mgm = new T.BufferGeometry(); mgm.setAttribute('position', new T.BufferAttribute(mp, 3));
  const motU = { uT: U.uT, uCam: { value: new T.Vector3() }, uScale: { value: 400 } };
  const motes = new T.Points(mgm, new T.ShaderMaterial({ uniforms: motU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    vertexShader: `uniform float uT, uScale; uniform vec3 uCam; varying float vA;
void main(){ vec3 b = vec3(30.0); vec3 p = mod(position + vec3(0.3, 0.15, 0.2) * uT - uCam + b * 0.5, b) - b * 0.5 + uCam; vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
  vA = 1.0 - smoothstep(4.0, 14.0, -mv.z); gl_PointSize = clamp(uScale * 0.02 / max(0.1, -mv.z), 1.0, 6.0); }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(vec3(0.6, 0.85, 0.8) * vA * 0.5 * (1.0 - d), 1.0); }' }));
  motes.frustumCulled = false;
  under.add(motes);
  const rayM = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, uniforms: { uT: U.uT },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uT; varying vec2 vUv; void main(){ float a = pow(vUv.y, 2.2) * smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * (0.6 + 0.4 * sin(uT * 0.7 + vUv.x * 3.0)); gl_FragColor = vec4(vec3(0.55, 0.85, 0.8) * a * 0.22, a); }' });
  const rays = Array.from({ length: 9 }, () => { const m = new T.Mesh(new T.PlaneGeometry(2.4 + rnd() * 2, 42), rayM); const a = rnd() * 6.28, d = 4 + rnd() * 22; m.position.set(V.x + Math.cos(a) * d, -20, V.z + Math.sin(a) * d); m.rotation.z = (rnd() - 0.5) * 0.3; under.add(m); return m; });
  // ----- image par image
  const M4 = new T.Matrix4(), q = new T.Quaternion(), e3 = new T.Euler(), v3 = new T.Vector3(), s3 = new T.Vector3(), Z = new T.Matrix4().makeScale(0, 0, 0);
  const mastTop = new T.Vector3(), sideFall = rnd() < 0.5 ? -1 : 1;
  return {
    plan,
    update(t, kick, cam) {
      const st = w3SpC01(w3dSeaAmp(plan, t) - 0.22) / 0.95;
      const g = w3dGiant(plan, t);
      seaU.uSeaA.value = w3dSeaAmp(plan, t);
      seaU.uGiant.value.set(g.z, g.h, g.x);
      seaU.uVort.value.z = w3dVortexD(plan, t);
      seaU.uStorm.value = st;
      seaU.uWreck.value.z = t > plan.tC ? 1 : 0;
      const isUnder = cam.position.y < w3dSeaH(plan, cam.position.x, cam.position.z, t);
      // ciel, brouillard et lumière : du coucher de soleil à la tempête
      const su = sky.material.uniforms;
      su.uTop.value.copy(cA(CALM.top, STORM.top, st)); su.uHor.value.copy(cA(CALM.hor, STORM.hor, st)); su.uBot.value.copy(cA(CALM.bot, STORM.bot, st));
      su.uSunC.value.copy(cA(CALM.sunC, STORM.sunC, st)); su.uCl.value = CALM.cl + (STORM.cl - CALM.cl) * st; su.uClC.value.copy(cA(CALM.clC, STORM.clC, st)); su.uT.value = t * (1 + st * 6);
      sky.position.copy(cam.position);
      fogA.color.copy(cA(0xb08a7a, 0x1c262d, st)); fogA.near = 40 - 22 * st; fogA.far = 420 - 250 * st;
      seaU.uSkyT.value.copy(su.uTop.value); seaU.uSkyH.value.copy(su.uHor.value); seaU.uSunC.value.copy(su.uSunC.value);
      seaU.uFogC.value.copy(fogA.color); seaU.uFogN.value = fogA.near; seaU.uFogF.value = fogA.far; seaU.uDeep.value.copy(cA(0x06222c, 0x03141a, st));
      // éclairs
      let fl = 0;
      const sh = w3dShipAt(plan, t);
      for (const o of bolts) {
        const s = t - o.b.t, on = s >= 0 && s < 0.3;
        o.g.visible = on && !isUnder;
        if (!on) continue;
        const k = s < 0.05 ? 1 : s < 0.09 ? 0.25 : s < 0.15 ? 0.9 : 0.4 * (1 - (s - 0.15) / 0.15);
        boltM.opacity = k; glowM.opacity = 0.35 * k;
        if (o.b.mast) { ship.top.updateWorldMatrix(true, false); mastTop.set(0, W3D_SHIP.mast[0][1] - 8.5, 0).applyMatrix4(ship.top.matrixWorld); o.g.position.copy(mastTop); o.g.scale.setScalar(120); }
        fl = Math.max(fl, k * (o.b.mast ? 1 : 0.6));
        boltL.position.set(o.g.position.x, 60, o.g.position.z); boltL.intensity = k * 900;
      }
      if (fl === 0) boltL.intensity = 0;
      seaU.uFlash.value = fl;
      L.hemi.intensity = (0.9 - 0.55 * st) * (1 + fl * 4);
      L.sun.intensity = 2.2 - 1.95 * st;
      L.sun.color.copy(cA(0xffc89a, 0x8aa0c0, st));
      L.follow(sh.x, 0, sh.z);
      // le bateau sur la mer
      ship.root.position.set(sh.x, sh.y, sh.z);
      ship.root.rotation.set(sh.pitch, sh.yaw, sh.roll, 'YXZ');
      for (const [grp, o] of [[ship.bow, sh.bow], [ship.stern, sh.stern]]) {
        if (o) { grp.position.set(0, o.dy, o.dz); grp.rotation.set(o.pitch, 0, o.roll); } else { grp.position.set(0, 0, 0); grp.rotation.set(0, 0, 0); }
      }
      const fa = w3SpEase((t - plan.tL - 0.12) / 1.2);
      ship.top.rotation.set(fa * 0.25, 0, sideFall * fa * 1.85);
      ship.fl.value = 0.25 + st * 1.1;
      const lampK = t > plan.tB ? Math.max(0, 1 - (t - plan.tB) / 2.5) * (0.6 + 0.4 * Math.sin(t * 37)) : 1;
      ship.lampL.intensity = 5 * lampK; ship.lampM.emissiveIntensity = 3 * lampK; ship.winM.emissiveIntensity = 1.6 * lampK;
      // étincelles du mât frappé (elles partent du sommet cassé)
      ship.stern.updateWorldMatrix(true, false);
      v3.set(0, 8.5, W3D_SHIP.mast[0][2]).applyMatrix4(ship.stern.matrixWorld);
      fireP.position.copy(v3);
      fireP.material.uniforms.uT.value = t;
      sprayP.material.uniforms.uT.value = t;
      // planches
      pl8.forEach((o, i) => {
        const s = t - o.t;
        if (s < 0) { planks.setMatrixAt(i, Z); return; }
        const tf = Math.min(s, (o.v[1] + Math.sqrt(o.v[1] ** 2 + 2 * 9.8 * o.p[1])) / 9.8);
        let x = o.p[0] + o.v[0] * tf, z = o.p[2] + o.v[2] * tf, y = o.p[1] + o.v[1] * tf - 4.9 * tf * tf;
        if (s > tf) { x += o.dr[0] * (s - tf); z += o.dr[1] * (s - tf); y = w3dSeaH(plan, x, z, t) + 0.03; }
        const sp = Math.min(s, tf) + (s - Math.min(s, tf)) * 0.05;
        e3.set(o.sp[0] * sp, o.sp[1] * sp, o.sp[2] * sp); q.setFromEuler(e3);
        planks.setMatrixAt(i, M4.compose(v3.set(x, y, z), q, s3.set(1, 1, 1)));
      });
      planks.instanceMatrix.needsUpdate = true;
      // les queues de sirène qui plongent
      for (const { e, piv } of tails) {
        const s = (t - e.t) / e.len;
        piv.visible = s > 0 && s < 1 && !isUnder;
        if (!piv.visible) continue;
        const k = w3SpEase(s), fw = 1.2 * s;
        piv.position.set(e.x - Math.sin(e.head) * fw, -1.0 - 1.5 * s * s, e.z - Math.cos(e.head) * fw);  // seule la queue sort de l'eau
        piv.rotation.set(-0.35 - 2.4 * k, e.head, 0, 'YXZ');
      }
      // sous l'eau
      under.visible = isUnder; bed.visible = isUnder; rain.visible = !isUnder && st > 0.03; sky.visible = !isUnder;
      sc.fog = isUnder ? fogU : fogA;
      sc.background = isUnder ? fogU.color : null;
      seaU.uUnder.value = isUnder ? 1 : 0;
      rainU.uCam.value.copy(cam.position); rainU.uOn.value = st;
      if (isUnder) {
        motU.uCam.value.copy(cam.position);
        funU.uA.value = w3SpC01(w3dVortexD(plan, t) / V.D);
        for (const { o, m } of sils) {
          const a = o.ph + o.w * t, dir = Math.sign(o.w);
          m.position.set(V.x + Math.cos(a) * o.r, o.y + Math.sin(t * 0.8 + o.bob) * 0.6, V.z + Math.sin(a) * o.r);
          const fx = -Math.sin(a) * dir, fz = Math.cos(a) * dir;
          m.rotation.set(0.1 * Math.sin(t + o.bob), Math.atan2(-fx, -fz), -0.25 * dir, 'YXZ');
        }
        for (const r of rays) r.rotation.y = Math.atan2(cam.position.x - r.position.x, cam.position.z - r.position.z);
        L.hemi.intensity = 0.8;
      }
      sea.position.set(Math.round(cam.position.x / 4) * 4, 0, Math.round(cam.position.z / 4) * 4);
      bed.position.x = cam.position.x; bed.position.z = cam.position.z;
      const sc0 = t - plan.tC, sb = t - plan.tB, gw = t - plan.tW;
      const shake = (gw > -0.4 && gw < 1.2 ? 0.06 * (1 - Math.abs(gw - 0.2) / 1) : 0) + (sc0 > 0 && sc0 < 1 ? (1 - sc0) * 0.3 : 0) + (sb > 0 && sb < 0.8 ? (1 - sb / 0.8) * 0.15 : 0) + fl * 0.05 + st * 0.012;
      return { flash: Math.max(fl * 0.8, sc0 > 0 && sc0 < 0.3 ? (1 - sc0 / 0.3) * 0.25 : 0), shake: Math.max(0, shake) };
    },
  };
}

// ================= 6. Les yeux
// la marche contre les chaînes : penché en avant, pas lourds, les mains retenues en arrière
const W3SP_REG_STRIDE = 1.3;
// à-coup sur une partie du corps : poses vers lesquelles on glisse (m : arraché, h : il reprend) et ajouts (+)
const W3SP_REG_HIT = {
  mainG: { m: { armL: [1.1, 0, 0.5], foreL: [-0.05, 0, 0], handL: [0.2, 0, 0] }, a: { chest: [-0.08, 0.4, 0], spine: [-0.05, 0.12, 0], head: [0.05, 0.25, 0] },
    hm: { armL: [-0.55, 0, 0.25], foreL: [-1.55, 0, 0] }, ha: { chest: [0.12, -0.3, 0], spine: [0.15, -0.1, 0] } },
  piedG: { m: { legL: [0.8, 0, 0.06], shinL: [0.3, 0, 0], footL: [0.35, 0, 0], legR: [-0.4, 0, -0.04], shinR: [0.3, 0, 0], armL: [-0.55, 0, 0.45], armR: [-0.55, 0, -0.45] }, a: { spine: [0.32, 0, 0], head: [-0.25, 0, 0] },
    hm: { legL: [-0.55, 0, 0.04], shinL: [1.2, 0, 0], footL: [-0.4, 0, 0] }, ha: { spine: [0.2, 0, 0], chest: [0.1, 0.15, 0] } },
  taille: { m: { armL: [-0.75, 0, 0.35], armR: [-0.75, 0, -0.35], foreL: [-0.4, 0, 0], foreR: [-0.4, 0, 0], legL: [-0.3, 0, 0.05], legR: [-0.3, 0, -0.05] }, a: { rx: 0.25, spine: [0.4, 0, 0], chest: [0.18, 0, 0], head: [-0.45, 0, 0] },
    hm: { armL: [0.5, 0, 0.3], armR: [-0.8, 0, -0.3], foreR: [-1.3, 0, 0] }, ha: { spine: [0.25, 0, 0] } },
  cou: { m: { armL: [0.15, 0, 0.85], armR: [0.15, 0, -0.85], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0] }, a: { spine: [-0.24, 0, 0], chest: [-0.3, 0, 0], neck: [-0.3, 0, 0], head: [-0.32, 0, 0] },
    hm: { armL: [-1.9, 0, 0.35], foreL: [-1.9, 0, 0], armR: [-1.9, 0, -0.35], foreR: [-1.9, 0, 0] }, ha: { spine: [0.42, 0, 0], neck: [0.25, 0, 0], head: [-0.3, 0, 0] } },
  epauleG: { m: { armL: [0.75, 0, 0.45] }, a: { chest: [-0.2, 0.55, 0.06], spine: [-0.08, 0.15, 0], head: [-0.1, 0.3, 0] },
    hm: { armL: [-0.6, 0, 0.3], foreL: [-1.25, 0, 0] }, ha: { chest: [0.15, -0.3, 0], spine: [0.22, 0, 0] } },
  dos: { m: { armL: [0.3, 0, 0.7], armR: [0.3, 0, -0.7] }, a: { spine: [-0.3, 0, 0], chest: [-0.35, 0, 0], head: [-0.35, 0, 0] },
    hm: { armL: [-0.5, 0, 0.2], armR: [-0.5, 0, -0.2], foreL: [-1.2, 0, 0], foreR: [-1.2, 0, 0] }, ha: { spine: [0.5, 0, 0], chest: [0.2, 0, 0] } },
};
{  // le côté droit : le même en miroir
  const sw = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/L$/, '#').replace(/R$/, 'L').replace(/#$/, 'R'), Array.isArray(v) ? [v[0], -v[1], -v[2]] : v]));
  for (const [g, d] of [['mainG', 'mainD'], ['piedG', 'piedD'], ['epauleG', 'epauleD']]) { const s = W3SP_REG_HIT[g]; W3SP_REG_HIT[d] = { m: sw(s.m), a: sw(s.a), hm: sw(s.hm), ha: sw(s.ha) }; }
}
function w3SpRegWalk(w, hits) {
  const ph = (w.ph / W3SP_REG_STRIDE) * Math.PI * 2;
  const P = { y: 0.965 + 0.022 * Math.cos(2 * ph), x: 0, z: w.z, ry: 0, rx: 0, rz: Math.sin(ph) * 0.035,
    spine: [0.24, Math.sin(ph) * 0.09, 0], chest: [0.1, Math.sin(ph) * 0.06, 0], neck: [-0.06, 0, 0], head: [-0.24 + Math.sin(2 * ph) * 0.03, -Math.sin(ph) * 0.05, 0] };
  for (const [k, o, s] of [['L', 0, 1], ['R', Math.PI, -1]]) {
    const a = ph + o, th = -0.4 * Math.sin(a), kn = 0.12 + 0.82 * Math.max(0, Math.cos(a)) ** 1.5;
    P[`leg${k}`] = [th, 0, 0.03 * s]; P[`shin${k}`] = [kn, 0, 0]; P[`foot${k}`] = [-(th + kn) * 0.9, 0, 0];
    P[`arm${k}`] = [0.32 + 0.18 * Math.sin(a), 0, 0.17 * s]; P[`fore${k}`] = [-0.3 - 0.2 * Math.max(0, Math.sin(a)), 0, 0]; P[`hand${k}`] = [0.1, 0, 0];
  }
  const mix = (d, k) => { for (const [j, v] of Object.entries(d)) P[j] = P[j].map((x, i) => x + (v[i] - x) * k); };
  const add = (d, k) => { for (const [j, v] of Object.entries(d)) { if (Array.isArray(v)) P[j] = (P[j] || [0, 0, 0]).map((x, i) => x + v[i] * k); else P[j] = (P[j] || 0) + v * k; } };
  for (const { at, r } of hits) {
    const H = W3SP_REG_HIT[at], y = w3SpEase(r.yank), h = w3SpEase(r.haul);
    mix(H.m, y); add(H.a, y); mix(H.hm, h); add(H.ha, h);
  }
  return P;
}
const W3SP_IRIS = 0.52;  // demi-angle de l'iris sur le globe (rad)
function w3SpRegard(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 7 + 2);
  const col = new T.Color(cfg.spc?.regard || '#ff2b3c');
  const plan = w3dSpecialPlan('regard', dur, cfg.seed, cfg.camera.seed);
  const zEnd = w3dRegardAt(plan, dur).z;
  sc.background = new T.Color(0x040406);
  sc.fog = new T.FogExp2(0x040406, 0.042);
  const hemi = new T.HemisphereLight(0x30323c, 0x060606, 0.35);
  sc.add(hemi);
  // une douche de lumière froide qui le suit
  const top = new T.SpotLight(0xb8c4e0, 60, 15, 0.5, 0.9, 1.6);
  top.castShadow = true; top.shadow.mapSize.set(S.opts.shadowSize || 1024, S.opts.shadowSize || 1024); top.shadow.bias = -0.0005; top.shadow.normalBias = 0.02;
  sc.add(top, top.target);
  const rim = new T.DirectionalLight(0x9fb0d8, 2.4);  // un contour froid pour le détacher du noir
  sc.add(rim, rim.target);
  const fill = new T.PointLight(0x8f9ab8, 3, 7, 1.3);  // une lumière douce du côté de la caméra (sinon le sweat noir disparaît)
  sc.add(fill);
  // la lueur des yeux qui retombe sur lui et sur le sol
  const glowL = [0, 1, 2, 3].map(() => { const l = new T.PointLight(col, 0, 16, 1.4); sc.add(l); return l; });
  // la lueur de la chaîne qui tire
  const pullL = new T.PointLight(col, 0, 6, 1.5);
  sc.add(pullL);
  // le sol : une pierre noire un peu brillante, des traces plus claires
  const floor = new T.Mesh(new T.PlaneGeometry(90, 160), w3SpGroundMat(T, `void w3spGround(vec3 p, inout vec3 c, inout vec3 e){
    float n = w3vn(p.xz * 0.6) * 0.6 + w3vn(p.xz * 2.4) * 0.4;
    c = mix(vec3(0.035, 0.034, 0.038), vec3(0.075, 0.072, 0.08), n);
  }`, {}, { rough: 0.5 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = 20; floor.receiveShadow = true;
  sc.add(floor);
  // lui : capuche, menottes
  const man = w3SpYoung(T, { hood: true });
  w3SpCuffs(T, man);
  sc.add(man.root);
  const ATT = { mainG: ['foreL', 0, -0.22, 0], mainD: ['foreR', 0, -0.22, 0], piedG: ['shinL', 0, -0.375, 0], piedD: ['shinR', 0, -0.375, 0],
    taille: ['hips', 0, 0.05, -0.14], cou: ['neck', 0, 0.03, -0.07], epauleG: ['armL', 0, 0.02, -0.05], epauleD: ['armR', 0, 0.02, -0.05], dos: ['chest', 0, 0.14, -0.12] };
  // les chaînes : un seul maillage pour tous les maillons, chacun avec sa lueur (l'onde qui part du fond)
  const uCol = { value: col };
  const iron = new T.MeshStandardMaterial({ color: 0x5a5b62, metalness: 0.9, roughness: 0.34 });
  iron.onBeforeCompile = (sh) => {
    sh.uniforms.uCol = uCol;
    sh.vertexShader = `attribute float aGl; varying float vGl;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGl = aGl;');
    sh.fragmentShader = `uniform vec3 uCol; varying float vGl;\n${sh.fragmentShader}`.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uCol * vGl; diffuseColor.rgb = mix(diffuseColor.rgb, uCol, min(0.6, vGl * 0.3));');
  };
  const pitch = 0.074, VIS = 30, PER = Math.ceil(VIS / pitch) + 2, NC = plan.chains.length;
  const linkGeo = w3SpLinkGeo(T, 0.8);
  const aGl = new T.InstancedBufferAttribute(new Float32Array(NC * PER), 1);
  linkGeo.setAttribute('aGl', aGl);
  const chainM = new T.InstancedMesh(linkGeo, iron, NC * PER);
  chainM.castShadow = true; chainM.receiveShadow = true; chainM.frustumCulled = false;
  sc.add(chainM);
  for (const c of plan.chains) {  // anneaux scellés au sol, ou une plaque dans le noir au-dessus
    const ring = new T.Mesh(new T.TorusGeometry(0.11, 0.028, 8, 18), iron);
    ring.position.set(c.A[0], c.up ? c.A[1] : 0.03, c.A[2]); ring.rotation.x = Math.PI / 2;
    const plate = new T.Mesh(new T.CylinderGeometry(0.2, 0.24, 0.05, 16), iron);
    plate.position.set(c.A[0], c.up ? c.A[1] + 0.04 : 0.01, c.A[2]);
    sc.add(ring, plate);
  }
  // les yeux : un globe (blanc, iris qui brille, pupille), une peau sombre percée d'une amande (les paupières qui
  // s'ouvrent et se ferment), des cils en haut et en bas. Le globe suit sa cible, l'amande suit avec retard.
  const E = plan.eyes, NE = E.length;
  const aGlow = new T.InstancedBufferAttribute(new Float32Array(NE), 1), aOpen = new T.InstancedBufferAttribute(new Float32Array(NE), 1), aVis = new T.InstancedBufferAttribute(new Float32Array(NE), 1);
  const ballGeo = new T.SphereGeometry(1, 48, 32);
  ballGeo.setAttribute('aGlow', aGlow);
  const ball = new T.InstancedMesh(ballGeo, new T.ShaderMaterial({ uniforms: { uCol }, fog: false,
    vertexShader: `attribute float aGlow; varying vec3 vP; varying float vG; void main(){ vP = position; vG = aGlow; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; varying vec3 vP; varying float vG;
void main(){ vec3 p = normalize(vP); float th = acos(clamp(p.z, -1.0, 1.0)), r = th / ${W3SP_IRIS.toFixed(3)}, a = atan(p.y, p.x);
  // le blanc : éclairé par sa propre lueur, plus sombre vers les coins, quelques veines
  float vein = pow(abs(sin(a * 7.0 + sin(th * 13.0 + a * 3.0) * 1.6)), 60.0) * smoothstep(0.7, 1.35, th);
  vec3 sc = mix(vec3(0.84, 0.78, 0.74), vec3(0.62, 0.12, 0.1), vein * 0.8);
  sc *= (0.11 + 0.15 * vG) * (1.0 - 0.85 * smoothstep(0.4, 1.25, th));
  sc += uCol * 0.05 * vG * smoothstep(1.6, 0.6, r);
  // l'iris : une couronne striée qui brille, un anneau sombre autour, la pupille
  float st = 0.65 + 0.35 * sin(a * 37.0 + sin(a * 7.0) * 2.0) * sin(a * 23.0 + 1.3);
  vec3 ir = uCol * (0.25 + 0.9 * st * smoothstep(0.34, 0.85, r) + 1.3 * smoothstep(0.5, 0.36, r) * smoothstep(0.3, 0.36, r)) * (0.1 + vG * 1.15);
  ir *= 1.0 - 0.8 * smoothstep(0.82, 0.98, r);
  ir = mix(ir, vec3(0.004), smoothstep(0.34, 0.3, r));
  vec3 c = mix(sc, ir, smoothstep(1.02, 0.97, r));
  c += vec3(1.0) * smoothstep(0.07, 0.0, length(p.xy - vec2(-0.15, 0.17))) * 0.7 * step(0.0, p.z);  // le reflet
  gl_FragColor = vec4(c, 1.0); }` }), NE);
  // la peau autour : une grille en ellipse, bombée sur le globe (les paupières), arcade au-dessus
  const skinGeo = (() => {
    const NR = 34, NA = 72, P = [], I = [];
    for (let i = 0; i <= NR; i++) {
      const u = i / NR, rr = u < 0.6 ? (u / 0.6) * 1.12 : 1.12 + ((u - 0.6) / 0.4) * 0.78;
      for (let j = 0; j < NA; j++) {
        const an = (j / NA) * Math.PI * 2, x = Math.cos(an) * rr * 1.08, y = Math.sin(an) * rr * 0.86, r = Math.hypot(x, y);
        let z = r < 0.985 ? Math.sqrt(1.092 - r * r) : 0.349 - (r - 0.985) * 0.6;
        z += 0.1 * Math.exp(-(((y - 0.8) / 0.28) ** 2)) * Math.max(0, 1 - (x / 1.6) ** 2);  // l'arcade
        P.push(x, y, z);
      }
    }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
      const a = i * NA + j, b = i * NA + ((j + 1) % NA), c = a + NA, d = b + NA;
      I.push(a, c, b, b, c, d);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    g.setIndex(I); g.computeVertexNormals();
    return g;
  })();
  const EYE_GLSL = `const float EW = 0.9;
float upE(float x){ float q = clamp(x / EW, -1.0, 1.0); return 0.47 * pow(1.0 - q * q, 0.72) * (1.0 + 0.12 * q) - 0.06; }
float loE(float x){ float q = clamp(x / EW, -1.0, 1.0); return -0.34 * pow(1.0 - q * q, 0.95) - 0.06 + 0.03 * q; }
float shut(float x){ return mix(loE(x), upE(x), 0.3); }
float opU(float x, float o){ return mix(shut(x), upE(x), o); }
float opL(float x, float o){ return mix(shut(x), loE(x), o); }
float dome(float x, float y){ float r = length(vec2(x, y)); return r < 0.985 ? sqrt(1.092 - r * r) : 0.349 - (r - 0.985) * 0.6; }`;
  skinGeo.setAttribute('aGlow', aGlow); skinGeo.setAttribute('aOpen', aOpen); skinGeo.setAttribute('aVis', aVis);
  const skin = new T.InstancedMesh(skinGeo, new T.ShaderMaterial({ uniforms: { uCol }, fog: false, transparent: true, depthWrite: false,
    vertexShader: `attribute float aGlow, aOpen, aVis; varying vec3 vL, vN; varying float vG, vO, vV;
void main(){ vL = position; vN = normal; vG = aGlow; vO = aOpen; vV = aVis; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; varying vec3 vL, vN; varying float vG, vO, vV;
${EYE_GLSL}
void main(){
  float up = opU(vL.x, vO), lo = opL(vL.x, vO), ax = abs(vL.x);
  if (ax < EW && vL.y < up && vL.y > lo) discard;  // l'ouverture de l'œil
  float dE = ax < EW ? min(abs(vL.y - up), abs(vL.y - lo)) : length(vec2(ax - EW, vL.y + 0.05));
  float rr = length(vec2(vL.x / 1.08, vL.y / 0.86));
  float al = smoothstep(1.55, 1.05, rr) * vV;
  if (al < 0.02) discard;
  float l = 0.3 + 0.7 * clamp(dot(normalize(vN), normalize(vec3(0.15, 0.7, 0.7))), 0.0, 1.0);
  vec3 c = vec3(0.04, 0.027, 0.024) * l * smoothstep(1.6, 0.9, rr);
  float cr = exp(-pow((vL.y - upE(vL.x) - 0.17) / 0.045, 2.0)) * step(ax, EW);  // le pli de la paupière
  c *= 1.0 - 0.65 * cr;
  c = mix(c, vec3(0.3, 0.1, 0.09) * (0.4 + 0.6 * vG), exp(-dE * dE / 0.0008) * 0.85);  // le bord humide
  c += uCol * vG * (0.28 * exp(-dE * 10.0) + 0.025 * exp(-dE * 2.5));  // la lueur de l'œil sur la peau
  gl_FragColor = vec4(c, al); }` }), NE);
  // les cils : des rubans fins plantés sur le bord des paupières, qui suivent l'ouverture
  const lashGeo = (() => {
    const L = [], R = [], I = [];
    let v = 0;
    const one = (u, low, rr) => {
      for (let s = 0; s <= 4; s++) for (const sd of [-1, 1]) { L.push(u, s / 4, sd, low); R.push(rr); }
      for (let s = 0; s < 4; s++) { const a = v + s * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      v += 10;
    };
    for (let k = 0; k < 56; k++) one(-1 + (2 * (k + 0.5)) / 56 + (rnd() - 0.5) * 0.025, 0, rnd());
    for (let k = 0; k < 16; k++) one(-0.8 + (1.6 * (k + 0.5)) / 16 + (rnd() - 0.5) * 0.04, 1, rnd());
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(R.length * 3), 3));
    g.setAttribute('lp', new T.Float32BufferAttribute(L, 4)); g.setAttribute('lr', new T.Float32BufferAttribute(R, 1));
    g.setIndex(I);
    return g;
  })();
  lashGeo.setAttribute('aOpen', aOpen); lashGeo.setAttribute('aVis', aVis);
  const lash = new T.InstancedMesh(lashGeo, new T.ShaderMaterial({ fog: false, side: T.DoubleSide,
    vertexShader: `attribute vec4 lp; attribute float lr, aOpen, aVis; varying float vA;
${EYE_GLSL}
void main(){
  float q = lp.x, t = lp.y, low = lp.w, o = aOpen, x0 = q * EW * 0.96;
  float y0 = low > 0.5 ? opL(x0, o) : opU(x0, o), z0 = dome(x0, y0) + 0.012;
  float len = (low > 0.5 ? 0.09 * (1.0 - 0.6 * q * q) : 0.3 * (1.0 - 0.55 * q * q)) * (0.65 + 0.6 * lr);
  float ys = low > 0.5 ? -1.0 : mix(-0.5, 1.0, o);
  // un cil courbé : il part vers l'avant puis remonte (ou descend en bas), un peu écarté vers les coins
  vec3 p = vec3(x0 + q * 0.45 * t * len + (lr - 0.5) * 0.05 * t * len, y0 + ys * (0.15 * t + 0.85 * t * t) * len, z0 + (1.0 * t - 0.35 * t * t) * len);
  p.x += lp.z * (low > 0.5 ? 0.008 : 0.012) * (1.0 - 0.9 * t);
  vA = aVis;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying float vA; void main(){ if (vA < 0.3) discard; gl_FragColor = vec4(0.014, 0.01, 0.01, 1.0); }` }), NE);
  // halos : une lueur douce par œil (additif), plus discrète que l'œil
  const haloGeo = new T.PlaneGeometry(1, 1);
  const aHal = new T.InstancedBufferAttribute(new Float32Array(NE), 1);
  haloGeo.setAttribute('aGlow', aHal);
  const halo = new T.InstancedMesh(haloGeo, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, uniforms: { uCol },
    vertexShader: `attribute float aGlow; varying vec2 vUv; varying float vG;
void main(){ vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float s = length(instanceMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(c, 1.0); mv.xy += position.xy * s; mv.z += s * 0.25; gl_Position = projectionMatrix * mv; vUv = uv; vG = aGlow; }`,
    fragmentShader: `uniform vec3 uCol; varying vec2 vUv; varying float vG;
void main(){ vec2 p = (vUv - 0.5) * 2.0; float d = length(vec2(p.x, p.y * 1.8)); float a = exp(-d * d * 6.0) * 0.4 + exp(-abs(p.y) * 34.0) * exp(-p.x * p.x * 4.0) * 0.15;
  gl_FragColor = vec4(uCol * a * vG, 1.0); }` }), NE);
  for (const m of [ball, skin, lash, halo]) { m.frustumCulled = false; sc.add(m); }
  skin.renderOrder = 1;
  // poussière qui flotte le long de son chemin
  const motes = [];
  for (let k = 0; k < 700; k++) {
    motes.push({ p: [(rnd() - 0.5) * 11, 0.1 + rnd() * 5, -6 + rnd() * (zEnd + 14)], v: [(rnd() - 0.5) * 0.2, 0.05 + rnd() * 0.12, (rnd() - 0.5) * 0.2], t: -2 - rnd() * 3, life: dur + 6, size: 0.004 + rnd() * 0.006, c: rnd() < 0.6 ? 0x9aa4b8 : col.getHex(), k: 0.6, g: 0 });
  }
  const dust = w3SpSparks(T, motes, true, true);
  sc.add(dust);
  const tmpQ = new T.Quaternion(), tmpM = new T.Matrix4(), v = new T.Vector3(), tgt = new T.Vector3(), sz = new T.Vector3();
  const mk = new T.Vector3(), Yv = new T.Vector3(0, 1, 0), q = new T.Quaternion(), tw = new T.Quaternion(), one = new T.Vector3(1, 1, 1), pa = new T.Vector3(), pb = new T.Vector3(), Bw = new T.Vector3(), head = new T.Vector3();
  const hz = (x) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };
  const setColor = (hex) => { col.set(hex); uCol.value = col; for (const l of [...glowL, pullL]) l.color.set(col); };
  return {
    plan,
    setColor,
    update(t, kick, cam) {
      dust.material.uniforms.uT.value = t;
      const w = w3dRegardAt(plan, t);
      // les à-coups en cours
      const hits = [], R = new Array(NC).fill(null);
      for (const p of plan.pulls) {
        if (t < p.t - W3D_REG_PULL.pre - 0.05 || t > p.t + W3D_REG_PULL.fade + 1.2) continue;
        const r = w3dRegardPull(plan, p, t);
        hits.push({ at: p.at, r });
        if (!R[p.chain] || r.glow > R[p.chain].glow) R[p.chain] = r;
      }
      w3SpPose(man, w3SpRegWalk(w, hits));
      man.root.updateMatrixWorld(true);
      // lumières qui le suivent
      top.position.set(0.4, 8.5, w.z + 0.6); top.target.position.set(0, 0.6, w.z + 0.3);
      rim.position.set(-2.5 * plan.mir, 3, w.z - 5); rim.target.position.set(0, 1, w.z);
      fill.position.set(cam.position.x * 0.7, cam.position.y + 0.6, w.z + (cam.position.z - w.z) * 0.7);
      glowL.forEach((l, k) => l.position.set((k % 2 ? -1 : 1) * 5.5, 4.2 + (k >> 1) * 1.5, w.z + (k >> 1 ? 4 : -3)));
      // les chaînes, du corps jusqu'au fond du noir
      let li = 0, pullG = 0, shake = 0;
      plan.chains.forEach((c, ci) => {
        const a = ATT[c.at];
        man.J[a[0]].localToWorld(Bw.set(a[1], a[2], a[3]));
        const A = pa.set(c.A[0], c.A[1], c.A[2]), L = A.distanceTo(Bw), Lr = Math.min(L, VIS);
        const r = R[ci], taut = w3dRegardTaut(plan, ci, t), G = r ? r.glow : 0;
        const sag = (1 - taut) * c.sag * Math.min(L, 25) * 0.07;
        const wob = r ? Math.max(0, 1 - Math.abs(r.u - 0.15) / 0.5) * 0.06 : 0;  // la chaîne vibre quand elle se tend d'un coup
        const front = r ? Lr * (1 - r.wave) : 0;
        const at = (d, o) => {
          const s = d / L;
          o.copy(Bw).lerp(A, s);
          o.y -= sag * 4 * s * (1 - s);
          if (wob) { const f = Math.sin(d * 3.1 - t * 38) * wob * (1 - s); o.x += f; o.y += f * 0.6; }
          o.y = Math.max(o.y, 0.035);
          return o;
        };
        const n = Math.round(Lr / pitch);
        for (let k = 0; k < n; k++) {
          const d = (k + 0.5) * pitch, p = at(d, v), dn = at(Math.min(L, d + 0.02), tgt).sub(at(Math.max(0, d - 0.02), sz)).normalize();
          at(d, p);
          q.setFromUnitVectors(Yv, dn).multiply(tw.setFromAxisAngle(Yv, (k % 2) * Math.PI / 2 + 0.25));
          chainM.setMatrixAt(li, tmpM.compose(p, q, one));
          let g = 0;
          if (G > 0) {
            const lit = w3SpC01((d - front) / 1.2 + 0.5), band = r.wave < 1 ? Math.exp(-(((d - front) / 0.8) ** 2)) * 2 : 0;
            g = G * (lit * 1.7 + band) * (0.85 + 0.15 * Math.sin(d * 2 - t * 9));
          }
          aGl.array[li++] = g;
        }
        if (G > pullG) { pullG = G; pullL.position.copy(Bw); }
        if (r && r.u > 0 && r.u < 0.35) shake = Math.max(shake, (1 - r.u / 0.35) * r.yank);
      });
      chainM.count = li;
      chainM.instanceMatrix.needsUpdate = true; aGl.needsUpdate = true;
      pullL.intensity = pullG * 9;
      // les yeux : le globe le suit du regard (petites saccades), l'amande suit avec retard ; certains se tournent vers la caméra à la fin
      man.J.head.localToWorld(head.set(0, 0.08, 0.04));
      const wl = w3dRegardAt(plan, t - 0.9);
      let sum = 0;
      for (let i = 0; i < NE; i++) {
        const e = E[i], op = w3dEyeOpen(plan, e, t), ep = w3dEyePos(plan, e, t), vis = w3SpC01((t - e.open + 1.2) / 1.0);
        const p = v.set(ep[0], ep[1], ep[2]);
        const per = 1.2 + hz(i) * 1.2, k = Math.floor((t + e.ph) / per), u = w3SpC01(((t + e.ph) % per) / 0.12);
        const j0 = [hz(i * 3 + k) - 0.5, hz(i * 5 + k) - 0.5], j1 = [hz(i * 3 + k + 1) - 0.5, hz(i * 5 + k + 1) - 0.5];
        tgt.set(head.x + (j0[0] + (j1[0] - j0[0]) * u) * 0.4, head.y + (j0[1] + (j1[1] - j0[1]) * u) * 0.3, head.z);
        mk.set(0, 1.45, wl.z + 0.15);  // l'amande : vers lui, avec un temps de retard
        const watch = e.look > 0.72 ? w3SpEase((t - plan.tl.look - e.look * 0.6) / 0.5) : 0;  // « ils te voient »
        if (watch > 0) { tgt.lerp(cam.position, watch); mk.lerp(cam.position, watch); }
        const s = vis < 0.02 ? 1e-4 : e.s * (1 + 0.03 * Math.sin(t * 2 + e.ph));
        sz.set(s, s, s);
        tmpM.lookAt(tgt, p, Yv); tmpQ.setFromRotationMatrix(tmpM);
        ball.setMatrixAt(i, tmpM.compose(p, tmpQ, sz));
        const dir = tgt.clone().sub(p).normalize();
        tmpM.lookAt(mk, p, Yv); tmpQ.setFromRotationMatrix(tmpM);
        tmpM.compose(p, tmpQ, sz);
        skin.setMatrixAt(i, tmpM); lash.setMatrixAt(i, tmpM);
        const g = op * (1 + 0.7 * kick + 0.6 * pullG) * (0.85 + 0.15 * Math.sin(t * 3.1 + e.ph * 2));
        aGlow.array[i] = g; aOpen.array[i] = op; aVis.array[i] = vis;
        aHal.array[i] = g * (0.4 + 0.5 * (1 - w3dEyeNear(plan, t)) * 3);
        halo.setMatrixAt(i, tmpM.compose(p.addScaledVector(dir, -s * 0.6), tmpQ.identity(), sz.set(s * 3.4, s * 3.4, s * 3.4)));  // derrière le globe : la lueur autour, pas sur la pupille
        sum += op;
      }
      for (const m of [ball, skin, lash, halo]) m.instanceMatrix.needsUpdate = true;
      aGlow.needsUpdate = true; aHal.needsUpdate = true; aOpen.needsUpdate = true; aVis.needsUpdate = true;
      const avg = sum / NE;
      for (const l of glowL) l.intensity = avg * (7 + 6 * kick) + pullG * 4;
      top.intensity = 60 + 30 * (1 - avg * 0.5);
      return { shake: kick * 0.01 + shake * 0.05, flash: shake * 0.05 };
    },
  };
}

// ================= 7. La reine
// assemble des géométries (normales gardées : surfaces lisses) en une seule, sans index
function w3SpJoin(T, list) {
  const parts = list.map((g) => { const n = g.index ? g.toNonIndexed() : g; if (!n.attributes.normal) n.computeVertexNormals(); return n; });
  const cnt = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  return out;
}
// profil tourné (rayon, hauteur) lissé : moulures d'une pièce d'échecs
function w3SpLathe(T, prof, seg = 64) {
  const pts = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    for (let k = 0; k < 4; k++) { const u = k / 4; pts.push(new T.Vector2(r0 + (r1 - r0) * u, y0 + (y1 - y0) * u)); }
  }
  pts.push(new T.Vector2(...prof[prof.length - 1]));
  // lissage léger (les moulures restent nettes, les marches disparaissent)
  const sm = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p.clone() : new T.Vector2((pts[i - 1].x + 2 * p.x + pts[i + 1].x) / 4, (pts[i - 1].y + 2 * p.y + pts[i + 1].y) / 4)));
  const g = new T.LatheGeometry(sm, seg);
  g.computeVertexNormals();
  return g;
}
// la reine (hauteur 1) : socle à moulures, fût fin, collerette, corps évasé, couronne à pointes, boule
const W3SP_QUEEN_BALL = [0, 0.955, 0];
function w3SpQueenGeo(T) {
  const body = w3SpLathe(T, [[0, 0], [0.36, 0], [0.37, 0.025], [0.36, 0.05], [0.33, 0.065], [0.34, 0.085], [0.3, 0.1], [0.25, 0.12], [0.24, 0.135], [0.2, 0.15],
    [0.16, 0.2], [0.13, 0.3], [0.11, 0.42], [0.105, 0.5], [0.16, 0.54], [0.17, 0.555], [0.15, 0.57], [0.12, 0.585], [0.115, 0.6], [0.13, 0.66], [0.17, 0.74],
    [0.2, 0.8], [0.215, 0.83], [0.2, 0.845], [0.16, 0.85], [0.12, 0.86], [0.1, 0.875], [0.075, 0.885], [0.06, 0.895], [0, 0.9]]);
  const parts = [body];
  for (let k = 0; k < 14; k++) {  // la couronne : une rangée de petites perles posées sur le bord
    const a = (k / 14) * Math.PI * 2;
    const sp = new T.SphereGeometry(0.026, 16, 12); sp.translate(Math.cos(a) * 0.196, 0.852, Math.sin(a) * 0.196); parts.push(sp);
  }
  const ball = new T.SphereGeometry(0.055, 24, 18); ball.translate(...W3SP_QUEEN_BALL); parts.push(ball);
  const neck = w3SpLathe(T, [[0, 0.88], [0.045, 0.885], [0.03, 0.91], [0.025, 0.925], [0, 0.93]], 24); parts.push(neck);
  return w3SpJoin(T, parts);
}
// pièces noires dans l'ombre (pion, roi)
function w3SpPawnGeo(T, s = 0.62) {
  const g = w3SpJoin(T, [w3SpLathe(T, [[0, 0], [0.3, 0], [0.31, 0.03], [0.28, 0.06], [0.22, 0.1], [0.16, 0.14], [0.12, 0.3], [0.1, 0.44], [0.17, 0.47], [0.16, 0.5], [0.09, 0.52], [0, 0.53]], 40),
    (() => { const b = new T.SphereGeometry(0.15, 24, 16); b.translate(0, 0.64, 0); return b; })()]);
  g.scale(s, s, s);
  return g;
}
function w3SpKingGeo(T) {
  const parts = [w3SpLathe(T, [[0, 0], [0.37, 0], [0.38, 0.03], [0.34, 0.07], [0.27, 0.11], [0.2, 0.15], [0.15, 0.3], [0.12, 0.5], [0.18, 0.54], [0.17, 0.57], [0.13, 0.6], [0.15, 0.72], [0.21, 0.86], [0.2, 0.9], [0.1, 0.92], [0, 0.93]], 48)];
  const v = new T.BoxGeometry(0.05, 0.22, 0.05); v.translate(0, 1.04, 0); parts.push(v);
  const h = new T.BoxGeometry(0.16, 0.05, 0.05); h.translate(0, 1.06, 0); parts.push(h);
  return w3SpJoin(T, parts);
}
// la main droite (sculptée, en mètres) : poignet en 0, doigts vers +z, dos de la main vers +y, pouce côté -x.
// L'index est tendu (un tout petit peu courbé), les autres doigts se replient doucement.
const W3SP_HAND_F = [
  { x: -0.027, y: 0.002, z: 0.094, sp: -0.07, L: [0.041, 0.025, 0.02], r: [0.0104, 0.0094, 0.0083, 0.007], c: [0.06, 0.07, 0.05] },
  { x: -0.008, y: 0.003, z: 0.098, sp: -0.01, L: [0.046, 0.029, 0.021], r: [0.0108, 0.0098, 0.0086, 0.0072], c: [0.95, 1.15, 0.65] },
  { x: 0.011, y: 0.001, z: 0.095, sp: 0.06, L: [0.043, 0.027, 0.02], r: [0.0103, 0.0093, 0.0082, 0.0069], c: [1.05, 1.2, 0.65] },
  { x: 0.028, y: -0.002, z: 0.086, sp: 0.14, L: [0.033, 0.02, 0.018], r: [0.0092, 0.0082, 0.0073, 0.0062], c: [1.1, 1.2, 0.62] },
];
function w3SpFinger(f) {
  let p = [0, 0, 0], a = 0;
  const pts = [p], ns = [], ds = [];
  for (let j = 0; j < 3; j++) {
    a += f.c[j];
    const d = [0, -Math.sin(a), Math.cos(a)];
    p = [p[0], p[1] + d[1] * f.L[j], p[2] + d[2] * f.L[j]];
    pts.push(p); ds.push(d); ns.push([0, Math.cos(a), Math.sin(a)]);
  }
  const cs = Math.cos(f.sp), sn = Math.sin(f.sp);
  const R = ([x, y, z]) => [x * cs + z * sn, y, -x * sn + z * cs];
  return { W: pts.map((q) => { const v = R(q); return [f.x + v[0], f.y + v[1], f.z + v[2]]; }), D: ds.map(R), N: ns.map(R) };
}
function w3SpHandGeo(T) {
  const sk = { tag: 'skin' }, P = [];
  P.push(spEll([0, 0.001, -0.1], [0.032, 0.026, 0.1], { ...sk, k: 0.02 }));
  P.push(spEll([0, -0.004, -0.06], [0.031, 0.022, 0.055], { ...sk, k: 0.03 }));
  P.push(spEll([0, 0, -0.008], [0.029, 0.018, 0.034], { ...sk, k: 0.025 }));
  P.push(spBox([0.002, 0, 0.052], [0.035, 0.0075, 0.039], 0.011, { ...sk, k: 0.02 }));
  P.push(spEll([0.002, 0.004, 0.058], [0.041, 0.011, 0.046], { ...sk, k: 0.015 }));
  P.push(spEll([-0.023, -0.009, 0.03], [0.02, 0.014, 0.031], { ...sk, k: 0.02 }));
  P.push(spEll([0.028, -0.008, 0.042], [0.015, 0.011, 0.034], { ...sk, k: 0.02 }));
  const tips = [];
  for (let i = 0; i < 3; i++) { const a = W3SP_HAND_F[i], b = W3SP_HAND_F[i + 1]; P.push(spEll([(a.x + b.x) / 2, (a.y + b.y) / 2 - 0.002, (a.z + b.z) / 2 + 0.006], [0.011, 0.0065, 0.009], { ...sk, k: 0.008 })); }
  for (const f of W3SP_HAND_F) {
    const { W, D, N } = w3SpFinger(f);
    for (let j = 0; j < 3; j++) P.push(spCone(W[j], W[j + 1], f.r[j], f.r[j + 1], { ...sk, k: j ? 0.004 : 0.012 }));
    P.push(spEll([W[0][0], W[0][1] + 0.006, W[0][2] - 0.003], [0.0105, 0.0068, 0.011], { ...sk, k: 0.01 }));  // jointure (le relief du poing)
    for (let j = 1; j < 3; j++) P.push(spEll(W[j].map((v, i) => v + N[j - 1][i] * f.r[j] * 0.25), [f.r[j] * 1.04, f.r[j] * 0.9, f.r[j] * 0.95], { ...sk, k: 0.004 }));
    // pulpe du bout du doigt, et l'ongle (bombé, un peu plus clair)
    const d = D[2], n = N[2], x = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]];
    const mid = W[2].map((v, i) => v + (W[3][i] - v) * 0.6);
    P.push(spEll(mid.map((v, i) => v - n[i] * f.r[3] * 0.25), [f.r[3] * 1.06, f.r[3] * 0.86, f.L[2] * 0.48], { ...sk, k: 0.004 }, [x, n, d]));
    P.push(spEll(W[2].map((v, i) => v + (W[3][i] - v) * 0.66 + n[i] * f.r[3] * 0.86), [f.r[3] * 0.78, 0.0013, f.L[2] * 0.4], { tag: 'nail', k: 0.0016 }, [x, n, d]));
    // tendon sur le dos de la main
    P.push(spCone([f.x * 0.35, 0.011, 0.012], [f.x, 0.0105, 0.084], 0.0022, 0.0026, { ...sk, k: 0.007 }));
    tips.push(W[3]);
  }
  // le pouce
  const TH = [[-0.025, -0.008, 0.012], [-0.045, -0.017, 0.046], [-0.05, -0.028, 0.073], [-0.045, -0.037, 0.095]], TR = [0.016, 0.0118, 0.0104, 0.0091];
  for (let j = 0; j < 3; j++) P.push(spCone(TH[j], TH[j + 1], TR[j], TR[j + 1], { ...sk, k: j ? 0.005 : 0.016 }));
  P.push(spEll(TH[2], [0.0108, 0.0098, 0.0104], { ...sk, k: 0.004 }));
  {
    const d = TH[3].map((v, i) => v - TH[2][i]), l = Math.hypot(...d); for (let i = 0; i < 3; i++) d[i] /= l;
    let n = [-0.85, 0.3, 0.1]; const k = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; n = n.map((v, i) => v - d[i] * k); const ln = Math.hypot(...n); n = n.map((v) => v / ln);
    const x = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]];
    P.push(spEll(TH[2].map((v, i) => v + (TH[3][i] - v) * 0.62 + n[i] * TR[3] * 0.86), [TR[3] * 0.8, 0.0013, 0.0105], { tag: 'nail', k: 0.0016 }, [x, n, d]));
  }
  const knuck = W3SP_HAND_F.map((f) => [f.x, f.y + 0.008, f.z]);
  const paint = (c, p, x, y, z) => {
    if (p?.tag === 'nail') { c.setRGB(0.93, 0.8, 0.76); return; }
    let red = 0;
    for (const t of tips) red = Math.max(red, 1 - Math.hypot(x - t[0], y - t[1], z - t[2]) / 0.02);
    for (const k of knuck) red = Math.max(red, 0.6 * (1 - Math.hypot(x - k[0], y - k[1], z - k[2]) / 0.014));
    const n = spFbm(x * 180, y * 180, z * 180, 3);
    c.setRGB(0.8, 0.6, 0.49).lerp(new T.Color(0.85, 0.52, 0.45), w3SpC01(red) * 0.4).multiplyScalar(0.95 + 0.1 * n);
    if (y < -0.004 && z > 0 && z < 0.1) c.multiplyScalar(1.04);  // paume un peu plus claire
  };
  const g = w3SpSculpt(T, P, 0.0017, paint, (p) => (p?.tag === 'nail' ? 1 : 0), 0.006);
  // le bout de l'index : là où il touche (et la direction du doigt)
  const ix = w3SpFinger(W3SP_HAND_F[0]);
  const d = ix.D[2], r = W3SP_HAND_F[0].r[3];
  return { g, tip: ix.W[3].map((v, i) => v + d[i] * r * 0.98), dir: d };
}
// des morceaux : chaque triangle va à la graine la plus proche (cellules de Voronoï) → éclats qui s'emboîtent
function w3SpShatter(T, geo, n, rnd) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color?.array;
  const nt = P.length / 9;
  const seeds = [];
  for (let k = 0; k < n; k++) { const t = Math.floor(rnd() * nt) * 9; seeds.push([(P[t] + P[t + 3] + P[t + 6]) / 3, (P[t + 1] + P[t + 4] + P[t + 7]) / 3, (P[t + 2] + P[t + 5] + P[t + 8]) / 3]); }
  const own = new Int32Array(nt), cnt = new Int32Array(n);
  for (let t = 0; t < nt; t++) {
    const x = (P[t * 9] + P[t * 9 + 3] + P[t * 9 + 6]) / 3, y = (P[t * 9 + 1] + P[t * 9 + 4] + P[t * 9 + 7]) / 3, z = (P[t * 9 + 2] + P[t * 9 + 5] + P[t * 9 + 8]) / 3;
    let b = 0, bd = Infinity;
    for (let k = 0; k < n; k++) { const s = seeds[k], d = (x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2; if (d < bd) { bd = d; b = k; } }
    own[t] = b; cnt[b]++;
  }
  const chunks = [];
  for (let k = 0; k < n; k++) {
    if (!cnt[k]) continue;
    const m = cnt[k] * 9, pos = new Float32Array(m), nor = new Float32Array(m), p0 = new Float32Array(m), col = C ? new Float32Array(m) : null;
    let o = 0;
    const c = [0, 0, 0];
    for (let t = 0; t < nt; t++) if (own[t] === k) {
      pos.set(P.subarray(t * 9, t * 9 + 9), o); nor.set(N.subarray(t * 9, t * 9 + 9), o); if (col) col.set(C.subarray(t * 9, t * 9 + 9), o);
      for (let v = 0; v < 3; v++) { c[0] += P[t * 9 + v * 3]; c[1] += P[t * 9 + v * 3 + 1]; c[2] += P[t * 9 + v * 3 + 2]; }
      o += 9;
    }
    c[0] /= m / 3; c[1] /= m / 3; c[2] /= m / 3;
    p0.set(pos);
    for (let i = 0; i < m; i += 3) { pos[i] -= c[0]; pos[i + 1] -= c[1]; pos[i + 2] -= c[2]; }
    const cg = new T.BufferGeometry();
    cg.setAttribute('position', new T.BufferAttribute(pos, 3)); cg.setAttribute('normal', new T.BufferAttribute(nor, 3)); cg.setAttribute('aP0', new T.BufferAttribute(p0, 3));
    if (col) cg.setAttribute('color', new T.BufferAttribute(col, 3));
    chunks.push({ geo: cg, c });
  }
  return { chunks, seeds };
}
// matière qui brille de l'intérieur puis se fissure : lueur (bords + cœur), fissures le long des cellules de
// Voronoï des éclats, qui partent du point de contact
function w3SpGlowMat(T, mat, seeds, U) {
  const S = seeds.map((s) => new T.Vector3(...s));
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSeeds: { value: S }, uCol: U.col, uContact: U.contact, uCrackR: U.crackR, uGlow: U.glow, uHot: U.hot, uVein: U.vein });
    sh.vertexShader = `attribute vec3 aP0; varying vec3 vP0;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP0 = aP0;');
    sh.fragmentShader = `varying vec3 vP0; uniform vec3 uSeeds[${S.length}]; uniform vec3 uCol, uContact; uniform float uCrackR, uGlow, uHot, uVein;
${W3_NOISE_GLSL}
${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
  if (uVein > 0.0) { float vn = w3vn(vP0.xy * 6.0 + vP0.z * 3.0) * 0.6 + w3vn(vP0.yz * 14.0) * 0.4; float vv = smoothstep(0.06, 0.0, abs(vn - 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.68, 0.66), vv * uVein * 0.45); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { float d1 = 1e9, d2 = 1e9;
    for (int i = 0; i < ${S.length}; i++) { float d = distance(vP0, uSeeds[i]); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    float e = d2 - d1;
    float reach = smoothstep(uCrackR, uCrackR - 0.12, distance(vP0, uContact));
    float cr = (1.0 - smoothstep(0.0, 0.0075, e)) * reach;
    float core = (1.0 - smoothstep(0.0, 0.0022, e)) * reach;
    float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.5);
    float near = exp(-distance(vP0, uContact) * 4.0);
    vec3 em = uCol * (uGlow * (0.06 + 1.1 * fres + 1.6 * near) + cr * uHot * 3.5) + mix(uCol, vec3(1.0), 0.5) * core * uHot * 2.5;
    if (!gl_FrontFacing) em = uCol * (1.5 + 3.0 * uHot);
    diffuseColor.rgb *= 1.0 - min(0.6, uGlow * 0.4 + cr * 0.6);
    totalEmissiveRadiance += em; }`);
  };
  return mat;
}
// billboard doux et additif (halo, cœur de la supernova)
function w3SpGlowSprite(T, col, a = 1) {
  const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending, fog: false,
    uniforms: { uCol: { value: col }, uA: { value: a }, uW: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(modelMatrix[0].xyz); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uCol; uniform float uA, uW; varying vec2 vUv;
void main(){ vec2 p = (vUv - 0.5) * 2.0; float d = length(p); float a = exp(-d * d * 7.0) * 0.55 + exp(-d * d * 50.0) * 1.0;
  float ray = pow(max(0.0, 1.0 - abs(p.y) * 18.0), 3.0) * exp(-abs(p.x) * 2.2) + pow(max(0.0, 1.0 - abs(p.x) * 18.0), 3.0) * exp(-abs(p.y) * 2.2);
  vec3 c = mix(uCol, vec3(1.0), min(1.0, exp(-d * d * 60.0) * 0.7 + uW));
  gl_FragColor = vec4(c * (a + ray * 0.5) * uA, 1.0); }` }));
  m.frustumCulled = false;
  return m;
}
function w3SpReine(S, cfg, dur) {
  const T = S.T, sc = S.scene, rnd = w3dRng(cfg.seed * 11 + 4);
  const plan = w3dSpecialPlan('reine', dur, cfg.seed, cfg.camera.seed);
  const tl = plan.tl;
  const col = new T.Color(cfg.spc?.reine || '#a35cff');
  sc.background = new T.Color(0x030305);
  sc.fog = new T.FogExp2(0x030305, 0.07);
  const hemi = new T.HemisphereLight(0x2e2c30, 0x060505, 0.3);
  sc.add(hemi);
  const key = new T.SpotLight(0xfff0dc, 26, 9, 0.36, 0.7, 1.5);
  { const a = plan.ah + 1.9 * plan.mir; key.position.set(Math.sin(a) * 2.2, 4.6, Math.cos(a) * 2.2); }
  key.target.position.set(0, 0.45, 0);
  key.castShadow = true; key.shadow.mapSize.set(S.opts.shadowSize || 1024, S.opts.shadowSize || 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  sc.add(key, key.target);
  const rim = new T.DirectionalLight(0xc8cfe0, 0.6); rim.position.set(-Math.sin(plan.ah) * 3, 1.5, -Math.cos(plan.ah) * 3); sc.add(rim);
  const touchL = new T.PointLight(col, 0, 6, 1.6); sc.add(touchL);
  const novaL = new T.PointLight(col, 0, 40, 1.2); novaL.position.set(0, 0.8, 0); sc.add(novaL);
  // l'échiquier : cases laquées noires et ivoire, bordure en bois sombre
  const SQ = 0.55;
  const board = new T.Mesh(new T.BoxGeometry(SQ * 8 + 0.5, 0.14, SQ * 8 + 0.5), new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 }));
  board.material.onBeforeCompile = (sh) => {
    sh.vertexShader = `varying vec3 vBW;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vBW;\n${W3_NOISE_GLSL}\n${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
  { vec2 q = (vBW.xz + ${(SQ * 4).toFixed(3)}) / ${SQ.toFixed(3)}; float inb = step(0.0, q.x) * step(q.x, 8.0) * step(0.0, q.y) * step(q.y, 8.0);
    float ck = mod(floor(q.x) + floor(q.y), 2.0); float n = w3vn(vBW.xz * 9.0) * 0.5 + w3vn(vBW.xz * 31.0) * 0.5;
    vec3 ivory = vec3(0.78, 0.74, 0.66) * (0.92 + 0.12 * n), ebony = vec3(0.025, 0.022, 0.024) * (0.85 + 0.3 * n), wood = vec3(0.09, 0.05, 0.03) * (0.8 + 0.4 * w3vn(vec2(vBW.x * 2.0, vBW.z * 40.0)));
    diffuseColor.rgb = vBW.y < 0.0 ? wood * 0.6 : mix(wood, mix(ebony, ivory, ck), inb); }`);
  };
  board.position.set(SQ * 0.5, -0.07, SQ * 0.5);
  board.receiveShadow = true;
  sc.add(board);
  const floor = new T.Mesh(new T.CircleGeometry(80, 48), new T.MeshStandardMaterial({ color: 0x050507, roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.62; sc.add(floor);
  // la reine (marbre blanc) et la main, en éclats déjà découpés (ils ne se voient qu'à la fissure)
  const U = { col: { value: col }, contact: { value: new T.Vector3() }, crackR: { value: 0 }, glow: { value: 0 }, hot: { value: 0 }, vein: { value: 1 } };
  const UH = { col: U.col, contact: { value: new T.Vector3() }, crackR: { value: 0 }, glow: { value: 0 }, hot: { value: 0 }, vein: { value: 0 } };
  let qg = W3SP_CACHE.get('queen');
  if (!qg) { qg = w3SpQueenGeo(T); W3SP_CACHE.set('queen', qg); }
  const qs = w3SpShatter(T, qg, 30, w3dRng(5));
  const qMat = w3SpGlowMat(T, new T.MeshPhysicalMaterial({ color: 0xf1ece4, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.2, emissive: 0x000000, side: T.DoubleSide }), qs.seeds, U);
  const queen = new T.Group();
  sc.add(queen);
  const qch = qs.chunks.map((c) => { const m = new T.Mesh(c.geo, qMat); m.position.set(...c.c); m.castShadow = m.receiveShadow = true; queen.add(m); return { m, c: c.c, ...w3SpFly(rnd, c.c, W3SP_QUEEN_BALL) }; });
  let hd = W3SP_CACHE.get('hand');
  if (!hd) { hd = w3SpHandGeo(T); hd.g.scale(10, 10, 10); hd.tip = hd.tip.map((v) => v * 10); W3SP_CACHE.set('hand', hd); }
  const hs = w3SpShatter(T, hd.g, 36, w3dRng(9));
  const hMat = w3SpGlowMat(T, new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new T.Color(0xffc2a6), clearcoat: 0.08, clearcoatRoughness: 0.5, side: T.DoubleSide }), hs.seeds, UH);
  UH.contact.value.set(...hd.tip);
  const hand = new T.Group(), handIn = new T.Group();
  hand.add(handIn); sc.add(hand);
  handIn.position.set(-hd.tip[0], -hd.tip[1], -hd.tip[2]);  // le bout de l'index sur l'origine du groupe
  const hch = hs.chunks.map((c) => { const m = new T.Mesh(c.geo, hMat); m.position.set(...c.c); m.castShadow = m.receiveShadow = true; handIn.add(m); return { m, c: c.c, ...w3SpFly(rnd, c.c, hd.tip) }; });
  // la manche (tissu noir) : l'avant-bras disparaît dedans, loin dans le noir
  const sleeve = new T.Mesh(new T.CylinderGeometry(0.44, 0.5, 4.5, 24, 1, true), new T.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.9, side: T.DoubleSide }));
  sleeve.rotation.x = Math.PI / 2; sleeve.position.set(0, 0.02, -1.25 - 2.25); sleeve.castShadow = false; handIn.add(sleeve);
  // orientation de la main : le doigt suit la direction du plan, la paume vers le bas
  const hq = new T.Quaternion();
  {
    const d0 = new T.Vector3(...hd.dir).normalize(), d = new T.Vector3(...w3dQueenHand(plan, tl.touch).d).normalize();
    const q1 = new T.Quaternion().setFromUnitVectors(d0, d);
    const up = new T.Vector3(0, 1, 0).applyQuaternion(q1);
    const want = new T.Vector3(0, 1, 0).addScaledVector(d, -d.y).normalize();
    const ang = Math.atan2(new T.Vector3().crossVectors(up, want).dot(d), up.dot(want));
    hq.setFromAxisAngle(d, ang - 0.25 * plan.mir).multiply(q1);
  }
  hand.quaternion.copy(hq);
  // les autres pièces, noires, dans l'ombre
  const ebony = new T.MeshPhysicalMaterial({ color: 0x0c0b0d, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
  const pawn = w3SpPawnGeo(T), king = w3SpKingGeo(T);
  // (jamais entre la caméra et la reine avant l'explosion)
  const hidesQueen = (x, z) => {
    for (let t = 0; t < tl.boom; t += 0.1) {
      const c = w3dSpecialCam(plan, t), dx = -c.x, dz = -c.z, l2 = dx * dx + dz * dz;
      const u = Math.max(0, Math.min(1, ((x - c.x) * dx + (z - c.z) * dz) / l2));
      if (Math.hypot(c.x + dx * u - x, c.z + dz * u - z) < 0.5) return true;
    }
    return false;
  };
  const others = [[-2, -1, pawn], [-1, -2, pawn], [1, -3, pawn], [-3, 1, pawn], [-2, -3, king], [2, 2, pawn], [3, -1, pawn], [-1, 3, pawn], [2, -2, king], [-3, -2, pawn]]
    .filter(([i, j]) => !hidesQueen(i * SQ, j * SQ)).slice(0, 6).map(([i, j, g]) => {
    const m = new T.Mesh(g, ebony); m.position.set(i * SQ, 0, j * SQ); m.castShadow = m.receiveShadow = true; sc.add(m);
    const p = m.position.clone(), d = Math.hypot(p.x, p.z);
    return { m, p, d, v: new T.Vector3(p.x / d, 0.35 + rnd() * 0.4, p.z / d).multiplyScalar(5 + rnd() * 4), w: new T.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(9) };
  });
  // halos (le contact, puis tout l'objet), cœur et onde de la supernova
  const haloC = w3SpGlowSprite(T, col, 0); sc.add(haloC);
  const haloQ = w3SpGlowSprite(T, col, 0); haloQ.position.set(0, 0.6, 0); sc.add(haloQ);
  const core = w3SpGlowSprite(T, col, 0); core.position.set(0, 0.75, 0); sc.add(core);
  const shellU = { uCol: { value: col }, uA: { value: 0 }, uT: { value: 0 } };
  const shell = new T.Mesh(new T.SphereGeometry(1, 64, 40), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, uniforms: shellU,
    vertexShader: 'varying vec3 vN, vV, vP; void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uCol; uniform float uA, uT; varying vec3 vN, vV, vP;
${W3_NOISE_GLSL}
void main(){ float f = 1.0 - abs(dot(vN, vV)); vec3 p = vP * 3.0;
  float n = w3vn(p.xy * 1.7 + uT * 0.3) * 0.5 + w3vn(p.yz * 3.1 - uT * 0.2) * 0.3 + w3vn(p.zx * 6.3) * 0.2;
  float fil = smoothstep(0.45, 0.75, n);
  float a = (pow(f, 2.5) * 0.7 + fil * 0.45 * (0.3 + f)) * uA;
  gl_FragColor = vec4(mix(uCol, vec3(1.0), pow(f, 8.0) * 0.25) * a, 1.0); }` }));
  shell.position.set(0, 0.75, 0); shell.visible = false; sc.add(shell);
  const ringU = { uCol: { value: col }, uA: { value: 0 } };
  const ring = new T.Mesh(new T.RingGeometry(0.85, 1, 96, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, uniforms: ringU,
    vertexShader: 'varying vec2 vUv; varying float vR; void main(){ vUv = uv; vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float vR; void main(){ float x = (vR - 0.85) / 0.15; float a = pow(x, 3.0) * (1.0 - smoothstep(0.92, 1.0, x)) * uA; gl_FragColor = vec4(mix(uCol, vec3(1.0), x * x * 0.5) * a, 1.0); }' }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; ring.visible = false; sc.add(ring);
  // nébuleuse : des nuages de couleur qui s'étendent après l'explosion
  const neb = [];
  for (let k = 0; k < 30; k++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.28, s = Math.sqrt(1 - u * u);
    neb.push({ d: [s * Math.cos(a), u * 0.7 + 0.15, s * Math.sin(a)], r: 0.6 + rnd() * 0.8, s: 1.2 + rnd() * 2.6, v: 1.5 + rnd() * 3.5 });
  }
  const nebM = w3SpClouds(T, neb.map(() => ({ x: 0, y: -50, z: 0, s: 1 })), 0xffffff, 0xffffff, 0.5);
  nebM.material.blending = T.AdditiveBlending;
  nebM.material.uniforms.uC.value = col; nebM.material.uniforms.uS.value = new T.Color(0x000000);
  sc.add(nebM);
  // étincelles : au contact (petites), à la fissure, et la supernova (beaucoup, rapides, longues)
  const spk = [], C0 = W3SP_QUEEN_BALL;
  const hex = () => col.getHex();
  for (let k = 0; k < 2600; k++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.28, s = Math.sqrt(1 - u * u), v = 3 + rnd() ** 2 * 26;
    spk.push({ p: [0, 0.7, 0], v: [s * Math.cos(a) * v, u * v * 0.8 + 0.6, s * Math.sin(a) * v], t: tl.boom + rnd() * 0.12, life: 1.2 + rnd() * 2.8, size: 0.004 + rnd() * 0.012, c: rnd() < 0.25 ? 0xffffff : 0, k: 2.5, g: 0 });
  }
  for (let k = 0; k < 260; k++) {
    const a = rnd() * 6.28, e = rnd() * 1.4 - 0.4, v = 0.4 + rnd() * 1.4;
    spk.push({ p: C0, v: [Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v, Math.sin(a) * Math.cos(e) * v], t: tl.touch + rnd() * (tl.boom - tl.touch), life: 0.3 + rnd() * 0.6, size: 0.004 + rnd() * 0.006, c: 0, k: 4, g: 1.5 });
  }
  const sparkCols = spk.map((o) => o.c);
  const sparks = w3SpSparks(T, spk);
  sc.add(sparks);
  const setSparkCol = () => { const a = sparks.geometry.attributes.aCol, c = new T.Color(); spk.forEach((o, i) => { c.set(sparkCols[i] || col); a.setXYZ(i, c.r * o.k, c.g * o.k, c.b * o.k); }); a.needsUpdate = true; };
  setSparkCol();
  // poussière d'étoiles qui flotte ensuite
  const dustL = [];
  for (let k = 0; k < 700; k++) { const u = rnd() * 2 - 1, a = rnd() * 6.28, s = Math.sqrt(1 - u * u), v = 0.6 + rnd() * 3.5; dustL.push({ p: [0, 0.75, 0], v: [s * Math.cos(a) * v, u * v, s * Math.sin(a) * v], t: tl.boom + 0.1 + rnd() * 0.5, life: dur, size: 0.005 + rnd() * 0.014, c: rnd() < 0.4 ? 0xffffff : 0, k: 1.2, g: 0 }); }
  const dustCols = dustL.map((o) => o.c);
  const dust = w3SpSparks(T, dustL, true, true);
  sc.add(dust);
  const setDustCol = () => { const a = dust.geometry.attributes.aCol, c = new T.Color(); dustL.forEach((o, i) => { c.set(dustCols[i] || col); a.setXYZ(i, c.r * o.k, c.g * o.k, c.b * o.k); }); a.needsUpdate = true; };
  setDustCol();
  const setColor = (h) => { col.set(h); touchL.color.set(col); novaL.color.set(col); setSparkCol(); setDustCol(); };
  const v3 = new T.Vector3(), q = new T.Quaternion(), e3 = new T.Euler(), M4 = new T.Matrix4(), s3 = new T.Vector3();
  const flyAt = (ch, s, k) => {  // un éclat : il part du point de contact, tourne, ralentit, rapetisse
    const dd = (1 - Math.exp(-1.1 * s)) / 1.1;
    ch.m.position.set(ch.c[0] + ch.v[0] * dd * k, ch.c[1] + ch.v[1] * dd * k, ch.c[2] + ch.v[2] * dd * k);
    ch.m.rotation.set(ch.w[0] * dd, ch.w[1] * dd, ch.w[2] * dd);
    const sz = Math.max(0.001, 1 - w3SpC01((s - ch.life * 0.5) / (ch.life * 0.5)));
    ch.m.scale.setScalar(sz);
    ch.m.visible = sz > 0.002;
  };
  return {
    plan,
    setColor,
    update(t, kick, cam) {
      sparks.material.uniforms.uT.value = t; dust.material.uniforms.uT.value = t;
      const h = w3dQueenHand(plan, t);
      hand.position.set(...h.f);
      const st = t - tl.touch, sb = t - tl.boom;
      // la main tremble un peu quand la lumière monte
      const tr = st > 0 && sb < 0 ? w3SpC01(st / (tl.boom - tl.touch)) : 0;
      hand.quaternion.copy(hq).multiply(q.setFromEuler(e3.set(Math.sin(t * 37) * 0.004 * tr, Math.sin(t * 29 + 1) * 0.004 * tr, 0)));
      const c = new T.Vector3(...h.f);
      // la lueur : monte dès le contact, puis les fissures partent du doigt
      const glow = st > 0 ? Math.min(1, st / (tl.crack - tl.touch)) ** 1.4 * (sb < 0 ? 1 : 0) : 0;
      const cr = st > 0 ? w3SpC01((t - tl.crack) / (tl.boom - tl.crack)) : 0;
      U.glow.value = glow * (0.8 + 0.3 * kick); UH.glow.value = U.glow.value * 0.85;
      U.hot.value = UH.hot.value = 0.4 + cr * 2.2;
      U.contact.value.copy(c);
      U.crackR.value = cr > 0 ? 0.15 + cr * 1.2 : 0;
      UH.crackR.value = cr > 0 ? 0.2 + cr * 3.2 : 0;
      touchL.position.copy(c); touchL.intensity = sb < 0 ? glow * (3 + cr * 6) * (1 + 0.4 * kick) : 0;
      haloC.position.copy(c); haloC.scale.setScalar(0.3 + glow * 0.9 + cr * 1.2); haloC.material.uniforms.uA.value = sb < 0 ? Math.min(1, st * 3) * (0.2 + glow * 0.9 + cr * 0.9) * (st > 0 ? 1 : 0) : 0;
      haloQ.scale.setScalar(1.4 + cr * 1.6); haloQ.material.uniforms.uA.value = sb < 0 ? glow * 0.18 + cr * 0.4 : 0;
      // l'explosion
      const boom = sb > 0;
      for (const ch of qch) { if (boom) flyAt(ch, sb, 1); else { ch.m.position.set(...ch.c); ch.m.rotation.set(0, 0, 0); ch.m.scale.setScalar(1); ch.m.visible = true; } }
      for (const ch of hch) { if (boom) flyAt(ch, sb, 1.3); else { ch.m.position.set(...ch.c); ch.m.rotation.set(0, 0, 0); ch.m.scale.setScalar(1); ch.m.visible = true; } }
      if (boom) { U.glow.value = UH.glow.value = 1.2 * Math.exp(-sb * 0.6); U.hot.value = UH.hot.value = 3 * Math.exp(-sb * 0.8); U.crackR.value = UH.crackR.value = 20; }
      sleeve.visible = !boom || sb < 0.05;
      core.visible = shell.visible = ring.visible = boom;
      if (boom) {
        const f = Math.exp(-sb * 1.6);
        core.scale.setScalar(0.5 + 4 * (1 - Math.exp(-sb * 6)) * (0.6 + 0.4 * f)); core.material.uniforms.uA.value = 0.5 + 1.6 * f; core.material.uniforms.uW.value = f * 0.35;
        const R = 9 * (1 - Math.exp(-sb * 0.9));
        shell.scale.setScalar(Math.max(0.01, R)); shellU.uA.value = Math.min(1, sb * 8) * Math.exp(-sb * 0.75); shellU.uT.value = t;
        ring.scale.setScalar(0.2 + 14 * (1 - Math.exp(-sb * 1.5))); ringU.uA.value = Math.exp(-sb * 1.4) * 1.3;
        novaL.intensity = 22 * f + 3;
        for (const o of others) {
          const s = sb - o.d / 9;
          if (s <= 0) continue;
          const dd = (1 - Math.exp(-0.8 * s)) / 0.8;
          o.m.position.set(o.p.x + o.v.x * dd, o.p.y + o.v.y * dd - 0.6 * s * s * 0.3, o.p.z + o.v.z * dd);
          o.m.rotation.set(o.w.x * dd, o.w.y * dd, o.w.z * dd);
        }
        neb.forEach((o, i) => { const r = o.v * (1 - Math.exp(-sb * 0.5)) + 0.3; nebM.setMatrixAt(i, M4.compose(v3.set(o.d[0] * r, 0.75 + o.d[1] * r, o.d[2] * r), q.identity(), s3.setScalar(o.s * (0.4 + r * 0.5)))); });
        nebM.material.uniforms.uA.value = Math.min(1, sb * 1.2) * (0.07 + 0.08 * Math.exp(-sb * 0.4));
      } else {
        novaL.intensity = 0;
        for (const o of others) { o.m.position.copy(o.p); o.m.rotation.set(0, 0, 0); }
        neb.forEach((o, i) => nebM.setMatrixAt(i, M4.compose(v3.set(0, -50, 0), q.identity(), s3.setScalar(0.01))));
      }
      nebM.instanceMatrix.needsUpdate = true;
      key.intensity = boom ? 26 * Math.max(0, 1 - sb * 2) : 26;
      const flash = boom ? Math.max(0, 1 - sb / 0.3) * 0.9 : sb > -0.25 && st > 0 ? 0.3 * (1 + sb / 0.25) : 0;
      return { flash, shake: (boom && sb < 1.2 ? (1 - sb / 1.2) * 0.25 : 0) + cr * 0.012 + kick * 0.004 };
    },
  };
}
// vitesse d'un éclat : il s'éloigne du point de contact (un peu au hasard), tourne sur lui-même
function w3SpFly(rnd, c, from) {
  let d = [c[0] - from[0], c[1] - from[1] + 0.05, c[2] - from[2]];
  const l = Math.hypot(...d) || 1;
  d = d.map((v) => v / l + (rnd() - 0.5) * 0.6);
  const sp = 2.5 + rnd() * 5;
  return { v: d.map((v) => v * sp), w: [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5].map((v) => v * 14), life: 1.8 + rnd() * 2.2 };
}

// ---------- entrée : construit la scène spéciale dans le W3Scene (rendu, étalonnage et vidéo partagés)
function w3SpBuild(S, cfg, dur) {
  const sc = new S.T.Scene();
  const ctx = { T: S.T, scene: sc, r: S.r, opts: S.opts, U: S.U, envTex: null };
  const f = { chaines: w3SpChaines, fleurs: w3SpFleurs, prison: w3SpPrison, squelette: w3SpSquelette, naufrage: w3SpNaufrage, regard: w3SpRegard, reine: w3SpReine }[cfg.special];
  const sp = f(ctx, cfg, dur);
  sp.scene = sc;
  sp.dispose = () => { ctx.envTex?.dispose(); };
  return sp;
}
